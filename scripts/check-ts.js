#!/usr/bin/env node

/**
 * LLM Agent-Friendly TypeScript Checker
 *
 * Features:
 * - Minimal console output on success
 * - Errors logged to file (ts-errors.log) on failure
 * - Clean summary format for agent parsing
 * - Checks all packages in monorepo: shared, backend, frontend
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// Use chalk if available, otherwise fallback to plain text
let chalk;
try {
	const chalkModule = await import('chalk');
	chalk = chalkModule.default;
} catch (e) {
	chalk = {
		green: str => str,
		red: str => str,
		yellow: str => str,
		blue: str => str,
		gray: str => str,
		bold: { green: str => str, red: str => str, yellow: str => str },
	};
}

const ERROR_LOG = 'ts-errors.log';
const PACKAGES = [
	'shared-frontend-backend',
	'shared-orch-worker',
	'shared-common',
	'web-backend',
	'web-frontend',
	'flow-core',
	'app-module-flow',
	'app-module-flow-chart',
	'flow-engine',
	'flow-cli',
	'orchestrator',
	'worker',
	'cli',
	// Was absent, which is how three of its files stayed corrupted and unnoticed:
	// `npm run check` never typechecked them.
	'e2e-web',
	'extension-points',
	'flow-sandbox',
];

/**
 * Run TypeScript check for a package with a specific config
 */
/** Never more than 4 type checks at once (user order 2026-12-11: parallel runs slowed the desktop). */
const MAX_PARALLEL_CHECKS = 4;

/** Runs the async job functions with at most `limit` in flight; results keep the order of `jobs`. */
async function runWithLimit(jobs, limit) {
	const results = new Array(jobs.length);
	let next = 0;
	const workers = Array.from({ length: Math.min(limit, jobs.length) }, async () => {
		while (next < jobs.length) {
			const index = next++;
			results[index] = await jobs[index]();
		}
	});
	await Promise.all(workers);
	return results;
}

function checkPackageWithConfig(packageName, config = 'tsconfig.json') {
	return new Promise((resolve, reject) => {
		const packagePath = path.join(process.cwd(), 'packages', packageName);

		// Check if package directory exists
		if (!fs.existsSync(packagePath)) {
			resolve({ package: packageName, config, skipped: true, errors: [] });
			return;
		}

		// Check if config file exists
		const configPath = path.join(packagePath, config);
		if (!fs.existsSync(configPath)) {
			resolve({ package: packageName, config, skipped: true, errors: [] });
			return;
		}

		const command = `npx tsc --noEmit --project ${config}`;
		const tsc = spawn(command, {
			windowsHide: true,
			cwd: packagePath,
			shell: true,
			stdio: ['ignore', 'pipe', 'pipe'],
		});

		let stdout = '';
		let stderr = '';

		tsc.stdout.on('data', data => {
			stdout += data.toString();
		});

		tsc.stderr.on('data', data => {
			stderr += data.toString();
		});

		tsc.on('close', code => {
			const output = stdout + stderr;
			const hasErrors = output.includes('error TS');

			if (hasErrors) {
				resolve({
					package: packageName,
					config,
					skipped: false,
					errors: output.split('\n').filter(line => line.trim()),
				});
			} else {
				resolve({
					package: packageName,
					config,
					skipped: false,
					errors: [],
				});
			}
		});

		tsc.on('error', err => {
			reject(new Error(`Failed to run TypeScript check for ${packageName} with ${config}: ${err.message}`));
		});
	});
}

/**
 * Run TypeScript check for a package (both main and test configs)
 */
async function checkPackage(packageName) {
	const results = await Promise.all([
		checkPackageWithConfig(packageName, 'tsconfig.json'),
		checkPackageWithConfig(packageName, 'tsconfig.test.json'),
	]);

	// Combine errors from both configs
	const allErrors = results.flatMap(r => r.errors);
	const allSkipped = results.every(r => r.skipped);

	return {
		package: packageName,
		skipped: allSkipped,
		errors: allErrors,
	};
}

/**
 * Run TypeScript check for a directory at an arbitrary path (not under packages/)
 */
function checkDirectory(label, dirPath) {
	return new Promise((resolve, reject) => {
		if (!fs.existsSync(dirPath)) {
			resolve({ package: label, skipped: true, errors: [] });
			return;
		}
		const configPath = path.join(dirPath, 'tsconfig.json');
		if (!fs.existsSync(configPath)) {
			resolve({ package: label, skipped: true, errors: [] });
			return;
		}

		const command = `npx tsc --noEmit --project tsconfig.json`;
		const tsc = spawn(command, { windowsHide: true, cwd: dirPath, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });

		let stdout = '';
		let stderr = '';
		tsc.stdout.on('data', data => {
			stdout += data.toString();
		});
		tsc.stderr.on('data', data => {
			stderr += data.toString();
		});
		tsc.on('close', () => {
			const output = stdout + stderr;
			const hasErrors = output.includes('error TS');
			resolve({
				package: label,
				skipped: false,
				errors: hasErrors ? output.split('\n').filter(l => l.trim()) : [],
			});
		});
		tsc.on('error', err => {
			reject(new Error(`Failed to run TypeScript check for ${label}: ${err.message}`));
		});
	});
}

/**
 * Main execution
 */
async function main() {
	// console.log(chalk.blue('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'));
	console.log(chalk.blue('🖥️ Checking TypeScript...'));
	// console.log(chalk.blue('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'));

	// Clear previous error log
	if (fs.existsSync(ERROR_LOG)) {
		fs.unlinkSync(ERROR_LOG);
	}

	// Extra directories outside packages/ that also need type-checking
	const EXTRA_DIRS = [{ label: '.violations', dirPath: path.join(process.cwd(), '.violations') }];

	// Check the packages in parallel, at most MAX_PARALLEL_CHECKS at a time (all of them at once slowed the desktop).
	console.log(chalk.gray(`Checking ${PACKAGES.join(', ')}, ${EXTRA_DIRS.map(d => d.label).join(', ')}...`));
	const jobs = [
		...PACKAGES.map(pkg => async () => {
			try {
				return await checkPackage(pkg);
			} catch (err) {
				console.error(chalk.red(`Error checking ${pkg}: ${err.message}`));
				return { package: pkg, skipped: false, errors: [err.message] };
			}
		}),
		...EXTRA_DIRS.map(({ label, dirPath }) => async () => {
			try {
				return await checkDirectory(label, dirPath);
			} catch (err) {
				console.error(chalk.red(`Error checking ${label}: ${err.message}`));
				return { package: label, skipped: false, errors: [err.message] };
			}
		}),
	];
	const results = await runWithLimit(jobs, MAX_PARALLEL_CHECKS);

	// Analyze results
	const packagesWithErrors = results.filter(r => !r.skipped && r.errors.length > 0);
	const totalErrors = packagesWithErrors.reduce((sum, r) => sum + r.errors.length, 0);

	if (packagesWithErrors.length === 0) {
		// SUCCESS
		// console.log(chalk.blue('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'));
		console.log(chalk.bold.green('✅ All TypeScript checks passed!'));
		// console.log(chalk.blue('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'));
		process.exit(0);
	} else {
		// FAILURE - Write errors to log
		const logContent = [];
		logContent.push('TypeScript Errors Report');
		logContent.push('═'.repeat(80));
		logContent.push('');

		for (const result of packagesWithErrors) {
			logContent.push(`Package: ${result.package}`);
			logContent.push('─'.repeat(80));
			logContent.push(...result.errors);
			logContent.push('');
		}

		fs.writeFileSync(ERROR_LOG, logContent.join('\n'), 'utf8');

		// Print summary
		console.log(chalk.blue('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'));
		console.log(chalk.bold.red(`❌ TypeScript errors found in ${packagesWithErrors.length} package(s)`));
		console.log(chalk.yellow(`📝 Total errors: ${totalErrors}`));
		console.log(chalk.yellow(`📄 See ${ERROR_LOG} for details`));
		console.log(chalk.blue('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'));
		process.exit(1);
	}
}

// Run
main().catch(err => {
	console.error(chalk.bold.red('Fatal error:'), err);
	process.exit(1);
});

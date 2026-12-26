import { DistributeAlias } from './DistributeAlias.js';
import { DistributeAllowSet } from './DistributeAllowSet.js';
import { DistributeApplier, type DistributeApplierDeps } from './DistributeApplier.js';
import { DISTRIBUTE_EXIT } from './DistributeRefusal.js';

export interface DistributeMainDeps extends DistributeApplierDeps {
	/** The Node that runs this program: the default of the alias. */
	nodePath: string;
	/** The default bin of the alias: `bin/flow.js` of the install that runs this bundle. */
	binPath: string;
	exists: (file: string) => boolean;
	stdout: (text: string) => void;
	stderr: (text: string) => void;
}

export const DISTRIBUTE_HELP = `flow distribute - Run flow commands replicated by 'machine distribute' (docs/flow-distribute.md)
Usage:
  flow distribute aliases [--json] [--node <path>] [--bin <path>]
  flow distribute allow-set
  flow distribute check [--signed <alias text>] [--json] [--node <path>] [--bin <path>]
  flow distribute apply register|unregister --machine <name> --schema <n> [--stdin]   (run by 'machine distribute' on every machine, not by hand)

  aliases    The text of the alias <@flow-apply> for THIS machine (node + the global flow-cli install + "distribute apply"), to sign with 'machine admin alias'.
             --node / --bin name another node and bin/flow.js (a stable link that survives an upgrade) instead of the running ones.
  allow-set  The batch-allow manifest v1 (one typed template per operation): flow distribute allow-set | machine batch-allow <peer> --manifest -
  check      This machine: alias usable (the global install exists); --signed = the text signed now, a difference means sign again. Exit 1 when any problem.
  apply      Maps the context of 'machine distribute' (MACHINE_LOG_*) onto 'flow worker apply'. Exit: 0 done | 10 refused | 75 unsupported schema (update flow) | other: failed.
`;

const USAGE = 'Usage: flow distribute aliases|allow-set|check|apply (flow distribute --help)';

interface InfoOptions {
	json: boolean;
	node: string | undefined;
	bin: string | undefined;
	signed: string | undefined;
}

/** The command line of the distribute plugin: `flow distribute <args>`. The only code that knows `machine`'s log (through DistributeApplier). */
export class DistributeMain {
	constructor(private readonly deps: DistributeMainDeps) {}

	/** @returns the exit code of the process. */
	async run(words: readonly string[]): Promise<number> {
		// The shim consumes these when flow is started by hand; as part of a replicated text they would only be noise.
		const rest = words.filter(word => word !== '--cli-foreground' && word !== '--cli-background');
		const [sub, ...tail] = rest;
		if (sub === undefined || sub === '--help' || sub === '-h' || sub === 'help') {
			this.deps.stdout(DISTRIBUTE_HELP);
			return 0;
		}
		switch (sub) {
			case 'apply':
				return this.apply(tail);
			case 'aliases':
			case 'allow-set':
			case 'check':
				return this.info(sub, tail);
			default:
				return this.fail(`unknown subcommand ${JSON.stringify(sub.slice(0, 40))}.\n${USAGE}`, 1);
		}
	}

	private async apply(words: readonly string[]): Promise<number> {
		const outcome = await new DistributeApplier(this.deps).run(words);
		if (outcome.exitCode === DISTRIBUTE_EXIT.done) {
			// The first stderr line of an exit-0 run is kept by machine as a note on the entry.
			this.deps.stderr(`[ok] ${outcome.message}\n`);
		} else {
			this.deps.stderr(`[fail] ${outcome.message}\n`);
		}
		return outcome.exitCode;
	}

	private info(sub: 'aliases' | 'allow-set' | 'check', words: readonly string[]): number {
		const options = this.parseInfo(sub, words);
		if (typeof options === 'string') {
			return this.fail(`${options}\n${USAGE}`, 1);
		}
		if (sub === 'allow-set') {
			// JSON in every mode: it is piped to machine batch-allow. Nothing here depends on the alias of this machine.
			this.deps.stdout(`${JSON.stringify(DistributeAllowSet.manifest(), null, 2)}\n`);
			return 0;
		}
		const input = { nodePath: options.node ?? this.deps.nodePath, binPath: options.bin ?? this.deps.binPath, exists: this.deps.exists };
		if (sub === 'aliases') {
			const alias = DistributeAlias.describe(input);
			if (options.json) {
				this.deps.stdout(`${JSON.stringify(alias, null, 2)}\n`);
			} else {
				this.deps.stdout(`${alias.text}\n`);
				alias.warnings.forEach(warning => this.deps.stderr(`[warn] ${warning}\n`));
				alias.problems.forEach(problem => this.deps.stderr(`[fail] ${problem}\n`));
			}
			return alias.problems.length > 0 ? 1 : 0;
		}
		const check = DistributeAlias.check({ ...input, ...(options.signed === undefined ? {} : { signed: options.signed }) });
		if (options.json) {
			this.deps.stdout(`${JSON.stringify(check, null, 2)}\n`);
		} else {
			this.deps.stdout(`alias: ${check.alias.text}\n`);
			check.alias.warnings.forEach(warning => this.deps.stderr(`[warn] ${warning}\n`));
			check.problems.forEach(problem => this.deps.stderr(`[fail] ${problem}\n`));
			if (check.problems.length === 0) {
				this.deps.stdout('[ok] this machine can be offered the allow set: flow distribute allow-set | machine batch-allow <peer> --manifest -\n');
			}
		}
		return check.problems.length > 0 ? 1 : 0;
	}

	/** @returns the options, or the message of the first problem. */
	private parseInfo(sub: 'aliases' | 'allow-set' | 'check', words: readonly string[]): InfoOptions | string {
		const options: InfoOptions = { json: false, node: undefined, bin: undefined, signed: undefined };
		const valued = sub === 'allow-set' ? [] : sub === 'check' ? ['--node', '--bin', '--signed'] : ['--node', '--bin'];
		for (let index = 0; index < words.length; index += 1) {
			const flag = words[index] ?? '';
			if (flag === '--json' && sub !== 'allow-set') {
				options.json = true;
			} else if (valued.includes(flag)) {
				const value = words[index + 1];
				if (value === undefined || value.startsWith('--')) {
					return `${flag} needs a value.`;
				}
				const key = flag === '--node' ? 'node' : flag === '--bin' ? 'bin' : 'signed';
				if (options[key] !== undefined) {
					return `${flag} is given twice.`;
				}
				options[key] = value;
				index += 1;
			} else {
				return `unexpected argument ${JSON.stringify(flag.slice(0, 40))} for ${sub}.`;
			}
		}
		return options;
	}

	private fail(message: string, code: number): number {
		this.deps.stderr(`[fail] ${message}\n`);
		return code;
	}
}

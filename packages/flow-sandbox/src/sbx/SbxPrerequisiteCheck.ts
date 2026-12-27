import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import type { HostFacts } from '../workspace/HostFacts';
import {
	describeSupportedSbxVersions,
	isSbxVersionAtLeast,
	isSupportedSbxVersion,
	supportedSbxReleaseUrls,
} from './PinnedSbxVersion';
import { SandboxError } from '../common/SandboxError';
import type { SbxDiagnoseCheck, SbxIntrospection, SettingValue } from './SbxIntrospection';

export type PrerequisiteSeverity = 'ok' | 'info' | 'warning' | 'error';

export type PrerequisiteFindingId =
	| 'kvm-device-missing'
	| 'kvm-no-access'
	| 'kvm-unreadable'
	| 'kvm-ok'
	| 'binary-missing'
	| 'version-unreadable'
	| 'version-mismatch'
	| 'version'
	| 'daemon-unreachable'
	| 'daemon'
	| 'diagnose-unreadable'
	| 'diagnose-check-missing'
	| 'not-signed-in'
	| 'signed-in'
	| 'policy-not-initialized'
	| 'policy-initialized'
	| 'network-policy-unreadable'
	| 'network-mode'
	| 'ssh-setting-missing'
	| 'ssh-setting-unreadable'
	| 'ssh-agent-forwarding-enabled'
	| 'ssh-agent-forwarding-accepted'
	| 'ssh-agent-forwarding-off'
	| 'plaintext-http-secret-allowed'
	| 'plaintext-http-secret-denied'
	| 'plaintext-http-secret-unreadable';

export interface PrerequisiteFinding {
	id: PrerequisiteFindingId;
	severity: PrerequisiteSeverity;
	/** What was found and, for warnings and errors, what to do about it. */
	message: string;
}

export interface PrerequisiteReport {
	/** False when at least one finding is an error. Warnings do not fail the check. */
	ok: boolean;
	findings: PrerequisiteFinding[];
}

export interface SbxPrerequisiteOptions {
	/** The operator knowingly runs with ssh agent forwarding on (option `acceptSshAgentForwarding`). */
	acceptSshAgentForwarding: boolean;
}

const SSH_SETTING = 'ssh.agentForwardingEnabled';
const KVM_DEVICE = '/dev/kvm';
const PLAINTEXT_HTTP_SETTING = 'secret.allowPlaintextHTTP';
/** The first sbx with the setting secret.allowPlaintextHTTP (0.55.0 has no setting and never substitutes over plain HTTP). */
const PLAINTEXT_HTTP_SETTING_SINCE = '0.56.0';
const PLAINTEXT_HTTP_ACCEPTED: readonly string[] = ['localhost', 'all'];
const RELEASE_NOTES_URL = 'https://docs.docker.com/ai/sandboxes/release-notes/';

/**
 * Checks that this machine can run sandboxes, and REPORTS (never changes) the settings that decide how
 * isolated they are. Every error message says what to run to fix it; the code never runs those commands.
 *
 * Which `sbx diagnose` check feeds which finding is taken from sbx 0.49.2. The statuses it prints for a
 * FAILING check were not captured (see README), so any status other than `pass` is reported as an error.
 */
export class SbxPrerequisiteCheck {
	constructor(
		private readonly sbx: SbxIntrospection,
		private readonly options: SbxPrerequisiteOptions,
		/** When given, a Linux host is checked for /dev/kvm. Absent: no host check (tests of the sbx findings only). */
		private readonly host?: HostFacts
	) {}

	async run(): Promise<PrerequisiteReport> {
		const findings: PrerequisiteFinding[] = [];

		// Independent of sbx: reported first and never stops the other checks, so one run shows every fix.
		this.checkKvm(findings);

		const version = await this.checkVersion(findings);
		if (version === undefined) {
			return this.report(findings);
		}
		await this.checkDiagnose(findings);
		if (!findings.some(finding => finding.id === 'policy-not-initialized' || finding.id === 'daemon-unreachable')) {
			await this.reportNetworkMode(findings);
		}
		await this.reportSshAgentForwarding(findings);
		if (isSbxVersionAtLeast(version, PLAINTEXT_HTTP_SETTING_SINCE)) {
			await this.checkPlaintextHttpSecrets(findings);
		}
		return this.report(findings);
	}

	/** Local sandboxes on Linux run in a KVM virtual machine: the device must exist and this user must be able to open it. */
	private checkKvm(findings: PrerequisiteFinding[]): void {
		if (this.host === undefined || this.host.platform !== 'linux') {
			return;
		}
		const access = this.host.deviceAccess(KVM_DEVICE);
		if (access === 'missing') {
			findings.push({
				id: 'kvm-device-missing',
				severity: 'error',
				message:
					`${KVM_DEVICE} does not exist: sbx runs sandboxes in a KVM virtual machine. Enable virtualization (Intel VT-x / AMD-V) in the BIOS/UEFI, ` +
					'then check "lsmod | grep kvm" (kvm_intel or kvm_amd must be loaded) and "kvm-ok" (package cpu-checker). ' +
					'On a virtual machine, nested virtualization must be enabled by the hypervisor.',
			});
		} else if (access === 'no-access') {
			findings.push({
				id: 'kvm-no-access',
				severity: 'error',
				message:
					`This user cannot open ${KVM_DEVICE} for read and write. Add it to the kvm group with "sudo usermod -aG kvm $USER", then log in again (or run "newgrp kvm" in the shell that starts the worker). ` +
					'A process started BEFORE the group change keeps the old groups: restart the sbx daemon ("sbx daemon restart") and the flow daemon, then run the check again.',
			});
		} else if (access !== 'ok') {
			findings.push({
				id: 'kvm-unreadable',
				severity: 'error',
				message:
					`${KVM_DEVICE} could not be checked: the system answered ${access.code} (${access.message}). ` +
					`Look at it with "ls -l ${KVM_DEVICE}" (it must be a character device, readable and writable by the kvm group) and check that this user is in that group ("id").`,
			});
		} else {
			findings.push({
				id: 'kvm-ok',
				severity: 'info',
				message: `${KVM_DEVICE} is readable and writable by this user.`,
			});
		}
	}

	/** Returns the sbx version, or undefined when nothing else can be checked. */
	private async checkVersion(findings: PrerequisiteFinding[]): Promise<string | undefined> {
		try {
			const info = await this.sbx.readVersion();
			if (!isSupportedSbxVersion(info.version)) {
				findings.push({
					id: 'version-mismatch',
					severity: 'error',
					message:
						`sbx ${info.version} found at ${info.binaryPath}, but flow-sandbox is validated against sbx ${describeSupportedSbxVersions()} only. ` +
						`Install one of them (${supportedSbxReleaseUrls()}) or point SBX_PATH / the "binaryPath" option to it.`,
				});
				// Every other command refuses to run on a wrong version, so checking further would only repeat this error.
				return undefined;
			}
			findings.push({ id: 'version', severity: 'ok', message: `sbx ${info.version} at ${info.binaryPath}.` });
			return info.version;
		} catch (error) {
			if (!(error instanceof SandboxError)) {
				throw error;
			}
			if (error.kind === 'binary-missing') {
				findings.push({ id: 'binary-missing', severity: 'error', message: getBareErrorMessage(error) });
			} else {
				findings.push({
					id: 'version-unreadable',
					severity: 'error',
					message: `Cannot read the sbx version: ${getBareErrorMessage(error)}`,
				});
			}
			return undefined;
		}
	}

	private async checkDiagnose(findings: PrerequisiteFinding[]): Promise<void> {
		let checks: readonly SbxDiagnoseCheck[];
		try {
			checks = (await this.sbx.readDiagnose()).checks;
		} catch (error) {
			if (!(error instanceof SandboxError)) {
				throw error;
			}
			if (error.kind === 'command-failed') {
				findings.push({
					id: 'daemon-unreachable',
					severity: 'error',
					message:
						`\`sbx diagnose\` failed, so the sandbox daemon is probably not running: ${getBareErrorMessage(error)} ` +
						'Start it with "sbx daemon start" (or "sbx daemon restart"), then run the check again; "sbx daemon status" shows its state.',
				});
			} else {
				findings.push({
					id: 'diagnose-unreadable',
					severity: 'error',
					message: `Cannot read \`sbx diagnose --json\`: ${getBareErrorMessage(error)}`,
				});
			}
			return;
		}

		this.fromDiagnose(findings, checks, 'Daemon', {
			pass: { id: 'daemon', text: 'The sandbox daemon is healthy.' },
			fail: {
				id: 'daemon-unreachable',
				fix: 'Start it with "sbx daemon start" (or "sbx daemon restart"), then run the check again; "sbx daemon status" shows its state.',
				title: 'The sandbox daemon is not healthy',
			},
		});
		this.fromDiagnose(findings, checks, 'Authentication', {
			pass: { id: 'signed-in', text: 'Signed in to Docker.' },
			fail: {
				id: 'not-signed-in',
				fix: 'Run "sbx login" and follow the prompts (non-interactive: pipe a Docker access token to `sbx login --username <name> --password-stdin`), then run the check again.',
				title: 'sbx is not signed in to Docker',
			},
		});
		this.explainBackgroundSession(findings);
		this.fromDiagnose(findings, checks, 'Global network policy', {
			pass: { id: 'policy-initialized', text: 'The machine-wide network policy is initialized.' },
			fail: {
				id: 'policy-not-initialized',
				fix:
					'Initialize it once with "sbx policy init <allow-all|balanced|deny-all>". flow-sandbox never does this for you because the choice sets what every sandbox can reach: ' +
					'"deny-all" is the strictest, "balanced" allows common registries and github.com.',
				title: 'The machine-wide network policy is not initialized',
			},
		});
	}

	/**
	 * On macOS the Docker credentials sit in the login keychain, readable only from the graphical (Aqua) session. A process started over ssh
	 * (for example a flow daemon auto-started by `flow run` in an ssh shell) runs in the Background session: sbx then reports an "unexpected
	 * error" for Authentication, and "sbx login" does not help. Observed on Apple silicon, sbx 0.57.0 (FLOW-82).
	 */
	private explainBackgroundSession(findings: PrerequisiteFinding[]): void {
		const finding = findings.find(candidate => candidate.id === 'not-signed-in');
		const session = this.host?.platform === 'darwin' ? this.host.loginSession?.() : undefined;
		if (finding === undefined || session === undefined || session === 'Aqua') {
			return;
		}
		finding.message =
			`sbx cannot read the Docker credentials: this process runs in the macOS "${session}" launchd session (started over ssh?), where the login keychain is locked to it, not in the graphical "Aqua" session. ` +
			'Start the process that runs the sandboxes (the flow daemon) from the graphical session of the logged-in user (a launchd LaunchAgent, or the orchestrator on that Mac); "sbx login" does not fix this. ' +
			`Reported by sbx: ${finding.message.slice(0, finding.message.indexOf('). ') + 1)}`;
	}

	private fromDiagnose(
		findings: PrerequisiteFinding[],
		checks: readonly SbxDiagnoseCheck[],
		name: string,
		outcome: {
			pass: { id: PrerequisiteFindingId; text: string };
			fail: { id: PrerequisiteFindingId; fix: string; title: string };
		}
	): void {
		const check = checks.find(candidate => candidate.name === name);
		if (check === undefined) {
			findings.push({
				id: 'diagnose-check-missing',
				severity: 'error',
				message:
					`\`sbx diagnose --json\` no longer reports a "${name}" check (found: ${checks.map(c => c.name).join(', ') || 'none'}). ` +
					`The sbx output format differs from the validated versions (${describeSupportedSbxVersions()}): run the gated live check and refresh the fixtures before relying on this machine.`,
			});
			return;
		}
		if (check.status === 'pass') {
			findings.push({ id: outcome.pass.id, severity: 'ok', message: outcome.pass.text });
			return;
		}
		const reported = [check.message, check.hint].filter(part => part !== '').join(' - ');
		findings.push({
			id: outcome.fail.id,
			severity: 'error',
			message: `${outcome.fail.title} (sbx diagnose: ${check.status}${reported === '' ? '' : `, ${reported}`}). ${outcome.fail.fix}`,
		});
	}

	private async reportNetworkMode(findings: PrerequisiteFinding[]): Promise<void> {
		try {
			const policy = await this.sbx.readNetworkPolicy();
			if (policy.mode === 'deny-all') {
				findings.push({
					id: 'network-mode',
					severity: 'info',
					message: 'Machine network policy is deny-all: a sandbox reaches only the hosts opened for it.',
				});
				return;
			}
			const detail =
				policy.mode === 'allow-all'
					? 'it allows EVERY host'
					: `it allows ${policy.allowedResourceCount} host entries (the "balanced" preset or a custom list, for example github.com and package registries)`;
			findings.push({
				id: 'network-mode',
				severity: 'warning',
				message:
					`Machine network policy is not deny-all: ${detail}. Per-sandbox rules can only add access; a deny-all for one sandbox is impossible while a global allow exists. ` +
					'Tightening it is your decision and affects every sandbox on the machine (see "sbx policy --help": init, reset, rm); flow-sandbox does not change it.',
			});
		} catch (error) {
			if (!(error instanceof SandboxError)) {
				throw error;
			}
			findings.push({
				id: 'network-policy-unreadable',
				severity: 'error',
				message: `Cannot read the machine network policy: ${getBareErrorMessage(error)}`,
			});
		}
	}

	private async reportSshAgentForwarding(findings: PrerequisiteFinding[]): Promise<void> {
		let value: SettingValue | undefined;
		try {
			value = await this.sbx.readSetting(SSH_SETTING);
		} catch (error) {
			if (!(error instanceof SandboxError)) {
				throw error;
			}
			findings.push({
				id: 'ssh-setting-unreadable',
				severity: 'error',
				message: `Cannot read the sbx setting ${SSH_SETTING}: ${getBareErrorMessage(error)}`,
			});
			return;
		}
		if (value === undefined) {
			findings.push({
				id: 'ssh-setting-missing',
				severity: 'error',
				message:
					`sbx has no setting "${SSH_SETTING}" (sbx ${describeSupportedSbxVersions()} have it), so SSH agent forwarding cannot be verified. ` +
					'Run the gated live check and refresh the fixtures before relying on this machine.',
			});
			return;
		}
		if (typeof value !== 'boolean') {
			findings.push({
				id: 'ssh-setting-unreadable',
				severity: 'error',
				message: `The sbx setting ${SSH_SETTING} is ${JSON.stringify(value)}, expected true or false.`,
			});
			return;
		}
		if (!value) {
			findings.push({
				id: 'ssh-agent-forwarding-off',
				severity: 'ok',
				message: `${SSH_SETTING} is off: sandboxes cannot use your SSH keys.`,
			});
			return;
		}
		if (this.options.acceptSshAgentForwarding) {
			findings.push({
				id: 'ssh-agent-forwarding-accepted',
				severity: 'warning',
				message: `${SSH_SETTING} is on and accepted by the "acceptSshAgentForwarding" option: code in a sandbox can use your SSH agent keys to sign requests.`,
			});
			return;
		}
		findings.push({
			id: 'ssh-agent-forwarding-enabled',
			severity: 'error',
			message:
				`${SSH_SETTING} is on (the sbx default): code running in a sandbox can list and use the keys of your SSH agent. ` +
				`Turn it off with "sbx settings set ${SSH_SETTING} false" and "sbx daemon restart", ` +
				'or accept the risk explicitly with the option acceptSshAgentForwarding: true. flow-sandbox does not change the setting.',
		});
	}

	/**
	 * The credential endpoint of flow-sandbox is plain HTTP, and sbx injects host credentials only into HTTPS requests unless
	 * secret.allowPlaintextHTTP allows plaintext HTTP. sbx 0.55.0 is not checked here: it has no such setting and
	 * the credential self-check of the sandbox fails with its own explanation (FLOW-66), so a 0.55.0 machine stays usable for sandboxes
	 * that do not use the credential endpoint.
	 */
	private async checkPlaintextHttpSecrets(findings: PrerequisiteFinding[]): Promise<void> {
		const fix =
			`Run "sbx settings set ${PLAINTEXT_HTTP_SETTING} localhost" (the narrowest: only http://localhost and http://host.docker.internal; "all" is also accepted), then run the check again. ` +
			`Release notes: ${RELEASE_NOTES_URL} . flow-sandbox does not change the setting.`;
		const why =
			'The credential endpoint of flow-sandbox is plain HTTP, and sbx injects host credentials only into HTTPS requests unless this setting allows plaintext HTTP, so a model step could not authenticate.';
		let value: string;
		try {
			value = await this.sbx.readSettingText(PLAINTEXT_HTTP_SETTING);
		} catch (error) {
			if (!(error instanceof SandboxError)) {
				throw error;
			}
			findings.push({
				id: 'plaintext-http-secret-unreadable',
				severity: 'error',
				message: `Cannot read the sbx setting ${PLAINTEXT_HTTP_SETTING}: ${getBareErrorMessage(error)} ${why} ${fix}`,
			});
			return;
		}
		if (PLAINTEXT_HTTP_ACCEPTED.includes(value)) {
			findings.push({
				id: 'plaintext-http-secret-allowed',
				severity: 'ok',
				message: `${PLAINTEXT_HTTP_SETTING} is "${value}": sbx injects host credentials into the plain-HTTP credential endpoint.`,
			});
			return;
		}
		if (value === 'none') {
			findings.push({
				id: 'plaintext-http-secret-denied',
				severity: 'error',
				message: `${PLAINTEXT_HTTP_SETTING} is "none" (the sbx default). ${why} ${fix}`,
			});
			return;
		}
		findings.push({
			id: 'plaintext-http-secret-unreadable',
			severity: 'error',
			message: `${PLAINTEXT_HTTP_SETTING} answered "${value}", expected none, localhost or all. ${why} ${fix}`,
		});
	}

	private report(findings: PrerequisiteFinding[]): PrerequisiteReport {
		return { ok: !findings.some(finding => finding.severity === 'error'), findings };
	}
}

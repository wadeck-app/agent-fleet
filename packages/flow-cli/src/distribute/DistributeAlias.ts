import * as path from 'node:path';

import { ALIAS_NAME } from './DistributeCommands.js';

/** The characters machine's typed grammar accepts in a fixed word of an entry. */
const FIXED_WORD = /^[A-Za-z0-9._/:@+-]+$/;
/** The longest alias text machine accepts. */
const ALIAS_MAX = 512;
/** A path segment such as `/v24.13.0/` or `/24.13/`: a folder that moves at the next Node upgrade. */
const VERSIONED_SEGMENT = /\/v?\d+\.\d+(\.\d+)?(\/|$)/;

export interface AliasInput {
	nodePath: string;
	/** The `bin/flow.js` of the global flow-cli install. */
	binPath: string;
	exists: (file: string) => boolean;
}

export interface AliasInfo {
	/** The text of the alias `flow` for this machine: node, the bin of the global install, `distribute apply`. Forward slashes. */
	text: string;
	nodePath: string;
	binPath: string;
	/** Why the text cannot be a typed alias, one entry per problem, each with its fix. Empty = usable. */
	problems: string[];
	/** Not blocking: the text is valid but will go stale. */
	warnings: string[];
}

export interface AliasCheck {
	alias: AliasInfo;
	/** Set when the signed text was given: whether it equals the text of this install. */
	signedMatches?: boolean;
	/** Every problem with its fix, the alias ones included; empty = this machine is ready to be offered the allow set. */
	problems: string[];
}

function toForward(file: string): string {
	return file.replace(/\\/g, '/');
}

/**
 * The alias `<@flow-apply>` of a machine: this Node, the `bin/flow.js` of the GLOBAL flow-cli install, `distribute apply` (D-ALIAS-GLOBAL-INSTALL).
 * No generated script: when the install moves, the only consequence is signing the new text again, nothing compensates.
 */
export class DistributeAlias {
	/** The bin of the global install that runs this bundle: `<package>/bin/flow.js`, beside the bundle `<package>/flow.cjs`. */
	static globalBinOf(bundlePath: string): string {
		return path.join(path.dirname(bundlePath), 'bin', 'flow.js');
	}

	static describe(input: AliasInput): AliasInfo {
		const nodePath = toForward(input.nodePath);
		const binPath = toForward(input.binPath);
		const text = `${nodePath} ${binPath} distribute apply`;
		const problems: string[] = [];
		const warnings: string[] = [];
		for (const [what, value] of [['node', nodePath], ['the global flow-cli install', binPath]] as const) {
			if (!FIXED_WORD.test(value)) {
				problems.push(
					`the path of ${what} (${value}) has a character a typed alias cannot hold (space, ~ or another outside [A-Za-z0-9._/:@+-]). Fix: use ${what === 'node' ? 'a node installed in a path without them (--node <path>)' : 'a global npm prefix without them (npm config set prefix), or --bin <path> through a link'}.`
				);
			}
			if (VERSIONED_SEGMENT.test(value)) {
				warnings.push(`the path of ${what} (${value}) holds a version number: it moves at the next upgrade and the signed alias goes stale on every machine. Prefer a stable link (--node / --bin).`);
			}
		}
		if (!input.exists(input.binPath)) {
			problems.push(
				`${binPath} does not exist: this flow is not the global install (a source checkout or a moved install). Fix: run the globally installed flow (npm install -g @wadeck-app/flow-cli), or name the bin with --bin <path>.`
			);
		}
		if (text.length > ALIAS_MAX) {
			problems.push(`the alias text is ${String(text.length)} characters, over the ${String(ALIAS_MAX)} machine accepts. Fix: use shorter paths.`);
		}
		return { text, nodePath, binPath, problems, warnings };
	}

	/** `signed` = the alias text signed on this machine: a difference means the install moved and the alias must be signed again. */
	static check(input: AliasInput & { signed?: string }): AliasCheck {
		const alias = DistributeAlias.describe(input);
		const problems = [...alias.problems];
		let signedMatches: boolean | undefined;
		if (input.signed !== undefined) {
			const signed = toForward(input.signed.trim());
			signedMatches = signed === alias.text;
			if (!signedMatches) {
				problems.push(
					`the signed alias (${signed}) is not the text of this install (${alias.text}). Fix: sign the new text ("machine admin alias ... ${ALIAS_NAME}", see docs/flow-distribute.md); nothing rewrites it for you.`
				);
			}
		}
		return { alias, ...(signedMatches === undefined ? {} : { signedMatches }), problems };
	}
}

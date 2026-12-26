import { ALIAS_NAME, DistributeCommands, REGISTER_STDIN_MAX } from './DistributeCommands.js';

/** An entry of the `machine batch-allow` manifest v1 (strict: no key besides these). */
export interface AllowEntry {
	/** Display only, `[a-z0-9-]{1,40}`. */
	id: string;
	text: string;
	/** Display only, printable ASCII, 1 to 200 characters. */
	why: string;
	stdin?: { format: 'json'; chars: ['utf8-text']; max: string };
}

export interface AllowManifest {
	v: 1;
	name: string;
	entries: AllowEntry[];
}

/**
 * The allow entries of the plugin, one typed template per operation (CMD-1), the same for every proposer. It grants nothing: the admin
 * signs the entries it picks (`flow distribute allow-set | machine batch-allow <peer> --manifest -`). A new schema or operation is a new entry.
 */
export class DistributeAllowSet {
	static manifest(): AllowManifest {
		return {
			v: 1,
			name: `${ALIAS_NAME} distribute`,
			entries: [
				{
					id: 'flow-worker-register',
					text: DistributeCommands.registerTemplate(),
					why: 'flow: register the flows of a worker machine in the worker directory of every machine (JSON on stdin)',
					stdin: { format: 'json', chars: ['utf8-text'], max: REGISTER_STDIN_MAX },
				},
				{
					id: 'flow-worker-unregister',
					text: DistributeCommands.unregisterTemplate(),
					why: 'flow: remove a worker machine from the worker directory of every machine',
				},
			],
		};
	}
}

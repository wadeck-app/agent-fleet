/**
 * `flow distribute apply ...` and `flow worker apply ...` are run by `machine distribute` for every entry of the replicated log, under a
 * timeout. They must do nothing but write the state: no update notice (it would consume the user's notice into the log) and no background
 * updater spawn (docs/flow-distribute.md).
 */
export class ReplicatedApplierInvocation {
	/** @param args process arguments after the script name. */
	static matches(args: readonly string[]): boolean {
		const [group, action] = args;
		return (group === 'distribute' || group === 'worker') && action === 'apply';
	}
}

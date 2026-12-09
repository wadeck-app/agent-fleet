/**
 * @fork
 * @upstream none
 * @lacks the padded small muted message of an empty list card; Notice is a tinted box and Text is an inline span
 * @considered Notice, Text, Card
 */

/** The message shown when the list has no row. */
export function RunListEmpty({ children }: { children: string }) {
	return <p className="px-3 py-2 text-sm text-muted">{children}</p>;
}

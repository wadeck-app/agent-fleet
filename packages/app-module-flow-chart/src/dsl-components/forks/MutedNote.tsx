/**
 * @fork
 * @upstream MutedNote
 * @lacks a block paragraph of small italic muted text; Text is an inline span with no italic option
 * @considered Text, Notice, Markdown
 */
export function MutedNote({ children }: { children: string }) {
	return <p className="text-xs italic text-muted">{children}</p>;
}

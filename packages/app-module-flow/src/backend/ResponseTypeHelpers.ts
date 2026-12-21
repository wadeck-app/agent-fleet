/** A DataTable row prop takes `Record<string, unknown>[]`: an interface has no index signature, the mapped copy of it has. */
export type Row<T> = { [K in keyof T]: T[K] };

/** What an async function resolves to. */
export type Awaitable<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;

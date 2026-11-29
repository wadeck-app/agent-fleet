export interface DefaultSbxPathOptions {
	env?: NodeJS.ProcessEnv;
	platform?: NodeJS.Platform;
	fileExists?: (candidate: string) => boolean;
}
export function defaultSbxPath(options?: DefaultSbxPathOptions): string | undefined;
export function requireDefaultSbxPath(options?: DefaultSbxPathOptions): string;

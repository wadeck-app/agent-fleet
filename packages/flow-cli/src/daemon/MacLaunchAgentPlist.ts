export interface LaunchAgentPlistInput {
	label: string;
	/** `ProgramArguments`: the executable then its arguments. */
	programArguments: string[];
	workingDirectory: string;
	environment: Record<string, string>;
	standardOutPath: string;
	standardErrorPath: string;
}

function escapeXml(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function unescapeXml(value: string): string {
	return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** The XDG_CONFIG_HOME written in a plist of `buildLaunchAgentPlist`, or undefined when it has none (default config folder). */
export function readLaunchAgentConfigHome(plist: string): string | undefined {
	const value = /<key>XDG_CONFIG_HOME<\/key>\s*<string>([^<]*)<\/string>/.exec(plist)?.[1];
	return value === undefined ? undefined : unescapeXml(value);
}

/** The launchd property list of a user agent that starts at load and is restarted after ANY exit. Deterministic: same input, same bytes. */
export function buildLaunchAgentPlist(input: LaunchAgentPlistInput): string {
	const environment = Object.entries(input.environment)
		.map(([key, value]) => `\t\t<key>${escapeXml(key)}</key>\n\t\t<string>${escapeXml(value)}</string>`)
		.join('\n');
	const programArguments = input.programArguments.map(argument => `\t\t<string>${escapeXml(argument)}</string>`).join('\n');
	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
		'<plist version="1.0">',
		'<dict>',
		'\t<key>Label</key>',
		`\t<string>${escapeXml(input.label)}</string>`,
		'\t<key>ProgramArguments</key>',
		'\t<array>',
		programArguments,
		'\t</array>',
		'\t<key>WorkingDirectory</key>',
		`\t<string>${escapeXml(input.workingDirectory)}</string>`,
		'\t<key>EnvironmentVariables</key>',
		'\t<dict>',
		environment,
		'\t</dict>',
		'\t<key>RunAtLoad</key>',
		'\t<true/>',
		'\t<key>KeepAlive</key>',
		'\t<true/>',
		'\t<key>StandardOutPath</key>',
		`\t<string>${escapeXml(input.standardOutPath)}</string>`,
		'\t<key>StandardErrorPath</key>',
		`\t<string>${escapeXml(input.standardErrorPath)}</string>`,
		'</dict>',
		'</plist>',
		'',
	].join('\n');
}

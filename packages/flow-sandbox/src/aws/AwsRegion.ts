import { SandboxError } from '../common/SandboxError';

/** An AWS region such as us-east-1 (one digit: us-east-1, eu-central-2, ap-southeast-4, us-gov-west-1). plugin/plugin.config.js keeps a copy that a test holds equal. */
export const AWS_REGION_PATTERN = /^[a-z]{2}(-[a-z]+)+-\d$/;

/** Returns the region when it has the form of an AWS region (for example `us-east-1`), otherwise throws. */
export function requireAwsRegion(region: string): string {
	if (!AWS_REGION_PATTERN.test(region)) {
		throw new SandboxError(
			'invalid-argument',
			`AWS region "${region}" is not valid (expected for example "us-east-1"); it is part of the host names that get opened.`
		);
	}
	return region;
}

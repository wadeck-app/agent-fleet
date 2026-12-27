# aws

AWS-specific pieces: profile aliases, the generated AWS config file, region validation, credential export through the AWS CLI, and the Bedrock settings of the Codex model.

- `AwsCliStub.ts`: The TEST-ONLY replacement of the AWS CLI: when FLOW_SANDBOX_AWS_STUB names a script, it is run with node (the command runner uses no shell, so a script cannot be started directly) in place of `aws`.
- `AwsConfigFile.ts`: The AWS config file of the VM (`AWS_CONFIG_FILE` points to it): one profile per alias whose credentials come from `credential_process`, the script that asks the host endpoint.
- `AwsCredentialExporter.ts`: Resolves short-lived credentials with `aws configure export-credentials --profile P --format process`.
- `AwsRegion.ts`: An AWS region such as us-east-1 (one digit: us-east-1, eu-central-2, ap-southeast-4, us-gov-west-1).
- `CodexBedrockSettings.ts`: The `-c` settings that make `codex exec` use Bedrock with the credential_process profile of the VM (validated with codex-cli 0.149.1, see the research findings).
- `ProfileAlias.ts`: Aliases travel in a URL query and in the AWS config of the VM: letters, digits, "_" and "-".
- `ProfileAliases.ts`: The `alias=host profile` entries of a source, and which alias each model tool uses.

import { MockSbxHarness } from '../testing/sbx-support/MockSbxHarness';
import { describeSandboxRuntimeContract } from '../testing/sbx-support/SandboxRuntimeContract';

describeSandboxRuntimeContract('SbxCliRuntime over the sbx mock', () => {
	const harness = new MockSbxHarness();
	return { runtime: harness.runtime(), dispose: () => harness.dispose() };
});

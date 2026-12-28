// Jest's own packages, taken from the Jest that runs the project, never from testoise.
// The process that loads our environment and runtime has jest-runner loaded, so that is where the search starts.
import { createRequire } from "node:module";

const TESTED = /^30\.5\./;

const runner = Object.keys(require.cache).find((path) =>
	/[\\/]jest-runner[\\/]build[\\/]/.test(path),
);
if (!runner) {
	throw new Error("testoise: this has to be loaded by Jest.");
}

const fromRunner = createRequire(runner);
const fromNodeEnvironment = createRequire(
	fromRunner.resolve("jest-environment-node"),
);

const { version } = fromRunner("jest-runtime/package.json");
// Our loader builds on Jest's inner parts, which change between versions. The page does not.
export const tested = TESTED.test(version);
if (!tested && (process.env.JEST_WORKER_ID ?? "1") === "1") {
	process.stderr.write(
		`testoise: not tested with Jest ${version}, so packages load the normal way, which is slower.\n`,
	);
}

export const BaseRuntime = fromRunner("jest-runtime").default;
export const jestRuntime =
	fromRunner.cache[fromRunner.resolve("jest-runtime")]!;
export const { LegacyFakeTimers, ModernFakeTimers } =
	fromNodeEnvironment("@jest/fake-timers");
export const { ModuleMocker } = fromNodeEnvironment("jest-mock");
export const { installCommonGlobals } = fromNodeEnvironment("jest-util");

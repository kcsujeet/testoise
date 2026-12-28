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
export const { LegacyFakeTimers, ModernFakeTimers } =
	fromNodeEnvironment("@jest/fake-timers");
export const { ModuleMocker } = fromNodeEnvironment("jest-mock");
export const { installCommonGlobals } = fromNodeEnvironment("jest-util");

const { addHook } = createRequire(fromRunner.resolve("@jest/transform"))(
	"pirates",
);
/** Runs `load`, with the project's own files translated as Jest does for an environment. */
export const translated = <T>(config: any, load: () => T): T => {
	const rules = config.transform.map(([pattern, file, options]: any) => ({
			pattern: new RegExp(pattern),
			file,
			options,
		})),
		skip = config.transformIgnorePatterns.map((p: string) => new RegExp(p)),
		made = new Map<string, any>();
	let busy = false; // what a transformer loads itself is left alone
	const undo = addHook(
		(code: string, file: string) => {
			const rule = rules.find((r: any) => r.pattern.test(file));
			busy = true;
			try {
				if (!made.has(rule.file)) {
					const its = require(rule.file),
						t = its.default ?? its;
					made.set(rule.file, t.createTransformer?.(rule.options) ?? t);
				}
				const t = made.get(rule.file);
				if (!t.process) return code; // it only works asynchronously
				const out = t.process(code, file, {
					cacheFS: new Map(),
					config,
					configString: JSON.stringify(config),
					coverageProvider: "babel",
					instrument: false,
					supportsDynamicImport: false,
					supportsExportNamespaceFrom: false,
					supportsStaticESM: false,
					supportsTopLevelAwait: false,
					transformerConfig: rule.options ?? {},
				});
				return out.code ?? code;
			} finally {
				busy = false;
			}
		},
		{
			exts: config.moduleFileExtensions
				.filter((e: string) => e !== "mjs")
				.map((e: string) => `.${e}`),
			ignoreNodeModules: false,
			matcher: (file: string) =>
				!busy &&
				!skip.some((p: RegExp) => p.test(file)) &&
				rules.some((r: any) => r.pattern.test(file)),
		},
	);
	try {
		return load();
	} finally {
		undo();
	}
};

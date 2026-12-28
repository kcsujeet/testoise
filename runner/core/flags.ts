// The command line, read as Jest reads it. Nothing is passed over: a flag that is not honoured here hands the whole run to the project's Jest.
export type Jest = {
	config?: string;
	testNamePattern?: string;
	updateSnapshot?: boolean;
	ci?: boolean;
	bail?: number | boolean;
	shard?: string;
	maxWorkers?: string;
	runInBand?: boolean;
	json?: boolean;
	outputFile?: string;
	listTests?: boolean;
	findRelatedTests?: boolean;
	onlyChanged?: boolean;
	changedSince?: string;
	passWithNoTests?: boolean;
	silent?: boolean;
	verbose?: boolean;
	runTestsByPath?: boolean;
	testPathPatterns?: string[];
	testTimeout?: number;
	colors?: boolean;
	noStackTrace?: boolean;
	expand?: boolean;
	reporters?: string[];
	clearCache?: boolean;
	useStderr?: boolean;
};
const SHORT: Record<string, string> = {
	c: "config",
	t: "testNamePattern",
	u: "updateSnapshot",
	b: "bail",
	w: "maxWorkers",
	i: "runInBand",
	o: "onlyChanged",
	e: "expand",
};
const BOOL = [
	"updateSnapshot",
	"ci",
	"runInBand",
	"json",
	"listTests",
	"findRelatedTests",
	"onlyChanged",
	"passWithNoTests",
	"silent",
	"verbose",
	"runTestsByPath",
	"colors",
	"noStackTrace",
	"expand",
	"clearCache",
	"useStderr",
];
const VALUE = [
	"config",
	"testNamePattern",
	"shard",
	"maxWorkers",
	"outputFile",
	"changedSince",
	"testTimeout",
	"testPathPattern",
	"testPathPatterns",
	"reporters",
];
// Fine either way, or only as "off": nothing here depends on them.
const EITHER = ["watchman", "forceExit", "cache"],
	OFF = [
		"watch",
		"watchAll",
		"coverage",
		"detectOpenHandles",
		"collectCoverage",
		"logHeapUsage",
		"notify",
	];

export const jestFlags = (argv: string[]) => {
	const jest: Jest = {},
		paths: string[] = [],
		refused: string[] = [];
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i]!;
		if (a[0] !== "-" || a === "-") {
			paths.push(a);
			continue;
		}
		// (`-tfoo=bar` is -t with "foo=bar", as Jest reads it.)
		const eq = a[1] !== "-" && a[2] !== "=" ? -1 : a.indexOf("="),
			head = eq < 0 ? a : a.slice(0, eq);
		let name = head.startsWith("--")
				? head.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())
				: (SHORT[head[1]!] ?? head),
			value: string | undefined = eq < 0 ? undefined : a.slice(eq + 1),
			on = true;
		if (!head.startsWith("--") && head.length > 2) {
			name = SHORT[head[1]!] ?? head;
			value = a.slice(2);
		} // -w4, -tname
		if (/^no[A-Z]/.test(name) && name !== "noStackTrace") {
			name = name[2]!.toLowerCase() + name.slice(3);
			on = false;
		}
		if (value === "false") on = false;
		const next = () => value ?? argv[++i];
		if (name === "color") name = "colors";
		if (name === "bail")
			jest.bail =
				value === undefined
					? /^\d+$/.test(argv[i + 1] ?? "")
						? +argv[++i]!
						: on
					: value === "false"
						? false
						: +value || true;
		else if (
			name === "testPathPattern" ||
			name === "testPathPatterns" ||
			name === "reporters"
		) {
			// (Arrays to Jest: every word up to the next flag is one more.)
			const list = (jest[
				name === "reporters" ? "reporters" : "testPathPatterns"
			] ??= []);
			list.push(next()!);
			while (argv[i + 1] !== undefined && argv[i + 1]![0] !== "-")
				list.push(argv[++i]!);
		} else if (BOOL.includes(name)) (jest as any)[name] = on;
		else if (name === "testTimeout") jest.testTimeout = +next()!;
		else if (VALUE.includes(name)) (jest as any)[name] = next();
		else if (EITHER.includes(name)) {
			if (name === "cache" && !on) refused.push(a);
		} else if (OFF.includes(name) && !on) continue;
		else refused.push(head);
	}
	return { jest, paths, refused };
};

export const isCI = (env: NodeJS.ProcessEnv) =>
	env.CI !== "false" &&
	!!(env.CI || env.CONTINUOUS_INTEGRATION || env.BUILD_NUMBER || env.RUN_ID);

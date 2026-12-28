// What the project's Jest settings are made from: the files and folders they read and the variables they ask for while they are loaded, and what
// is written in them. A change in one of those makes the program anew. node trace.cjs <config>: one line of JSON.
const fs = require("node:fs"),
	path = require("node:path"),
	{ createRequire, syncBuiltinESMExports } = require("node:module");
const config = path.resolve(process.argv[2]),
	files = new Set(),
	dirs = new Set(),
	env = new Set(),
	root = process.cwd();
const own = (p) =>
	typeof p === "string" &&
	!p.includes("/node_modules") &&
	!p.includes("/.git/");
const near = (p) => {
	const a = path.resolve(p);
	return (a.startsWith(root + "/") ||
		a.startsWith(path.dirname(config) + "/")) &&
		own(a)
		? a
		: "";
};
const q = createRequire(config),
	jest = createRequire(q.resolve("jest")),
	cli = createRequire(jest.resolve("jest-cli")),
	core = createRequire(cli.resolve("@jest/core"));
const { readInitialOptions, readConfig } = core("jest-config");
const watch = (o, names, set) => {
	for (const n of names) {
		const f = o[n];
		if (typeof f !== "function") continue;
		o[n] = function (p, ...rest) {
			const a =
				typeof p === "string" || p instanceof URL
					? near(p instanceof URL ? p.pathname : p)
					: "";
			if (a) set.add(a);
			return f.call(this, p, ...rest);
		};
		Object.assign(o[n], f);
	}
};
watch(
	fs,
	["readFileSync", "readFile", "existsSync", "statSync", "lstatSync"],
	files,
);
watch(fs, ["readdirSync", "readdir", "opendirSync", "globSync"], dirs);
watch(fs.promises, ["readFile", "stat"], files);
watch(fs.promises, ["readdir"], dirs);
syncBuiltinESMExports();
const real = process.env;
// Only what the project's own code asks for: the tools under it ask for much that says nothing about the settings.
const asked = (k) => {
	if (typeof k !== "string") return;
	const at = new Error().stack.split("\n")[3] ?? "";
	if ((at.includes(root) && own(at)) || at.includes(path.dirname(config)))
		env.add(k);
};
process.env = new Proxy(real, {
	get: (t, k) => (asked(k), t[k]),
	has: (t, k) => (asked(k), k in t),
	getOwnPropertyDescriptor: (t, k) => (
		asked(k), Reflect.getOwnPropertyDescriptor(t, k)
	),
});
const before = { ...real };
(async () => {
	const { config: written } = await readInitialOptions(config);
	// The settings as Jest makes them, to tell later what another value of a variable changes (refresh.ts). The variables that loading them sets count too.
	let normal = null;
	try {
		const { globalConfig: g, projectConfig } = await readConfig(
			{ _: [], $0: "" },
			config,
		);
		normal = JSON.parse(
			JSON.stringify({
				project: projectConfig,
				global: {
					testTimeout: g.testTimeout,
					maxConcurrency: g.maxConcurrency,
					expand: g.expand,
					globalSetup: g.globalSetup,
					globalTeardown: g.globalTeardown,
				},
			}),
		);
	} catch {}
	const writes = Object.keys({ ...before, ...real })
		.filter((k) => before[k] !== real[k])
		.sort()
		.map((k) => [
			k,
			require("node:crypto")
				.createHash("sha1")
				.update(String(real[k]))
				.digest("hex"),
		]);
	process.stdout.write(
		"\n" +
			JSON.stringify({
				written,
				normal,
				writes,
				files: [...files],
				dirs: [...dirs],
				env: [...env],
			}),
	);
	process.exit(0);
})().catch((e) => {
	process.stderr.write(String(e.stack));
	process.exit(1);
});

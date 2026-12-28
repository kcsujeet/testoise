// Runs before each test file: a clean page, and the project's own files loaded again. Installed packages stay loaded.
import fs from "node:fs";
import Module from "node:module";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, chai, expect, vi } from "vitest";
import { giving, type Holds } from "./given.js";

const g = globalThis as any;
const HOOKS = ["beforeAll", "beforeEach", "afterEach", "afterAll"];
type Kept = {
	env: NodeJS.ProcessEnv;
	hooks: Map<string, { name: string; args: any[]; again: boolean }>;
	// As they were when the last file's tests began.
	globals?: Set<PropertyKey>;
	loaded?: number;
	// Names that a file of the project's puts on the page, and that file.
	named: Map<string, string>;
	packages: Map<object, Map<PropertyKey, PropertyDescriptor>>;
	// Takes back what the last file gave to `expect`.
	undo: (() => void)[];
	// Which giving each of its names holds now.
	holds: Holds;
	// The last file's share of it, set aside as it ended.
	due: (() => void)[];
	argv: string[];
	listeners: Map<string | symbol, unknown[]>;
	// The page's clock object: Vitest reads `performance` off the worker's globals between files.
	performance: PropertyDescriptor;
};
const shared = process as any;
const kept: Kept = (shared[Symbol.for("testoise.kept")] ??= {
	env: { ...process.env },
	hooks: new Map(),
	packages: new Map(),
	undo: [],
	holds: new WeakMap(),
	due: [],
	named: new Map(),
	argv: [...process.argv],
	listeners: new Map(),
	performance: Object.getOwnPropertyDescriptor(g, "performance")!,
});
// A test may define over it (`Object.defineProperty(window, "performance", …)`). It is put back as the file ends.
const putBackClock = () =>
	Reflect.defineProperty(g, "performance", kept.performance);
const packages = (): string[] => shared[Symbol.for("testoise.loaded")] ?? [];
const loaded = () => packages().length;
const loadedBefore = loaded();

// A runner that made one program of all files can say which of them a line was in.
const named = (line: string) => {
	const at = g.__where && /\(?([^\s(]+):(\d+):\d+\)?$/.exec(line);
	return at ? `${g.__where(at[1], +at[2]!) ?? ""} ${line}` : line;
};
// The installed package a call came from, if it came from one.
// Our own built files, wherever the folder is and whatever it is called (a linked checkout need not be "testoise").
const DIST = fileURLToPath(import.meta.url).replace(
	/vitest[\\/]start\.js$/,
	"",
);
const ours = (line: string) =>
	line.includes(DIST) || /\/dom\/page\.js/.test(line);
const caller = (error: Error, over: (line: string) => boolean = ours) => {
	const line = error.stack
		?.split("\n")
		.slice(1)
		.map(named)
		.find((l) => !over(l));
	return line &&
		/node_modules/.test(line) &&
		!/node_modules\/(vitest|@vitest)\//.test(line)
		? line.trim()
		: undefined;
};

const properties = (o: object) =>
	new Map(
		Reflect.ownKeys(o).map((k) => [k, Object.getOwnPropertyDescriptor(o, k)!]),
	);
// What each installed package exports, so that a test's own changes to it can be taken back.
const note = (path: string, m: any) => {
	const e = m?.exports;
	if (
		m?.loaded &&
		/node_modules/.test(path) &&
		e &&
		(typeof e === "object" || typeof e === "function")
	)
		kept.packages.set(e, properties(e));
};
const node = Module as any;
const notePackages = () => {
	for (const path in node._cache) note(path, node._cache[path]);
};
// One that a test loads is noted as it comes in.
if (g.__shared && !shared[Symbol.for("testoise.noting")]) {
	shared[Symbol.for("testoise.noting")] = true;
	const load = node.prototype.load;
	node.prototype.load = function (this: any, path: string) {
		load.call(this, path);
		note(path, this);
	};
}
const putBack = (o: any, was: Map<PropertyKey, PropertyDescriptor>) => {
	for (const k of Reflect.ownKeys(o))
		if (!was.has(k)) Reflect.deleteProperty(o, k);
	for (const [k, d] of was) {
		const now = Object.getOwnPropertyDescriptor(o, k);
		if (!now || now.value !== d.value || now.get !== d.get || now.set !== d.set)
			Reflect.defineProperty(o, k, d);
	}
};

const give = giving(kept.holds, kept.undo);

// What a file gives to `expect` goes with the file. What an installed package gives it as it loads stays: that happens once.
const its = expect as any,
	gifts: Record<string, (gift: any) => any> = {
		extend(matchers) {
			for (const o of [
				its,
				its.not,
				chai.Assertion.prototype,
				g[Symbol.for("$$jest-matchers-object")].matchers,
				g[Symbol.for("asymmetric-matchers-object")],
			])
				give(o, Object.keys(matchers));
			return matchers;
		},
		addEqualityTesters(testers) {
			const all = g[Symbol.for("$$jest-matchers-object")].customEqualityTesters;
			kept.undo.push(() => {
				for (const t of testers) all.splice(all.indexOf(t), 1);
			});
			return testers;
		},
		// Vitest can't take one back: it is switched off.
		addSnapshotSerializer(serializer) {
			let on = true;
			kept.undo.push(() => {
				on = false;
			});
			return Object.create(serializer, {
				test: { value: (v: unknown) => on && serializer.test(v) },
			});
		},
		setState(state) {
			const all = its.getState();
			give(
				all,
				Object.keys(state).filter(
					(k) => !(k in all) || kept.holds.get(all)?.has(k),
				),
			);
			return state;
		},
	};
const RUNNER = (line: string) =>
	ours(line) || /node_modules\/(vitest|@vitest|chai)\//.test(line);
const watchExpect = () => {
	for (const [name, own] of Object.entries(gifts)) {
		const give = its[name];
		if (!give || Object.hasOwn(give, "undoes")) continue;
		its[name] = Object.assign(
			(gift: any) =>
				give.call(its, caller(new Error(), RUNNER) ? gift : own(gift)),
			{ undoes: true },
		);
	}
};

const cleanUp = async () => {
	// Only what was set aside as the last file ended: setup files run side by side, so this file's own may already have given.
	for (const undo of kept.due.splice(0).reverse()) undo();
	vi.useRealTimers();
	await g.__drain?.();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	putBackEnv();
	process.argv.splice(0, Infinity, ...kept.argv);
	// Names the last file's tests put on the page. If a package was first loaded in there, they may be its own, so they stay.
	if (kept.globals && kept.loaded === loaded())
		for (const k of Reflect.ownKeys(g))
			if (!kept.globals.has(k)) Reflect.deleteProperty(g, k);
	for (const [o, was] of kept.packages) putBack(o, was);
	kept.packages.clear();
	g.__fresh();
	g.__open(g.__asked);
	vi.resetModules();
	for (const again of shared[Symbol.for("testoise.restart")] ?? []) again();
};
// Does the code in this file give the page something by this name?
const texts = new Map<string, string>();
const puts = (file: string, name: string) => {
	if (!texts.has(file))
		try {
			texts.set(file, fs.readFileSync(file, "utf8"));
		} catch {
			texts.set(file, "");
		}
	const t = texts.get(file)!;
	if (!t.includes(name)) return false;
	const n = name.replace(/\$/g, "\\$");
	return (
		new RegExp(
			`(?<![\\w$]|\\b(?:const|let|var)\\s+)${n}["'\\]]*\\s*=(?![=>])`,
		).test(t) || new RegExp(`defineProperty\\([^;]*?["']${n}["']`).test(t)
	);
};
// Of names that are new on the page, those only the project's own code puts there: they go with the file. One that a package
// gives as it loads stays, also if the project sets it too: the package loads only once and so could not put it back.
const project = (names: string[]) => {
	const files = new Set<string>();
	for (const m of g.__vitest_worker__?.evaluatedModules?.idToModuleMap?.values() ??
		[])
		if (m.file && !/node_modules/.test(m.file) && !ours(m.file))
			files.add(m.file);
	const just = packages()
		.slice(loadedBefore)
		.filter((url) => url.startsWith("file:"))
		.map((url) => fileURLToPath(url));
	return names.filter((name) => {
		const last = kept.named.get(name);
		const file =
			last && files.has(last) ? last : [...files].find((f) => puts(f, name));
		if (!file || just.some((f) => puts(f, name))) return false;
		kept.named.set(name, file);
		return true;
	});
};
const atStart = new Set(Object.getOwnPropertyNames(g));
const listeners = () =>
	new Map(
		process
			.eventNames()
			.map((name) => [name, process.rawListeners(name as string)]),
	);
const putBackEnv = () => {
	for (const k in process.env) if (!(k in kept.env)) delete process.env[k];
	Object.assign(process.env, kept.env);
};

g.__startClock?.();
if (g.__shared) {
	g.__keeps = caller;
	// A runner that copies this process for each file may clean up once, before the copies, rather than in each.
	g.__prepare = async () => {
		await cleanUp();
		g.__clean = true;
	};
	if (g.__clean) g.__clean = false;
	else await cleanUp();
	watchExpect();
	const REAL = Symbol.for("testoise.real");
	for (const name of HOOKS) if (g[name]?.[REAL]) g[name] = g[name][REAL];
	// A package may add its own hooks when it loads (Testing Library's clean-up). It loads once, so they are added again here.
	for (const h of kept.hooks.values()) if (h.again) g[h.name]?.(...h.args);
	// What follows is noted for a later file in this memory: there is none where it is thrown away after one.
	if (!g.__once) {
		for (const name of HOOKS) {
			const hook = g[name];
			if (typeof hook !== "function") continue;
			g[name] = Object.assign(
				(...args: any[]) => {
					const from = caller(new Error());
					// Seen before and here again: this package does load for each file, and needs no help.
					if (from)
						kept.hooks.set(name + from, {
							name,
							args,
							again: !kept.hooks.has(name + from),
						});
					return hook(...args);
				},
				{ [REAL]: hook },
			);
		}
		beforeAll(() => {
			kept.globals = new Set(Reflect.ownKeys(g));
			kept.loaded = loaded();
			kept.listeners = listeners();
			notePackages();
		});
	}
	afterAll(() => {
		putBackClock();
		// (nor can anything see the rest of this)
		if (g.__once) return;
		kept.due.push(...kept.undo.splice(0));
		g.__freshLanguage();
		// Now, not as the next file starts: its setup files run side by side with this one, and may have put theirs there already.
		const names = Object.getOwnPropertyNames(g).filter((k) => !atStart.has(k));
		if (names.length)
			for (const k of project(names)) Reflect.deleteProperty(g, k);
		if (kept.loaded !== loaded()) return;
		for (const [name, now] of listeners())
			for (const f of now)
				if (!kept.listeners.get(name)?.includes(f))
					process.off(name as string, f as () => void);
	});
}
beforeEach(() => {
	g.__testStart?.();
});

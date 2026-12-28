// mock.module: each module some file mocks is reached through a wrapper whose exports are variables; a mock assigns them.
type Entry = { real: any; now: any; names: string[]; set: (m: any) => void }; // `now`: what the module's variables hold
const known = new Map<string, Entry>(),
	wanted = new Map<string, any>();
export const mockable = (
	path: string,
	real: any,
	names: string[],
	set: (m: any) => void,
) => {
	const e = {
		real: { ...real },
		now: { ...real, ...wanted.get(path) },
		names,
		set,
	};
	known.set(path, e);
	if (wanted.has(path)) set(e.now);
};
// Sets some of a module's exports. A module that passes one on (`export * from`) has a variable of its own with the same
// value, which in a bundle does not follow by itself: it is found by that value and set too.
const change = (e: Entry, some: any) => {
	const before = e.now;
	e.set((e.now = { ...before, ...some }));
	for (const name of Object.keys(some)) {
		const old = before[name];
		if (
			old === some[name] ||
			(typeof old !== "function" && (typeof old !== "object" || !old))
		)
			continue;
		for (const other of known.values()) {
			const passed = other.names.filter((n) => other.now[n] === old);
			if (passed.length)
				change(other, Object.fromEntries(passed.map((n) => [n, some[name]])));
		}
	}
};
const jestOf = (): any => import.meta.require(["bun", "test"].join(":")).jest;
const auto = (v: any, jest: any): any =>
	typeof v === "function"
		? jest.fn()
		: Array.isArray(v)
			? []
			: v && typeof v === "object"
				? Object.fromEntries(
						Object.entries(v).map(([k, x]) => [k, auto(x, jest)]),
					)
				: v;
(globalThis as any).__testoiseMock = (
	path: string,
	load: () => Promise<any>,
	factory?: (importOriginal: () => Promise<any>) => any,
) => {
	const put = (m: any) => {
		const shaped =
			typeof m === "function" ||
			(m && typeof m === "object" && !("default" in m) && !m.__esModule)
				? Object.assign({ default: m }, m)
				: m;
		wanted.set(path, shaped);
		const e = known.get(path);
		// (As `bun test`: what the factory does not name stays as it was.)
		if (e) change(e, shaped);
	};
	const real = async () => {
		if (!known.has(path)) await load();
		return { ...(known.get(path)?.real ?? (await load())) };
	};
	if (!factory)
		return real().then((r) =>
			put(
				Object.fromEntries(
					Object.entries(r).map(([n, v]) => [n, auto(v, jestOf())]),
				),
			),
		);
	// (Vitest's factory may ask for the real module and may be a promise.)
	const m = factory(real);
	return m && typeof m.then === "function" ? m.then(put) : put(m);
};
(globalThis as any).__testoiseActual = (m: any) => ({ ...m });
// The namespace of a bundled module can't be spied on so that its users see it: the spy sits on a plain object, and what
// that object holds is handed to the module's variables. Restoring puts the module's own function back.
const live = new Map<object, () => void>();
(globalThis as any).__testoiseSpy = (path: string, name: string) => {
	const e = known.get(path)!,
		holder: any = { [name]: e.now[name] };
	// (From what the module holds now: a second spy on it leaves the first in place.)
	const spy = import.meta
			.require(["bun", "test"].join(":"))
			.spyOn(holder, name),
		put = () => change(e, { [name]: holder[name] });
	put();
	const restore = spy.mockRestore.bind(spy),
		back = () => {
			restore();
			put();
			live.delete(spy);
		};
	Object.defineProperty(spy, "mockRestore", {
		value: back,
		configurable: true,
		writable: true,
	});
	live.set(spy, back);
	return spy;
};
export const restoreSpies = () => {
	for (const back of [...live.values()]) back();
};

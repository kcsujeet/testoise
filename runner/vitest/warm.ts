// Which installed packages the model loads before it is copied: those that at least MIN test files use (none of the project's own files:
// preloading those too was no faster),
// minus everything some test mocks and whatever imports that, so that a mock still reaches all who use the module.
import { dirname, resolve } from "node:path";
export const warm = (p: any, min: number): string[] => {
	const entries = Object.entries<any>(p.fetched)
		.filter(([k]) => k.startsWith(p.side + "\0"))
		.map(([k, m]) => [k.slice(p.side.length + 1), m] as const);
	const byUrl = new Map(entries),
		deps = new Map<string, string[]>();
	for (const [url, m] of entries)
		deps.set(
			url,
			[...(m.code ?? "").matchAll(/__vite_ssr_import__\("([^"]+)"/g)].map(
				(x) => x[1]!,
			),
		);
	const bare = (f: string) => f.replace(/(\/index)?\.(m|c)?[jt]sx?$/, "");
	const mocked = new Set<string>();
	for (const [, m] of entries)
		for (const [, spec] of (m.code ?? "").matchAll(
			/vi\.(?:mock|doMock)\(\s*(?:import\()?["']([^"']+)["']/g,
		)) {
			const want = spec!.startsWith(".")
				? bare(resolve(dirname(m.file), spec!))
				: undefined;
			const named = Object.entries<any>(p.resolved)
				.filter(([k]) => k.endsWith("\0" + spec))
				.map(([, v]) => v?.id);
			for (const [url, o] of entries)
				if (
					(want && o.file && bare(o.file) === want) ||
					named.includes(o.id) ||
					url === "/@id/" + spec ||
					(o.file &&
						!want &&
						o.file.includes("/packages/") &&
						bare(o.file).endsWith(
							spec!
								.replace("@base-ui/", "/packages/")
								.replace(/\/packages\/(\w+)/, "/packages/$1/src"),
						))
				)
					mocked.add(url);
		}
	let grew = true;
	while (grew) {
		grew = false;
		for (const [url, d] of deps)
			if (!mocked.has(url) && d.some((x) => mocked.has(x))) {
				mocked.add(url);
				grew = true;
			}
	}
	const tests = new Set<string>(p.files),
		own = new Set<string>([...p.files, ...p.setup]),
		uses = new Map<string, number>();
	for (const [url, m] of entries) {
		if (!tests.has(m.file)) continue;
		const seen = new Set<string>(),
			go = (u: string) => {
				for (const d of deps.get(u) ?? [])
					if (!seen.has(d)) {
						seen.add(d);
						go(d);
					}
			};
		go(url);
		for (const u of seen) uses.set(u, (uses.get(u) ?? 0) + 1);
	}
	if (process.env.WARM_SHOW)
		console.log(
			"test files",
			tests.size,
			"modules shared",
			[...uses].filter(([, n]) => n >= min).length,
			"left out as mocked or importing a mocked one",
			[...uses].filter(([u, n]) => n >= min && mocked.has(u)).length,
		);
	const shared = [...uses]
		.filter(
			([u, n]) =>
				n >= min &&
				!mocked.has(u) &&
				byUrl.has(u) &&
				!own.has(byUrl.get(u)!.file) &&
				"externalize" in byUrl.get(u)!,
		)
		.sort((a, b) => b[1] - a[1])
		.map(([u]) => u);
	// What setup files import comes first, in their order: a package may only load after another a setup file imports
	// before it (a compiler before what was built to need one).
	const first = new Set<string>();
	for (const [url, m] of entries)
		if (p.setup.includes(m.file))
			for (const d of deps.get(url) ?? [])
				if (!mocked.has(d) && "externalize" in (byUrl.get(d) ?? {}))
					first.add(d);
	return [...first, ...shared.filter((u) => !first.has(u))];
};

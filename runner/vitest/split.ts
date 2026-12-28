// split.ts: takes the bodies of the bundle's CommonJS modules out of it. `bodies` register themselves in globalThis.__B.
export const split = (runtime: string, before: string) => {
	// A CommonJS module is closed: the only names of the bundle's top level it can see are those the bundler wrote into it (require_x,
	// init_x and exports_x for an ES module, its own __helpers). They do not change once set, so they are handed over by value.
	const top = new Set([
		"exports",
		"require",
		"module",
		"__filename",
		"__dirname",
	]);
	for (const m of `${before}\n${runtime}`.matchAll(
		/^(?:var|let|const|function\*?|class|async function\*?) +(?:\{([^}]*)\}|([\w$]+(?:(?: *, *)[\w$]+)*))/gm,
	))
		for (const n of (m[1] ?? m[2])!.split(",")) {
			const name = n.split(":").pop()!.split("=")[0]!.trim();
			if (/^(require_|init_|exports_|__)/.test(name)) top.add(name);
		}
	const bodies: { text: string; path?: string }[] = [],
		main: string[] = [];
	const start =
			/^var (require_[\w$]+) = __commonJS\(function(?: [\w$]+)?\(([\w$, ]*)\) \{$/gm,
		end = "\n});\n";
	let from = 0;
	for (let m; (m = start.exec(runtime)); ) {
		const open = m.index + m[0].length;
		// (the first such line that ends a body which parses: a string over several lines may hold the same)
		let close = runtime.indexOf(end, open - 1);
		for (
			let tries = 0;
			close >= 0 && tries < 20;
			tries++, close = runtime.indexOf(end, close + 1)
		)
			try {
				new Function(m[2]!, runtime.slice(open, close));
				break;
			} catch {}
		if (close < 0) break;
		const body = runtime.slice(open, close),
			name = m[1]!,
			used = new Set<string>();
		for (const w of body.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/g))
			if (top.has(w[0]) && !m[2]!.split(", ").includes(w[0])) used.add(w[0]);
		// (a name may only look declared: a line of a string over several lines)
		const given = [...used]
			.map((n) =>
				/^(require|exports|module)$/.test(n)
					? n
					: `typeof ${n} === 'undefined' ? void 0 : ${n}`,
			)
			.join(", ");
		const free = [...used].join(", "),
			above = runtime.lastIndexOf("\n// ", m.index);
		const path = /^\n\/\/ (\S+\.[cm]?[jt]sx?)\n/.exec(
			runtime.slice(above, m.index),
		)?.[1];
		bodies.push({
			path,
			text: `globalThis.__B.${name} = (${free}) => function(${m[2]}) {${body}\n};\n`,
		});
		main.push(
			runtime.slice(from, m.index),
			`var ${name} = __commonJS(function() { return globalThis.__B.${name}(${given}).apply(this, arguments) });`,
		);
		from = start.lastIndex = close + end.length - 1;
	}
	main.push(runtime.slice(from));
	return { main: main.join(""), bodies };
};

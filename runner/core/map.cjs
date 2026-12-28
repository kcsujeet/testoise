// Positions in the compiled program, back to the project's own files, as Jest would name them. Used only once something is to be shown.
// A frame names a program file (part3.cjs:28:13). The module there is the last `__d(` above the line; its text is what Jest translated, with a few
// words rewritten in place (lines never move). The engine's column is the one after the called name, V8's (which Jest's reports and its writer of
// inline snapshots expect) is where the name begins. The translator's source map does the rest.
const fs = require("node:fs"),
	path = require("node:path"),
	{ createHash } = require("node:crypto"),
	{ createRequire } = require("node:module");

// (A folder's name may have spaces: the path starts after `(` or `at `.)
const PROGRAM =
	/(?:(?:(?<=\(|at )[^()\n'"]*?|[^\s()'"]*)\/)?((?:quick\/)?(?:part\d+|patch|plain|full)\.cjs):(\d+):(\d+)/;
const OTHER =
	/^\s+at .*(\bnative\b|\(native(:\d+)*\)|node:|bun:|\/\$bunfs\/|\/(full|plain)\.cjs(\.node\.cjs)?:|\.\/(full|plain)\.cjs(\.node\.cjs)?:)/;

// `table`: where earlier runs found a place of the program to be. Then nothing has to be read or parsed to show it again, and `need` (the
// parser and the source map reader, taken when first asked for) is not touched.
module.exports = (dirs, need, table = {}) => {
	const parse = (...a) => need.babel.parse(...a);
	const cache = (make) => {
		const m = new Map();
		return (k, ...a) =>
			m.has(k) ? m.get(k) : (m.set(k, make(k, ...a)), m.get(k));
	};
	const text = cache((f) => {
		try {
			return fs.readFileSync(f, "utf8").split("\n");
		} catch {
			return [];
		}
	});
	const unescape = (s) =>
		s.replace(/\\u([0-9a-f]{4})/g, (_, h) =>
			String.fromCharCode(parseInt(h, 16)),
		);
	// Each module's translated code, by path: the program's (mods.json), and over it that of files edited since (new/mods.json). One line for
	// each module, a hundred megabytes of them for a big project, and a report wants a few: it is read a piece at a time to note where each
	// line lies, and then only the ones asked for.
	const rows = cache((dir) => {
		const at = new Map();
		for (const f of [dir + "/mods.json", dir + "/new/mods.json"]) {
			let fd;
			try {
				fd = fs.openSync(f);
			} catch {
				continue;
			}
			let buf = Buffer.alloc(1 << 20),
				have = 0,
				off = 0;
			const note = (a, b) => {
				if (off + a && buf[a] === 91 && buf[a + 1] === 34)
					at.set(
						JSON.parse(
							buf.toString("utf8", a + 1, buf.indexOf('",', a + 2) + 1),
						),
						[f, off + a, b - a],
					);
			};
			for (;;) {
				if (have === buf.length) buf = Buffer.concat([buf, Buffer.alloc(have)]);
				const n = fs.readSync(fd, buf, have, buf.length - have, off + have);
				if (!n) break;
				have += n;
				let a = 0;
				for (let b; (b = buf.indexOf(10, a)) >= 0 && b < have; a = b + 1)
					note(a, b);
				buf.copy(buf, 0, a, have);
				have -= a;
				off += a;
			}
			if (have) note(0, have);
			fs.closeSync(fd);
		}
		const line = (file) => {
			const [f, from, length] = at.get(file) ?? [];
			if (!f) return;
			const b = Buffer.alloc(length),
				fd = fs.openSync(f);
			fs.readSync(fd, b, 0, length, from);
			fs.closeSync(fd);
			return b.toString("utf8");
		};
		return { has: (file) => at.has(file), get: line };
	});
	const code = cache((key, dir, file) => {
		const l = rows(dir).get(file);
		return l ? JSON.parse(l)[1].code?.replace(/^#![^\n]*/, "") : undefined;
	});
	const map = cache((file, dir) => {
		try {
			return new need.trace.TraceMap(
				JSON.parse(
					fs.readFileSync(
						dir + "/maps/" + createHash("sha1").update(file).digest("hex"),
						"utf8",
					),
				),
			);
		} catch {
			return null;
		}
	});
	const tree = cache((file, src) => {
		try {
			const calls = [];
			const walk = (n) => {
				if (!n || typeof n.type !== "string") return;
				if (
					/^(CallExpression|NewExpression|OptionalCallExpression|MemberExpression|OptionalMemberExpression|AwaitExpression)$/.test(
						n.type,
					)
				)
					calls.push(n);
				for (const k in n) {
					const v = n[k];
					if (Array.isArray(v)) v.forEach(walk);
					else if (v && typeof v.type === "string" && k !== "loc") walk(v);
				}
			};
			walk(
				parse(src, {
					sourceType: "script",
					allowReturnOutsideFunction: true,
					errorRecovery: true,
				}).program,
			);
			return calls;
		} catch {
			return [];
		}
	});
	const starts_ = (() => {
		const of = new Map();
		return (src) => {
			if (!of.has(src)) {
				const a = [0];
				for (let i = src.indexOf("\n"); i >= 0; i = src.indexOf("\n", i + 1))
					a.push(i + 1);
				of.set(src, a);
			}
			return of.get(src);
		};
	})();

	// The engine's column in `from`, as a column in `to`: the same words, some rewritten.
	const align = (from, to, col) => {
		if (from === to) return col;
		let a = 0;
		while (a < from.length && a < to.length && from[a] === to[a]) a++;
		if (col <= a) return col;
		let b = 0;
		while (
			b < from.length - a &&
			b < to.length - a &&
			from[from.length - 1 - b] === to[to.length - 1 - b]
		)
			b++;
		if (col >= from.length - b) return col + to.length - from.length;
		const words = (s) =>
				[...s.matchAll(/[\w$]+|\S/g)].map((m) => [m[0], m.index]),
			x = words(from),
			y = words(to);
		if (x.length * y.length > 4e6) return Math.min(col, to.length);
		const t = Array.from(
			{ length: x.length + 1 },
			() => new Int32Array(y.length + 1),
		);
		for (let i = x.length; i--; )
			for (let j = y.length; j--; )
				t[i][j] =
					x[i][0] === y[j][0]
						? t[i + 1][j + 1] + 1
						: Math.max(t[i + 1][j], t[i][j + 1]);
		let best = 0;
		for (let i = 0, j = 0; i < x.length && j < y.length; )
			if (x[i][0] === y[j][0]) {
				if (x[i][1] <= col) best = y[j][1] + (col - x[i][1]);
				if (x[i][1] >= col) return y[j][1];
				i++;
				j++;
			} else if (t[i + 1][j] >= t[i][j + 1]) i++;
			else j++;
		return best;
	};
	// The offset the engine named, as the offset V8 would name. Compiled code names where the called name begins, as V8 does, but not the `new`
	// before it, and for a read of undefined the object's name where V8 names the property. Uncompiled, it names the place after the called name.
	const asV8 = (file, src, at) => {
		const nodes = tree(file, src);
		if (/[\w$]/.test(src[at] ?? "")) {
			const made = /\bnew\s+$/.exec(src.slice(Math.max(0, at - 16), at));
			if (made) return at - made[0].length;
			// `(0, _a.b)(…)`, an imported function as translators write it: V8 names the bracket of the arguments.
			for (const n of nodes)
				if (n.callee?.type === "SequenceExpression") {
					const last = n.callee.expressions.at(-1);
					if (last.property?.start === at)
						return src.indexOf("(", n.callee.end);
				}
			// Keys in brackets: the engine names the key; V8 names the bracket of a call's arguments, or of the read that failed on what the key gave.
			for (const n of nodes)
				if (n.callee?.computed && n.callee.property.start === at)
					return src.indexOf("(", n.callee.end);
			for (const n of nodes)
				if (n.computed && n.object?.computed && n.object.property.start === at)
					return src.indexOf("[", n.object.end);
			for (const n of nodes)
				if (
					n.type.endsWith("MemberExpression") &&
					!n.computed &&
					(n.object.type === "Identifier"
						? n.object.start === at
						: n.object.type.endsWith("MemberExpression") &&
							!n.object.computed &&
							n.object.property.start === at)
				)
					return n.property.start;
			return at;
		}
		let best;
		for (const n of nodes) {
			if (n.type.endsWith("MemberExpression")) {
				if (!n.computed && n.property.start === at + 1) return n.property.start;
				continue;
			}
			const c = n.callee;
			if (!c) continue;
			if (
				(c.end <= at && /^[\s)]*$/.test(src.slice(c.end, at))) ||
				(c.start <= at && at === c.end - 1 && src[at] === ")")
			) {
				const v =
					n.type === "NewExpression"
						? n.start
						: c.type.endsWith("MemberExpression") && !c.computed
							? c.property.start
							: c.type === "SequenceExpression"
								? src.indexOf("(", at)
								: c.start;
				if (!best || c.end >= best[0]) best = [c.end, v < 0 ? at : v];
			}
		}
		return best ? best[1] : at;
	};
	const source = (dir, file, line, column) => {
		const m = map(file, dir);
		if (!m) return { file, line, column };
		const o = need.trace.originalPositionFor(m, { line, column: column - 1 });
		return o.line == null
			? { file, line, column }
			: {
					file,
					line: o.line,
					column: o.column + 1,
					...(o.name ? { name: o.name } : {}),
				};
	};
	// A frame in a program file: the project's file, line and column, or null.
	// Where the modules of a program file begin, once: a stack that is shown a thousand times is looked up once.
	const modules = cache((f) =>
		text(f).flatMap((l, i) => {
			const m = l.includes("__d(") && /__d\((\d+), ("(?:[^"\\]|\\.)*")/.exec(l);
			return m ? [[i, m[2]]] : [];
		}),
	);
	const find = cache((key, dir, name, line, col, waits) => {
		const f = path.resolve(dir, name),
			lines = text(f),
			all = modules(f);
		let lo = 0,
			hi = all.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (all[mid][0] <= line - 1) lo = mid + 1;
			else hi = mid;
		}
		if (!lo) return null;
		const [i, quoted] = all[lo - 1];
		const file = JSON.parse(unescape(quoted)),
			src = code(dir + file, dir, file),
			rel = line - i;
		let emitted = lines[line - 1] ?? "",
			c = col - 1;
		if (rel === 1) {
			const cut =
				emitted.indexOf(") {", emitted.indexOf("function (module")) + 3;
			emitted = emitted.slice(cut);
			c -= cut;
		}
		c = unescape(emitted.slice(0, c)).length;
		emitted = unescape(emitted);
		if (src === undefined) return { file, line: rel, column: c + 1 };
		const at = starts_(src)[rel - 1],
			end = src.indexOf("\n", at),
			real = src.slice(at, end < 0 ? src.length : end);
		let v = asV8(file, src, at + align(emitted, real, c));
		// A line that waited is named by its `await`.
		if (waits) {
			let best;
			for (const n of tree(file, src))
				if (
					n.type === "AwaitExpression" &&
					n.argument.start <= v &&
					v <= n.argument.end &&
					!(best?.start > n.start)
				)
					best = n;
			if (best) v = best.start;
		}
		const vline = src.slice(0, v).split("\n").length,
			vcol = v - starts_(src)[vline - 1];
		return source(dir, file, vline, vcol + 1);
	});
	// (patch.cjs is written anew after an edit: its places are remembered for that writing only.)
	const written = cache((f) => {
		try {
			return fs.statSync(f).mtimeMs;
		} catch {
			return 0;
		}
	});
	const locate = (dir, name, line, col, waits) => {
		const key = `${dir} ${name}:${line}:${col} ${waits}${name.endsWith("patch.cjs") ? " " + written(path.resolve(dir, name)) : ""}`;
		if (!(key in table)) {
			table[key] = find(key, dir, name, line, col, waits);
			table.$new = true;
		}
		return table[key];
	};
	// A frame of the second run, on Node: the project's own path already, with the translated file's lines. Line 1 starts with a wrapper.
	const onNode = (dir, file, line, column) =>
		rows(dir).has(file) && map(file, dir)
			? source(
					dir,
					file,
					line,
					line === 1
						? column -
								'({"Object.<anonymous>":function(module,exports,require,__dirname,__filename,global,jest,process){'
									.length
						: column,
				)
			: null;

	// As Jest's source maps do: the name at that place of the source is what the frame is called.
	const called = (before, name) =>
		name
			? before.replace(
					/(at (?:async )?(?:[\w$]+\.)*)(?:<anonymous>|[\w$]+)( \()$/,
					(_, a, b) => a + name + b,
				)
			: before;
	// Every frame in a text (a stack, a message that quotes one). Frames of the runner itself are dropped.
	const stack = (s, engine = "base") => {
		const dir = dirs[engine] ?? dirs.base;
		// Jest drops frames called `<anonymous>`, the engine's for those of its own machinery; a function of the project's has no name there either.
		return String(s)
			.split("\n")
			.flatMap((line) => {
				const l = line.replace(
					/at (async )?<anonymous> \(/,
					"at $1Object.<anonymous> (",
				);
				const m = PROGRAM.exec(l);
				if (m) {
					const at = locate(dir, m[1], +m[2], +m[3], / at async /.test(l));
					return at
						? [
								called(l.slice(0, m.index), at.name) +
									`${at.file}:${at.line}:${at.column}` +
									l.slice(m.index + m[0].length).replace(PROGRAM, ""),
							]
						: /^\s+at /.test(l)
							? []
							: [l];
				}
				if (OTHER.test(l)) return [];
				if (engine !== "base") {
					const n = /(?<=\(|at )(\/[^():\n]+\.[cm]?[jt]sx?):(\d+):(\d+)/.exec(
							l,
						),
						at = n && onNode(dir, n[1], +n[2], +n[3]);
					if (at)
						return [
							called(l.slice(0, n.index), at.name) +
								`${at.file}:${at.line}:${at.column}` +
								l.slice(n.index + n[0].length),
						];
				}
				return [l];
			})
			.join("\n");
	};
	const frame = (f, engine = "base") => {
		const dir = dirs[engine] ?? dirs.base,
			m = PROGRAM.exec(`${f.file}:${f.line}:${f.column}`);
		return (
			(m
				? locate(dir, m[1], +m[2], +m[3])
				: onNode(dir, f.file, f.line, f.column)) ?? f
		);
	};
	return { stack, frame };
};

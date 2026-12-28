// The running half of skin.ts: V8's error messages and V8's stack traces on JavaScriptCore.
"use strict";
module.exports = (R) => {
	const g = globalThis;
	const done = new WeakSet();
	// What `a.b[0].c` reads last.
	const last = (e) => {
		let m = /(?:\.|\?\.)\s*#?([\w$]+)$/.exec(e);
		if (m) return m[1];
		m = /\[\s*(?:'([^']*)'|"([^"]*)"|(\d+))\s*\]$/.exec(e);
		return m ? (m[1] ?? m[2] ?? m[3]) : null;
	};
	const message = (text) => {
		let m =
			/^(undefined|null) is not an object \(evaluating '([\s\S]*)'\)$/.exec(
				text,
			);
		if (m) {
			const [, what, expr] = m,
				set =
					/^([\s\S]*?)\s*(?:[-+*/|&^]|\*\*|<<|>>>?|&&|\|\||\?\?)?=(?!=)/.exec(
						expr,
					);
			const key = last(set ? set[1] : expr.replace(/\([^()]*\)$/, ""));
			if (key === null) return text;
			return set
				? `Cannot set properties of ${what} (setting '${key}')`
				: `Cannot read properties of ${what} (reading '${key}')`;
		}
		m =
			/^([\s\S]*?) is not a function(?:\. \(In '[\s\S]*', '[\s\S]*' is [\s\S]*\)|[ .]*\(evaluating [\s\S]*\))$/.exec(
				text,
			);
		if (m) return `${m[1]} is not a function`;
		m = /^([\s\S]*?) is not a constructor \(evaluating [\s\S]*\)$/.exec(text);
		if (m) return `${m[1]} is not a constructor`;
		m = /^Can't find variable: (.*)$/.exec(text);
		if (m) return `${m[1]} is not defined`;
		if (text === "Maximum call stack size exceeded.")
			return "Maximum call stack size exceeded";
		if (text === "JSON.stringify cannot serialize cyclic structures.")
			return "Converting circular structure to JSON";
		if (text === "Attempted to assign to readonly property.")
			return "Cannot assign to read only property of object";
		return text;
	};
	const translate = (e) => {
		if (e === null || typeof e !== "object" || done.has(e)) return;
		done.add(e);
		const d = Object.getOwnPropertyDescriptor(e, "message");
		if (!d || !d.writable || typeof d.value !== "string") return;
		const now = message(d.value);
		if (now !== d.value) e.message = now;
	};
	const shared = /\/(part\d+|patch|full)\.cjs$/;
	// Columns as they were before skin() put anything into the line.
	const uncut = (m, line, column) => {
		const c = (m.cutTable ??= m.cuts ? JSON.parse(m.cuts) : []);
		let less = 0;
		for (let i = 0; i < c.length; i += 3)
			if (c[i] === line && c[i + 1] < column - 1)
				less += Math.min(c[i + 2], column - 1 - c[i + 1]);
		return column - less;
	};
	// The innermost function around a place.
	const around = (m, line, column) => {
		const t = (m.fnTable ??= m.fns ? JSON.parse(m.fns) : []);
		let best = null;
		for (const f of t) {
			if (f[0] > line || (f[0] === line && f[1] > column - 1)) continue;
			if (f[2] < line || (f[2] === line && f[3] < column - 1)) continue;
			if (!best || f[0] > best[0] || (f[0] === best[0] && f[1] > best[1]))
				best = f;
		}
		return best;
	};
	const runnerDir = () => R.root + "/node_modules/.runner/";
	const ARRAY =
		/^(map|forEach|filter|reduce|some|every|find|findIndex|flatMap|sort)$/;
	class Site {
		constructor(c) {
			this.c = c;
			this.native = c.isNative();
			let file = c.getFileName(),
				line = c.getLineNumber(),
				column = c.getColumnNumber(),
				type = null,
				fn = null;
			let name = c.getFunctionName() || null;
			if (name === "<anonymous>") name = null;
			if (this.native && ARRAY.test(name)) type = "Array";
			if (file && !this.native) {
				const part = shared.exec(file);
				let m = null;
				if (part) {
					const table =
						part[1] === "patch" ? R.patch : R.parts[part[1] + ".cjs"];
					const path = table ? R.at(line, table) : "";
					if (path) {
						m = R.byPath.get(path);
						line = line - R.startOf(table, line) + 1;
						file = path;
					} else file = runnerDir() + part[0].slice(1);
				} else m = R.byPath.get(file);
				if (m) {
					// React formats the same few places thousands of times.
					const seen = (m.places ??= new Map()),
						at = line * 1e6 + column;
					let place = seen.get(at);
					if (!place) {
						const c = uncut(m, line, column);
						seen.set(at, (place = [c, around(m, line, c)]));
					}
					[column, fn] = place;
					// A frame outside every function is the module itself, which Jest calls as `Object.<anonymous>`.
					if (fn ? fn[4] : m.fnTable.length) type = fn ? fn[4] : "Object";
				}
			}
			this.file = file;
			this.line = line;
			this.column = column;
			this.type = type;
			this.name = name;
			this.fn = fn;
		}
		getFileName() {
			return this.native ? undefined : this.file;
		}
		getScriptNameOrSourceURL() {
			return this.getFileName();
		}
		getLineNumber() {
			return this.native ? null : this.line;
		}
		getColumnNumber() {
			return this.native ? null : this.column;
		}
		getEnclosingLineNumber() {
			return this.fn ? this.fn[0] : null;
		}
		getEnclosingColumnNumber() {
			return this.fn ? this.fn[1] + 1 : null;
		}
		getFunctionName() {
			return this.name;
		}
		getMethodName() {
			return this.type ? this.name : null;
		}
		getTypeName() {
			return this.type;
		}
		getThis() {
			return undefined;
		}
		getFunction() {
			return undefined;
		}
		getEvalOrigin() {
			return this.c.getEvalOrigin?.();
		}
		getPromiseIndex() {
			return null;
		}
		getPosition() {
			return 0;
		}
		isToplevel() {
			return !this.type;
		}
		isEval() {
			return this.c.isEval();
		}
		isNative() {
			return false;
		}
		isConstructor() {
			return this.c.isConstructor();
		}
		isAsync() {
			return this.c.isAsync();
		}
		isPromiseAll() {
			return false;
		}
		toString() {
			const at = this.native
				? "<anonymous>"
				: `${this.file}:${this.line}:${this.column}`;
			const ctor = this.c.isConstructor();
			let name = this.name;
			if (!ctor && this.type) name = `${this.type}.${name || "<anonymous>"}`;
			const lead = String(this.c).startsWith("async ") ? "async " : "";
			if (ctor) return `${lead}new ${name || "<anonymous>"} (${at})`;
			return name ? `${lead}${name} (${at})` : lead + at;
		}
	}
	const sites = (list) => list.map((c) => new Site(c));
	const layout = (error, list) => {
		translate(error);
		let head;
		try {
			head = Error.prototype.toString.call(error);
		} catch {
			head = "Error";
		}
		for (const c of list) head += "\n    at " + new Site(c);
		return head;
	};
	// A project's own formatter gets V8's kind of call sites.
	const theirs = new WeakMap(),
		ours = new WeakSet([layout]);
	const set = (f) => {
		if (f === undefined) return layout;
		if (typeof f !== "function" || ours.has(f)) return f;
		let w = theirs.get(f);
		if (!w) {
			w = (error, list) => (translate(error), f(error, sites(list)));
			theirs.set(f, w);
			ours.add(w);
		}
		return w;
	};
	// What Bun's web classes have and no browser or Node does; what Node says when something is aborted without a reason.
	const install = () => {
		Error.prepareStackTrace = layout;
		for (const C of [g.Headers, g.URLSearchParams])
			if (C)
				try {
					delete C.prototype.toJSON;
				} catch {}
		// FormData's can be neither deleted nor changed: a subclass hides it, and still counts every FormData as one of its own.
		const Form = g.FormData;
		if (Form) {
			const F = class FormData extends Form {
				static [Symbol.hasInstance](v) {
					return v instanceof Form;
				}
			};
			Object.defineProperty(F.prototype, "toJSON", {
				value: undefined,
				configurable: true,
				writable: true,
			});
			g.FormData = F;
		}
		const reason = () =>
			new DOMException("This operation was aborted", "AbortError");
		const C = g.AbortController,
			abort = C.prototype.abort;
		C.prototype.abort = {
			abort(why) {
				return abort.call(this, why === undefined ? reason() : why);
			},
		}.abort;
		const S = g.AbortSignal,
			gone = S.abort;
		S.abort = {
			abort(why) {
				return gone.call(this, why === undefined ? reason() : why);
			},
		}.abort;
	};
	return { install, translate, layout, set };
};

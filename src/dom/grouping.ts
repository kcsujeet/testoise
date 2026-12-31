// A formatter with `useGrouping: false` writes what its twin with the default grouping writes, without the group
// separators: the engine reads that option only where it places them. So the twin formats and the separators are taken
// out, and the engine's costly first uses of a formatter (it sets the locale's symbols up anew each time until the third)
// are paid once for both. A formatter that is used often goes back to its own.
const OFTEN = 200;

// A file that goes through every locale makes a hundred thousand formatters. What each holds is the engine's own memory,
// which its collector does not count: left alone it piles up to hundreds of MB. So no more than this many are kept, and
// under Bun the collector is asked to run as they are let go.
const KEPT = 4096;

export const grouping = (
	F: any,
	map: Map<string, any>,
	keyOf: (l: any, o: any) => string,
) => {
	const real = F.prototype,
		formatOf = Object.getOwnPropertyDescriptor(real, "format")!.get!,
		partsOf = real.formatToParts,
		own = new WeakMap<any, any>();
	// (the parts are new ones on every call, so they can be joined in place)
	const without = (parts: any[]) => {
		let i = 0;
		while (i < parts.length && parts[i].type !== "group") i++;
		if (i === parts.length) return parts;
		const out = parts.slice(0, i);
		for (; i < parts.length; i++) {
			const p = parts[i],
				q = out[out.length - 1];
			if (p.type === "group") continue;
			if (p.type === "integer" && q?.type === "integer") q.value += p.value;
			else out.push(p);
		}
		return out;
	};
	const partValue = (p: any) => p.value;
	const realOf = (s: any) => (s.real ??= Reflect.construct(F, [s.l, s.o]));
	// the engine's own formatter behind the one with the default grouping (which may itself not be made yet)
	const twin = (s: any) => {
		if (!s.twin) {
			const f = new (NumberFormat as any)(s.l, s.rest),
				t = own.get(f);
			s.twin = t?.lazy ? realOf(t) : f;
		}
		return s.twin;
	};
	// What a table of an earlier run may be asked: locales and options that are all plain values, so that their text says
	// all there is to say.
	const plain = (v: any) =>
		v === undefined ||
		typeof v === "string" ||
		typeof v === "boolean" ||
		Number.isFinite(v);
	const simple = (l: any, o: any) =>
		(l === undefined ||
			typeof l === "string" ||
			(Array.isArray(l) && l.every((x) => typeof x === "string"))) &&
		(o === undefined ||
			(o !== null &&
				typeof o === "object" &&
				[Object.prototype, null].includes(Object.getPrototypeOf(o)) &&
				Reflect.ownKeys(o).every((n) => {
					const d = Object.getOwnPropertyDescriptor(o, n)!;
					return typeof n === "string" && d.enumerable && plain(d.value);
				})));
	const valueKey = (x: any) =>
		typeof x === "number"
			? Object.is(x, -0)
				? "-0"
				: "" + x
			: typeof x === "bigint"
				? x + "n"
				: typeof x === "string" && x.length < 100
					? '"' + x
					: undefined;
	// the engine's answer
	const ask = (self: any, s: any, x: any) =>
		s.rest !== undefined && ++s.uses <= OFTEN
			? without(partsOf.call(twin(s), x))
			: partsOf.call(s.real ?? (s.lazy ? realOf(s) : self), x);
	const toParts = (self: any, s: any, x: any) => {
		const v = s.table && valueKey(x);
		if (v === undefined || v === false || v === null) return ask(self, s, x);
		let parts = s.table.get(v);
		if (parts) {
			if (verify) {
				const now = JSON.stringify(partsOf.call(realOf(s), x));
				if (now !== JSON.stringify(parts))
					throw new Error(
						`number format table is wrong for ${s.l} ${v}: ${JSON.stringify(parts)}, the engine says ${now}`,
					);
			}
			return parts;
		}
		s.table.add(v, (parts = ask(self, s, x)));
		return parts;
	};
	let verify = false;
	function NumberFormat(this: any, l?: any, o?: any) {
		const target = new.target ?? NumberFormat;
		if (target !== NumberFormat) return Reflect.construct(F, [l, o], target);
		const k = keyOf(l, o);
		let f = map.get(k);
		if (f) return f;
		const formats = (globalThis as any)[Symbol.for("testoise.formats")];
		const table = formats && simple(l, o) ? formats.find(k) : undefined;
		verify = !!formats?.verify;
		// Known to an earlier run: these options are good, and the engine's formatter is made only if it is needed.
		f = table?.known
			? Object.create(proto)
			: Reflect.construct(F, [l, o], target);
		if (map.size >= KEPT) {
			map.clear();
			(globalThis as any).Bun?.gc(true);
		}
		map.set(k, f);
		// Only for options whose every member is in the object itself, so that a copy of it says the same.
		const grouped = !(
			o?.useGrouping === false &&
			[Object.prototype, null].includes(Object.getPrototypeOf(o)) &&
			Object.keys(o).length === Object.getOwnPropertyNames(o).length
		);
		if (table || !grouped) {
			let rest: any;
			if (!grouped) {
				rest = { ...o };
				delete rest.useGrouping;
			}
			own.set(f, {
				l: Array.isArray(l) ? [...l] : l,
				o: o && { ...o },
				rest,
				table,
				lazy: !!table?.known,
				uses: 0,
			});
		}
		return f;
	}
	const proto = Object.create(
		Object.prototype,
		Object.getOwnPropertyDescriptors(real),
	);
	const ours = {
		get format(): any {
			const s = own.get(this);
			if (!s) return formatOf.call(this);
			if (!s.bound) {
				// (in a list, so that the engine gives it no name, as its own has none)
				s.bound = [
					(x: any) => {
						const text = s.table && !verify && s.table.text?.(valueKey(x));
						return typeof text === "string"
							? text
							: s.table || s.rest !== undefined
								? toParts(this, s, x).map(partValue).join("")
								: formatOf.call(this)(x);
					},
				][0];
			}
			return s.bound;
		},
		formatToParts(this: any, x: any) {
			const s = own.get(this);
			return s ? toParts(this, s, x) : partsOf.call(this, x);
		},
	};
	// The other methods, on a formatter that was not made yet: made now.
	for (const n of Object.getOwnPropertyNames(real)) {
		const method = real[n === "format" ? "constructor" : n];
		if (n === "constructor" || n === "format" || n === "formatToParts")
			continue;
		if (typeof method !== "function") continue;
		const by = {
			[n](this: any, ...args: any[]) {
				const s = own.get(this),
					ask = () => method.apply(s?.lazy ? realOf(s) : this, args);
				if (n !== "resolvedOptions" || !s?.table?.options) return ask();
				// (all of its members are plain values: the table keeps them as text)
				let o = s.table.options();
				if (!o) s.table.addOptions((o = ask()));
				else if (verify && JSON.stringify(o) !== JSON.stringify(ask()))
					throw new Error(
						`number format table is wrong for the options of ${s.l}: ${JSON.stringify(o)}`,
					);
				return o;
			},
		}[n]!;
		Object.defineProperty(by, "length", { value: method.length });
		Object.defineProperty(proto, n, { value: by });
	}
	Object.defineProperty(proto, "format", {
		...Object.getOwnPropertyDescriptor(ours, "format"),
		enumerable: false,
	});
	Object.defineProperty(proto, "formatToParts", { value: ours.formatToParts });
	Object.defineProperty(proto, "constructor", { value: NumberFormat });
	Object.defineProperty(NumberFormat, "prototype", {
		value: proto,
		writable: false,
	});
	Object.defineProperty(NumberFormat, "length", { value: 0 });
	Object.defineProperty(NumberFormat, "supportedLocalesOf", {
		value: F.supportedLocalesOf,
		writable: true,
		configurable: true,
	});
	return NumberFormat;
};

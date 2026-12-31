import { grouping } from "./grouping";

// Building a formatter costs about 13 µs and using one 0.2 µs, and apps build the same one on every draw. One is kept per locale, options and time zone.
const F = Intl.NumberFormat,
	D = Intl.DateTimeFormat,
	N = Number.prototype,
	P = Date.prototype,
	num = new Map<string, any>(),
	made = new Map<string, any>(),
	date = new Map<string, any>();
const byObject = new WeakMap<any, string>();
const keyOf = (l: any, o: any) => {
	const a =
		l === undefined
			? ""
			: typeof l === "string"
				? l
				: JSON.stringify(
						l instanceof Intl.Locale
							? [String(l)]
							: Array.isArray(l)
								? l.map(String)
								: l,
					);
	return o === undefined ? a : a + JSON.stringify(o);
};
const slow = N.toLocaleString;
N.toLocaleString = function (this: any, l?: any, o?: any) {
	if (o === undefined) return slow.call(this, l);
	const k = keyOf(l, o);
	let f = num.get(k);
	if (!f) num.set(k, (f = new F(l, o)));
	return f.format(+this);
};
const keep = (Real: any, map: Map<string, any>, zone: boolean) =>
	new Proxy(Real, {
		construct(T, [l, o], self) {
			if (self !== kept.get(T)) return Reflect.construct(T, [l, o], self);
			const k = keyOf(l, o) + (zone ? "|" + process.env.TZ : "");
			let f = map.get(k);
			if (!f) map.set(k, (f = new T(l, o)));
			return f;
		},
	});
const kept = new Map<any, any>();
for (const [n, p] of [
	["NumberFormat", grouping(F, made, keyOf)],
	["DateTimeFormat", keep(D, date, true)],
] as const) {
	if (n === "DateTimeFormat") kept.set(D, p);
	(Intl as any)[n] = p;
}

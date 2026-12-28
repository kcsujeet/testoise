// `window.matchMedia`, which jsdom has from 31 on: the same screen of 1024 by 768, light, with a mouse, and nothing
// that changes it, so no `change` event comes by itself.
const g = globalThis as any;

const WIDTH = 1024,
	HEIGHT = 768;
const PX: Record<string, number> = {
	px: 1,
	em: 16,
	rem: 16,
	in: 96,
	cm: 96 / 2.54,
	mm: 96 / 25.4,
	q: 96 / 101.6,
	pt: 96 / 72,
	pc: 16,
	vw: WIDTH / 100,
	vh: HEIGHT / 100,
	vmin: HEIGHT / 100,
	vmax: WIDTH / 100,
};
const DPPX: Record<string, number> = {
	dppx: 1,
	x: 1,
	dpi: 1 / 96,
	dpcm: 2.54 / 96,
};
// A number where the feature is a range, a word where it names what the screen is.
const SCREEN: Record<string, number | string> = {
	width: WIDTH,
	height: HEIGHT,
	"device-width": WIDTH,
	"device-height": HEIGHT,
	"aspect-ratio": WIDTH / HEIGHT,
	"device-aspect-ratio": WIDTH / HEIGHT,
	resolution: 1,
	color: 8,
	"color-index": 0,
	monochrome: 0,
	grid: 0,
	orientation: "landscape",
	hover: "hover",
	"any-hover": "hover",
	pointer: "fine",
	"any-pointer": "fine",
	"prefers-color-scheme": "light",
	"prefers-reduced-motion": "no-preference",
	"prefers-reduced-transparency": "no-preference",
	"prefers-reduced-data": "no-preference",
	"prefers-contrast": "no-preference",
	"forced-colors": "none",
	"inverted-colors": "none",
	"display-mode": "browser",
	"dynamic-range": "standard",
	update: "fast",
	scan: "progressive",
	scripting: "enabled",
	"overflow-block": "scroll",
	"overflow-inline": "scroll",
};

const number = (given: string, feature: string): number => {
	const value = /^calc\(([^()+*/]+)\)$/.exec(given)?.[1]?.trim() ?? given;
	const ratio = /^([\d.]+)\s*\/\s*([\d.]+)$/.exec(value);
	if (ratio) return +ratio[1]! / +ratio[2]!;
	const m = /^(-?(?:\d*\.)?\d+)([a-z]*)$/.exec(value);
	if (!m) return Number.NaN;
	const units = feature === "resolution" ? DPPX : PX;
	// A length needs its unit, unless it is 0.
	if (!m[2])
		return typeof SCREEN[feature] === "number" &&
			/width|height|resolution/.test(feature) &&
			+m[1]!
			? Number.NaN
			: +m[1]!;
	return +m[1]! * (units[m[2]] ?? Number.NaN);
};

// `undefined`: a query nobody can answer, which stays unanswered under `not`.
type Answer = boolean | undefined;
const not = (a: Answer): Answer => (a === undefined ? a : !a);

const compare = (a: number, op: string, b: number): Answer =>
	Number.isNaN(a) || Number.isNaN(b)
		? undefined
		: op === "<"
			? a < b
			: op === "<="
				? a <= b
				: op === ">"
					? a > b
					: op === ">="
						? a >= b
						: a === b;

const feature = (text: string): Answer => {
	const plain = /^([a-z-]+)\s*(?::\s*(.+))?$/.exec(text);
	if (plain) {
		let [, name, value] = plain as unknown as [
			string,
			string,
			string | undefined,
		];
		const bound = /^(min|max)-/.exec(name)?.[1];
		if (bound) name = name.slice(4);
		const has = SCREEN[name];
		if (has === undefined) return undefined;
		if (value === undefined)
			return bound
				? undefined
				: has !== 0 && has !== "none" && has !== "no-preference";
		if (typeof has === "string") return bound ? undefined : has === value;
		return compare(
			has,
			bound === "min" ? ">=" : bound === "max" ? "<=" : "=",
			number(value, name),
		);
	}
	// `400px <= width < 700px`, `width > 400px`
	const parts = text.split(/\s*(<=|>=|<|>|=)\s*/);
	const at = parts.findIndex(
		(p, i) => i % 2 === 0 && typeof SCREEN[p] === "number",
	);
	if (at < 0 || parts.length < 3) return undefined;
	const has = SCREEN[parts[at]!] as number;
	let all: Answer = true;
	if (at > 0)
		all = compare(number(parts[at - 2]!, parts[at]!), parts[at - 1]!, has);
	if (all && at + 2 < parts.length)
		all = compare(has, parts[at + 1]!, number(parts[at + 2]!, parts[at]!));
	return all;
};

// The text at the top level, outside every pair of parentheses, cut at `by`.
const split = (text: string, by: RegExp) => {
	const out: string[] = [];
	let depth = 0,
		from = 0;
	for (let i = 0; i < text.length; i++) {
		if (text[i] === "(") depth++;
		else if (text[i] === ")") depth--;
		else if (!depth) {
			const m = by.exec(text.slice(i));
			if (m?.index === 0) {
				out.push(text.slice(from, i), m[1] ?? "");
				i += m[0].length - 1;
				from = i + 1;
			}
		}
	}
	out.push(text.slice(from));
	return out;
};

const condition = (text: string): Answer => {
	const negated = /^not\s+(.*)$/.exec(text);
	if (negated) return not(condition(negated[1]!));
	const parts = split(text, /^\s+(and|or)\s+/);
	if (parts.length > 1) {
		const answers = parts.filter((_, i) => i % 2 === 0).map(condition),
			and = parts[1] === "and";
		// `and` and `or` do not mix without parentheses.
		if (parts.some((p, i) => i % 2 === 1 && p !== parts[1])) return undefined;
		if (answers.includes(!and)) return !and;
		return answers.includes(undefined) ? undefined : and;
	}
	if (!text.startsWith("(") || !text.endsWith(")")) return undefined;
	const inner = text.slice(1, -1).trim();
	return inner.startsWith("(") || inner.startsWith("not ")
		? condition(inner)
		: feature(inner);
};

const query = (text: string): boolean => {
	const m = /^(?:(not|only)\s+)?([a-z-]+)(?:\s+and\s+(.+))?$/.exec(text);
	if (!m || m[2] === "not") return condition(text) === true;
	const [, word, type, rest] = m;
	let answer: Answer = type === "all" || type === "screen";
	if (answer && rest) answer = condition(rest);
	return (word === "not" ? not(answer) : answer) === true;
};

// How the list reads back: small letters, one space, `not all` for what is no query at all.
const written = (text: string) =>
	text.trim() === ""
		? ""
		: split(text.toLowerCase().replace(/\s+/g, " "), /^\s*(,)\s*/)
				.filter((_, i) => i % 2 === 0)
				.map((q) => {
					q = q
						.trim()
						.replace(/\( /g, "(")
						.replace(/ \)/g, ")")
						.replace(/\s*:\s*/g, ": ")
						.replace(/^all and /, "");
					const sound =
						/^(?:(?:not|only) )?(?:[a-z-]+(?: and .+)?|\(.*\))$|^(?:not )?\(.*\)$/.test(
							q,
						) && split(q, /^\)\(/).length === 1;
					const mixed =
						new Set(split(q, /^ (and|or) /).filter((_, i) => i % 2 === 1))
							.size > 1;
					if (!sound || mixed || q.split("(").length !== q.split(")").length)
						return "not all";
					return q
						.replace(/(width|height): 0\)/g, "$1: 0px)")
						.replace(/(\d)\/(\d)/g, "$1 / $2");
				})
				.join(", ");

// jsdom has it from 31 on. A project on an older one finds nothing there, as with its own.
if (!(g.__jsdom < 31)) {
	class MediaQueryList extends g.EventTarget {
		#media: string;
		#onchange: any = null;
		constructor(media: string) {
			super();
			this.#media = media;
		}
		get media() {
			return this.#media;
		}
		get matches() {
			return (
				this.#media === "" ||
				split(this.#media, /^(, )/).some((q, i) => i % 2 === 0 && query(q))
			);
		}
		get onchange() {
			return this.#onchange;
		}
		set onchange(handler: any) {
			if (this.#onchange) this.removeEventListener("change", this.#onchange);
			this.#onchange = typeof handler === "function" ? handler : null;
			if (this.#onchange) this.addEventListener("change", this.#onchange);
		}
		addListener(listener: any) {
			this.addEventListener("change", listener);
		}
		removeListener(listener: any) {
			this.removeEventListener("change", listener);
		}
	}
	class MediaQueryListEvent extends g.Event {
		media: string;
		matches: boolean;
		constructor(type: string, init: any = {}) {
			super(type, init);
			this.media = init.media ?? "";
			this.matches = !!init.matches;
		}
	}
	const has = (name: string, value: unknown) =>
		Object.defineProperty(g, name, {
			value,
			configurable: true,
			writable: true,
			enumerable: name === "matchMedia",
		});
	has("MediaQueryList", MediaQueryList);
	has("MediaQueryListEvent", MediaQueryListEvent);
	has("matchMedia", function matchMedia(asked: unknown) {
		if (arguments.length < 1)
			throw new g.TypeError(
				"'matchMedia' on 'Window': 1 argument required, but only 0 present.",
			);
		return new MediaQueryList(written(String(asked)));
	});
}

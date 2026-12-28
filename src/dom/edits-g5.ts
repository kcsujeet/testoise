// Libraries' hot functions, changed where nobody can see it. Each edit replaces a piece of text only inside a function whose whole
// text is the one it was made for (sha1); any other text runs untouched.
import { createHash } from "node:crypto";

// From `head` (a line's whole start, with its indentation) to the first line that closes it at the same indentation.
export const block = (source: string, head: string) => {
	const i = source.indexOf(head);
	if (i < 0) return null;
	const end = new RegExp(
		`\\n${/^[ \t]*/.exec(head)![0]}\\}\\)?;?(?=\\n|$)`,
		"g",
	);
	end.lastIndex = i;
	const found = end.exec(source);
	return found ? source.slice(i, found.index + found[0].length) : null;
};
export const WAS: Record<string, [string, string]> = {
	hashKey: ["function hashKey(queryKey) {", "184a28443d17cad6"],
	useQueryStates: ["function useQueryStates(keyMap", "de78a4566144c3ec"],
	testUserAgent: [
		"function $d0b4a781cf26e80b$var$testUserAgent(re) {",
		"9181ac33846ea929",
	],
	testPlatform: [
		"function $d0b4a781cf26e80b$var$testPlatform(re) {",
		"c1a5d018d002e4b2",
	],
	createEvent: [
		"function createEvent(type, target, init) {",
		"004f62849bea82de",
	],
};
const sha = (s: string) =>
	createHash("sha1").update(s).digest("hex").slice(0, 16);
// Each change returns the new text of its function.
const bound =
	(name: string, change: (body: string) => string) => (source: string) => {
		const [head, hash] = WAS[name]!,
			body = block(source, head);
		return body && sha(body) === hash
			? source.replace(body, () => change(body))
			: source;
	};

// TanStack Query turns a query key into text with `JSON.stringify` and a replacer that sorts the keys of plain objects. The engine
// calls a replacer for every value, from native code, which costs more than the work. The same copy is made here, in the same order
// of reads and `toJSON` calls, and written out without a replacer. A key holding an object of a class of its own takes the old way.
const HASH = `function hashKey(queryKey) {
  if (Object.prototype.toJSON === void 0 && Array.prototype.toJSON === void 0) {
    const plain = sortedKeyCopy("", queryKey, 0);
    if (plain !== NOT_COPIED) return JSON.stringify(plain);
  }
  return JSON.stringify(
    queryKey,
    (_, val) => isPlainObject(val) ? Object.keys(val).sort().reduce((result, key) => {
      result[key] = val[key];
      return result;
    }, {}) : val
  );
}
var NOT_COPIED = {};
function sortedKeyCopy(key, value, depth) {
  const type = typeof value;
  if (type !== "object" && type !== "function" && type !== "bigint") return value;
  if (value !== null) {
    const toJSON = value.toJSON;
    if (typeof toJSON === "function") value = Reflect.apply(toJSON, value, [key]);
  }
  if (isPlainObject(value)) {
    if (depth > 64) return NOT_COPIED;
    const names = Object.keys(value), copy = {};
    if (names.length > 1) names.sort();
    for (let i = 0; i < names.length; i++) copy[names[i]] = value[names[i]];
    // A key named __proto__ changes the copy's prototype instead of being added.
    if (Object.getPrototypeOf(copy) !== Object.prototype) return NOT_COPIED;
    const order = names.length > 1 ? Object.keys(copy) : names;
    for (let i = 0; i < order.length; i++) {
      const item = copy[order[i]];
      if (item === null || typeof item !== "object" && typeof item !== "function" && typeof item !== "bigint") continue;
      const next = sortedKeyCopy(order[i], item, depth + 1);
      if (next === NOT_COPIED) return NOT_COPIED;
      copy[order[i]] = next;
    }
    return copy;
  }
  if (typeof value === "function") return void 0;
  // Throws here, before anything after it is read.
  if (typeof value === "bigint") return JSON.stringify(value);
  if (value === null || typeof value !== "object") return value;
  if (!Array.isArray(value) || depth > 64) return NOT_COPIED;
  const length = value.length, items = [];
  for (let i = 0; i < length; i++) {
    const next = sortedKeyCopy("" + i, value[i], depth + 1);
    if (next === NOT_COPIED) return NOT_COPIED;
    items.push(next);
  }
  return items;
}`;

// nuqs writes both maps of parsers out as text, on every render, to see whether they differ. Where they are the same object, or
// hold the same parsers, or parsers that differ only in what the text leaves out (functions, the default), the text is the same.
const SAME_PARSERS = `
function sameParserText(a, b) {
    if (a.toJSON !== void 0 || b.toJSON !== void 0) return false;
    const names = Object.keys(a), others = Object.keys(b);
    if (names.length !== others.length) return false;
    for (let i = 0; i < names.length; i++) {
        const name = names[i];
        if (name !== others[i]) return false;
        const x = a[name], y = b[name];
        if (x === y) continue;
        if (!isBareObject(x) || !isBareObject(y)) return false;
        const fields = Object.keys(x), more = Object.keys(y);
        if (fields.length !== more.length) return false;
        for (let j = 0; j < fields.length; j++) {
            const field = fields[j];
            if (field !== more[j]) return false;
            if (field === "defaultValue") continue;
            const p = x[field], q = y[field];
            if (p === q) continue;
            if (typeof p !== "function" || typeof q !== "function" || p.toJSON !== void 0 || q.toJSON !== void 0) return false;
        }
    }
    return true;
}
function isBareObject(value) {
    return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype && value.toJSON === void 0;
}`;
const states = (body: string) =>
	body.replace(
		/const stableKeyMap = (JSON\.stringify\(Object\.entries\(cachedKeyMap\), omitDefaultValue\) === JSON\.stringify\(Object\.entries\(keyMap\), omitDefaultValue\))( && Object\.entries\(keyMap\)\.every\([\s\S]*?\)) \? cachedKeyMap : keyMap;/,
		(_, text: string, every: string) =>
			`const stableKeyMap = cachedKeyMap !== keyMap && (sameParserText(cachedKeyMap, keyMap) || ${text})${every} ? cachedKeyMap : keyMap;`,
	) + SAME_PARSERS;

// `window.navigator` is read once where it was read three times.
const AGENT = `function $d0b4a781cf26e80b$var$testUserAgent(re) {
    if (typeof window === 'undefined') return false;
    const navigator = window.navigator;
    if (navigator == null) return false;
    let brands = navigator['userAgentData']?.brands;
    return Array.isArray(brands) && brands.some((brand)=>re.test(brand.brand)) || re.test(navigator.userAgent);
}`;
const PLATFORM = `function $d0b4a781cf26e80b$var$testPlatform(re) {
    if (typeof window === 'undefined') return false;
    const navigator = window.navigator;
    return navigator != null ? re.test(navigator['userAgentData']?.platform || navigator.platform) : false;
}`;
// user-event looks up all fifteen event classes of the window (making the missing ones) to use one.
const create = (body: string) =>
	body.replace(
		"new (getEventConstructors(window))[EventType](type, defaultInit)",
		"new (window[EventType] ?? getEventConstructors(window)[EventType])(type, defaultInit)",
	);

export const EDITS_G5: [string, RegExp, ((source: string) => string)[]][] = [
	[
		"query keys",
		/@tanstack\/query-core\/build\/(modern|legacy)\/utils\.cjs$/,
		[bound("hashKey", () => HASH)],
	],
	[
		"query states",
		/\/nuqs\/dist\/index\.js$/,
		[bound("useQueryStates", states)],
	],
	[
		"platform",
		/\/react-aria\/dist\/private\/utils\/platform\.cjs$/,
		[
			bound("testUserAgent", () => AGENT),
			bound("testPlatform", () => PLATFORM),
		],
	],
	[
		"events",
		/@testing-library\/user-event\/dist\/cjs\/event\/createEvent\.js$/,
		[bound("createEvent", create)],
	],
];

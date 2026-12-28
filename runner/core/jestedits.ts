// Work Jest's own parts do for every `expect` and `jest.fn` whose result is almost never looked at, done when it is looked at.
// Exact text is replaced; a version of Jest whose text differs runs untouched.
import { readFileSync } from "fs";

// `expect(x)` makes six versions of every matcher (about 600 functions with jest-dom) and a test reads one. Here each is made when
// read; anything that looks at the object as a whole (keys, has, spread, a write) first gets all of them, in Jest's order.
const LAZY_EXPECT = `const MAKE = [
  null,
  (m, name, actual, err) => makeThrowingMatcher(m, false, '', actual),
  (m, name, actual, err) => makeThrowingMatcher(m, true, '', actual),
  (m, name, actual, err) => makeResolveMatcher(name, getPromiseMatcher(name, m) || m, false, actual, err),
  (m, name, actual, err) => makeResolveMatcher(name, getPromiseMatcher(name, m) || m, true, actual, err),
  (m, name, actual, err) => makeRejectMatcher(name, getPromiseMatcher(name, m) || m, false, actual, err),
  (m, name, actual, err) => makeRejectMatcher(name, getPromiseMatcher(name, m) || m, true, actual, err)
];
// kinds: 0 the object expect returns, 1 .not, 2 .resolves, 3 .resolves.not, 4 .rejects, 5 .rejects.not
const KIND_MAKE = [1, 2, 3, 4, 5, 6];
class Expectation {
  constructor(all, kind, actual, err) { this.all = all; this.kind = kind; this.actual = actual; this.err = err; this.full = false; this.t = null }
  part(t, k) {
    const kind = k === 'not' ? this.kind + 1 : k === 'resolves' ? 2 : 4;
    const h = new Expectation(this.all, kind, this.actual, this.err);
    const target = kind === 2 || kind === 4 ? {not: null} : {};
    return new Proxy(target, h);
  }
  make(name) { return MAKE[KIND_MAKE[this.kind]](this.all[name], name, this.actual, this.err) }
  get(t, k) {
    const v = t[k];
    if (v === null && !this.full) return (t[k] = this.part(t, k));
    if (v === undefined && !this.full && typeof k === 'string' && Object.prototype.propertyIsEnumerable.call(this.all, k) && !Object.prototype.hasOwnProperty.call(t, k)) return (t[k] = this.make(k));
    return v;
  }
  fill(t) {
    if (this.full) return;
    this.full = true;
    for (const k of Object.keys(t)) if (t[k] === null) t[k] = this.part(t, k);
    for (const name of Object.keys(this.all)) {
      const v = Object.prototype.hasOwnProperty.call(t, name) ? t[name] : this.make(name);
      delete t[name];
      t[name] = v;
    }
  }
  ownKeys(t) { this.fill(t); return Reflect.ownKeys(t) }
  getOwnPropertyDescriptor(t, k) { this.fill(t); return Reflect.getOwnPropertyDescriptor(t, k) }
  has(t, k) { this.fill(t); return Reflect.has(t, k) }
  defineProperty(t, k, d) { this.fill(t); return Reflect.defineProperty(t, k, d) }
  deleteProperty(t, k) { this.fill(t); return Reflect.deleteProperty(t, k) }
  set(t, k, v, r) { this.fill(t); return Reflect.set(t, k, v, r) }
  preventExtensions(t) { this.fill(t); return Reflect.preventExtensions(t) }
}
const expect = (actual, ...rest) => {
  if (rest.length > 0) {
    throw new Error('Expect takes at most one argument.');
  }
  const allMatchers = (0, _jestMatchersObject.getMatchers)();
  const err = new JestAssertionError();
  return new Proxy({not: null, rejects: null, resolves: null}, new Expectation(allMatchers, 0, actual, err));
};`;

const swap = (source: string, from: string, to: string) =>
	source.includes(from) ? source.replace(from, () => to) : null;
const all = (source: string, pairs: [string, string][]) => {
	let s: string | null = source;
	for (const [from, to] of pairs) s = s && swap(s, from, to);
	return s;
};

const expectEdit = (source: string) => {
	const head = "const expect = (actual, ...rest) => {",
		end = "\n  return expectation;\n};";
	const a = source.indexOf(head),
		b = source.indexOf(end, a);
	if (a < 0 || b < 0 || Bun.hash(source.slice(a, b)) !== EXPECT_WAS)
		return null;
	return all(source.slice(0, a) + LAZY_EXPECT + source.slice(b + end.length), [
		// The matchers an `expect(x)` was made with stay as they were: a later `extend` writes into a copy.
		[
			"Object.assign(globalThis[JEST_MATCHERS_OBJECT].matchers, matchers);",
			"globalThis[JEST_MATCHERS_OBJECT].matchers = Object.assign(Object.assign({}, globalThis[JEST_MATCHERS_OBJECT].matchers), matchers);",
		],
	]);
};
const EXPECT_WAS = 1357875354984188175n;

// A `jest.fn` gets its empty record of calls and its settings when something asks for them (both are made on demand already,
// which is what `mockClear` and `resetAllMocks` leave behind), and the source of a named mock's shell is compiled once per name.
const mockEdit = (source: string) =>
	all(source, [
		[
			"      this._mockState.set(f, this._defaultMockState());\n      this._mockConfigRegistry.set(f, this._defaultMockConfig());\n",
			"",
		],
		[
			"const createConstructor = new this._environmentGlobal.Function(MOCK_CONSTRUCTOR_NAME, body);",
			"const Fn = this._environmentGlobal.Function;\n    let shells = SHELLS.get(Fn);\n    if (!shells) SHELLS.set(Fn, (shells = new Map()));\n    let createConstructor = shells.get(body);\n    if (!createConstructor) shells.set(body, (createConstructor = new Fn(MOCK_CONSTRUCTOR_NAME, body)));",
		],
		// A mock without a prototype of its own (every `jest.fn()`) has no names to collect there.
		[
			"const prototypeSlots = this._getSlots(prototype);",
			"const prototypeSlots = metadata.members?.prototype?.members ? this._getSlots(prototype) : [];",
		],
		[
			"function matchArity(fn, length) {",
			"const SHELLS = new WeakMap();\nfunction matchArity(fn, length) {",
		],
	]);

export const jestEdits = (path: string) => {
	const source = readFileSync(path, "utf8");
	const edited = path.includes("jest-mock")
		? mockEdit(source)
		: expectEdit(source);
	if (!edited)
		process.stderr.write(
			`note: ${path.includes("jest-mock") ? "jest-mock" : "expect"} is of a version this runner has no shortcuts for: it runs as it is\n`,
		);
	return edited ?? source;
};

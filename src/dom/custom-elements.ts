// customElements: a project's own tags. Nothing here runs until the first one is defined.
import {
	HTML,
	HTMLElement_,
	make,
	report,
	touch,
	walk,
	withCustom,
} from "./elements.js";

const g = globalThis as any;

type Definition = {
	name: string;
	tag: string; // differs from the name for a built-in element with `is`
	C: any;
	observed: Set<string>;
};
let byName = new Map<string, Definition>();
let byClass = new Map<any, Definition>();
let waiting = new Map<
	string,
	{ promise: Promise<any>; done: (C: any) => void }
>();
// The element an upgrade is for: its constructor gets it instead of a new one.
let upgrading: any = null;

const RESERVED =
	/^(annotation-xml|color-profile|font-face|font-face-(src|uri|format|name)|missing-glyph)$/;
const NAME = /^[a-z][^\sA-Z/>]*-[^\sA-Z/>]*$/;

const fail = (message: string, name: string) => {
	throw new g.DOMException(message, name);
};
const call = (e: any, name: string, ...a: any[]) => {
	const f = e._ceDef.C.prototype[name];
	if (typeof f !== "function") return;
	try {
		f.apply(e, a);
	} catch (error) {
		report(error);
	}
};
const definitionOf = (e: any): Definition | undefined => {
	if (e._ceDef || e.namespaceURI !== HTML) return;
	const d = byName.get(e._a.get("is") ?? e.localName);
	return d && d.tag === e.localName ? d : undefined;
};
// Itself, then everything inside it, shadow pages too.
const each = (n: any, f: (e: any) => void) => {
	if (n.nodeType === 1) f(n);
	if (n._shadow) each(n._shadow, f);
	const inside: any[] = [];
	walk(n, (e) => inside.push(e));
	for (const e of inside) {
		f(e);
		if (e._shadow) each(e._shadow, f);
	}
};

const upgrade = (e: any) => {
	const d = definitionOf(e);
	if (!d || e._ceFailed) return;
	const was = upgrading;
	upgrading = e;
	Object.setPrototypeOf(e, d.C.prototype);
	e._ceDef = d;
	try {
		if (Reflect.construct(d.C, []) !== e)
			throw new TypeError(
				"The constructor of a custom element returned another object.",
			);
	} catch (error) {
		e._ceDef = undefined;
		e._ceFailed = true;
		Object.setPrototypeOf(e, HTMLElement_.prototype);
		report(error);
		return;
	} finally {
		upgrading = was;
	}
	for (const [k, v] of [...e._a])
		if (d.observed.has(k))
			call(e, "attributeChangedCallback", k, null, v, null);
	if (e.isConnected) call(e, "connectedCallback");
};

const custom = {
	// `new MyElement()`, and the constructor call inside an upgrade.
	construct(C: any) {
		if (upgrading) {
			const e = upgrading;
			upgrading = null;
			return e;
		}
		return byClass.get(C);
	},
	// document.createElement
	create(tag: string, is?: string) {
		const d = byName.get(is ?? tag);
		if (!d || d.tag !== tag) return;
		try {
			const e = new d.C();
			if (is) e._a.set("is", is);
			return e;
		} catch (error) {
			report(error);
			const e = make(tag);
			e._ceFailed = true;
			return e;
		}
	},
	upgrade,
	created(n: any) {
		each(n, upgrade);
	},
	connected(n: any) {
		if (n.nodeType !== 1 || !n.isConnected) return;
		each(n, (e) => {
			if (e._ceDef) call(e, "connectedCallback");
			else upgrade(e);
		});
	},
	disconnected(n: any) {
		if (n.nodeType === 1)
			each(n, (e) => e._ceDef && call(e, "disconnectedCallback"));
	},
	adopted(n: any, from: any, to: any) {
		if (n.nodeType === 1)
			each(n, (e) => e._ceDef && call(e, "adoptedCallback", from, to));
	},
	changed(e: any, k: string, old: string | null, v: string | null) {
		if (e._ceDef?.observed.has(k))
			call(e, "attributeChangedCallback", k, old, v, null);
	},
};

class CustomElementRegistry {
	define(name: string, C: any, options?: { extends?: string }) {
		if (typeof C !== "function" || !C.prototype)
			throw new TypeError(
				"Failed to execute 'define' on 'CustomElementRegistry': parameter 2 is not a constructor.",
			);
		name = String(name);
		if (!NAME.test(name) || RESERVED.test(name))
			fail(`"${name}" is not a valid custom element name.`, "SyntaxError");
		if (byName.has(name))
			fail(`"${name}" has already been defined.`, "NotSupportedError");
		if (byClass.has(C))
			fail("This constructor has already been used.", "NotSupportedError");
		const tag = options?.extends ?? name;
		if (tag !== name && NAME.test(tag))
			fail("Only a built-in element can be extended.", "NotSupportedError");
		// A package that defines a tag when it loads has to do so again for the next test file.
		touch("customElements.define");
		const d: Definition = {
			name,
			tag,
			C,
			observed: new Set(
				C.prototype.attributeChangedCallback
					? [...(C.observedAttributes ?? [])].map(String)
					: [],
			),
		};
		byName.set(name, d);
		byClass.set(C, d);
		withCustom(custom);
		custom.connected(g.document.documentElement);
		waiting.get(name)?.done(C);
		waiting.delete(name);
	}
	get(name: string) {
		return byName.get(name)?.C;
	}
	getName(C: any) {
		return byClass.get(C)?.name ?? null;
	}
	upgrade(root: any) {
		each(root, upgrade);
	}
	whenDefined(name: string): Promise<any> {
		if (!NAME.test(name) || RESERVED.test(name))
			return Promise.reject(
				new g.DOMException(
					`"${name}" is not a valid custom element name.`,
					"SyntaxError",
				),
			);
		const C = this.get(name);
		if (C) return Promise.resolve(C);
		let w = waiting.get(name);
		if (!w) {
			let done!: (C: any) => void;
			const promise = new Promise<any>((f) => {
				done = f;
			});
			w = { promise, done };
			waiting.set(name, w);
		}
		return w.promise;
	}
}

class ElementInternals {
	constructor(private _e: any) {}
	get shadowRoot() {
		return this._e._shadow ?? null;
	}
}
(HTMLElement_.prototype as any).attachInternals = function (this: any) {
	if (!this._ceDef || this._ceDef.tag !== this._ceDef.name)
		fail("This element has no internals.", "NotSupportedError");
	if (this._internals)
		fail("The internals were already given out.", "NotSupportedError");
	Object.defineProperty(this, "_internals", { value: true });
	return new ElementInternals(this);
};

for (const [k, value] of Object.entries({
	CustomElementRegistry,
	ElementInternals,
	customElements: new CustomElementRegistry(),
}))
	Object.defineProperty(g, k, { configurable: true, writable: true, value });

g.__tags = () =>
	[...byName.values()].map((d) => [
		d.name,
		d.C,
		d.tag === d.name ? undefined : { extends: d.tag },
	]);
g.__freshCustom = () => {
	byName = new Map();
	byClass = new Map();
	waiting = new Map();
	upgrading = null;
	withCustom(null);
};
export type Custom = typeof custom;

/** biome-ignore-all lint/suspicious/noExplicitAny: a page holds anything */
// Where the page stands in for a project's jsdom (`__jsdom` holds its version), what that jsdom does differently
// from a browser and tests are written to. Nothing here costs an element or an event anything until asked for.
import { report } from "./elements.js";

const g = globalThis as any;
const version: number | undefined = g.__jsdom;

// jsdom 26 has no `movementX` (30 has): a library that finds none works the movement out from `screenX` itself.
// Nor has it a PointerEvent: a library then sends a plain Event named "click", which ticks no box.
if (version! < 27) {
	const mouse = Object.getPrototypeOf(g.MouseEvent.prototype);
	delete mouse.movementX;
	delete mouse.movementY;
	delete g.PointerEvent;
}

// Every jsdom node and blob has an own symbol, first in the list, that leads to its insides. React's test helpers
// go through it (`simulateEventDispatch` replaces a node's `dispatchEvent` there, and a test reads a blob's bytes).
// The symbol is put on an object when somebody lists its symbols, so no other object is any different.
if (version) {
	const INSIDE = Symbol("impl");
	const symbols = Object.getOwnPropertySymbols;
	const Node_ = g.Node,
		Blob_ = g.Blob,
		Bytes = g.Buffer,
		peek = g.Bun?.peek;
	const made = new WeakMap<object, any>();

	// What jsdom's own dispatch reads of an event: the flags it looks at, on the real event.
	const inside = (e: any) => ({
		[INSIDE]: e,
		event: e,
		type: e.type,
		bubbles: e.bubbles,
		eventPhase: 0,
		_initializedFlag: true,
		_dispatchFlag: false,
		_path: [],
		target: null,
		relatedTarget: null,
		get currentTarget() {
			return e.currentTarget;
		},
		set currentTarget(v) {
			e.currentTarget = v;
		},
		get _stopPropagationFlag() {
			return e._stop;
		},
		set _stopPropagationFlag(v) {
			e._stop = v;
		},
		get _stopImmediatePropagationFlag() {
			return e._now;
		},
		set _stopImmediatePropagationFlag(v) {
			e._now = v;
		},
		get _canceledFlag() {
			return e._pd;
		},
	});

	// The type of the event a swapped dispatch is at: handlers written as `on…` are found by it.
	let dispatching = "";
	// `n` is a node, or the listeners of a window (the document's `_win`).
	const up = (n: any) => n.parentNode ?? n._host ?? n._win;
	const of = (n: any): any => {
		let impl = made.get(n);
		if (impl) return impl;
		const shown = () => (n.nodeType ? n : g);
		const listener = (type: string, fn: any, capture: boolean, l?: any) => ({
			options: { capture },
			callback(at: any) {
				const e = at.event,
					self = shown(),
					phase = n === e._t ? 2 : capture ? 1 : 3;
				if (l?.gone || (phase === 3 && !e.bubbles)) return;
				if (l?.once) n.removeEventListener(type, fn, { capture });
				e.currentTarget = self;
				e.eventPhase = phase;
				e._passive = !!l?.passive;
				const before = g.event;
				g.event = e;
				try {
					if (typeof fn !== "function") fn.handleEvent(e);
					else if (fn.call(self, e) === false && !l) e.preventDefault();
				} catch (error) {
					report(error);
				} finally {
					g.event = before;
					e._passive = false;
				}
			},
		});
		const original = (e: any) => n.dispatchEvent(e);
		let had: PropertyDescriptor | undefined,
			swapped = false;
		impl = {
			[INSIDE]: n.nodeType ? n : g,
			_getTheParent: () => (up(n) ? of(up(n)) : null),
			get _eventListeners() {
				const all: Record<string, any[]> = {};
				for (const [type, list] of n._l ?? [])
					all[type] = list.map((l: any) => listener(type, l.fn, l.capture, l));
				const on = n[`on${dispatching}`];
				if (typeof on === "function")
					(all[dispatching] ??= []).push(listener(dispatching, on, false));
				return all;
			},
			get dispatchEvent() {
				return original;
			},
			// A helper's own dispatch takes the node's place until the first one is put back.
			set dispatchEvent(fn: any) {
				if (swapped) {
					swapped = false;
					delete n.dispatchEvent;
					if (had) Object.defineProperty(n, "dispatchEvent", had);
				}
				if (fn === original) return;
				had = Object.getOwnPropertyDescriptor(n, "dispatchEvent");
				swapped = true;
				Object.defineProperty(n, "dispatchEvent", {
					configurable: true,
					writable: true,
					value: (e: any) => {
						dispatching = e.type;
						e._t = n;
						e._stop = e._now = false;
						e._busy = true;
						e._path = [];
						for (let at = n; at; at = up(at)) e._path.push(at);
						return Promise.resolve(fn.call(impl, inside(e))).finally(() => {
							e._busy = false;
							e.eventPhase = 0;
						});
					},
				});
			},
		};
		made.set(n, impl);
		return impl;
	};
	// Bun has the bytes of a blob in memory at once; Node has no way to read them without waiting.
	const bytes = (b: any) => ({
		get _buffer() {
			const read = peek?.(b.arrayBuffer());
			return read instanceof ArrayBuffer ? Bytes?.from(read) : undefined;
		},
	});

	Reflect.defineProperty(Object, "getOwnPropertySymbols", {
		configurable: true,
		writable: true,
		value: {
			getOwnPropertySymbols(o: any) {
				const node = o instanceof Node_;
				if (!node && !(o instanceof Blob_)) return symbols(o);
				if (!Object.hasOwn(o, INSIDE))
					Reflect.defineProperty(o, INSIDE, {
						configurable: true,
						value: node ? of(o) : bytes(o),
					});
				const others = symbols(o).filter((s) => s !== INSIDE);
				return Object.hasOwn(o, INSIDE) ? [INSIDE, ...others] : others;
			},
		}.getOwnPropertySymbols,
	});
}

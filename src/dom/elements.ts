// Trial: a small page for tests. Plain objects, no wrappers, no style sheets, no layout.
// It lends jsdom's window for addresses, storage and HTML parsing.
import { moreNames } from "./css-names.js";
import { takes, written } from "./css-values.js";

const g = globalThis as any;
const old = g.jsdom.window;
const oldDoc = old.document;
export const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const MATHML = "http://www.w3.org/1998/Math/MathML";
let version = 0;
let observing = 0;

// ---------- events
type L = {
	fn: any;
	capture: boolean;
	once: boolean;
	passive: boolean;
	gone?: boolean;
	at: number;
};
// Every kind of event anyone has ever listened for.
const heard: Set<string> = ((globalThis as any).__heard ??= new Set());
// Told when a page's own parts are asked for, and counts of what changed: for loaders that keep packages.
let touched: ((what: string) => void) | null = null;
g.__onTouch = (f: any) => {
	touched = f;
};
export const touch = (what: string) => touched?.(what);
// Custom elements, once a project has any.
let custom: any = null;
export const withCustom = (c: any) => {
	custom = c;
};
g.__marks = () => version;
// Listeners put on the document or the window, in order, with the file that did it when asked for: what a kept package needs again, and who left some behind.
let home: any[] | undefined,
	added: any[] = [],
	put: any[] = [],
	from: (() => string) | null = null;
// Stands where a listener was that has been taken away again: the list must not keep what it held on to.
const GONE = [null, "", null, null, undefined];
g.__added = () => added;
g.__put = () => put;
g.__putFrom = (f: any) => {
	from = f;
};
g.__left = () =>
	put.filter(([t, type, fn]) =>
		t?._l?.get(type)?.some((l: any) => l.fn === fn),
	);
g.__sizes = () => {
	let n = 0;
	for (const [o] of own) n += Reflect.ownKeys(o).length;
	return n;
};
class EventTarget_ {
	_l: Map<string, L[]> | undefined;
	addEventListener(type: string, fn: any, o?: any) {
		if (!fn) return;
		const capture = typeof o === "object" && o ? !!o.capture : !!o;
		const map = (this._l ??= new Map());
		const list = map.get(type);
		if (list?.some((l: any) => l.fn === fn && l.capture === capture)) return;
		// Read once, so that code can find out that it is known.
		const passive = typeof o === "object" && !!o?.passive;
		if (o?.signal?.aborted) return;
		const noted = this === document_ || this === windowTarget;
		// A new list each time, so that an event under way keeps the one it started with. The first is made
		// with its one entry: React gives each root over a hundred types, one listener each.
		const added = {
			fn,
			capture,
			once: !!o?.once,
			passive,
			at: noted ? put.length : -1,
		};
		map.set(type, list ? [...list, added] : [added]);
		heard.add(type);
		if (noted) put.push([this, type, fn, o, from?.()]);
		o?.signal?.addEventListener("abort", () =>
			this.removeEventListener(type, fn, o),
		);
	}
	removeEventListener(type: string, fn: any, o?: any) {
		const list = this._l?.get(type);
		if (!list) return;
		const capture = typeof o === "object" && o ? !!o.capture : !!o;
		const found = list.find((l) => l.fn === fn && l.capture === capture);
		if (!found) return;
		found.gone = true;
		if (found.at >= 0 && put[found.at]?.[2] === fn) put[found.at] = GONE;
		this._l!.set(
			type,
			list.filter((l) => l !== found),
		);
	}
	dispatchEvent(event: any): boolean {
		return dispatch(this, event);
	}
}
// Outside a shadow root its host stands for what is inside.
const seen = (n: any, from: any) => {
	while (n?.nodeType) {
		const r = n.getRootNode();
		if (!r._host || r === from || r.contains(from)) return n;
		n = r._host;
	}
	return n;
};
// Which `on…` properties are handlers, as on jsdom: 1 elements, the document and the window, 2 the document, 4 the window,
// 8 requests. Any other name is just a property, which no event calls.
const onBits = new Map<string, number>();
for (const [bit, names] of [
	[
		1,
		"abort auxclick beforeinput beforematch beforetoggle blur cancel canplay canplaythrough change click close contextlost contextmenu contextrestored copy cuechange cut dblclick drag dragend dragenter dragleave dragover dragstart drop durationchange emptied ended error focus formdata input invalid keydown keypress keyup load loadeddata loadedmetadata loadstart mousedown mouseenter mouseleave mousemove mouseout mouseover mouseup paste pause play playing progress ratechange reset resize scroll scrollend securitypolicyviolation seeked seeking select slotchange stalled submit suspend timeupdate toggle volumechange waiting webkitanimationend webkitanimationiteration webkitanimationstart webkittransitionend wheel touchstart touchend touchmove touchcancel pointerover pointerenter pointerdown pointermove pointerrawupdate pointerup pointercancel pointerout pointerleave gotpointercapture lostpointercapture",
	],
	[2, "readystatechange"],
	[
		4,
		"afterprint beforeprint beforeunload hashchange languagechange message messageerror offline online pagehide pageshow popstate rejectionhandled storage unhandledrejection unload",
	],
	[8, "abort error load loadstart progress loadend timeout readystatechange"],
] as const)
	for (const n of names.split(" ")) onBits.set(n, (onBits.get(n) ?? 0) | bit);
// These a listener of their own calls (see `slot`), so only a handler written as an attribute is left to do here.
const slotted = new Set(
	"beforematch beforetoggle contextlost contextrestored pointerrawupdate securitypolicyviolation webkitanimationend webkitanimationiteration webkitanimationstart webkittransitionend".split(
		" ",
	),
);
const handles = (target: any, type: string) => {
	const bits = onBits.get(type);
	if (!bits) return false;
	const node = target.nodeType;
	if (node === 1) return (bits & 1) !== 0;
	if (node === 9) return (bits & 3) !== 0;
	if (node) return false;
	if (target === windowTarget) return (bits & 5) !== 0;
	return (bits & 8) !== 0 && target._handlers === true;
};
// `"onclick"` for "click", one string per type: a name joined anew at every target is hashed anew at every read.
const onNames = new Map<string, string>();
const onName = (type: string) => {
	let name = onNames.get(type);
	if (name === undefined) onNames.set(type, (name = "on" + type));
	return name;
};
const run = (target: any, event: any, capture: boolean) => {
	if (event._deep) event._t = seen(event._path[0], target);
	// Focus moving within one shadow root is no news outside it.
	if (
		event._rel &&
		(event.relatedTarget = seen(event._rel, target)) === event.target &&
		target !== event._path[0]
	)
		return;
	const self = target === windowTarget ? g : target;
	const list: L[] | undefined = target._l?.get(event.type);
	if (list)
		for (const l of list) {
			if (l.capture !== capture || l.gone) continue;
			if (l.once) target.removeEventListener(event.type, l.fn, { capture });
			event._at = self;
			const before = g.event;
			g.event = event;
			// A passive listener cannot cancel the event.
			if (l.passive) event._passive = true;
			try {
				if (typeof l.fn === "function") l.fn.call(self, event);
				else l.fn.handleEvent(event);
			} catch (error) {
				report(error);
			} finally {
				g.event = before;
				if (l.passive) event._passive = false;
			}
			if (event._now) return;
		}
	if (!capture && handles(target, event.type)) {
		const name = onName(event.type);
		let on = target[name];
		// A handler written as an attribute, `<div onclick="…">`, as on jsdom with scripts switched on.
		if (
			on === null &&
			target._a?.has(name) &&
			!g.__noScripts &&
			!target._mute?.has(name)
		)
			on = written_(target, target._a.get(name));
		else if (
			(target.nodeType === 1 && slotted.has(event.type)) ||
			(target.nodeType === 9 &&
				(event.type === "readystatechange" || event.type.startsWith("webkit")))
		)
			return;
		if (typeof on !== "function") return;
		const before = g.event;
		g.event = event;
		try {
			event._at = self;
			if (on.call(self, event) === false) event.preventDefault();
		} catch (error) {
			report(error);
		} finally {
			g.event = before;
		}
	}
};
const handlers = new Map<string, Function | null>();
const written_ = (e: any, body: string): any => {
	let f = handlers.get(body);
	if (f === undefined) {
		try {
			f = new g.Function(
				"event",
				`with(this.ownerDocument||{}){with(this.form||{}){with(this){\n${body}\n}}}`,
			);
		} catch (error) {
			report(error);
			f = null;
		}
		handlers.set(body, f!);
	}
	return f;
};
export const report = (error: any) => {
	const e = new ErrorEvent_("error", {
		cancelable: true,
		error,
		message: error?.message,
	});
	dispatch(windowTarget, e);
	if (!e._pd)
		old._virtualConsole?.emit?.(
			"jsdomError",
			Object.assign(new Error(`Uncaught [${error}]`), {
				type: g.__jsdom < 27 ? "unhandled exception" : "unhandled-exception",
				cause: error,
				detail: error,
			}),
		);
};
const dispatch = (target: any, event: any) => {
	if (event._busy)
		throw new DOMException(
			"The event is already being dispatched.",
			"InvalidStateError",
		);
	event._busy = true;
	event._t = target;
	event._stop = event._now = false;
	const path: any[] = [target];
	let n = target;
	while (
		(n =
			(n._in && slotOf(n)) ||
			(n.parentNode ??
				(n._host &&
				(event.composed ||
					!target.getRootNode()._host ||
					target.getRootNode() !== n)
					? n._host
					: null)))
	)
		path.push(n);
	const top = path[path.length - 1];
	if (top.nodeType === 9 && top._win && event.type !== "load")
		path.push(top._win);
	event._path = path;
	event._deep = !!target.nodeType && !!shadows && !!target.getRootNode()._host;
	// The other element of a focus or mouse event is named the same way: from outside a shadow root, by its host.
	const other = shadows ? event.relatedTarget : null;
	event._rel =
		other?.nodeType &&
		(event._deep || other.getRootNode()._host) &&
		!Object.hasOwn(event, "relatedTarget")
			? other
			: null;
	// What an element does when clicked, unless a listener prevents it.
	let undo: any, active: any;
	if (event.type === "click" && event instanceof Mouse0_) {
		active = path.find((p) => p._activates?.());
		undo = active?._before?.();
	}
	for (let i = path.length - 1; i > 0 && !event._stop; i--) {
		event.eventPhase = 1;
		run(path[i], event, true);
	}
	if (!event._stop) {
		event.eventPhase = 2;
		run(target, event, true);
		if (!event._stop) run(target, event, false);
	}
	if (event.bubbles)
		for (let i = 1; i < path.length && !event._stop; i++) {
			event.eventPhase = 3;
			run(path[i], event, false);
		}
	event.eventPhase = 0;
	event._at = null;
	if (event._deep) event._t = seen(path[0], path[path.length - 1]);
	if (event._rel) {
		event.relatedTarget = seen(event._rel, path[path.length - 1]);
		event._rel = null;
	}
	event._busy = false;
	if (active) {
		if (event._pd) undo?.();
		else active._activate(event);
	}
	return !event._pd;
};
class Event_ {
	static NONE = 0;
	static CAPTURING_PHASE = 1;
	static AT_TARGET = 2;
	static BUBBLING_PHASE = 3;
	type: string;
	bubbles: boolean;
	cancelable: boolean;
	composed: boolean;
	_pd = false;
	_passive = false;
	timeStamp = performance.now();
	// On the class, so a test's own `target` set on the event wins.
	_t: any = null;
	get target() {
		return this._t === windowTarget ? g : this._t;
	}
	get srcElement() {
		return this.target;
	}
	// Kept apart, as `target` is: a `currentTarget` of the test's own set on the event does not stop its dispatch.
	_at: any = null;
	get currentTarget() {
		return this._at;
	}
	set currentTarget(v: any) {
		this._at = v;
	}
	eventPhase = 0;
	isTrusted = false;
	_stop = false;
	_now = false;
	_busy = false;
	_path: any[] = [];
	constructor(type: string, init: any = {}) {
		this.type = String(type);
		this.bubbles = !!init?.bubbles;
		this.cancelable = !!init?.cancelable;
		this.composed = !!init?.composed;
		const fill = (new.target as any)[FILL];
		if (fill) this._f = fill(init ?? {});
	}
	declare _f: any;
	preventDefault() {
		if (this.cancelable && !this._passive) this._pd = true;
	}
	get defaultPrevented() {
		return this._pd;
	}
	stopPropagation() {
		this._stop = true;
	}
	stopImmediatePropagation() {
		this._stop = this._now = true;
	}
	composedPath() {
		return this._busy
			? this._path.map((n) => (n === windowTarget ? g : n))
			: [];
	}
	initEvent(type: string, bubbles = false, cancelable = false) {
		this.type = type;
		this.bubbles = bubbles;
		this.cancelable = cancelable;
	}
	get returnValue() {
		return !this._pd;
	}
	set returnValue(v) {
		if (!v) this.preventDefault();
	}
	get cancelBubble() {
		return this._stop;
	}
	set cancelBubble(v) {
		if (v) this._stop = true;
	}
}
// What an event was made with is kept in one record, read through accessors on the class, where a browser has them: so a
// library that puts its own accessor on an event adds a property instead of turning one into another.
const FILL = Symbol("fill");
const kind = (Base: any, fill: (init: any) => any, own: string) => {
	const C = class extends Base {
		constructor(type: string, init: any = undefined) {
			super(type, init);
		}
	} as any;
	Object.defineProperty(C, FILL, { value: fill });
	for (const n of own.split(" "))
		Object.defineProperty(C.prototype, n, {
			enumerable: true,
			configurable: true,
			get() {
				return this._f[n];
			},
			set(v) {
				this._f[n] = v;
			},
		});
	return C;
};
// One list for all events that are given none, as a default.
const none0: any[] = [],
	none1: any[] = [],
	none2: any[] = [],
	none3: any[] = [];
const fillUIEvent = (i: any) => ({
	view: i.view ?? null,
	detail: i.detail ?? 0,
	which: i.which ?? 0,
});
const UIEvent_ = kind(Event_, fillUIEvent, "view detail which");
const fillMouse0 = (i: any) => ({
	view: i.view ?? null,
	detail: i.detail ?? 0,
	which: i.which ?? 0,
	altKey: i.altKey ?? false,
	ctrlKey: i.ctrlKey ?? false,
	metaKey: i.metaKey ?? false,
	shiftKey: i.shiftKey ?? false,
	screenX: i.screenX ?? 0,
	screenY: i.screenY ?? 0,
	clientX: i.clientX ?? 0,
	clientY: i.clientY ?? 0,
	x: i.x ?? 0,
	y: i.y ?? 0,
	pageX: i.pageX ?? 0,
	pageY: i.pageY ?? 0,
	offsetX: i.offsetX ?? 0,
	offsetY: i.offsetY ?? 0,
	movementX: i.movementX ?? 0,
	movementY: i.movementY ?? 0,
	button: i.button ?? 0,
	buttons: i.buttons ?? 0,
	relatedTarget: i.relatedTarget ?? null,
});
const Mouse0_ = kind(
	UIEvent_,
	fillMouse0,
	"altKey ctrlKey metaKey shiftKey screenX screenY clientX clientY x y pageX pageY offsetX offsetY movementX movementY button buttons relatedTarget",
);
// Where it happened on the page follows from where it happened in the window.
const MouseEvent_: any = {
	MouseEvent: class extends Mouse0_ {
		constructor(type: string, init?: any) {
			super(type, init);
			const e = this as any;
			e.x = e.clientX;
			e.y = e.clientY;
			e.pageX = e.offsetX = e.clientX + (g.scrollX || 0);
			e.pageY = e.offsetY = e.clientY + (g.scrollY || 0);
		}
	},
}.MouseEvent;
MouseEvent_.prototype.getModifierState = function (k: string) {
	return !!this[
		{ Alt: "altKey", Control: "ctrlKey", Meta: "metaKey", Shift: "shiftKey" }[
			k
		] as string
	];
};
const fillKey0 = (i: any) => ({
	view: i.view ?? null,
	detail: i.detail ?? 0,
	which: i.which ?? 0,
	altKey: i.altKey ?? false,
	ctrlKey: i.ctrlKey ?? false,
	metaKey: i.metaKey ?? false,
	shiftKey: i.shiftKey ?? false,
	key: i.key ?? "",
	code: i.code ?? "",
	location: i.location ?? 0,
	repeat: i.repeat ?? false,
	isComposing: i.isComposing ?? false,
});
const Key0_ = kind(
	UIEvent_,
	fillKey0,
	"altKey ctrlKey metaKey shiftKey key code location repeat isComposing",
);
const KeyboardEvent_: any = class extends Key0_ {
	constructor(type: string, init: any = {}) {
		super(type, init);
		(this as any)._charCode = init?.charCode ?? 0;
		(this as any)._keyCode = init?.keyCode ?? 0;
	}
};
// Found on the class, where a test may look for them or put its own.
for (const k of ["charCode", "keyCode"])
	Object.defineProperty(KeyboardEvent_.prototype, k, {
		configurable: true,
		enumerable: true,
		get() {
			return this[`_${k}`];
		},
		set(v) {
			this[`_${k}`] = v;
		},
	});
KeyboardEvent_.prototype.getModifierState = g.__modifiers =
	MouseEvent_.prototype.getModifierState;
const fillErrorEvent = (i: any) => ({
	message: i.message ?? "",
	filename: i.filename ?? "",
	lineno: i.lineno ?? 0,
	colno: i.colno ?? 0,
	error: i.error ?? null,
});
const ErrorEvent_ = kind(
	Event_,
	fillErrorEvent,
	"message filename lineno colno error",
);
const fillPointerEvent = (i: any) => ({
	view: i.view ?? null,
	detail: i.detail ?? 0,
	which: i.which ?? 0,
	altKey: i.altKey ?? false,
	ctrlKey: i.ctrlKey ?? false,
	metaKey: i.metaKey ?? false,
	shiftKey: i.shiftKey ?? false,
	screenX: i.screenX ?? 0,
	screenY: i.screenY ?? 0,
	clientX: i.clientX ?? 0,
	clientY: i.clientY ?? 0,
	x: i.x ?? 0,
	y: i.y ?? 0,
	pageX: i.pageX ?? 0,
	pageY: i.pageY ?? 0,
	offsetX: i.offsetX ?? 0,
	offsetY: i.offsetY ?? 0,
	movementX: i.movementX ?? 0,
	movementY: i.movementY ?? 0,
	button: i.button ?? 0,
	buttons: i.buttons ?? 0,
	relatedTarget: i.relatedTarget ?? null,
	pointerId: i.pointerId ?? 0,
	width: i.width ?? 1,
	height: i.height ?? 1,
	pressure: i.pressure ?? 0,
	tangentialPressure: i.tangentialPressure ?? 0,
	tiltX: i.tiltX ?? 0,
	tiltY: i.tiltY ?? 0,
	twist: i.twist ?? 0,
	pointerType: i.pointerType ?? "",
	isPrimary: i.isPrimary ?? false,
});
const fillWheelEvent = (i: any) => ({
	view: i.view ?? null,
	detail: i.detail ?? 0,
	which: i.which ?? 0,
	altKey: i.altKey ?? false,
	ctrlKey: i.ctrlKey ?? false,
	metaKey: i.metaKey ?? false,
	shiftKey: i.shiftKey ?? false,
	screenX: i.screenX ?? 0,
	screenY: i.screenY ?? 0,
	clientX: i.clientX ?? 0,
	clientY: i.clientY ?? 0,
	x: i.x ?? 0,
	y: i.y ?? 0,
	pageX: i.pageX ?? 0,
	pageY: i.pageY ?? 0,
	offsetX: i.offsetX ?? 0,
	offsetY: i.offsetY ?? 0,
	movementX: i.movementX ?? 0,
	movementY: i.movementY ?? 0,
	button: i.button ?? 0,
	buttons: i.buttons ?? 0,
	relatedTarget: i.relatedTarget ?? null,
	deltaX: i.deltaX ?? 0,
	deltaY: i.deltaY ?? 0,
	deltaZ: i.deltaZ ?? 0,
	deltaMode: i.deltaMode ?? 0,
});
const fillFocusEvent = (i: any) => ({
	view: i.view ?? null,
	detail: i.detail ?? 0,
	which: i.which ?? 0,
	relatedTarget: i.relatedTarget ?? null,
});
const fillInputEvent = (i: any) => ({
	view: i.view ?? null,
	detail: i.detail ?? 0,
	which: i.which ?? 0,
	data: i.data ?? null,
	isComposing: i.isComposing ?? false,
	inputType: i.inputType ?? "",
});
const fillCompositionEvent = (i: any) => ({
	view: i.view ?? null,
	detail: i.detail ?? 0,
	which: i.which ?? 0,
	data: i.data ?? "",
});
const fillCustomEvent = (i: any) => ({
	detail: i.detail ?? null,
});
const fillTouchEvent = (i: any) => ({
	view: i.view ?? null,
	detail: i.detail ?? 0,
	which: i.which ?? 0,
	altKey: i.altKey ?? false,
	ctrlKey: i.ctrlKey ?? false,
	metaKey: i.metaKey ?? false,
	shiftKey: i.shiftKey ?? false,
	touches: i.touches ?? none0,
	targetTouches: i.targetTouches ?? none1,
	changedTouches: i.changedTouches ?? none2,
});
const fillSubmitEvent = (i: any) => ({
	submitter: i.submitter ?? null,
});
const fillAnimationEvent = (i: any) => ({
	animationName: i.animationName ?? "",
	elapsedTime: i.elapsedTime ?? 0,
	pseudoElement: i.pseudoElement ?? "",
});
const fillProgressEvent = (i: any) => ({
	lengthComputable: i.lengthComputable ?? false,
	loaded: i.loaded ?? 0,
	total: i.total ?? 0,
});
const fillMessageEvent = (i: any) => ({
	data: i.data ?? null,
	origin: i.origin ?? "",
	lastEventId: i.lastEventId ?? "",
	source: i.source ?? null,
	ports: i.ports ?? none3,
});
const fillPopStateEvent = (i: any) => ({
	state: i.state ?? null,
});
const fillStorageEvent = (i: any) => ({
	key: i.key ?? null,
	oldValue: i.oldValue ?? null,
	newValue: i.newValue ?? null,
	url: i.url ?? "",
	storageArea: i.storageArea ?? null,
});
const fillHashChangeEvent = (i: any) => ({
	oldURL: i.oldURL ?? "",
	newURL: i.newURL ?? "",
});
const fillPageTransitionEvent = (i: any) => ({
	persisted: i.persisted ?? false,
});
const events: Record<string, any> = {
	Event: Event_,
	UIEvent: UIEvent_,
	MouseEvent: MouseEvent_,
	KeyboardEvent: KeyboardEvent_,
	ErrorEvent: ErrorEvent_,
	PointerEvent: kind(
		MouseEvent_,
		fillPointerEvent,
		"pointerId width height pressure tangentialPressure tiltX tiltY twist pointerType isPrimary",
	),
	WheelEvent: kind(
		MouseEvent_,
		fillWheelEvent,
		"deltaX deltaY deltaZ deltaMode",
	),
	FocusEvent: kind(UIEvent_, fillFocusEvent, "relatedTarget"),
	InputEvent: kind(UIEvent_, fillInputEvent, "data isComposing inputType"),
	CompositionEvent: kind(UIEvent_, fillCompositionEvent, "data"),
	CustomEvent: kind(Event_, fillCustomEvent, "detail"),
	TouchEvent: kind(
		UIEvent_,
		fillTouchEvent,
		"altKey ctrlKey metaKey shiftKey touches targetTouches changedTouches",
	),
	SubmitEvent: kind(Event_, fillSubmitEvent, "submitter"),
	AnimationEvent: kind(
		Event_,
		fillAnimationEvent,
		"animationName elapsedTime pseudoElement",
	),
	ProgressEvent: kind(
		Event_,
		fillProgressEvent,
		"lengthComputable loaded total",
	),
	MessageEvent: kind(
		Event_,
		fillMessageEvent,
		"data origin lastEventId source ports",
	),
	PopStateEvent: kind(Event_, fillPopStateEvent, "state"),
	StorageEvent: kind(
		Event_,
		fillStorageEvent,
		"key oldValue newValue url storageArea",
	),
	HashChangeEvent: kind(Event_, fillHashChangeEvent, "oldURL newURL"),
	PageTransitionEvent: kind(Event_, fillPageTransitionEvent, "persisted"),
};
events.CustomEvent.prototype.initCustomEvent = function (
	type: string,
	b: boolean,
	c: boolean,
	detail: any,
) {
	this.initEvent(type, b, c);
	this.detail = detail;
};
for (const n of Object.keys(events))
	Object.defineProperty(events[n], "name", { value: n });

// ---------- observers
class MutationObserver_ {
	_t: [any, any][] = [];
	_q: any[] = [];
	_booked = false;
	constructor(public _cb: any) {}
	observe(target: any, options: any) {
		if (!this._t.length) {
			observers.add(this);
			observing++;
		}
		// What the options say now, as the standard has it: a later change to the object is no news to the observer.
		const names = options.attributeFilter;
		const opt = {
			childList: !!options.childList,
			attributes: !!(options.attributes ?? !!names),
			characterData: !!options.characterData,
			subtree: !!options.subtree,
			attributeFilter: names ? [...names] : null,
		};
		this._t = [...this._t.filter(([t]) => t !== target), [target, opt]];
		wanted = null;
	}
	disconnect() {
		if (observers.delete(this)) observing--;
		this._t = [];
		this._q = [];
		wanted = null;
	}
	takeRecords() {
		return this._q.splice(0);
	}
}
const observers = new Set<MutationObserver_>();
// Every change to the tree comes to `notify`, and most are news to nobody: for each kind of change, who asked for it, and for
// attributes every name somebody wants (or all). Made at the first change after an observer came or went.
type Want = { o: MutationObserver_; t: any; opt: any };
let wanted: {
	childList: Want[];
	attributes: Want[];
	characterData: Want[];
	names: Set<string> | null;
} | null = null;
const sort = () => {
	const w = {
		childList: [] as Want[],
		attributes: [] as Want[],
		characterData: [] as Want[],
		names: new Set<string>() as Set<string> | null,
	};
	for (const o of observers)
		for (const [t, opt] of o._t) {
			const want = { o, t, opt };
			if (opt.childList) w.childList.push(want);
			if (opt.characterData) w.characterData.push(want);
			if (!opt.attributes) continue;
			w.attributes.push(want);
			if (!opt.attributeFilter) w.names = null;
			else for (const n of opt.attributeFilter) w.names?.add(n);
		}
	return w;
};
const none: any[] = [];
const notify = (
	type: "childList" | "attributes" | "characterData",
	target: any,
	addedNodes: any,
	removedNodes: any,
	previousSibling: any,
	nextSibling: any,
	attributeName: any,
	oldValue: any,
) => {
	const w = (wanted ??= sort());
	const list = w[type];
	if (!list.length) return;
	const named = type === "attributes" && !!attributeName;
	if (named && w.names && !w.names.has(attributeName)) return;
	let told: MutationObserver_ | undefined;
	// (By number: there are one or two.)
	for (let i = 0; i < list.length; i++) {
		const { o, t, opt } = list[i];
		if (
			o === told ||
			(named &&
				opt.attributeFilter &&
				!opt.attributeFilter.includes(attributeName))
		)
			continue;
		if (t !== target && !(opt.subtree && t.contains(target))) continue;
		told = o;
		o._q.push({
			type,
			target,
			addedNodes,
			removedNodes,
			previousSibling,
			nextSibling,
			attributeName,
			oldValue,
		});
		if (!o._booked) {
			o._booked = true;
			queueMicrotask(() => {
				o._booked = false;
				const q = o.takeRecords();
				if (q.length) o._cb(q, o);
			});
		}
	}
};

// ---------- nodes
// The lists a page gives out. No arrays: `querySelectorAll("a").map` is a mistake here too.
class List_ {
	[i: number]: any;
	#length = 0;
	get length() {
		return this.#length;
	}
	item(i: number) {
		return this[i] ?? null;
	}
	_fill(items: ArrayLike<any>) {
		for (let i = 0; i < items.length; i++) this[i] = items[i];
		this.#length = items.length;
		return this as any;
	}
	_refill(items: any[]) {
		for (let i = items.length; i < this.#length; i++) delete this[i];
		this._fill(items);
	}
	_add(x: any) {
		this[this.#length++] = x;
	}
	_drop() {
		delete this[--this.#length];
	}
	declare [Symbol.iterator]: () => IterableIterator<any>;
}
class NodeList_ extends List_ {}
class HTMLCollection_ extends List_ {
	namedItem(n: string) {
		for (const e of this)
			if (e.id === n || e.getAttribute("name") === n) return e;
		return null;
	}
}
for (const [C, name, methods] of [
	[NodeList_, "NodeList", ["forEach", "entries", "keys", "values"]],
	[HTMLCollection_, "HTMLCollection", []],
] as const) {
	for (const k of [...methods, Symbol.iterator])
		Object.defineProperty(C.prototype, k, {
			value: Array.prototype[k as any],
			configurable: true,
			writable: true,
		});
	Object.defineProperty(C, "name", { value: name });
	Object.defineProperty(C.prototype, Symbol.toStringTag, {
		value: name,
		configurable: true,
	});
}
const list = (items: ArrayLike<any>): any => new NodeList_()._fill(items);
const collection = (items: ArrayLike<any>): any =>
	new HTMLCollection_()._fill(items);
const indexIn = (l: any, e: any): number => Array.prototype.indexOf.call(l, e);
class Node_ extends EventTarget_ {
	parentNode: any = null;
	firstChild: any = null;
	lastChild: any = null;
	nextSibling: any = null;
	previousSibling: any = null;
	ownerDocument: any = document_;
	declare nodeType: number;
	declare _in: boolean;
	get parentElement() {
		const p = this.parentNode;
		return p && p.nodeType === 1 ? p : null;
	}
	// Both lists are live, as in a browser: whoever holds one sees what comes and goes.
	get childNodes() {
		return ((this as any)._cl ??= list(childrenOf(this, false)));
	}
	get isConnected() {
		let n: any = this;
		while (n.parentNode || n._host) n = n.parentNode ?? n._host;
		return n.nodeType === 9;
	}
	getRootNode(o?: any) {
		let n: any = this;
		while (n.parentNode || (o?.composed && n._host))
			n = n.parentNode ?? n._host;
		return n;
	}
	hasChildNodes() {
		return !!this.firstChild;
	}
	contains(n: any) {
		for (; n; n = n.parentNode) if (n === this) return true;
		return false;
	}
	get nodeValue(): any {
		return null;
	}
	set nodeValue(_v) {}
	get textContent(): any {
		let s = "";
		for (let c = this.firstChild; c; c = c.nextSibling)
			if (c.nodeType !== 8) s += c.textContent;
		return s;
	}
	set textContent(v: any) {
		clear(this);
		if (v != null && v !== "") this._insert(new Text_(String(v)), null);
	}
	appendChild(n: any) {
		return this._insert(n, null);
	}
	insertBefore(n: any, ref: any) {
		return this._insert(n, ref ?? null); // `undefined` is null to a browser
	}
	_insert(n: any, ref: any): any {
		if (!(n instanceof Node_)) {
			if (n?.ownerDocument && n.nodeType) n = convert(n);
			if (!(n instanceof Node_))
				throw new TypeError(
					"Failed to execute 'insertBefore' on 'Node': parameter 1 is not of type 'Node'.",
				);
		}
		if (ref && ref.parentNode !== this)
			throw new DOMException(
				"The node before which the new node is to be inserted is not a child of this node.",
				"NotFoundError",
			);
		if (n.nodeType === 11) {
			while (n.firstChild) this._insert(n.firstChild, ref);
			return n;
		}
		if (n === ref) ref = n.nextSibling;
		if (n.firstChild ? n.contains(this) : n === this)
			throw new DOMException(
				"The operation would yield an incorrect node tree.",
				"HierarchyRequestError",
			);
		if (n.parentNode) unlink(n);
		const doc = this.nodeType === 9 ? this : this.ownerDocument;
		const was = custom && doc && n.ownerDocument;
		if (n.ownerDocument !== doc && doc) {
			n.ownerDocument = doc;
			walk(n, (e: any) => (e.ownerDocument = doc));
		}
		n.parentNode = this;
		if (shadows) n._in = !!(this as any)._shadow;
		const prev = ref ? ref.previousSibling : this.lastChild;
		n.previousSibling = prev;
		n.nextSibling = ref;
		if (prev) prev.nextSibling = n;
		else this.firstChild = n;
		if (ref) ref.previousSibling = n;
		else this.lastChild = n;
		if ((this as any)._cl || (this as any)._ch) came(this, n);
		version++;
		if (from && home && (this === home[1] || this === home[2]))
			added.push([n, from()]);
		if (observing)
			notify("childList", this, list([n]), none, prev, ref, null, null);
		if (custom) {
			if (was && was !== doc) custom.adopted(n, was, doc);
			custom.connected(n);
		}
		if (scripts && n.nodeType === 1) runScripts(n);
		if (iframes && n.nodeType === 1) loadFrames(n);
		return n;
	}
	removeChild(n: any) {
		if (n?.parentNode !== this)
			throw new DOMException(
				"The node to be removed is not a child of this node.",
				"NotFoundError",
			);
		unlink(n);
		return n;
	}
	replaceChild(n: any, o: any) {
		const next = o.nextSibling;
		this.removeChild(o);
		this._insert(n, next === n ? n.nextSibling : next);
		return o;
	}
	remove() {
		if (this.parentNode) unlink(this);
	}
	before(...ns: any[]) {
		for (const n of ns) this.parentNode?._insert(toNode(n), this);
	}
	after(...ns: any[]) {
		const next = this.nextSibling;
		for (const n of ns) this.parentNode?._insert(toNode(n), next);
	}
	replaceWith(...ns: any[]) {
		this.before(...ns);
		this.remove();
	}
	append(...ns: any[]) {
		for (const n of ns) this._insert(toNode(n), null);
	}
	prepend(...ns: any[]) {
		const f = this.firstChild;
		for (const n of ns) this._insert(toNode(n), f);
	}
	replaceChildren(...ns: any[]) {
		clear(this);
		this.append(...ns);
	}
	cloneNode(deep = false) {
		const c = (this as any)._clone();
		if (deep)
			for (let k = this.firstChild; k; k = k.nextSibling)
				c.appendChild(k.cloneNode(true));
		if (custom && c.nodeType === 1) custom.upgrade(c);
		return c;
	}
	isSameNode(n: any) {
		return n === this;
	}
	isEqualNode(n: any) {
		return n === this || (!!n && serialize(n) === serialize(this));
	}
	normalize() {
		for (let c = this.firstChild; c; ) {
			const next = c.nextSibling;
			if (c.nodeType === 3) {
				if (!c.data) unlink(c);
				else if (next?.nodeType === 3) {
					c.data += next.data;
					unlink(next);
					continue;
				}
			} else c.normalize();
			c = next;
		}
	}
	compareDocumentPosition(other: any) {
		if (other === this) return 0;
		const up = (n: any) => {
			const p = [];
			for (; n; n = n.parentNode) p.unshift(n);
			return p;
		};
		const a = up(this),
			b = up(other);
		if (a[0] !== b[0]) return 1 | 32 | 4;
		let i = 0;
		while (i < a.length && i < b.length && a[i] === b[i]) i++;
		if (i === a.length) return 16 | 4;
		if (i === b.length) return 8 | 2;
		for (let n = a[i].nextSibling; n; n = n.nextSibling)
			if (n === b[i]) return 4;
		return 2;
	}
	get baseURI() {
		return old.location.href;
	}
	get children() {
		return ((this as any)._ch ??= collection(childrenOf(this, true)));
	}
	get childElementCount() {
		return this.children.length;
	}
	get firstElementChild() {
		let c = this.firstChild;
		while (c && c.nodeType !== 1) c = c.nextSibling;
		return c;
	}
	get lastElementChild() {
		let c = this.lastChild;
		while (c && c.nodeType !== 1) c = c.previousSibling;
		return c;
	}
	get nextElementSibling() {
		let c = this.nextSibling;
		while (c && c.nodeType !== 1) c = c.nextSibling;
		return c;
	}
	get previousElementSibling() {
		let c = this.previousSibling;
		while (c && c.nodeType !== 1) c = c.previousSibling;
		return c;
	}
	querySelectorAll(s: string) {
		const o: any[] = [];
		if (s === "*")
			walk(this, (e) => {
				o.push(e);
			});
		else {
			const m = compile(s);
			walk(this, (e) => {
				if (m(e, this)) o.push(e);
			});
		}
		return list(o);
	}
	querySelector(s: string) {
		const m = compile(s);
		return first(this, (e) => m(e, this));
	}
	getElementsByTagName(t: string) {
		t = t.toLowerCase();
		const o: any[] = [];
		walk(this, (e) => {
			if (t === "*" || e.localName === t) o.push(e);
		});
		return collection(o);
	}
	getElementsByClassName(c: string) {
		return collection(
			this.querySelectorAll(
				c
					.trim()
					.split(/\s+/)
					.map((x) => "." + x)
					.join(""),
			),
		);
	}
}
const types = {
	ELEMENT_NODE: 1,
	ATTRIBUTE_NODE: 2,
	TEXT_NODE: 3,
	CDATA_SECTION_NODE: 4,
	PROCESSING_INSTRUCTION_NODE: 7,
	COMMENT_NODE: 8,
	DOCUMENT_NODE: 9,
	DOCUMENT_TYPE_NODE: 10,
	DOCUMENT_FRAGMENT_NODE: 11,
	DOCUMENT_POSITION_DISCONNECTED: 1,
	DOCUMENT_POSITION_PRECEDING: 2,
	DOCUMENT_POSITION_FOLLOWING: 4,
	DOCUMENT_POSITION_CONTAINS: 8,
	DOCUMENT_POSITION_CONTAINED_BY: 16,
};
Object.assign(Node_, types);
Object.assign(Node_.prototype, types);
// What code that lists a node's fields may see: only what others put there, as with a browser's nodes.
const ownKeys = Object.keys;
let inside: Set<string> | undefined;
const listed = (o: any) => {
	const k = ownKeys(o);
	// (Almost all are plain objects and arrays: told apart by one question instead of two walks up the prototypes.)
	const proto = Object.getPrototypeOf(o);
	if (proto === Object.prototype || proto === Array.prototype) return k;
	if (!(o instanceof EventTarget_ || o instanceof Event_)) return k;
	if (o instanceof Event_) return k.filter((x) => x === "isTrusted");
	inside ??= new Set([
		"_l",
		"_v",
		"_c",
		"_al",
		"_cl",
		"_ch",
		"_files",
		"_valid",
		"_nodes",
		"_from",
		"_to",
		"_custom",
		"_same",
		"_sel",
		"_none",
		"_doc",
		"_sheet",
		"_d",
		"_in",
		"_win",
		"indeterminate",
		"naturalWidth",
		"naturalHeight",
		"width",
		"height",
		"sheet",
		"content",
		...ownKeys(document_),
		...ownKeys(make("div")),
		...ownKeys(new ShadowRoot_()),
	]);
	return k.filter((x) => !inside!.has(x));
};
// A compiled program locks Object.keys. Whoever builds one points its matchers and printers to __keys instead.
Object.defineProperty(g, "__keys", {
	value: listed,
	configurable: true,
	writable: true,
});
try {
	Object.keys = listed;
} catch {}
const toNode = (n: any) => (n instanceof Node_ ? n : new Text_(String(n)));
const unlink = (n: any) => {
	const p = n.parentNode,
		a = n.previousSibling,
		b = n.nextSibling,
		there = custom && n.isConnected;
	if (a) a.nextSibling = b;
	else p.firstChild = b;
	if (b) b.previousSibling = a;
	else p.lastChild = a;
	n.parentNode = n.nextSibling = n.previousSibling = null;
	if (p._cl || p._ch) went(p, n);
	version++;
	const doc = n.ownerDocument ?? document_;
	if (doc._active && holds(n, doc._active)) doc._active = null;
	if (observing) notify("childList", p, none, list([n]), a, b, null, null);
	if (there) custom.disconnected(n);
};
const holds = (n: any, x: any) => {
	for (; x; x = x.parentNode ?? x._host) if (x === n) return true;
	return false;
};
const childrenOf = (p: any, elements: boolean) => {
	const all: any[] = [];
	for (let c = p.firstChild; c; c = c.nextSibling)
		if (!elements || c.nodeType === 1) all.push(c);
	return all;
};
// The lists already given out follow the tree. A node that came or went at the end is one entry; anywhere else, all are
// listed again.
const came = (p: any, n: any) => {
	const last = !n.nextSibling;
	if (p._cl) last ? p._cl._add(n) : p._cl._refill(childrenOf(p, false));
	if (p._ch && n.nodeType === 1)
		last ? p._ch._add(n) : p._ch._refill(childrenOf(p, true));
};
const went = (p: any, n: any) => {
	if (p === emptying) return;
	const all = p._cl,
		els = p._ch;
	if (all)
		all[all.length - 1] === n ? all._drop() : all._refill(childrenOf(p, false));
	if (els && n.nodeType === 1)
		els[els.length - 1] === n ? els._drop() : els._refill(childrenOf(p, true));
};
// Emptied from the front, held lists would be made again at every step: they are emptied first, which is also what a custom
// element's callbacks see in a browser, and left alone until the last child is out.
let emptying: any = null;
const clear = (n: any) => {
	if (n._cl || n._ch) {
		n._cl?._refill([]);
		n._ch?._refill([]);
	} else {
		while (n.firstChild) unlink(n.firstChild);
		return;
	}
	const outer = emptying;
	emptying = n;
	try {
		while (n.firstChild) unlink(n.firstChild);
	} finally {
		emptying = outer;
		// what a callback put in meanwhile, or what is left if one threw
		if (n._cl?.length || n.firstChild) n._cl?._refill(childrenOf(n, false));
		if (n._ch?.length || n.firstChild) n._ch?._refill(childrenOf(n, true));
	}
};
export const walk = (root: any, f: (e: any) => void) => {
	let n = root.firstChild;
	while (n) {
		if (n.nodeType === 1) f(n);
		if (n.firstChild) {
			n = n.firstChild;
			continue;
		}
		while (n && !n.nextSibling) {
			n = n.parentNode;
			if (n === root || !n) return;
		}
		n = n.nextSibling;
	}
};
const first = (root: any, f: (e: any) => boolean) => {
	let n = root.firstChild;
	while (n) {
		if (n.nodeType === 1 && f(n)) return n;
		if (n.firstChild) {
			n = n.firstChild;
			continue;
		}
		while (n && !n.nextSibling) {
			n = n.parentNode;
			if (n === root || !n) return null;
		}
		n = n.nextSibling;
	}
	return null;
};
class CharacterData_ extends Node_ {
	_insert(): never {
		throw new DOMException(
			`Node can't be inserted in a ${(this as any).nodeName} parent.`,
			"HierarchyRequestError",
		);
	}
	_d: string;
	constructor(d = "") {
		super();
		this._d = String(d);
	}
	get data() {
		return this._d;
	}
	set data(v: any) {
		const oldValue = this._d;
		this._d = v == null ? "" : String(v);
		version++;
		if (observing)
			notify("characterData", this, none, none, null, null, null, oldValue);
	}
	get nodeValue() {
		return this._d;
	}
	set nodeValue(v) {
		this.data = v;
	}
	get textContent() {
		return this._d;
	}
	set textContent(v) {
		this.data = v;
	}
	get length() {
		return this._d.length;
	}
	substringData(a: number, n: number) {
		return this._d.slice(a, a + n);
	}
	appendData(s: string) {
		this.data = this._d + s;
	}
	insertData(i: number, s: string) {
		this.data = this._d.slice(0, i) + s + this._d.slice(i);
	}
	deleteData(i: number, n: number) {
		this.data = this._d.slice(0, i) + this._d.slice(i + n);
	}
	replaceData(i: number, n: number, s: string) {
		this.data = this._d.slice(0, i) + s + this._d.slice(i + n);
	}
}
class Text_ extends CharacterData_ {
	_clone() {
		return new Text_(this._d);
	}
	get wholeText() {
		return this._d;
	}
	splitText(i: number) {
		const t = new Text_(this._d.slice(i));
		this.data = this._d.slice(0, i);
		this.parentNode?._insert(t, this.nextSibling);
		return t;
	}
}
Object.assign(Text_.prototype, { nodeType: 3, nodeName: "#text" });
class Comment_ extends CharacterData_ {
	_clone() {
		return new Comment_(this._d);
	}
}
Object.assign(Comment_.prototype, { nodeType: 8, nodeName: "#comment" });
class DocumentFragment_ extends Node_ {
	_clone() {
		return new DocumentFragment_();
	}
	getElementById(id: string) {
		return first(this, (e) => e.id === id);
	}
}
Object.assign(DocumentFragment_.prototype, {
	nodeType: 11,
	nodeName: "#document-fragment",
});
class ShadowRoot_ extends DocumentFragment_ {
	_host: any;
	mode = "open";
	get host() {
		return this._host;
	}
	get innerHTML() {
		return inner(this);
	}
	set innerHTML(h: string) {
		setInner(this, h);
	}
	get activeElement() {
		const a = (this.ownerDocument ?? document_)._active;
		for (let n = a; n; n = n.getRootNode()._host)
			if (n.getRootNode() === this) return n;
		return null;
	}
}

// ---------- inline styles, and the little of computed style that tests ask about
const dash = (n: string) =>
	n.startsWith("--")
		? n
		: n
				.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())
				.replace(/^(webkit|moz|ms)-/, "-$1-");
const sides = /^(margin|padding)$/;
const lengths =
		/^(top|right|bottom|left|width|height|(min|max)-(width|height)|(margin|padding)(-(top|right|bottom|left))?|border(-width)?)$/,
	colours = /(^|-)color$|^background$|^border/;
const hex = (h: string) => {
	const f = h.length < 5 ? [...h].map((c) => c + c).join("") : h,
		[r, g_, b, a] = [0, 2, 4, 6].map((i) => parseInt(f.slice(i, i + 2), 16));
	return f.length === 8
		? `rgba(${r}, ${g_}, ${b}, ${+(a! / 255).toFixed(3)})`
		: `rgb(${r}, ${g_}, ${b})`;
};
const css = (k: string, v: string): string =>
	k.startsWith("--")
		? v
		: tidy(
				k,
				v.includes("url(")
					? v
							.trim()
							.replace(
								/url\(\s*(?:'([^']*)'|([^"'()\s][^()\s]*))\s*\)/g,
								(_, a, b) => `url("${a ?? b}")`,
							)
					: v.trim(),
			);
const tidy = (k: string, v: string) =>
	v === "0" && lengths.test(k)
		? "0px"
		: v.includes("#") &&
				colours.test(k) &&
				!(g.__jsdom < 22 && k.startsWith("border"))
			? v.replace(/#([\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})(?![\w-])/gi, (_, h) =>
					hex(h),
				)
			: /\.\d*0(?!\d)/.test(v) && lengths.test(k)
				? v.replace(
						/(\d)(\.\d*?)0+(?!\d)/g,
						(_, n, f) => n + (f === "." ? "" : f),
					)
				: v.includes("rgb") && colours.test(k)
					? v.replace(/rgba?\([^)]*\)/g, (c) => c.replace(/\s*,\s*/g, ", "))
					: v;
// Setting the short form replaces what was set for its parts.
const four = (n: string) =>
	["top", "right", "bottom", "left"].map((x) => `${n}-${x}`);
const shorthand: Record<string, string[]> = {
	overflow: ["overflow-x", "overflow-y"],
	margin: four("margin"),
	padding: four("padding"),
	"scroll-margin": four("scroll-margin"),
	"scroll-padding": four("scroll-padding"),
	inset: ["top", "right", "bottom", "left"],
	border: ["border-width", "border-style", "border-color", ...four("border")],
	flex: ["flex-grow", "flex-shrink", "flex-basis"],
	background: ["color", "image", "position", "size", "repeat"].map(
		(x) => "background-" + x,
	),
	transition: ["property", "duration", "delay", "timing-function"].map(
		(x) => "transition-" + x,
	),
	animation: ["name", "duration", "delay"].map((x) => "animation-" + x),
	outline: ["width", "style", "color"].map((x) => "outline-" + x),
};
// A text of styles cut at each `;`, but not at one in a string, in brackets or after a backslash. Comments go.
const declarations = (t: string) => {
	const out: string[] = [];
	let part = "",
		quote = "",
		depth = 0,
		from = 0;
	for (let i = 0; i < t.length; i++) {
		const c = t[i]!;
		if (c === "\\") i++;
		else if (quote) {
			if (c === quote) quote = "";
		} else if (c === '"' || c === "'") quote = c;
		else if (c === "/" && t[i + 1] === "*") {
			const end = t.indexOf("*/", i + 2);
			part += t.slice(from, i);
			from = end < 0 ? t.length : end + 2;
			i = from - 1;
		} else if (c === "(") depth++;
		else if (c === ")") depth--;
		else if (c === ";" && depth <= 0) {
			out.push(part + t.slice(from, i));
			part = "";
			from = i + 1;
		}
	}
	out.push(part + t.slice(from));
	return out;
};
const sideOf =
	/^(margin|padding|scroll-margin|scroll-padding)-(top|right|bottom|left)$/;
class Style_ {
	_m = new Map<string, string>();
	_p: Set<string> | undefined;
	// As jsdom: the text written right after `setProperty(…, "important")` leaves that one "!important" out.
	_q: string | undefined;
	_raw: string | undefined; // the text it was given, as long as nothing changed it
	constructor(public _e: any) {}
	// `asProperty`: assigned as `style.gridArea = …`, where the rest is `setProperty` or a text of styles.
	_set(
		k: string,
		v: any,
		important = false,
		byName = false,
		asProperty = false,
	) {
		this._q = byName && important ? k : undefined;
		if (v === null || v === undefined || v === "") {
			this._raw = undefined;
			// Taking one side away from all four leaves the other three.
			const side = sideOf.exec(k);
			if (side && this._m.has(side[1]!)) {
				const four = ["top", "right", "bottom", "left"].map(
					(s) => `${side[1]}-${s}`,
				);
				const values = four.map((n) => this.getPropertyValue(n));
				this._m.delete(side[1]!);
				for (let i = 0; i < 4; i++) this._m.set(four[i]!, values[i]!);
			}
			if (!this._m.delete(k)) return;
		} else {
			// (jsdom up to 26 puts these at the end when they are written again.)
			if (
				g.__jsdom < 27 &&
				/^(background|flex|border(-(top|right|bottom|left))?)$/.test(k)
			)
				this._m.delete(k);
			const old =
				g.__jsdom < 27 && !k.startsWith("--")
					? g.__oldCss?.(k, String(v), !asProperty)
					: undefined;
			if (old === "" || (old === undefined && !takes(k, String(v)))) return;
			this._raw = undefined;
			this._m.set(k, old ?? css(k, written(k, String(v))));
		}
		const parts = shorthand[k];
		if (parts) for (const p of parts) this._m.delete(p);
		if (important) (this._p ??= new Set()).add(k);
		else this._p?.delete(k);
		version++;
		this._tell();
	}
	_tell() {
		if (!this._e) return;
		this._e._a.set("style", ""); // the text itself comes from here; the attribute stays, empty, when nothing is left
		if (this._e._al) this._e._listAttributes(this._e._al);
		if (observing)
			notify("attributes", this._e, none, none, null, null, "style", null);
	}
	setProperty(k: string, v: any, p?: string) {
		this._set(k, v, p === "important", true);
	}
	removeProperty(k: string) {
		const v = this._m.get(k) ?? "";
		this._set(k, "");
		return v;
	}
	// cssstyle 2 (jsdom before 22) keeps what is set in `_values`, and tests read it there.
	get _values(): any {
		return new Proxy(
			{},
			{
				get: (_, k) =>
					(typeof k === "string" && this.getPropertyValue(k)) || undefined,
			},
		);
	}
	getPropertyValue(k: string) {
		const own = this._m.get(k);
		if (own !== undefined) return own;
		const side = sideOf.exec(k);
		const all = side && this._m.get(side[1]!)?.split(/\s+/);
		if (all) {
			const [t, r = t, b = t, l = r] = all;
			return { top: t, right: r, bottom: b, left: l }[side![2]!] ?? "";
		}
		// One side of a border that was set for all four.
		if (/^border-(top|right|bottom|left)$/.test(k))
			return this._m.get("border") ?? "";
		if (k === "overflow-x" || k === "overflow-y") {
			const o = this._m.get("overflow")?.split(/\s+/);
			if (o) return (k === "overflow-y" && o[1]) || o[0]!;
		}
		// `background: blue` names the colour too.
		if (k === "background-color") {
			const b = this._m.get("background");
			if (b && takes(k, b)) return b;
		}
		return "";
	}
	getPropertyPriority(k: string) {
		return this._p?.has(k) ? "important" : "";
	}
	item(i: number) {
		return [...this._m.keys()][i] ?? "";
	}
	get length() {
		return this._m.size;
	}
	get cssText() {
		let s = "";
		for (const [k, v] of this._m)
			s += `${s && " "}${k}: ${v}${this._p?.has(k) && (k !== this._q || !(g.__jsdom < 30)) ? " !important" : ""};`;
		return s;
	}
	set cssText(t: string) {
		this._m.clear();
		this._raw = undefined;
		for (const part of declarations(String(t))) {
			const i = part.indexOf(":");
			if (i > 0) {
				const v = part.slice(i + 1).trim();
				const imp = /!\s*important$/i.test(v);
				this._set(
					part.slice(0, i).trim(),
					v.replace(/\s*!\s*important$/i, ""),
					imp,
				);
			}
		}
		if (this._m.size) return;
		version++;
		this._tell(); // the attribute is there afterwards, even with nothing in it
	}
	[Symbol.iterator]() {
		return this._m.keys();
	}
}
const block = new Set(
	"html body div p section article aside header footer main nav form fieldset ul ol dl dt dd h1 h2 h3 h4 h5 h6 hr pre blockquote figure figcaption address details summary legend dialog".split(
		" ",
	),
);
const hiddenTags = new Set(
	"head title script style meta link template noscript datalist area param base".split(
		" ",
	),
);
const special: Record<string, string> = {
	li: "list-item",
	table: "table",
	thead: "table-header-group",
	tbody: "table-row-group",
	tfoot: "table-footer-group",
	tr: "table-row",
	td: "table-cell",
	th: "table-cell",
	button: "inline-block",
	input: "inline-block",
	select: "inline-block",
	textarea: "inline-block",
};
const inherited = new Set([
	"visibility",
	"pointer-events",
	"cursor",
	"color",
	"font-size",
	"font-weight",
	"font-family",
	"line-height",
	"text-align",
	"white-space",
	"direction",
	"letter-spacing",
	"text-transform",
]);
const initial: Record<string, string> = {
	visibility: "visible",
	"pointer-events": "auto",
	opacity: "1",
	position: "static",
	"user-select": "auto",
	overflow: "visible",
	"overflow-x": "visible",
	"overflow-y": "visible",
	direction: "ltr",
};
// jsdom before 30 gives these no value unless a style declares one. A library that asks `position === "static"` walks elsewhere.
const since30 = new Set(
	"position user-select overflow overflow-x overflow-y direction opacity".split(
		" ",
	),
);
const unset = (k: string) =>
	g.__jsdom < 30 && since30.has(k) ? "" : (initial[k] ?? "");
// For the `jsdom` stand-in (`g.__cascade`): what the page's <style> elements say, which jsdom's computed style
// reads. Not for the test runners' page, where libraries write thousands of rules and visibility is asked constantly.
const NAMED: Record<string, string> = {
	black: "0, 0, 0",
	silver: "192, 192, 192",
	gray: "128, 128, 128",
	grey: "128, 128, 128",
	white: "255, 255, 255",
	maroon: "128, 0, 0",
	red: "255, 0, 0",
	purple: "128, 0, 128",
	fuchsia: "255, 0, 255",
	green: "0, 128, 0",
	lime: "0, 255, 0",
	olive: "128, 128, 0",
	yellow: "255, 255, 0",
	navy: "0, 0, 128",
	blue: "0, 0, 255",
	teal: "0, 128, 128",
	aqua: "0, 255, 255",
	orange: "255, 165, 0",
};
const weight = (s: string) => {
	const count = (r: RegExp) => s.match(r)?.length ?? 0;
	return (
		count(/#[\w-]+/g) * 10000 +
		count(/\.[\w-]+|\[[^\]]*\]|(?<!:):[\w-]+/g) * 100 +
		count(/(^|[\s>+~])[a-z]/gi)
	);
};
const fromSheets = (e: any, k: string): { value: string; wins: boolean } => {
	let best = -1,
		value = "";
	for (const style of g.__cascade ? document_.querySelectorAll("style") : [])
		for (const r of style.sheet?.cssRules ?? []) {
			if (!r.selectorText || !r.style) continue;
			const v = r.style.getPropertyValue(k);
			if (!v) continue;
			const important = r.style.getPropertyPriority(k) ? 1e8 : 0;
			for (const selector of splitTop(r.selectorText)) {
				let hit = false;
				try {
					hit = e.matches(selector);
				} catch {} // a pseudo-element, which no element is
				const w = important + weight(selector);
				if (hit && w >= best) {
					best = w;
					value = v;
				}
			}
		}
	const rgb = /color$/.test(k) && NAMED[value.toLowerCase()];
	return { value: rgb ? `rgb(${rgb})` : value, wins: best >= 1e8 };
};
// jsdom up to 26 reads the <style> elements for every property, in every page: the last rule that matches says it (no
// specificity), and the element's own style goes before all of them. A sheet's rules are filed by what their selector
// ends in, so that asking about one element does not try all of them on it.
type Filed = [at: number, selector: string, style: any];
const filed = new WeakMap<object, { of: string; by: Map<string, Filed[]> }>();
const endsIn = (selector: string) => {
	if (selector.includes("\\")) return "*";
	const last = selector
		.replace(/\([^()]*(\([^()]*\))?[^()]*\)|\[[^\]]*\]/g, "")
		.trim()
		.split(/[\s>+~]+/)
		.pop()!;
	return (
		/#[\w-]+/.exec(last)?.[0] ??
		/\.[\w-]+/.exec(last)?.[0] ??
		/^[a-z][\w-]*/i.exec(last)?.[0]?.toLowerCase() ??
		"*"
	);
};
const file = (sheet: any) => {
	const rules = sheet.cssRules,
		of = `${sheet._edits ?? 0} ${sheet._from?.length}`;
	const f = filed.get(rules);
	if (f?.of === of) return f.by;
	const by = new Map<string, Filed[]>();
	let at = 0;
	const add = (r: any) => {
		if (!r.selectorText) return;
		for (const selector of splitTop(r.selectorText)) {
			const key = endsIn(selector);
			(by.get(key) ?? by.set(key, []).get(key)!).push([at, selector, r]);
		}
		at++;
	};
	for (const r of rules)
		if (r._at !== "media") add(r);
		else if (/\bscreen\b/.test(r.conditionText))
			for (const inner of r.cssRules) add(inner);
	filed.set(rules, { of, by });
	return by;
};
let said = new WeakMap<object, Map<string, string | undefined>>(),
	saidAt = -1,
	saidEdits = -1,
	sheetEdits = 0;
let tags: any[] = [],
	tagsAt = -1,
	tagsOf: any;
// The value `style` has for `k`, set by itself or by a short form of it, whichever was written last.
const shortsOf = new Map<string, string[]>();
const shorts = (k: string) => {
	let l = shortsOf.get(k);
	if (!l) {
		const side = /^(margin|padding)-/.exec(k),
			edge = /^border(-(top|right|bottom|left))?-(width|style|color)$/.exec(k);
		l = edge
			? [
					"border",
					...(edge[2] ? [`border-${edge[2]}`, `border-${edge[3]}`] : []),
				]
			: /^border-(top|right|bottom|left)$/.test(k)
				? ["border"]
				: side
					? [side[1]!]
					: [/^(background|flex|font|outline|overflow)-/.exec(k)?.[1]].filter(
							(x): x is string => !!x,
						);
		shortsOf.set(k, l);
	}
	return l;
};
const readFrom = (style: any, k: string): string => {
	const from = shorts(k);
	if (!from.length) return style.getPropertyValue(k);
	let value = "";
	for (const [name, v] of style._m as Map<string, string>)
		if (name === k) value = v;
		else if (from.includes(name)) value = g.__oldPart?.(name, v, k) || value;
	return value;
};
const lastRule = (e: any, k: string): string | undefined => {
	const doc = oldJsdom() ? document_ : e.ownerDocument;
	if (tagsAt !== version || tagsOf !== doc)
		(tags = [...doc.querySelectorAll("style")]),
			(tagsAt = version),
			(tagsOf = doc);
	if (!tags.length) return;
	// A query by role asks the same of every ancestor again and again while nothing changes.
	if (saidAt !== version || saidEdits !== sheetEdits)
		(said = new WeakMap()), (saidAt = version), (saidEdits = sheetEdits);
	let of = said.get(e);
	if (!of) said.set(e, (of = new Map()));
	if (of.has(k)) return of.get(k);
	const value = (oldJsdom() ? findRule : cascadedRule)(e, k);
	of.set(k, value);
	return value;
};
const keysOf = (e: any) => [
	"*",
	e.localName,
	...(e.id ? ["#" + e.id] : []),
	...[...e.classList].map((c) => "." + c),
];
// A rule's styles are only read when its text can name this one.
const cannotSet = (r: any, k: string) => {
	const text = r._o.style ? undefined : r._o.body;
	return (
		text !== undefined &&
		!text.includes(k) &&
		!shorts(k).some((s) => text.includes(s))
	);
};
// From jsdom 27 the cascade is a browser's: `!important`, then how specific the selector is, then what was written last.
const cascadedRule = (e: any, k: string): string | undefined => {
	const keys = keysOf(e);
	let top = -1,
		place = -1,
		value: string | undefined;
	for (let i = 0; i < tags.length; i++) {
		const sheet = tags[i].sheet;
		if (!sheet) continue;
		const by = file(sheet);
		for (const key of keys)
			for (const [at, selector, r] of by.get(key) ?? []) {
				if (cannotSet(r, k)) continue;
				const v = readFrom(r.style, k);
				if (!v) continue;
				const w = (r.style.getPropertyPriority(k) ? 1e8 : 0) + weight(selector),
					later = i * 1e6 + at;
				if (w < top || (w === top && later < place)) continue;
				try {
					if (e.matches(selector)) (top = w), (place = later), (value = v);
				} catch {} // a pseudo-element, which no element is
			}
	}
	return value === "unset" ? undefined : value;
};
const findRule = (e: any, k: string): string | undefined => {
	const keys = keysOf(e);
	for (let i = tags.length - 1; i >= 0; i--) {
		const sheet = tags[i].sheet;
		if (!sheet) continue;
		const by = file(sheet);
		let best = -1,
			value: string | undefined;
		for (const key of keys)
			for (const [at, selector, r] of by.get(key) ?? []) {
				if (at < best) continue;
				if (cannotSet(r, k)) continue;
				const v = readFrom(r.style, k);
				if (!v) continue;
				try {
					if (e.matches(selector)) (best = at), (value = v);
				} catch {} // a pseudo-element, which no element is
			}
		if (value !== undefined) return value === "unset" ? undefined : value;
	}
};
const oldJsdom = () => g.__jsdom < 27;
const declared = (e: any, k: string): string | undefined => {
	const own = e._s?._m.get(k);
	if (oldJsdom()) return (e._s && readFrom(e._s, k)) || lastRule(e, k);
	if (!g.__cascade) return e._s?.getPropertyValue(k) || lastRule(e, k);
	const sheet = fromSheets(e, k);
	return (sheet.wins || own === undefined ? sheet.value : own) || undefined;
};
// jsdom gives these properties' named colours as rgb(), wherever they were declared; other properties keep the word.
const computedColours =
	/^(color|background-color|outline-color|caret-color|border-(top|right|bottom|left)-color)$/;
const painted =
	/^(background-color|color|caret-color|outline-color|border-(top|right|bottom|left|block-start|block-end|inline-start|inline-end)-color)$/;
const painting = (e: any, k: string): string => {
	const own = k === "color" || k === "caret-color";
	let v = declared(e, k);
	if (!v) {
		if (own && e.parentElement) return painting(e.parentElement, k);
		v =
			k === "color"
				? "CanvasText"
				: k === "background-color"
					? "transparent"
					: k === "caret-color"
						? "auto"
						: k === "outline-color"
							? "invert"
							: "currentcolor";
	}
	if (v === "currentcolor") {
		if (k !== "color") return painting(e, "color");
		return e.parentElement ? painting(e.parentElement, k) : "CanvasText";
	}
	v = g.__oldColor?.(v) ?? v;
	return g.__oldCss?.(k, v, true) ?? v; // written back through `cssstyle`: `canvastext`
};
const wholes: Record<string, string[]> = {
	background: ["background-color"],
	"border-color": ["top", "right", "bottom", "left"].map(
		(x) => `border-${x}-color`,
	),
};
const computed = (e: any, k: string): string => {
	if (oldJsdom() && painted.test(k)) return painting(e, k);
	const v = computedAsDeclared(e, k);
	if (!computedColours.test(k)) return v;
	const word = v.toLowerCase();
	if (word === "transparent") return "rgba(0, 0, 0, 0)";
	return NAMED[word] ? `rgb(${NAMED[word]})` : v;
};
const computedAsDeclared = (e: any, k: string): string => {
	// Before 27 jsdom's own style sheet gives <body> a margin, which positioning code reads.
	if (
		g.__jsdom < 27 &&
		e.localName === "body" &&
		/^margin(-(top|right|bottom|left))?$/.test(k)
	)
		return declared(e, k) || e._s?.getPropertyValue(k) || "8px";
	// cssstyle 2 writes the short form from what was set of its parts: a colour alone is the whole of it.
	if (k === "background" && g.__jsdom < 22 && !declared(e, k))
		return declared(e, "background-color") ?? "";
	if (k === "display") {
		const own = declared(e, "display");
		if (own) return own;
		if (
			e._a.has("hidden") ||
			(e.localName === "dialog" && !e._a.has("open")) ||
			(e.localName === "input" && e.type === "hidden")
		)
			return "none";
		if (hiddenTags.has(e.localName)) return "none";
		if (block.has(e.localName)) return "block";
		// Before 27 jsdom says nothing for an element its style sheet does not name, which is most inline ones; the accessible name
		// of an element puts spaces around the text of those.
		return (
			special[e.localName] ??
			(g.__jsdom < 27 && !/^(area|map|output|q)$/.test(e.localName)
				? ""
				: "inline")
		);
	}
	// (jsdom up to 26 hands down only these two, and the colours above.)
	if (
		oldJsdom() ? k === "visibility" || k === "pointer-events" : inherited.has(k)
	) {
		for (let n = e; n; n = n.parentElement) {
			const v = declared(n, k);
			if (v && v !== "inherit") return v;
		}
		return unset(k);
	}
	return declared(e, k) || e._s?.getPropertyValue(k) || unset(k);
};
// style[0] is the name of the first property.
for (let i = 0; i < 100; i++)
	Object.defineProperty(Style_.prototype, i, {
		configurable: true,
		get() {
			return this.item(i) || undefined;
		},
	});
class Computed_ extends Style_ {
	// What a test writes onto one stays on it, as in jsdom: the element is not touched.
	_w?: Map<string, string>;
	_set(k: string, v: any) {
		(this._w ??= new Map()).set(k, String(v));
	}
	getPropertyValue(k: string) {
		return this._w?.get(k) ?? computed(this._e, k);
	}
	setProperty(): never {
		throw new DOMException(
			"Computed styles are read-only.",
			"NoModificationAllowedError",
		);
	}
}
// In jsdom up to 26 a short form asked for by its property name is put together from its resolved parts
// (`background` as `rgb(255, 0, 0)`), and `getPropertyValue` says what was written.
for (const [short, parts] of Object.entries(wholes)) {
	const by = short.replace(/-(\w)/g, (_, c) => c.toUpperCase());
	Object.defineProperty(Computed_.prototype, by, {
		configurable: true,
		enumerable: true,
		get() {
			if (!oldJsdom()) return this.getPropertyValue(short);
			return (
				g.__oldWhole?.(
					short,
					declared(this._e, short) ?? "",
					parts.map((p) => [p, painting(this._e, p)]),
				) ?? ""
			);
		},
	});
}
class Pseudo_ extends Style_ {
	getPropertyValue(k: string) {
		return k === "content" ? "none" : k === "display" ? "inline" : "";
	}
}
// A style answers to about three thousand names. They are made here, before the first style is: V8 copies a prototype's whole
// list of properties for each one that is added (3.5 ms), unless one was deleted from it before anybody used it (0.4 ms).
const nameStyles = (styleTable: any) => {
	const proto: any = Style_.prototype;
	proto._x = 0;
	proto._y = 0;
	delete proto._x; // not the last one added: that would only be undone
	delete proto._y;
	// The stand-in for jsdom makes many windows: the names are worked out for the first.
	if (styleTable?.made) {
		Object.defineProperties(proto, styleTable.made);
		return;
	}
	const names: [string, string][] = [];
	const cssNames = new Set<string>();
	for (
		let p = oldDoc.createElement("div").style;
		p && p !== Object.prototype;
		p = Object.getPrototypeOf(p)
	)
		for (const n of Object.getOwnPropertyNames(p))
			if (
				/^[a-z][a-zA-Z]+$/.test(n) &&
				!/^(cssText|length|parentRule|cssFloat|constructor|item|getProperty|setProperty|removeProperty|getPropertyValue|getPropertyPriority)$/.test(
					n,
				)
			)
				cssNames.add(n);
	for (const n of [
		"pointerEvents",
		"visibility",
		"display",
		"opacity",
		"transition",
		"transform",
		"cursor",
		"overflow",
		"width",
		"height",
		"position",
		"content",
		"gridArea",
		...["scrollMargin", "scrollPadding"].flatMap((n) =>
			["", "Top", "Right", "Bottom", "Left", "Block", "Inline"].map(
				(x) => n + x,
			),
		),
		"insetInlineStart",
		"insetInlineEnd",
		"translate",
		"scale",
		"rotate",
		"WebkitTransition",
		"WebkitLineClamp",
		"lineClamp",
		...moreNames,
	])
		cssNames.add(n);
	for (const n of "AlignContent AlignItems AlignSelf Animation AnimationDelay AnimationDirection AnimationDuration AnimationFillMode AnimationIterationCount AnimationName AnimationPlayState AnimationTimingFunction Appearance BackfaceVisibility BackgroundClip BackgroundOrigin BackgroundSize BorderBottomLeftRadius BorderBottomRightRadius BorderRadius BorderTopLeftRadius BorderTopRightRadius BoxAlign BoxFlex BoxOrdinalGroup BoxOrient BoxPack BoxShadow BoxSizing Filter Flex FlexBasis FlexDirection FlexFlow FlexGrow FlexShrink FlexWrap JustifyContent LineClamp Mask MaskBoxImage MaskBoxImageOutset MaskBoxImageRepeat MaskBoxImageSlice MaskBoxImageSource MaskBoxImageWidth MaskClip MaskComposite MaskImage MaskOrigin MaskPosition MaskRepeat MaskSize Order Perspective PerspectiveOrigin TextFillColor TextSizeAdjust TextStroke TextStrokeColor TextStrokeWidth Transform TransformOrigin TransformStyle Transition TransitionDelay TransitionDuration TransitionProperty TransitionTimingFunction UserSelect".split(
		" ",
	))
		cssNames.add("Webkit" + n);
	// Each name works three ways: gridArea, 'grid-area' and, for -webkit- ones, webkitMask.
	for (const one of cssNames)
		for (const n of new Set([one, dash(one), one.replace(/^W/, "w")]))
			names.push([n, dash(one)]);
	if (styleTable) {
		Object.defineProperties(proto, styleTable.make(names));
		return;
	}
	for (const [n, k] of names)
		Object.defineProperty(proto, n, {
			configurable: true,
			enumerable: true,
			get() {
				return this.getPropertyValue(k);
			},
			set(v) {
				this._set(k, v, false, false, true);
			},
		});
};
nameStyles(g.__styleTable);
// Names of `-webkit-` styles that jsdom up to 26 knows and the newer ones don't: there they are plain properties.
for (const name of "BorderAfterColor BorderBeforeColor BorderEndColor BorderStartColor ColumnRuleColor TapHighlightColor TextEmphasisColor BackgroundComposite BorderAfter BorderAfterStyle BorderAfterWidth BorderBefore BorderBeforeStyle BorderBeforeWidth BorderEnd BorderEndStyle BorderEndWidth BorderFit BorderHorizontalSpacing BorderStart BorderStartStyle BorderStartWidth BorderVerticalSpacing ColorCorrection ColumnAxis ColumnBreakAfter ColumnBreakBefore ColumnBreakInside FlexAlign FlexItemAlign FlexLinePack FlexOrder FlexPack FontSizeDelta FontSmoothing Highlight HyphenateLimitAfter HyphenateLimitBefore Locale LogicalHeight LogicalWidth MarginAfter MarginAfterCollapse MarginBefore MarginBeforeCollapse MarginBottomCollapse MarginCollapse MarginEnd MarginStart MarginTopCollapse Marquee MarqueeDirection MarqueeIncrement MarqueeRepetition MarqueeSpeed MarqueeStyle MaskAttachment MaskPositionX MaskPositionY MaskRepeatX MaskRepeatY MatchNearestMailBlockquoteColor MaxLogicalHeight MaxLogicalWidth MinLogicalHeight MinLogicalWidth NbspMode OverflowScrolling PaddingAfter PaddingBefore PaddingEnd PaddingStart PerspectiveOriginX PerspectiveOriginY RegionBreakAfter RegionBreakBefore RegionBreakInside RegionOverflow RtlOrdering SvgShadow TextDecorationsInEffect TextSecurity TransformOriginX TransformOriginY TransformOriginZ UserDrag UserModify Wrap WrapMargin WrapPadding WrapShapeInside WrapShapeOutside Zoom".split(
	" ",
)) {
	const camel = "Webkit" + name,
		dashed = dash(camel);
	for (const by of [camel, "w" + camel.slice(1), dashed])
		if (!Object.getOwnPropertyDescriptor(Style_.prototype, by))
			Object.defineProperty(Style_.prototype, by, {
				configurable: true,
				get() {
					return oldJsdom() ? this.getPropertyValue(dashed) : undefined;
				},
				set(value) {
					if (oldJsdom()) this._set(dashed, value, false, false, true);
					else
						Object.defineProperty(this, by, {
							configurable: true,
							enumerable: true,
							writable: true,
							value,
						});
				},
			});
}
const getComputedStyle_ = (e: any, pseudo?: string) => {
	if (!(e instanceof Element_))
		throw new TypeError(
			"Failed to execute 'getComputedStyle' on 'Window': parameter 1 is not of type 'Element'.",
		);
	return pseudo && pseudo !== ":" ? new Pseudo_(e) : new Computed_(e);
};

// ---------- elements
class TokenList_ {
	constructor(
		public _e: any,
		public _n = "class",
	) {}
	_get(): string[] {
		const v = this._e.getAttribute(this._n);
		return v ? [...new Set<string>(v.split(/\s+/).filter(Boolean))] : [];
	}
	contains(c: string) {
		const v = this._e._a.get(this._n);
		return !!v && ` ${v} `.includes(` ${c} `);
	}
	add(...c: string[]) {
		this._e.setAttribute(
			this._n,
			[...new Set([...this._get(), ...c])].join(" "),
		);
	}
	remove(...c: string[]) {
		if (this._e.hasAttribute(this._n))
			this._e.setAttribute(
				this._n,
				this._get()
					.filter((x) => !c.includes(x))
					.join(" "),
			);
	}
	toggle(c: string, force?: boolean) {
		const has = this.contains(c);
		const want = force ?? !has;
		if (want !== has) want ? this.add(c) : this.remove(c);
		return want;
	}
	replace(a: string, b: string) {
		if (!this.contains(a)) return false;
		this.remove(a);
		this.add(b);
		return true;
	}
	item(i: number) {
		return this._get()[i] ?? null;
	}
	forEach(f: any) {
		this._get().forEach(f);
	}
	get length() {
		return this._get().length;
	}
	get value() {
		return this._e.getAttribute(this._n) ?? "";
	}
	toString() {
		return this.value;
	}
	[Symbol.iterator]() {
		return this._get()[Symbol.iterator]();
	}
}
let shadows = 0;
const slotOf = (n: any): any => {
	const s = n.parentNode?._shadow;
	if (!s || (n.nodeType !== 1 && n.nodeType !== 3)) return null;
	const name = n._a?.get("slot") ?? "";
	return first(
		s,
		(e) => e.localName === "slot" && (e._a.get("name") ?? "") === name,
	);
};
const attr = (e: any, name: string, value: string) => ({
	name,
	value,
	localName: name.split(":").pop(),
	nodeName: name,
	nodeValue: value,
	nodeType: 2,
	ownerElement: e,
	specified: true,
	namespaceURI: e?._ns?.get(name) ?? null,
	prefix: e?._ns?.has(name) && name.includes(":") ? name.split(":")[0] : null,
});
export class Element_ extends Node_ {
	_a = new Map<string, string>();
	_s: Style_ | undefined;
	_shadow: any;
	_scroll: number[] | undefined = undefined;
	declare nodeType: number;
	localName!: string;
	namespaceURI!: string;
	tagName!: string;
	constructor(local?: any, ns = HTML) {
		super();
		// `new` without a name: a custom element, or nothing a page allows.
		if (local === undefined) {
			const known = custom?.construct(new.target);
			if (known instanceof Node_) return known as any;
			if (!known) throw new TypeError("Illegal constructor");
			(this as any)._ceDef = known;
			local = known.tag;
		}
		this.localName = local;
		this.namespaceURI = ns;
		this.tagName = ns === HTML ? upper(local) : local;
	}
	get nodeName() {
		return this.tagName;
	}
	get prefix() {
		return null;
	}
	// Made for a <template>, or copied from one there. Until it is on the page, jsdom makes no handlers of its `on…` attributes:
	// those are kept in `_mute`.
	_apart = false;
	_mute: Set<string> | undefined = undefined;
	_clone() {
		const c = make(this.localName, this.namespaceURI);
		if (this._ns) c._ns = new Map(this._ns);
		for (const [k, v] of this._a) c._put(k, v);
		// (one with nothing in it would leave an empty attribute)
		if (this._s?._m.size && this._s._raw === undefined)
			c.style.cssText = this._s.cssText;
		if (this._apart) {
			c._apart = true;
			c._mute = this._mute && new Set(this._mute);
		}
		return c;
	}
	getAttribute(n: string): string | null {
		return this._at(n);
	}
	_at(n: string): string | null {
		if (n === "style" && this._s)
			return this._s._raw ?? (this._s.cssText || (this._a.get(n) ?? null));
		return (
			this._a.get(n) ??
			(this.namespaceURI === HTML ? this._a.get(n.toLowerCase()) : undefined) ??
			null
		);
	}
	hasAttribute(n: string) {
		return n === "style"
			? this.getAttribute(n) !== null
			: this._a.has(n) ||
					(this.namespaceURI === HTML && this._a.has(n.toLowerCase()));
	}
	setAttribute(n: string, v: any) {
		this._put(this.namespaceURI === HTML ? String(n).toLowerCase() : n, v);
	}
	_put(n: string, v: any) {
		const oldValue = this._a.get(n) ?? null;
		v = String(v);
		if (n === "style") {
			this.style.cssText = v;
			this._s!._raw = v;
		}
		this._a.set(n, v);
		if (this._apart && n.startsWith("on"))
			if (this.isConnected) this._mute?.delete(n);
			else (this._mute ??= new Set()).add(n);
		version++;
		if ((this as any)._al) this._listAttributes((this as any)._al);
		this._changed?.(n, v);
		custom?.changed(this, n, oldValue, v);
		if (observing)
			notify("attributes", this, none, none, null, null, n, oldValue);
	}
	_changed?(n: string, v: string | null): void;
	removeAttribute(n: string) {
		this._drop(this.namespaceURI === HTML ? n.toLowerCase() : n);
	}
	_drop(n: string) {
		if (n === "style") this._s = undefined;
		const oldValue = this._a.get(n);
		if (oldValue === undefined) return;
		this._a.delete(n);
		version++;
		if ((this as any)._al) this._listAttributes((this as any)._al);
		this._changed?.(n, null);
		custom?.changed(this, n, oldValue, null);
		if (observing)
			notify("attributes", this, none, none, null, null, n, oldValue);
	}
	toggleAttribute(n: string, force?: boolean) {
		const want = force ?? !this.hasAttribute(n);
		want
			? this.hasAttribute(n) || this.setAttribute(n, "")
			: this.removeAttribute(n);
		return want;
	}
	getAttributeNames() {
		return [...this._a.keys()];
	}
	hasAttributes() {
		return this._a.size > 0;
	}
	// Which attributes were given a namespace, by their full name.
	_ns: Map<string, string> | undefined;
	_named(ns: string | null, n: string) {
		if (!ns) return this._ns?.has(n) ? undefined : n;
		if (this._ns)
			for (const [k, v] of this._ns)
				if (v === ns && k.slice(k.indexOf(":") + 1) === n) return k;
		return undefined;
	}
	getAttributeNS(ns: any, n: string) {
		const k = this._named(ns, n);
		return k === undefined ? null : this.getAttribute(k);
	}
	setAttributeNS(ns: any, n: string, v: any) {
		if (ns) (this._ns ??= new Map()).set(n, ns);
		this._put(n, v);
	}
	removeAttributeNS(ns: any, n: string) {
		const k = this._named(ns, n);
		if (k === undefined) return;
		this._drop(k);
		this._ns?.delete(k);
	}
	hasAttributeNS(ns: any, n: string) {
		return this.getAttributeNS(ns, n) !== null;
	}
	removeAttributeNode(a: any) {
		if (this.getAttribute(a.name) === null)
			throw new DOMException(
				"The attribute can not be found here.",
				"NotFoundError",
			);
		this.removeAttribute(a.name);
		return a;
	}
	setAttributeNode(a: any) {
		const was = this.getAttributeNode(a.name);
		this.setAttribute(a.name, a.value);
		return was;
	}
	getAttributeNode(n: string) {
		const v = this.getAttribute(n);
		if (v === null) return null;
		const m: Map<string, any> = ((this as any)._nodes ??= new Map()),
			old = m.get(n);
		if (old) {
			old.value = old.nodeValue = v;
			return old;
		}
		const a = attr(this, n, v);
		m.set(n, a);
		return a;
	}
	// The same list as long as nothing on the page changed: code compares it with itself to tell a real element from a forged one.
	// One list per element, kept up to date: code loops `while (a.length) el.removeAttributeNode(a[0])`.
	get attributes() {
		return (this as any)._al ?? this._listAttributes(collection([]));
	}
	_listAttributes(o: any) {
		for (const k of Object.keys(o)) delete o[k];
		o._fill(
			[...this._a.keys()].map((k) => attr(this, k, this.getAttribute(k)!)),
		);
		for (const a of [...o])
			if (!(a.name in o))
				Object.defineProperty(o, a.name, {
					value: a,
					configurable: true,
					enumerable: false,
				});
		Object.defineProperty(o, "getNamedItem", {
			value: (n: string) => this.getAttributeNode(n),
			configurable: true,
		});
		(this as any)._al = o;
		return o;
	}
	get id() {
		return this._a.get("id") ?? "";
	}
	set id(v: any) {
		this._put("id", v);
	}
	get className(): any {
		return this._a.get("class") ?? "";
	}
	set className(v: any) {
		this._put("class", v);
	}
	get slot() {
		return this._a.get("slot") ?? "";
	}
	set slot(v: any) {
		this._put("slot", v);
	}
	get classList() {
		return new TokenList_(this);
	}
	get style() {
		return (this._s ??= new Style_(this));
	}
	set style(v: any) {
		this.style.cssText = v;
	}
	matches(s: string) {
		return compile(s)(this, this);
	}
	closest(s: string) {
		const m = compile(s);
		for (let e: any = this; e; e = e.parentElement) if (m(e, this)) return e;
		return null;
	}
	get innerHTML() {
		return inner(this);
	}
	set innerHTML(h: string) {
		setInner(this, h);
	}
	get outerHTML() {
		return serialize(this);
	}
	insertAdjacentElement(w: string, e: any) {
		const where = String(w).toLowerCase();
		if (where === "beforebegin") this.before(e);
		else if (where === "afterbegin") this.prepend(e);
		else if (where === "beforeend") this.append(e);
		else if (where === "afterend") this.after(e);
		else throw new DOMException(`"${w}" is not a position.`, "SyntaxError");
		return e;
	}
	insertAdjacentText(w: string, t: string) {
		this.insertAdjacentElement(w, new Text_(t));
	}
	insertAdjacentHTML(w: string, h: string) {
		const f = new DocumentFragment_();
		setInner(f, h);
		this.insertAdjacentElement(w, f);
	}
	attachShadow(o: any) {
		if (this._shadow)
			throw new DOMException(
				"This element already has a shadow root.",
				"NotSupportedError",
			);
		shadows++;
		for (let c = this.firstChild; c; c = c.nextSibling) c._in = true;
		this._shadow = new ShadowRoot_();
		this._shadow._host = this;
		this._shadow.ownerDocument = this.ownerDocument;
		this._shadow.mode = o?.mode ?? "open";
		return this._shadow;
	}
	get assignedSlot() {
		const s = shadows ? slotOf(this) : null;
		return s?.getRootNode().mode === "open" ? s : null;
	}
	get shadowRoot() {
		return this._shadow?.mode === "open" ? this._shadow : null;
	}
	getBoundingClientRect(): any {
		return {
			x: 0,
			y: 0,
			top: 0,
			left: 0,
			right: 0,
			bottom: 0,
			width: 0,
			height: 0,
		};
	}
	getClientRects() {
		return list([]);
	}
	get scrollTop() {
		return this._scroll?.[0] ?? 0;
	}
	set scrollTop(v: number) {
		(this._scroll ??= [0, 0])[0] = v;
	}
	get scrollLeft() {
		return this._scroll?.[1] ?? 0;
	}
	set scrollLeft(v: number) {
		(this._scroll ??= [0, 0])[1] = v;
	}
	hasPointerCapture() {
		return false;
	}
	setPointerCapture() {}
	releasePointerCapture() {}
	scrollTo() {}
	scrollBy() {}
	scroll() {}
}
// Each element holds these itself; code that asks the kind of thing (`"tagName" in prototype`) is to find them there too.
for (const k of ["localName", "namespaceURI", "tagName"])
	Object.defineProperty(Element_.prototype, k, {
		configurable: true,
		writable: true,
		value: "",
	});
const uppers = new Map<string, string>();
const upper = (s: string) => {
	let u = uppers.get(s);
	if (!u) uppers.set(s, (u = s.toUpperCase()));
	return u;
};
for (const n of [
	"clientWidth",
	"clientHeight",
	"clientTop",
	"clientLeft",
	"scrollWidth",
	"scrollHeight",
])
	Object.defineProperty(Element_.prototype, n, {
		configurable: true,
		get: () => 0,
	});
Element_.prototype.nodeType = 1 as any;
const reflect = (C: any, names: string[]) => {
	for (const n of names) {
		const a = n === "htmlFor" ? "for" : n.toLowerCase();
		Object.defineProperty(C.prototype, n, {
			configurable: true,
			enumerable: true,
			get() {
				return this._a.get(a) ?? "";
			},
			set(v) {
				this._put(a, v);
			},
		});
	}
};
const flags = (C: any, names: string[]) => {
	for (const n of names) {
		const a = n.toLowerCase();
		Object.defineProperty(C.prototype, n, {
			configurable: true,
			enumerable: true,
			get() {
				return this._a.has(a);
			},
			set(v) {
				v ? this._put(a, "") : this._drop(a);
			},
		});
	}
};
const aria =
	"Atomic AutoComplete Busy Checked ColCount ColIndex ColSpan Current Description Disabled Expanded HasPopup Hidden KeyShortcuts Label Level Live Modal MultiLine MultiSelectable Orientation Placeholder Posinset Pressed ReadOnly Required RoleDescription RowCount RowIndex RowSpan Selected SetSize Sort ValueMax ValueMin ValueNow ValueText".split(
		" ",
	);
for (const n of aria)
	Object.defineProperty(Element_.prototype, "aria" + n, {
		configurable: true,
		get() {
			return this._at("aria-" + n.toLowerCase());
		},
		set(v) {
			v == null
				? this._drop("aria-" + n.toLowerCase())
				: this._put("aria-" + n.toLowerCase(), v);
		},
	});
Object.defineProperty(Element_.prototype, "role", {
	configurable: true,
	get() {
		return this._at("role");
	},
	set(v) {
		v == null ? this._drop("role") : this._put("role", v);
	},
});
const focusable = (e: any) => {
	// Before jsdom 30 a tabindex made even a disabled control focusable.
	if (e._a.has("tabindex")) return !(e.disabled === true) || g.__jsdom < 30;
	switch (e.localName) {
		case "input":
			return !e.disabled && e.type !== "hidden";
		case "button":
		case "select":
		case "textarea":
			return !e.disabled;
		case "a":
		case "area":
			return e._a.has("href");
		case "iframe":
		case "summary":
			return true;
	}
	const c = e._a.get("contenteditable");
	return c === "" || c === "true" || e.namespaceURI !== HTML;
};
const fire = (e: any, type: string, C = "Event", init: any = {}) =>
	dispatch(e, new events[C](type, init));
const focusMethods = {
	focus(this: any) {
		const doc = this.ownerDocument;
		if (doc._active === this || !focusable(this) || !this.isConnected) return;
		const from = doc._active;
		if (from) {
			doc._active = null;
			fire(from, "blur", "FocusEvent", { relatedTarget: this, composed: true });
			fire(from, "focusout", "FocusEvent", {
				relatedTarget: this,
				bubbles: true,
				composed: true,
			});
		}
		doc._active = this;
		fire(this, "focus", "FocusEvent", { relatedTarget: from, composed: true });
		if (doc._active === this)
			fire(this, "focusin", "FocusEvent", {
				relatedTarget: from,
				bubbles: true,
				composed: true,
			});
	},
	blur(this: any) {
		if (this.ownerDocument._active !== this) return;
		this.ownerDocument._active = null;
		fire(this, "blur", "FocusEvent", { composed: true });
		fire(this, "focusout", "FocusEvent", { bubbles: true, composed: true });
	},
};
export class HTMLElement_ extends Element_ {
	click() {
		if ((this as any).disabled) return;
		fire(this, "click", "MouseEvent", {
			bubbles: true,
			cancelable: true,
			composed: true,
			view: g,
		});
	}
	get dataset() {
		return new Proxy({} as any, {
			get: (_, k: string) =>
				typeof k === "string" ? this._a.get("data-" + dash(k)) : undefined,
			has: (_, k: string) => this._a.has("data-" + dash(k)),
			set: (_, k: string, v) => {
				this._put("data-" + dash(k), v);
				return true;
			},
			deleteProperty: (_, k: string) => {
				this._drop("data-" + dash(k));
				return true;
			},
			ownKeys: () =>
				[...this._a.keys()]
					.filter((k) => k.startsWith("data-"))
					.map((k) =>
						k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()),
					),
			getOwnPropertyDescriptor: (_, k: string) => ({
				configurable: true,
				enumerable: true,
				value: this._a.get("data-" + dash(k)),
			}),
		});
	}
	// A click on a <summary> opens or closes its <details>.
	_activates() {
		return (
			this.localName === "summary" &&
			this.parentNode?.localName === "details" &&
			[...this.parentNode.children].find(
				(c: any) => c.localName === "summary",
			) === this
		);
	}
	_activate(_event?: any) {
		this.parentNode.open = !this.parentNode.open;
	}
	get tabIndex() {
		const v = this._a.get("tabindex");
		return v !== undefined
			? Number(v) || 0
			: /^(input|button|select|textarea|iframe|frame|object|summary|a|area)$/.test(
						this.localName,
					)
				? 0
				: -1;
	}
	set tabIndex(v: any) {
		this._put("tabindex", v);
	}
	get innerText() {
		return this.textContent;
	}
	set innerText(v) {
		this.textContent = v;
	}
	get offsetParent() {
		return null;
	}
	get draggable() {
		const v = this._a.get("draggable");
		return v === "true" || (v !== "false" && this.localName === "img");
	}
	set draggable(v: any) {
		this._put("draggable", v);
	}
	get contentEditable() {
		return this._a.get("contenteditable") ?? "inherit";
	}
	set contentEditable(v: any) {
		this._put("contenteditable", v);
	}
}
Object.assign(HTMLElement_.prototype, focusMethods);
for (const n of ["offsetWidth", "offsetHeight", "offsetTop", "offsetLeft"])
	Object.defineProperty(HTMLElement_.prototype, n, {
		configurable: true,
		get: () => 0,
	});
reflect(HTMLElement_, ["title", "lang", "dir", "accessKey"]);
flags(HTMLElement_, ["hidden", "autofocus"]);
class SVGElement_ extends Element_ {
	get ownerSVGElement() {
		return this.parentElement?.closest("svg") ?? null;
	}
	get className() {
		return {
			baseVal: this._a.get("class") ?? "",
			animVal: this._a.get("class") ?? "",
		} as any;
	}
	set className(v: any) {
		this._put("class", v);
	}
	get dataset() {
		return Object.getOwnPropertyDescriptor(
			HTMLElement_.prototype,
			"dataset",
		)!.get!.call(this);
	}
	get tabIndex() {
		return Number(this._a.get("tabindex") ?? -1);
	}
}
Object.assign(SVGElement_.prototype, focusMethods);

// ---------- forms
const within = (e: any, id: string) => {
	const r = e.getRootNode();
	return r.getElementById
		? r.getElementById(id)
		: first(r, (x) => x._a.get("id") === id);
};
const formOf = (e: any) => {
	const id = e._a.get("form");
	return id ? within(e, id) : e.closest("form");
};
let labelVersion = -1;
let labelMap = new Map<any, any[]>();
const labelsOf = (e: any) => {
	if (e.getRootNode() !== document_)
		return list(
			[...e.getRootNode().querySelectorAll("label")].filter(
				(l: any) => l.control === e,
			),
		);
	if (labelVersion !== version) {
		labelMap = new Map();
		labelVersion = version;
		walk(document_, (l) => {
			if (l.localName === "label") {
				const c = l.control;
				if (c)
					labelMap.has(c) ? labelMap.get(c)!.push(l) : labelMap.set(c, [l]);
			}
		});
	}
	return list(labelMap.get(e) ?? []);
};
const inFieldset = (e: any) => {
	for (let p = e.parentElement; p; p = p.parentElement)
		if (p.localName === "fieldset" && p._a.has("disabled")) {
			const lg = child(p, /^legend$/);
			if (!lg?.contains(e)) return true;
		}
	return false;
};
const mail =
	/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
const size: Record<string, (v: string) => number> = {
	number: Number,
	range: Number,
	date: (v) => Date.parse(v) / 864e5,
	month: (v) => {
		const [y, m] = v.split("-");
		return +y! * 12 + +m! - 1;
	},
	time: (v) => Date.parse(`1970-01-01T${v}Z`) / 1000,
	"datetime-local": (v) => Date.parse(v + "Z") / 1000,
};
const validity = (e: any) => {
	const on = !e.disabled && !e._a.has("readonly"),
		type = e.type,
		v = e.localName === "fieldset" ? "" : e.value,
		get = (n: string) => e._a.get(n);
	const missing =
		on &&
		(type === "radio"
			? (() => {
					const all = group(e);
					return (
						all.some((r) => r._a.has("required")) && !all.some((r) => r.checked)
					);
				})()
			: e._a.has("required") && (type === "checkbox" ? !e.checked : v === ""));
	let kind = false,
		shape = false,
		over = false,
		under = false,
		step = false;
	if (v && e.localName === "input") {
		if (type === "email")
			kind = !(
				e._a.has("multiple") ? v.split(",").map((x: string) => x.trim()) : [v]
			).every((x: string) => mail.test(x));
		else if (type === "url") {
			try {
				new URL(v);
			} catch {
				kind = true;
			}
		}
		const p = get("pattern");
		if (
			p !== undefined &&
			/^(text|search|url|tel|email|password)$/.test(type)
		) {
			try {
				shape = !new RegExp(`^(?:${p})$`, "v").test(v);
			} catch {}
		}
		const n = size[type];
		if (n) {
			const at = n(v),
				min = get("min") ? n(get("min")) : NaN,
				max = get("max") ? n(get("max")) : NaN;
			over = at > max;
			under = at < min;
			const by =
				get("step")?.toLowerCase() === "any"
					? 0
					: Number(get("step")) > 0
						? Number(get("step"))
						: /^time|local$/.test(type)
							? 60
							: 1;
			if (by) {
				const from = !Number.isNaN(min)
						? min
						: get("value") && Number.isFinite(n(get("value")))
							? n(get("value"))
							: 0,
					k = (at - from) / by;
				step = Math.abs(k - Math.round(k)) > 1e-9 * Math.max(1, Math.abs(k));
			}
		}
	}
	const custom = !!e._custom;
	return {
		valid: !(missing || custom || kind || shape || over || under || step),
		valueMissing: missing,
		customError: custom,
		badInput: false,
		typeMismatch: kind,
		patternMismatch: shape,
		rangeOverflow: over,
		rangeUnderflow: under,
		stepMismatch: step,
		tooLong: false,
		tooShort: false,
	};
};
// Read later, it tells how things are then.
class ValidityState_ {
	constructor(e: any) {
		Object.defineProperty(this, "_e", { value: e });
	}
}
for (const k of [
	"valid",
	"valueMissing",
	"customError",
	"badInput",
	"typeMismatch",
	"patternMismatch",
	"rangeOverflow",
	"rangeUnderflow",
	"stepMismatch",
	"tooLong",
	"tooShort",
])
	Object.defineProperty(ValidityState_.prototype, k, {
		configurable: true,
		enumerable: true,
		get() {
			return (validity(this._e) as any)[k];
		},
	});
Object.defineProperty(ValidityState_, "name", { value: "ValidityState" });
g.ValidityState = ValidityState_;
const barred = (e: any) =>
	e.disabled ||
	inFieldset(e) ||
	e._a.has("readonly") ||
	/^(hidden|button|reset|fieldset|output)$/.test(e.type);
const control = (C: any) => {
	Object.defineProperties(C.prototype, {
		form: {
			configurable: true,
			get() {
				return formOf(this);
			},
		},
		labels: {
			configurable: true,
			get() {
				return this.type === "hidden" ? null : labelsOf(this);
			},
		},
		disabled: {
			configurable: true,
			enumerable: true,
			get() {
				return this._a.has("disabled");
			},
			set(v) {
				v ? this._put("disabled", "") : this._drop("disabled");
			},
		},
		validity: {
			configurable: true,
			get() {
				return (this._valid ??= new ValidityState_(this));
			},
		},
		validationMessage: {
			configurable: true,
			get() {
				return barred(this) || validity(this).valid
					? ""
					: this._custom || "Constraints not satisfied";
			},
		},
		willValidate: {
			configurable: true,
			get() {
				return !barred(this);
			},
		},
	});
	C.prototype.setCustomValidity = function (m: string) {
		this._custom = m;
	};
	C.prototype.checkValidity = C.prototype.reportValidity = function () {
		const ok = barred(this) || validity(this).valid;
		if (!ok) fire(this, "invalid", "Event", { cancelable: true });
		return ok;
	};
};
const noText =
	/^(checkbox|radio|number|email|date|datetime-local|month|week|time|color|range|file|submit|button|reset|image|hidden)$/;
// The click library replaces these on each field it touches, and looks for them on the field's own class.
const text = (C: any, always: boolean) => {
	const has = (e: any) => always || !noText.test(e.type);
	Object.defineProperties(C.prototype, {
		selectionStart: {
			configurable: true,
			enumerable: true,
			get() {
				return has(this) ? Math.min(this._from ?? 0, this.value.length) : null;
			},
			set(v) {
				if (has(this)) {
					this._from = Number(v);
				} else throw new DOMException("no selection", "InvalidStateError");
			},
		},
		selectionEnd: {
			configurable: true,
			enumerable: true,
			get() {
				return has(this) ? Math.min(this._to ?? 0, this.value.length) : null;
			},
			set(v) {
				if (has(this)) {
					this._to = Number(v);
				} else throw new DOMException("no selection", "InvalidStateError");
			},
		},
		selectionDirection: {
			configurable: true,
			get() {
				return has(this) ? "none" : null;
			},
			set() {},
		},
		setSelectionRange: {
			configurable: true,
			writable: true,
			enumerable: true,
			value(a: any, b: any) {
				if (!has(this))
					throw new DOMException("no selection", "InvalidStateError");
				this._from = Math.min(Number(a), Number(b));
				this._to = Number(b);
				fire(this, "select", "Event", { bubbles: true });
			},
		},
		setRangeText: {
			configurable: true,
			writable: true,
			enumerable: true,
			value(
				this: any,
				t: string,
				a = this.selectionStart,
				b = this.selectionEnd,
			) {
				const v = this.value;
				this.value = v.slice(0, a) + t + v.slice(b);
			},
		},
		select: {
			configurable: true,
			writable: true,
			enumerable: true,
			value() {
				if (has(this)) {
					this._from = 0;
					this._to = this.value.length;
					fire(this, "select", "Event", { bubbles: true });
				}
			},
		},
	});
};
const clean = (type: string, v: string) => {
	if (type === "number")
		return /^-?(?:\d+|\d*\.\d+)(?:[eE][-+]?\d+)?$/.test(v) ? v : "";
	if (type === "date") return /^\d{4,}-\d\d-\d\d$/.test(v) ? v : "";
	if (type === "time")
		return /^\d\d:\d\d(:\d\d(\.\d{1,3})?)?$/.test(v) ? v : "";
	if (type === "color")
		return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : "#000000";
	if (type === "range") return v; // see rangeValue
	return v.replace(/[\r\n]/g, "");
};
// A range always holds a number between min and max; the middle when nothing usable was given. Like jsdom, it is not moved to a step.
const rangeValue = (e: any, v: string) => {
	const n = (a: string, d: number) => {
			const x = e._a.get(a);
			return x != null && x.trim() !== "" && Number.isFinite(+x) ? +x : d;
		},
		min = n("min", 0),
		max = n("max", 100);
	if (v.trim() === "" || !Number.isFinite(+v))
		return String(max < min ? min : min + (max - min) / 2);
	return +v < min ? String(min) : +v > max ? String(max) : v;
};
const inputTypes = new Set(
	"text search tel url email password date month week time datetime-local number range color checkbox radio file submit image reset button hidden".split(
		" ",
	),
);
class FileList_ {
	get length() {
		return 0;
	}
	item(i: number) {
		return (this as any)[i] ?? null;
	}
	*[Symbol.iterator]() {}
}
Object.defineProperty(FileList_, "name", { value: "FileList" });
g.FileList = FileList_;
class HTMLInputElement_ extends HTMLElement_ {
	_v: string | null = null;
	_c: boolean | null = null;
	_chosen = false; // somebody chose: the attribute no longer decides
	_files: any;
	indeterminate = false;
	_custom = "";
	get type() {
		const t = this._a.get("type")?.toLowerCase();
		return t && inputTypes.has(t) ? t : "text";
	}
	set type(v) {
		this._put("type", v);
	}
	get value(): any {
		const type = this.type;
		if (type === "checkbox" || type === "radio")
			return this._a.get("value") ?? "on";
		if (type === "file")
			return this._files?.length ? `C:\\fakepath\\${this._files[0].name}` : "";
		if (
			type === "hidden" ||
			type === "submit" ||
			type === "button" ||
			type === "reset"
		)
			return this._a.get("value") ?? "";
		if (type === "range")
			return rangeValue(this, this._v ?? this._a.get("value") ?? "");
		return this._v ?? clean(type, this._a.get("value") ?? "");
	}
	set value(v: any) {
		const type = this.type;
		v = v === null ? "" : String(v);
		if (
			type === "checkbox" ||
			type === "radio" ||
			type === "hidden" ||
			type === "submit" ||
			type === "button" ||
			type === "reset"
		) {
			this._put("value", v);
			return;
		}
		if (type === "file") {
			if (v === "") this._files = undefined;
			else
				throw new DOMException(
					"This input element accepts a filename, which may only be programmatically set to the empty string.",
					"InvalidStateError",
				);
			return;
		}
		const before = this.value;
		this._v = clean(type, v);
		if (this._v !== before) this._from = this._to = this._v.length;
		version++;
	}
	declare _from: any;
	declare _to: any;
	get checked(): boolean {
		return this._c ?? this._a.has("checked");
	}
	set checked(v: any) {
		check(this, v);
	}
	get defaultValue() {
		return this._a.get("value") ?? "";
	}
	set defaultValue(v: any) {
		this._put("value", v);
	}
	get defaultChecked() {
		return this._a.has("checked");
	}
	set defaultChecked(v: any) {
		v ? this._put("checked", "") : this._drop("checked");
	}
	get valueAsNumber() {
		const v = this.value;
		return v === "" ? NaN : Number(v);
	}
	set valueAsNumber(v) {
		this.value = Number.isNaN(v) ? "" : String(v);
	}
	get valueAsDate() {
		return this.value ? new Date(this.value) : null;
	}
	get files() {
		return this.type === "file" ? (this._files ??= new FileList_()) : null;
	}
	set files(f: any) {
		this._files = f;
	}
	get list() {
		return document_.getElementById(this._a.get("list") ?? "");
	}
	get maxLength() {
		return Number(this._a.get("maxlength") ?? -1);
	}
	set maxLength(v: any) {
		this._put("maxlength", v);
	}
	get size() {
		return Number(this._a.get("size") ?? 20);
	}
	set size(v: any) {
		const n = Number(v) >>> 0;
		if (!n)
			throw new DOMException(
				"The value provided is 0, which is an invalid size.",
				"IndexSizeError",
			);
		this._put("size", String(n));
	}
	_clone() {
		const c = super._clone();
		c._v = this._v;
		c._c = this._c;
		c._chosen = this._chosen;
		return c;
	}
	_activates() {
		return (
			!this.disabled && /^(checkbox|radio|submit|reset|image)$/.test(this.type)
		);
	}
	declare disabled: boolean;
	declare form: any;
	declare name: string;
	_changed(n: string, v: string | null) {
		if (n === "checked" && !this._chosen) this._c = null;
		if (
			(n === "checked" ? v !== null && !this._chosen : n === "name") &&
			this.type === "radio" &&
			(this._c ?? this._a.has("checked"))
		)
			alone(this);
	}
	_before() {
		if (this.type === "checkbox") {
			const [c, i] = [this.checked, this.indeterminate];
			check(this, !c);
			this.indeterminate = false;
			return () => {
				check(this, c);
				this.indeterminate = i;
			};
		}
		if (this.type === "radio") {
			const was = group(this).find((o: any) => o.checked);
			const same = this.checked;
			check(this, true);
			this._same = same;
			return () => {
				check(this, false);
				if (was) check(was, true);
			};
		}
	}
	declare _same: any;
	_activate() {
		if (this.type === "submit" || this.type === "image")
			return submit(this.form, this);
		if (this.type === "reset") return this.form?.reset();
		// jsdom before 17 tells of a tick on a box that is not on the page too.
		if (
			(!this.isConnected && !(g.__jsdom < 17)) ||
			(this.type === "radio" && this._same)
		)
			return;
		fire(this, "input", "Event", { bubbles: true, composed: true });
		fire(this, "change", "Event", { bubbles: true });
	}
	stepUp(n = 1) {
		if (!/^(number|range|date|month|week|time|datetime-local)$/.test(this.type))
			throw new DOMException("This input has no steps.", "InvalidStateError");
		this.value = String(
			(Number(this.value) || 0) + n * (Number(this._a.get("step")) || 1),
		);
	}
	stepDown(n = 1) {
		this.stepUp(-n);
	}
	showPicker() {}
}
// React puts its own `checked` on each input to notice changes, so a click sets it underneath.
const check = (e: any, v: any) => {
	e._c = !!v;
	e._chosen = true;
	version++;
	if (v && e.type === "radio") alone(e);
};
const alone = (e: any) => {
	for (const o of group(e)) if (o !== e) o._c = false;
};
const group = (r: any): any[] => {
	const n = r._a.get("name");
	return n
		? [...r.getRootNode().querySelectorAll("input")].filter(
				(o: any) =>
					o.type === "radio" && o._a.get("name") === n && o.form === r.form,
			)
		: [r];
};
control(HTMLInputElement_);
text(HTMLInputElement_, false);
reflect(HTMLInputElement_, [
	"name",
	"placeholder",
	"min",
	"max",
	"step",
	"pattern",
	"accept",
	"autocomplete",
	"inputMode",
	"src",
	"alt",
]);
flags(HTMLInputElement_, ["required", "readOnly", "multiple"]);
class HTMLTextAreaElement_ extends HTMLElement_ {
	_v: string | null = null;
	_custom = "";
	declare _from: any;
	declare _to: any;
	get type() {
		return "textarea";
	}
	get value(): any {
		return this._v ?? this.textContent;
	}
	set value(v: any) {
		const b = this.value;
		this._v = v === null ? "" : String(v).replace(/\r\n?/g, "\n");
		if (b !== this._v) this._from = this._to = this._v.length;
		version++;
	}
	get defaultValue() {
		return this.textContent;
	}
	set defaultValue(v) {
		this.textContent = v;
	}
	get rows() {
		return Number(this._a.get("rows") ?? 2);
	}
	set rows(v: any) {
		this._put("rows", String(v));
	}
	get cols() {
		return Number(this._a.get("cols") ?? 20);
	}
	set cols(v: any) {
		this._put("cols", String(v));
	}
	get maxLength() {
		return Number(this._a.get("maxlength") ?? -1);
	}
	get textLength() {
		return this.value.length;
	}
}
control(HTMLTextAreaElement_);
text(HTMLTextAreaElement_, true);
reflect(HTMLTextAreaElement_, ["name", "placeholder", "autocomplete"]);
flags(HTMLTextAreaElement_, ["required", "readOnly"]);
class HTMLButtonElement_ extends HTMLElement_ {
	_custom = "";
	declare form: any;
	declare disabled: boolean;
	get type() {
		const t = this._a.get("type")?.toLowerCase();
		return t === "button" || t === "reset" ? t : "submit";
	}
	set type(v) {
		this._put("type", v);
	}
	_activates() {
		return true;
	}
	_activate() {
		if (this.disabled) return;
		if (this.type === "submit") submit(this.form, this);
		else if (this.type === "reset") this.form?.reset();
	}
}
control(HTMLButtonElement_);
reflect(HTMLButtonElement_, ["name", "value"]);
const submit = (form: any, submitter: any) => {
	if (!form?.isConnected) return;
	if (
		!form._a.has("novalidate") &&
		!submitter?._a.has("formnovalidate") &&
		!form.reportValidity()
	)
		return;
	if (
		fire(form, "submit", "SubmitEvent", {
			bubbles: true,
			cancelable: true,
			submitter,
		})
	)
		form.submit();
};
class HTMLFormElement_ extends HTMLElement_ {
	get elements() {
		const o: any = collection(
			[
				...this.getRootNode().querySelectorAll(
					"input,button,select,textarea,fieldset,output",
				),
			].filter((e: any) => e.form === this && e.type !== "image"),
		);
		// By name or id too: `form.elements.email`.
		const by = new Map<string, any[]>();
		for (const e of o)
			for (const k of new Set([e._a.get("id"), e._a.get("name")]))
				if (k) by.has(k) ? by.get(k)!.push(e) : by.set(k, [e]);
		for (const [k, all] of by) {
			let v = all[0];
			if (all.length > 1) {
				v = list(all);
				Object.defineProperty(v, "value", {
					get: () =>
						all.find((e) => e.type === "radio" && e.checked)?.value ?? "",
				});
			}
			if (!(k in o))
				Object.defineProperty(o, k, { value: v, configurable: true });
		}
		Object.defineProperty(o, "namedItem", {
			value: (k: string) => (by.has(k) ? o[k] : null),
			configurable: true,
		});
		return o;
	}
	get length() {
		return this.elements.length;
	}
	submit() {
		old._virtualConsole?.emit?.(
			"jsdomError",
			Object.assign(
				new Error("Not implemented: HTMLFormElement's submit() method"),
				{ type: "not-implemented" },
			),
		);
	}
	requestSubmit(s?: any) {
		submit(this, s ?? null);
	}
	reset() {
		if (fire(this, "reset", "Event", { bubbles: true, cancelable: true }))
			for (const e of this.elements) {
				e._v = null;
				e._c = null;
				e._chosen = false;
				if (e instanceof HTMLSelectElement_) {
					for (const o of e.options as any) o._sel = null;
					e._none = false;
					version++;
				}
			}
	}
	checkValidity() {
		return (
			[...this.elements].filter(
				(e: any) => e.checkValidity && !e.checkValidity(),
			).length === 0
		);
	}
	reportValidity() {
		return this.checkValidity();
	}
}
reflect(HTMLFormElement_, ["name", "target", "autocomplete"]);
Object.defineProperty(HTMLFormElement_.prototype, "action", {
	configurable: true,
	get() {
		try {
			return new URL(this._at("action") || g.location.href, g.location.href)
				.href;
		} catch {
			return this._at("action");
		}
	},
	set(v) {
		this._put("action", v);
	},
});
Object.defineProperty(HTMLFormElement_.prototype, "method", {
	configurable: true,
	get() {
		const v = (this._at("method") ?? "").toLowerCase();
		return v === "post" || v === "dialog" ? v : "get";
	},
	set(v) {
		this._put("method", v);
	},
});
flags(HTMLFormElement_, ["noValidate"]);
class HTMLLabelElement_ extends HTMLElement_ {
	get control() {
		const f = this._a.get("for");
		const ok = (e: any) =>
			/^(input|button|select|textarea|meter|output|progress)$/.test(
				e.localName,
			) && e.type !== "hidden";
		if (f !== undefined) {
			const e = within(this, f);
			return e && ok(e) ? e : null;
		}
		return first(this, ok);
	}
	get form() {
		return this.control?.form ?? null;
	}
	_activates() {
		return true;
	}
	_activate(event: any) {
		const c = this.control;
		if (!c || c.disabled || c.contains(event.target)) return;
		const i = event.target.closest?.("a[href],button,input,select,textarea");
		if (i && this.contains(i)) return;
		fire(c, "click", "MouseEvent", {
			bubbles: true,
			cancelable: true,
			composed: true,
			view: g,
		});
	}
}
reflect(HTMLLabelElement_, ["htmlFor"]);
class HTMLSelectElement_ extends HTMLElement_ {
	_custom = "";
	get size() {
		return Number(this._a.get("size") ?? 0) || 0;
	}
	set size(v: any) {
		this._put("size", String(v));
	}
	get type() {
		return this.multiple ? "select-multiple" : "select-one";
	}
	declare multiple: boolean;
	// What is chosen stays so when a select is made to hold several: one passed over stays passed over.
	_put(name: string, v: any) {
		if (name === "multiple" && !this._a.has(name))
			for (const o of this.options as any) {
				const chosen = o.selected;
				if (chosen !== (o._sel ?? o._a.has("selected"))) o._sel = chosen;
			}
		super._put(name, v);
	}
	// A select made to hold one choice lets go of all but the last, for good.
	_drop(name: string) {
		if (name === "multiple" && this._a.has(name))
			for (const o of [...this.options]
				.filter((o: any) => o.selected)
				.slice(0, -1))
				(o as any)._sel = false;
		super._drop(name);
	}
	get options() {
		return collection(this.querySelectorAll("option"));
	}
	get length() {
		return this.options.length;
	}
	[Symbol.iterator]() {
		return this.options[Symbol.iterator]();
	}
	add(o: any, before: any = null) {
		const at =
			typeof before === "number" ? (this.options[before] ?? null) : before;
		(at?.parentNode ?? this).insertBefore(o, at);
	}
	get selectedOptions() {
		return collection([...this.options].filter((o: any) => o.selected));
	}
	get selectedIndex() {
		return [...this.options].findIndex((o: any) => o.selected);
	}
	set selectedIndex(i: number) {
		const all = [...this.options];
		for (const [n, o] of all.entries()) o._sel = n === i;
		this._none = !all[i]; // none chosen by name stays none, as after a `value` no option has
		version++;
	}
	get value() {
		return this.selectedOptions[0]?.value ?? "";
	}
	set value(v: any) {
		let hit = false;
		for (const o of this.options) {
			o._sel = !hit && o.value === String(v);
			if (o._sel) hit = true;
		}
		this._none = !hit;
		version++;
	}
	_none = false;
}
control(HTMLSelectElement_);
reflect(HTMLSelectElement_, ["name", "autocomplete"]);
flags(HTMLSelectElement_, ["multiple", "required"]);
class HTMLOptionElement_ extends HTMLElement_ {
	_sel: boolean | null = null;
	get _select() {
		return this.closest("select") as any;
	}
	get selected(): boolean {
		const s = this._select;
		const own = this._sel ?? this._a.has("selected");
		if (!s || s.multiple || s._none || (s._a.has("size") && s.size > 1))
			return own;
		const all = [...s.options];
		// One choice only: of several marked as chosen, the last has it.
		if (own)
			return !all
				.slice(all.indexOf(this) + 1)
				.some((o: any) => o._sel ?? o._a.has("selected"));
		return (
			!all.some((o: any) => o._sel ?? o._a.has("selected")) &&
			all.find(
				(o: any) =>
					!o.disabled &&
					!(
						o.parentNode.localName === "optgroup" &&
						o.parentNode._a.has("disabled")
					),
			) === this
		);
	}
	set selected(v: any) {
		const s = this._select;
		if (v && s && !s.multiple) for (const o of s.options) o._sel = false;
		this._sel = !!v;
		if (s) s._none = false;
		version++;
	}
	get defaultSelected() {
		return this._a.has("selected");
	}
	set defaultSelected(v: any) {
		v ? this._put("selected", "") : this._drop("selected");
	}
	get value() {
		return this._a.get("value") ?? this.text;
	}
	set value(v: any) {
		this._put("value", v);
	}
	get text() {
		return this.textContent.trim().replace(/\s+/g, " ");
	}
	get label() {
		return this._a.get("label") ?? this.text;
	}
	get index() {
		return indexIn(this._select?.options ?? [this], this);
	}
	get form() {
		return this._select?.form ?? null;
	}
}
flags(HTMLOptionElement_, ["disabled"]);
class HTMLFieldSetElement_ extends HTMLElement_ {
	get type() {
		return "fieldset";
	}
	get elements() {
		return collection(
			this.querySelectorAll("input,button,select,textarea,fieldset"),
		);
	}
}
control(HTMLFieldSetElement_);
reflect(HTMLFieldSetElement_, ["name"]);
const url = (C: any, a: string) =>
	Object.defineProperty(C.prototype, a, {
		configurable: true,
		get() {
			const v = this._a.get(a);
			if (v === undefined) return "";
			try {
				return new URL(v, old.location.href).href;
			} catch {
				return v;
			}
		},
		set(v) {
			this._put(a, v);
		},
	});
const soon = globalThis.setTimeout;
class HTMLAnchorElement_ extends HTMLElement_ {
	_activates() {
		return this._a.has("href");
	}
	_activate() {
		const h = this._a.get("href")!;
		if (
			!this.isConnected ||
			!/^(_self|_top|_parent|)$/i.test(this._a.get("target") ?? "")
		)
			return;
		// As in jsdom (and browsers), the address changes a turn later: one of the page's own clock, which would otherwise
		// see nothing left to wait for and jump ahead of it.
		if (h.startsWith("#"))
			(g.__pageTimeout ?? soon)(() => (old.location.hash = h), 0);
		else if (!/^(javascript|mailto|tel):/.test(h))
			g.setTimeout(
				() =>
					old._virtualConsole?.emit?.(
						"jsdomError",
						Object.assign(
							new Error("Not implemented: navigation to another Document"),
							{ type: "not-implemented" },
						),
					),
				0,
			);
	}
	get text() {
		return this.textContent;
	}
	toString() {
		return (this as any).href;
	}
}
url(HTMLAnchorElement_, "href");
reflect(HTMLAnchorElement_, ["target", "rel", "download", "type"]);
for (const p of [
	"pathname",
	"search",
	"hash",
	"host",
	"hostname",
	"protocol",
	"origin",
	"port",
])
	Object.defineProperty(HTMLAnchorElement_.prototype, p, {
		configurable: true,
		get() {
			try {
				return (new URL(this.href) as any)[p];
			} catch {
				return p === "protocol" ? ":" : "";
			}
		},
	});
class HTMLImageElement_ extends HTMLElement_ {
	get complete() {
		return !this._a.get("src");
	}
	get naturalWidth() {
		return 0;
	}
	get naturalHeight() {
		return 0;
	}
	get currentSrc() {
		return (this as any).src;
	}
	get width() {
		return Number(this._a.get("width") ?? 0);
	}
	set width(v: any) {
		this._put("width", v);
	}
	get height() {
		return Number(this._a.get("height") ?? 0);
	}
	set height(v: any) {
		this._put("height", v);
	}
}
url(HTMLImageElement_, "src");
reflect(HTMLImageElement_, ["alt", "srcset", "sizes", "loading"]);
class HTMLTableElement_ extends HTMLElement_ {
	get rows() {
		return collection(this.querySelectorAll("tr"));
	}
	get tBodies() {
		return collection(this.querySelectorAll("tbody"));
	}
	get tHead() {
		return this.querySelector("thead");
	}
}
class HTMLTableCellElement_ extends HTMLElement_ {
	get colSpan() {
		return Number(this._a.get("colspan") ?? 1);
	}
	set colSpan(v: any) {
		this._put("colspan", String(v));
	}
	get rowSpan() {
		return Number(this._a.get("rowspan") ?? 1);
	}
	set rowSpan(v: any) {
		this._put("rowspan", String(v));
	}
	get cellIndex() {
		return indexIn(this.parentElement?.children ?? [], this);
	}
	get scope() {
		const v = this._a.get("scope")?.toLowerCase() ?? "";
		return /^(row|col|rowgroup|colgroup)$/.test(v) ? v : "";
	}
	set scope(v: any) {
		this._put("scope", String(v));
	}
}
class HTMLTableRowElement_ extends HTMLElement_ {
	get cells() {
		return this.children;
	}
	get rowIndex() {
		return indexIn(this.closest("table")?.rows ?? [], this);
	}
}
class HTMLIFrameElement_ extends HTMLElement_ {
	_doc: any = (iframes++, null);
	get contentDocument() {
		if (!this.isConnected) return null;
		if (!this._doc) {
			// Each window scrolls by itself, and a test may put a value of its own there and take it back.
			const own = {
				value: 0,
				writable: true,
				configurable: true,
				enumerable: true,
			};
			const d = (this._doc = page("")),
				t: any = new EventTarget_(),
				w: any = Object.create(g, {
					scrollX: own,
					scrollY: own,
					pageXOffset: own,
					pageYOffset: own,
					document: { value: d },
					frameElement: { value: this },
					parent: { value: g },
				});
			w.window = w.self = w;
			d._win = t;
			w.addEventListener = (...a: any[]) => t.addEventListener(...a);
			w.removeEventListener = (...a: any[]) => t.removeEventListener(...a);
			w.dispatchEvent = (e: any) => dispatch(t, e);
			w.getSelection = () => d._sel;
			Object.defineProperty(d, "defaultView", {
				value: w,
				configurable: true,
			});
		}
		return this._doc;
	}
	get contentWindow() {
		return this.contentDocument?.defaultView ?? null;
	}
}
url(HTMLIFrameElement_, "src");
reflect(HTMLIFrameElement_, ["name", "srcdoc", "allow", "sandbox"]);
// The declarations of a block, and the blocks nested in it.
const nesting = (t: string): [string, string[]] => {
	if (!t.includes("{")) return [t, []];
	const blocks: string[] = [];
	let own = "",
		depth = 0,
		from = 0,
		quote = "";
	for (let i = 0; i < t.length; i++) {
		const c = t[i]!;
		if (c === "\\") i++;
		else if (quote) {
			if (c === quote) quote = "";
		} else if (c === '"' || c === "'") quote = c;
		else if (c === "{") depth++;
		else if (c === "}" && --depth === 0) {
			blocks.push(t.slice(from, i + 1).trim());
			from = i + 1;
		} else if (c === ";" && !depth) {
			own += t.slice(from, i + 1);
			from = i + 1;
		}
	}
	return [depth ? own : own + t.slice(from), blocks];
};
// A value as a browser writes it back: an address quoted, a font's name in double quotes.
const rewritten = (name: string, v: string) => {
	const out = v.replace(
		/url\(\s*((?:\\.|[^"'()\\\s])+)\s*\)/g,
		(_, u) => `url("${u.replace(/\\(.)/g, "$1")}")`,
	);
	return name === "font-family" ? out.replace(/'([^'"\\]*)'/g, '"$1"') : out;
};
// The parts a short form stands for, listed beside it.
const partsOf = (name: string, v: string): [string, string][] => {
	if (v.includes("(")) return [];
	const w = v.split(/\s+/);
	if (name === "margin" || name === "padding") {
		const [t = "", r = t, b = t, l = r] = w;
		return four(name).map((n, i) => [n, [t, r, b, l][i]!]);
	}
	if (name === "flex" && /^[\d.]+$/.test(w[0]!)) {
		const [grow = "", shrink = "1", basis = "0%"] = w;
		return [
			["flex-grow", grow],
			["flex-shrink", shrink],
			["flex-basis", basis],
		];
	}
	return [];
};
// What a rule of a sheet declares, as a browser's object model lists it: nothing CSS does not know, values written out
// its way, and the parts of a short form. (An element's own `style` is left as written.)
const declaredStyle = (text: string) => {
	const style = new Style_(null);
	style.cssText = text;
	const known = new Map<string, string>();
	for (const [k, v] of style._m)
		if (k.startsWith("--")) known.set(k, v);
		else if (k.startsWith("-") || k in Style_.prototype)
			known.set(k, rewritten(k, v));
	style._m = known;
	style._raw = style.cssText; // the rule is still written with its short forms
	const all = new Map<string, string>();
	for (const [k, v] of known) {
		const parts = partsOf(k, v);
		for (const [part, value] of parts) {
			all.set(part, value);
			if (style._p?.has(k)) style._p.add(part);
		}
		all.set(
			k,
			k === "flex" && parts.length ? parts.map((p) => p[1]).join(" ") : v,
		);
	}
	style._m = all;
	return style;
};
// Rules are read only when someone asks for them.
class Rule_ {
	_i: any;
	constructor(
		public _t: string,
		public parentStyleSheet: any = null,
		public parentRule: any = null,
	) {}
	get _o() {
		return (this._i ??= (() => {
			const t = this._t.trim(),
				i = t.indexOf("{");
			return i < 0
				? { head: t.replace(/;$/, ""), body: null }
				: {
						head: t.slice(0, i).trim(),
						body: t.slice(i + 1, t.lastIndexOf("}")).trim(),
					};
		})());
	}
	get _at() {
		return this._o.head[0] === "@"
			? /^@(?:-\w+-)?([\w-]+)/.exec(this._o.head)![1]
			: "";
	}
	get type() {
		return (
			(
				{
					"": 1,
					import: 3,
					media: 4,
					"font-face": 5,
					page: 6,
					keyframes: 7,
					supports: 12,
				} as any
			)[this._at!] ?? 0
		);
	}
	get selectorText() {
		return this._at ? undefined : this._o.head;
	}
	get name() {
		return this._at === "keyframes" ? this._o.head.split(/\s+/)[1] : undefined;
	}
	get conditionText() {
		return /^(media|supports|container)$/.test(this._at!)
			? this._o.head.replace(/^@\S+\s*/, "")
			: undefined;
	}
	get media() {
		return this._at === "media"
			? { mediaText: this.conditionText, length: 1 }
			: undefined;
	}
	// What is declared here, and the rules written inside, apart.
	get _parts(): [string, string[]] {
		return (this._o.parts ??= nesting(this._o.body ?? ""));
	}
	get style() {
		if (this._at && this._at !== "font-face") return undefined;
		return (this._o.style ??= declaredStyle(this._parts[0]));
	}
	get cssRules() {
		if (!this._at)
			return (this._o.rules ??= this._parts[1].map((r) =>
				rule(r, this.parentStyleSheet, this),
			));
		return /^(media|supports|container|layer|keyframes)$/.test(this._at!)
			? (this._o.rules ??= readRules(
					this._o.body ?? "",
					this.parentStyleSheet,
					this,
				))
			: undefined;
	}
	get cssText(): string {
		const { head, body } = this._o;
		if (body === null) return head + ";";
		const own = this.style?._raw ?? this.style?.cssText;
		const inside = this.cssRules?.map((r: any) => r.cssText);
		if (!inside || (!this._at && !inside.length))
			return `${head} { ${own ?? body} }`;
		return `${head} {\n  ${[...(own ? [own] : []), ...inside].join("\n  ")}\n}`;
	}
}
const Import_ = class extends Rule_ {},
	Media_ = class extends Rule_ {},
	Keyframes_ = class extends Rule_ {},
	Supports_ = class extends Rule_ {},
	FontFace_ = class extends Rule_ {},
	StyleRule_ = class extends Rule_ {};
const ruleClass: Record<string, any> = {
	import: Import_,
	media: Media_,
	keyframes: Keyframes_,
	supports: Supports_,
	"font-face": FontFace_,
};
const rule = (t: string, sheet: any, parent: any = null) => {
	const at = /^\s*@(?:-\w+-)?([\w-]+)/.exec(t);
	return new (at ? (ruleClass[at[1]!] ?? Rule_) : StyleRule_)(t, sheet, parent);
};
const readRules = (css: string, sheet: any, parent: any = null) => {
	const out: any[] = [],
		// Comments go, but what only looks like one inside a string stays.
		t = css.replace(
			/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|\/\*[\s\S]*?(?:\*\/|$)/g,
			(_, text) => text ?? "",
		);
	let depth = 0,
		from = 0,
		quote = "";
	for (let i = 0; i < t.length; i++) {
		const c = t[i]!;
		if (quote) {
			if (c === "\\") i++;
			else if (c === quote) quote = "";
			continue;
		}
		if (c === '"' || c === "'") quote = c;
		else if (c === "{") depth++;
		else if ((c === "}" && --depth === 0) || (c === ";" && !depth)) {
			const r = t.slice(from, i + 1);
			from = i + 1;
			if (r.trim().length > 1) out.push(rule(r, sheet, parent));
		}
	}
	// A block still open where the text ends is closed there, as a browser does.
	if (depth > 0)
		out.push(rule(t.slice(from) + "}".repeat(depth), sheet, parent));
	return out;
};
class Sheet_ {
	_from: string | null = null;
	_r: any[] = [];
	disabled = false;
	href = null;
	type = "text/css";
	title = null;
	media = { mediaText: "", length: 0 };
	constructor(public ownerNode: any = null) {}
	get cssRules() {
		const t = this.ownerNode?.textContent ?? this._from ?? "";
		if (t !== this._from) {
			// New text replaces the rules, those still to be written as well.
			if (this._from !== null && this.ownerNode) this.ownerNode.__later = null;
			this._from = t;
			this._r = readRules(t, this);
		}
		const later = this.ownerNode?.__later;
		if (later) {
			this.ownerNode.__later = null;
			for (const write of later) write(this);
		}
		return this._r;
	}
	get rules() {
		return this.cssRules;
	}
	_edits = 0; // rules written or taken out one at a time
	insertRule(r: string, i = 0) {
		this.cssRules.splice(i, 0, rule(r, this));
		this._edits++;
		sheetEdits++;
		return i;
	}
	deleteRule(i: number) {
		this.cssRules.splice(i, 1);
		this._edits++;
		sheetEdits++;
	}
	replaceSync(t: string) {
		this._from = t;
		this._r = readRules(t, this);
		sheetEdits++;
	}
	replace(t: string) {
		this.replaceSync(t);
		return Promise.resolve(this);
	}
}
// A package may keep rules back until the sheet is read (`__later` on the tag), but only while nobody else listens to
// `insertRule` or `cssRules`. The answer is the `insertRule` to write them with.
{
	const insert = Sheet_.prototype.insertRule,
		read = Object.getOwnPropertyDescriptor(Sheet_.prototype, "cssRules")!.get;
	Object.defineProperty(g, "__mayWait", {
		configurable: true,
		writable: true,
		value: (tag: any) =>
			tag.sheet?.insertRule === insert &&
			Object.getOwnPropertyDescriptor(Sheet_.prototype, "cssRules")?.get ===
				read &&
			insert,
	});
}
class HTMLStyleElement_ extends HTMLElement_ {
	_sheet: any;
	get sheet() {
		return this.isConnected ? (this._sheet ??= new Sheet_(this)) : null;
	}
}
class HTMLCanvasElement_ extends HTMLElement_ {
	width = 300;
	height = 150;
	getContext() {
		return null;
	}
	toDataURL() {
		return "";
	}
}
class HTMLTemplateElement_ extends HTMLElement_ {
	content = new DocumentFragment_();
	cloneNode(deep = false) {
		const c = super.cloneNode(deep);
		if (deep)
			for (let k = this.content.firstChild; k; k = k.nextSibling)
				c.content.appendChild(k.cloneNode(true));
		return c;
	}
}
class HTMLDetailsElement_ extends HTMLElement_ {
	get open() {
		return this._a.has("open");
	}
	set open(v: any) {
		this.toggleAttribute("open", !!v);
	}
	setAttribute(k: string, v: any) {
		const was = this.open;
		super.setAttribute(k, v);
		if (this.open !== was) this._told();
	}
	removeAttribute(k: string) {
		const was = this.open;
		super.removeAttribute(k);
		if (this.open !== was) this._told();
	}
	_telling = false;
	_told() {
		if (this._telling) return;
		this._telling = true;
		g.setTimeout(() => {
			this._telling = false;
			fire(this, "toggle");
		}, 0);
	}
}
class HTMLDialogElement_ extends HTMLElement_ {
	show() {
		this._put("open", "");
	}
	showModal() {
		this.show();
	}
	close() {
		this._drop("open");
		fire(this, "close");
	}
	get open() {
		return this._a.has("open");
	}
}
class HTMLMediaElement_ extends HTMLElement_ {
	play() {
		return Promise.resolve();
	}
	pause() {}
	load() {}
	_muted: boolean | null = null;
	get muted() {
		return this._muted ?? this._a.has("muted");
	}
	// Told at once, as jsdom does; a browser tells it a task later.
	set muted(v: any) {
		if (!!v === this.muted) return;
		this._muted = !!v;
		fire(this, "volumechange", "Event", {});
	}
}

const classes: Record<string, any> = {
	HTMLElement: HTMLElement_,
	HTMLInputElement: HTMLInputElement_,
	HTMLTextAreaElement: HTMLTextAreaElement_,
	HTMLButtonElement: HTMLButtonElement_,
	HTMLFormElement: HTMLFormElement_,
	HTMLLabelElement: HTMLLabelElement_,
	HTMLSelectElement: HTMLSelectElement_,
	HTMLOptionElement: HTMLOptionElement_,
	HTMLFieldSetElement: HTMLFieldSetElement_,
	HTMLAnchorElement: HTMLAnchorElement_,
	HTMLImageElement: HTMLImageElement_,
	HTMLTableElement: HTMLTableElement_,
	HTMLTableCellElement: HTMLTableCellElement_,
	HTMLTableRowElement: HTMLTableRowElement_,
	HTMLIFrameElement: HTMLIFrameElement_,
	HTMLStyleElement: HTMLStyleElement_,
	HTMLCanvasElement: HTMLCanvasElement_,
	HTMLTemplateElement: HTMLTemplateElement_,
	HTMLDialogElement: HTMLDialogElement_,
	HTMLDetailsElement: HTMLDetailsElement_,
	HTMLMediaElement: HTMLMediaElement_,
	HTMLVideoElement: class extends HTMLMediaElement_ {},
	HTMLAudioElement: class extends HTMLMediaElement_ {},
};
for (const n of Object.getOwnPropertyNames(old))
	if (/^HTML\w+Element$/.test(n) && !classes[n])
		classes[n] = class extends HTMLElement_ {};
const tag = (C: any, n: string) =>
	Object.defineProperty(C.prototype, Symbol.toStringTag, {
		value: n,
		configurable: true,
	});
for (const n of Object.keys(classes)) {
	Object.defineProperty(classes[n], "name", { value: n });
	tag(classes[n], n);
}
for (const n of Object.keys(events)) tag(events[n], n);
for (const [C, n] of [
	[Element_, "Element"],
	[SVGElement_, "SVGElement"],
	[Text_, "Text"],
	[Comment_, "Comment"],
	[DocumentFragment_, "DocumentFragment"],
	[ShadowRoot_, "ShadowRoot"],
] as const)
	tag(C, n);
const byTag = new Map<string, any>();
export const make = (tag: string, ns = HTML): any => {
	if (ns !== HTML)
		return ns === SVG ? new SVGElement_(tag, ns) : new Element_(tag, ns);
	let C = byTag.get(tag);
	if (!C) {
		let n = "HTMLElement";
		try {
			n = oldDoc.createElement(tag).constructor.name;
		} catch {
			throw new DOMException(
				`"${tag}" is not a valid element name`,
				"InvalidCharacterError",
			);
		}
		byTag.set(tag, (C = classes[n] ?? HTMLElement_));
	}
	return new C(tag, ns);
};
// A script that code puts on the page runs, as in a browser; one that came with `innerHTML` does not.
let scripts = 0;
const runScripts = (n: any) => {
	if (n.getRootNode() !== document_) return;
	const run = (e: any) => {
		if (e.localName !== "script" || e._ran !== false) return;
		if (
			/^(|module|(text|application)\/(x-)?(java|ecma)script)$/i.test(e.type)
		) {
			const code = e.textContent;
			if (e._a.has("src") || !code) return;
			e._ran = true;
			if (/^module$/i.test(e.type)) return;
			document_._script = e;
			try {
				g.eval(code);
			} catch (error) {
				report(error);
			} finally {
				document_._script = null;
			}
		}
	};
	run(n);
	walk(n, run);
};
// An iframe with no address of its own fires `load` once the code that put it on the page is done, and again if it is
// moved. As a promise, not a timer: jsdom's arrives before a runner gets from a hook to its test.
const settled = Promise.resolve();
let iframes = 0; // made so far
const loadFrames = (n: any) => {
	if (!n.isConnected) return;
	const load = (e: any) => {
		if (e.localName !== "iframe") return;
		const src = e._a.get("src");
		if (src && !src.startsWith("about:blank") && !e._a.has("srcdoc")) return;
		settled.then(() => {
			if (e.isConnected) dispatch(e, new Event_("load"));
		});
	};
	load(n);
	walk(n, load);
};
let apart = false; // what is made now is for a <template>
const convert = (n: any): any => {
	if (n.nodeType === 3) return new Text_(n.data);
	if (n.nodeType === 8) return new Comment_(n.data);
	const e = make(n.localName, n.namespaceURI);
	e._apart = apart;
	for (const a of n.attributes) {
		if (a.ns) (e._ns ??= new Map()).set(a.name, a.ns);
		e._put(a.name, a.value);
	}
	const into = e.content && e.localName === "template" ? e.content : e;
	for (const c of n.childNodes) into.appendChild(convert(c));
	return e;
};
const setInner = (e: any, h: any) => {
	h = h == null ? "" : String(h);
	const into =
		e.localName === "template" && e.namespaceURI === HTML ? e.content : e;
	clear(into);
	if (e.localName === "html" && e.namespaceURI === HTML) return setRoot(e, h);
	if (!h) return;
	// What is inside a <style> or <script> is text, whatever it looks like.
	const raw = e.namespaceURI === HTML && /^(style|script)$/.test(e.localName);
	if (raw || !/[<&\r\0]/.test(h)) {
		into.appendChild(new Text_(h));
		return;
	}
	const t = oldDoc.createElement("template");
	// Inside SVG and MathML what is written belongs to that namespace, except in the places that hold HTML again.
	const space =
		e.namespaceURI === SVG && !/^(foreignObject|desc|title)$/.test(e.localName)
			? "svg"
			: e.namespaceURI === MATHML && !/^(m[ionst]|mtext)$/.test(e.localName)
				? "math"
				: undefined;
	t.innerHTML = space ? `<${space}>${h}</${space}>` : h;
	const from = space ? t.content.childNodes[0] : t.content;
	// Inside an element these three tags are passed over, as a browser does; what is in them stays.
	const parsed =
		e.localName !== "html" && /<(html|head|body)[\s/>]/i.test(h)
			? withoutPageTags(from.childNodes)
			: from.childNodes;
	apart = into !== e;
	try {
		for (const c of parsed) {
			const n = into.appendChild(convert(c));
			// A defined tag becomes its element right away, on the page or not; a template's content stays as written.
			if (custom && !apart) custom.created(n);
		}
	} finally {
		apart = false;
	}
};
// What is written into <html> always makes a head and a body, even from nothing.
const setRoot = (e: any, h: string) => {
	const head = make("head", HTML),
		body = make("body", HTML),
		t = oldDoc.createElement("template");
	t.innerHTML = h;
	const place = (n: any) => {
		const own = n.nodeType === 1 && n.namespaceURI === HTML ? n.localName : "";
		if (own === "html") return n.childNodes.forEach(place);
		const into =
			own === "head" ||
			(!body.firstChild && /^(title|meta|link|style|script|base)$/.test(own))
				? head
				: body;
		if (own === "head" || own === "body") {
			for (const a of n.attributes ?? []) into._put(a.name, a.value);
			for (const c of n.childNodes) into.appendChild(convert(c));
		} else if (body.firstChild || n.nodeType !== 3 || n.data.trim())
			into.appendChild(convert(n));
	};
	[...t.content.childNodes].forEach(place);
	e.appendChild(head);
	e.appendChild(body);
};
const withoutPageTags = (nodes: any[]): any[] =>
	nodes.flatMap((n) => {
		if (n.nodeType !== 1) return [n];
		const inside = withoutPageTags(n.childNodes);
		return /^(html|head|body)$/.test(n.localName) && n.namespaceURI === HTML
			? inside
			: [{ ...n, childNodes: inside }];
	});
const esc = (s: string) =>
	s
		.replace(/&/g, "&amp;")
		.replace(/\u00a0/g, "&nbsp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
const voids = new Set(
	"area base br col embed hr img input link meta source track wbr".split(" "),
);
class HTMLSlotElement_ extends HTMLElement_ {
	get name() {
		return this._a.get("name") ?? "";
	}
	set name(v: any) {
		this._put("name", v);
	}
	assignedNodes(o?: any): any[] {
		const host = this.getRootNode()._host;
		if (!host) return [];
		const own = [...host.childNodes].filter((n: any) => slotOf(n) === this);
		if (!o?.flatten) return own;
		return (
			own.length
				? own
				: [...this.childNodes].filter((n: any) => n.nodeType !== 8)
		).flatMap((n: any) =>
			n instanceof HTMLSlotElement_ && n.getRootNode()._host
				? n.assignedNodes(o)
				: [n],
		);
	}
	assignedElements(o?: any) {
		return this.assignedNodes(o).filter((n: any) => n.nodeType === 1);
	}
}
classes.HTMLSlotElement = HTMLSlotElement_;
Object.defineProperty(HTMLSlotElement_, "name", { value: "HTMLSlotElement" });
const inner = (n: any): string => {
	let s = "";
	// A template writes its content, not what script has put under the element itself (React does).
	for (
		let c = (n.localName === "template" && n.content ? n.content : n)
			.firstChild;
		c;
		c = c.nextSibling
	)
		s += serialize(c);
	return s;
};
const needsQuoting = /[&\u00a0"]/;
const quoted = (v: string) =>
	needsQuoting.test(v)
		? v
				.replace(/&/g, "&amp;")
				.replace(/\u00a0/g, "&nbsp;")
				.replace(/"/g, "&quot;")
		: v;
export const serialize = (n: any): string => {
	if (n.nodeType === 3) return esc(n.data);
	if (n.nodeType === 8) return `<!--${n.data}-->`;
	if (n.nodeType !== 1) return inner(n);
	let s = "<" + n.localName;
	if (n._al || !n._a)
		for (const a of n.attributes) s += ` ${a.name}="${quoted(a.value)}"`;
	else for (const k of n._a.keys()) s += ` ${k}="${quoted(n.getAttribute(k))}"`;
	if (/^(script|style)$/.test(n.localName)) {
		// Text as it is; a comment put there is still written as one.
		let raw = "";
		for (let c = n.firstChild; c; c = c.nextSibling)
			raw += c.nodeType === 3 ? c.data : serialize(c);
		return `${s}>${raw}</${n.localName}>`;
	}
	return voids.has(n.localName) ? s + ">" : `${s}>${inner(n)}</${n.localName}>`;
};

// ---------- selectors
type M = (e: any, scope: any) => boolean;
const cache = new Map<string, M>();
const bad = (s: string) => {
	throw new DOMException(`'${s}' is not a valid selector`, "SyntaxError");
};
const compile = (s: string): M => {
	let m = cache.get(s);
	if (!m) cache.set(s, (m = parse(String(s))));
	return m;
};
const splitTop = (s: string) => {
	const o: string[] = [];
	let d = 0,
		q = "",
		at = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s[i]!;
		if (c === "\\") {
			i++;
			continue;
		}
		if (q) {
			if (c === q) q = "";
		} else if (c === '"' || c === "'") q = c;
		else if (c === "(" || c === "[") d++;
		else if (c === ")" || c === "]") d--;
		else if (c === "," && !d) {
			o.push(s.slice(at, i));
			at = i + 1;
		}
	}
	o.push(s.slice(at));
	return o;
};
const unesc = (s: string) =>
	s.replace(/\\([0-9a-fA-F]{1,6})\s?|\\(.)/g, (_, h, c) =>
		h ? String.fromCodePoint(parseInt(h, 16)) : c,
	);
const IDENT = /^(?:\\[0-9a-fA-F]{1,6}\s?|\\.|[\w-]|[^\x00-\x7F])+/;
const parse = (s: string): M => {
	const parts = splitTop(s).map((p) => one(p.trim(), s));
	return parts.length === 1
		? parts[0]!
		: (e, sc) => parts.some((p) => p(e, sc));
};
const nth = (a: string) => {
	a = a.replace(/\s/g, "");
	if (a === "odd") a = "2n+1";
	if (a === "even") a = "2n";
	const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(a);
	if (!m) return (i: number) => i === Number(a);
	const k = m[1] === "" || m[1] === "+" ? 1 : m[1] === "-" ? -1 : Number(m[1]);
	const b = Number(m[2] ?? 0);
	return (i: number) =>
		k === 0 ? i === b : (i - b) / k >= 0 && (i - b) % k === 0;
};
const one = (s: string, whole: string): M => {
	if (!s) bad(whole);
	let left: M | undefined,
		comb = "";
	if (/^[>+~]/.test(s)) {
		left = (e, sc) => e === sc;
		comb = s[0]!;
		s = s.slice(1).trim();
	}
	while (s) {
		const tests: M[] = [];
		let m: RegExpExecArray | null;
		if (s[0] === "*") (s = s.slice(1)), tests.push(() => true);
		else if ((m = IDENT.exec(s))) {
			const t = unesc(m[0]),
				l = t.toLowerCase();
			tests.push((e) => e.localName === l || e.localName === t);
			s = s.slice(m[0].length);
		}
		for (;;) {
			if (s[0] === "#" && (m = IDENT.exec(s.slice(1)))) {
				const id = unesc(m[0]);
				tests.push((e) => e._a.get("id") === id);
				s = s.slice(1 + m[0].length);
			} else if (s[0] === "." && (m = IDENT.exec(s.slice(1)))) {
				const c = ` ${unesc(m[0])} `;
				tests.push((e) => {
					const v = e._a.get("class");
					return !!v && ` ${v} `.includes(c);
				});
				s = s.slice(1 + m[0].length);
			} else if (s[0] === "[") {
				m =
					/^\[\s*([\w:\\.-]+)\s*(?:([~|^$*]?=)\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s\]]+))\s*([iIsS])?\s*)?\]/.exec(
						s,
					);
				if (!m) bad(whole);
				const [all, name, op, q1, q2, q3, ci] = m!;
				s = s.slice(all.length);
				const n = unesc(name!).toLowerCase();
				let v = unesc(q1 ?? q2 ?? q3 ?? "");
				const low = (!!ci && /i/i.test(ci)) || n === "type";
				if (low) v = v.toLowerCase();
				tests.push((e) => {
					let a = n === "style" ? e.getAttribute(n) : e._a.get(n);
					if (a === undefined || a === null) return false;
					if (!op) return true;
					if (low) a = a.toLowerCase();
					switch (op) {
						case "=":
							return a === v;
						case "~=":
							return !!v && a.split(/\s+/).includes(v);
						case "|=":
							return a === v || a.startsWith(v + "-");
						case "^=":
							return !!v && a.startsWith(v);
						case "$=":
							return !!v && a.endsWith(v);
						default:
							return !!v && a.includes(v);
					}
				});
			} else if (s[0] === ":") {
				m = /^::?([\w-]+)/.exec(s);
				if (!m) bad(whole);
				s = s.slice(m![0].length);
				let arg = "";
				if (s[0] === "(") {
					let d = 0,
						i = 0,
						q = "";
					for (; i < s.length; i++) {
						const c = s[i]!;
						if (q) {
							if (c === q) q = "";
						} else if (c === '"' || c === "'") q = c;
						else if (c === "(") d++;
						else if (c === ")" && !--d) break;
					}
					arg = s.slice(1, i).trim();
					s = s.slice(i + 1);
				}
				const p = m![1]!;
				const at = (e: any, same = false) => {
					let i = 1;
					for (
						let n = e.previousElementSibling;
						n;
						n = n.previousElementSibling
					)
						if (!same || n.localName === e.localName) i++;
					return i;
				};
				const end = (e: any, same = false) => {
					let i = 1;
					for (let n = e.nextElementSibling; n; n = n.nextElementSibling)
						if (!same || n.localName === e.localName) i++;
					return i;
				};
				const isControl = (e: any) =>
					/^(input|button|select|textarea|fieldset|option|optgroup)$/.test(
						e.localName,
					);
				const off = (e: any) =>
					isControl(e) && (e._a.has("disabled") || inFieldset(e));
				const table: Record<string, () => M> = {
					not: () => {
						const f = parse(arg);
						return (e, sc) => !f(e, sc);
					},
					is: () => parse(arg),
					where: () => parse(arg),
					matches: () => parse(arg),
					has: () => {
						const f = splitTop(arg).map((a) => one(a.trim(), whole));
						return (e) =>
							f.some(
								(x) =>
									!!first(e, (c) => x(c, e)) ||
									(/^[+~]/.test(arg) &&
										[...(e.parentElement?.children ?? [])].some((c) =>
											x(c, e),
										)),
							);
					},
					disabled: () => off,
					enabled: () => (e) => isControl(e) && !off(e),
					checked: () => (e) =>
						e.localName === "option"
							? e.selected
							: /^(checkbox|radio)$/.test(e.type) && e.checked,
					indeterminate: () => (e) => e.indeterminate === true,
					"first-child": () => (e) =>
						!e.previousElementSibling && !!e.parentNode,
					"last-child": () => (e) => !e.nextElementSibling && !!e.parentNode,
					"only-child": () => (e) =>
						!e.previousElementSibling && !e.nextElementSibling,
					"first-of-type": () => (e) => at(e, true) === 1,
					"last-of-type": () => (e) => end(e, true) === 1,
					"nth-child": () => {
						const f = nth(arg);
						return (e) => f(at(e));
					},
					"nth-last-child": () => {
						const f = nth(arg);
						return (e) => f(end(e));
					},
					"nth-of-type": () => {
						const f = nth(arg);
						return (e) => f(at(e, true));
					},
					empty: () => (e) => !e.firstChild,
					focus: () => (e) => e.ownerDocument._active === e,
					"focus-visible": () => (e) => e.ownerDocument._active === e,
					"focus-within": () => (e) =>
						!!e.ownerDocument._active && holds(e, e.ownerDocument._active),
					root: () => (e) => e === document_.documentElement,
					defined: () => (e) =>
						!!e._ceDef || !(e.localName.includes("-") || e._a.has("is")),
					scope: () => (e, sc) => e === sc,
					link: () => (e) => e.localName === "a" && e._a.has("href"),
					"any-link": () => (e) => e.localName === "a" && e._a.has("href"),
					hover: () => () => false,
					active: () => () => false,
					visited: () => () => false,
					target: () => () => false,
					// Nothing here opens a popover, a modal or the full screen; asking is no error.
					"popover-open": () => () => false,
					modal: () => () => false,
					fullscreen: () => () => false,
					open: () => (e) =>
						/^(dialog|details)$/.test(e.localName) && e._a.has("open"),
					required: () => (e) => e._a.has("required"),
					optional: () => (e) => !e._a.has("required"),
					valid: () => (e) => e.validity?.valid ?? true,
					invalid: () => (e) => e.validity?.valid === false,
					"read-only": () => (e) =>
						!/^(input|textarea)$/.test(e.localName) ||
						e._a.has("readonly") ||
						e._a.has("disabled"),
					"placeholder-shown": () => (e) =>
						e._a.has("placeholder") && e.value === "",
					before: () => () => false,
					after: () => () => false,
					lang: () => (e) =>
						(e.closest("[lang]")?.getAttribute("lang") ?? "").startsWith(arg),
				};
				if (m![0].startsWith("::") && !Object.hasOwn(table, p)) {
					tests.push(() => false);
					continue;
				}
				if (!Object.hasOwn(table, p)) bad(whole);
				tests.push(table[p]!());
			} else break;
		}
		if (!tests.length) bad(whole);
		const self: M =
			tests.length === 1
				? tests[0]!
				: (e, sc) => {
						for (const t of tests) if (!t(e, sc)) return false;
						return true;
					};
		const l = left,
			c = comb;
		left = !l
			? self
			: c === ">"
				? (e, sc) =>
						self(e, sc) &&
						!!e.parentNode &&
						e.parentNode.nodeType !== 9 &&
						(e.parentNode.nodeType === 1 || e.parentNode === sc) &&
						l(e.parentNode, sc)
				: c === "+"
					? (e, sc) =>
							self(e, sc) &&
							!!e.previousElementSibling &&
							l(e.previousElementSibling, sc)
					: c === "~"
						? (e, sc) => {
								if (!self(e, sc)) return false;
								for (
									let p = e.previousElementSibling;
									p;
									p = p.previousElementSibling
								)
									if (l(p, sc)) return true;
								return false;
							}
						: (e, sc) => {
								if (!self(e, sc)) return false;
								for (let p = e.parentElement; p; p = p.parentElement)
									if (l(p, sc)) return true;
								return false;
							};
		const w = /^\s*([>+~])\s*|^\s+/.exec(s);
		if (w && w[0].length < s.length) {
			comb = w[1] ?? " ";
			s = s.slice(w[0].length);
		} else if (s) bad(whole);
		else break;
	}
	return left!;
};

// ---------- ranges and selection
class Range_ {
	startContainer: any;
	startOffset = 0;
	endContainer: any;
	endOffset = 0;
	constructor() {
		this.startContainer = this.endContainer = document_;
	}
	setStart(n: any, o: number) {
		this.startContainer = n;
		this.startOffset = o;
		if (this._cmp(n, o, this.endContainer, this.endOffset) > 0)
			this.setEnd(n, o);
	}
	setEnd(n: any, o: number) {
		this.endContainer = n;
		this.endOffset = o;
		if (this._cmp(this.startContainer, this.startOffset, n, o) > 0) {
			this.startContainer = n;
			this.startOffset = o;
		}
	}
	_index(n: any) {
		return indexIn(n.parentNode.childNodes, n);
	}
	setStartBefore(n: any) {
		this.setStart(n.parentNode, this._index(n));
	}
	setStartAfter(n: any) {
		this.setStart(n.parentNode, this._index(n) + 1);
	}
	setEndBefore(n: any) {
		this.setEnd(n.parentNode, this._index(n));
	}
	setEndAfter(n: any) {
		this.setEnd(n.parentNode, this._index(n) + 1);
	}
	_cmp(a: any, ao: number, b: any, bo: number): number {
		if (a === b) return Math.sign(ao - bo);
		if (a.getRootNode() !== b.getRootNode()) return 1;
		if (a.contains(b)) {
			let c = b;
			while (c.parentNode !== a) c = c.parentNode;
			return this._index(c) < ao ? 1 : -1;
		}
		if (b.contains(a)) return -this._cmp(b, bo, a, ao);
		return a.compareDocumentPosition(b) & 4 ? -1 : 1;
	}
	comparePoint(n: any, o: number) {
		return this._cmp(n, o, this.startContainer, this.startOffset) < 0
			? -1
			: this._cmp(n, o, this.endContainer, this.endOffset) > 0
				? 1
				: 0;
	}
	isPointInRange(n: any, o: number) {
		return this.comparePoint(n, o) === 0;
	}
	get collapsed() {
		return (
			this.startContainer === this.endContainer &&
			this.startOffset === this.endOffset
		);
	}
	get commonAncestorContainer() {
		let n = this.startContainer;
		while (!n.contains(this.endContainer)) n = n.parentNode;
		return n;
	}
	collapse(start = false) {
		if (start) {
			this.endContainer = this.startContainer;
			this.endOffset = this.startOffset;
		} else {
			this.startContainer = this.endContainer;
			this.startOffset = this.endOffset;
		}
	}
	selectNode(n: any) {
		this.setStartBefore(n);
		this.setEndAfter(n);
	}
	selectNodeContents(n: any) {
		this.startContainer = this.endContainer = n;
		this.startOffset = 0;
		this.endOffset = n.nodeType === 3 ? n.length : n.childNodes.length;
	}
	cloneRange() {
		return Object.assign(new Range_(), this);
	}
	// The children of `n` that the range touches; text at either end is cut.
	_inside(n: any): any[] {
		const { startContainer: s, endContainer: e } = this,
			k: any[] = [...n.childNodes],
			from =
				n === s
					? this.startOffset
					: n.contains(s)
						? k.findIndex((c: any) => c.contains(s))
						: 0,
			to =
				n === e
					? this.endOffset
					: n.contains(e)
						? k.findIndex((c: any) => c.contains(e)) + 1
						: k.length;
		return k.slice(from, to);
	}
	_part(n: any, take: boolean): any {
		const { startContainer: s, endContainer: e } = this;
		if (!n.contains(s) && !n.contains(e)) {
			if (!take) return n.cloneNode(true);
			n.remove();
			return n;
		}
		const c = n.cloneNode(false);
		if (n.data !== undefined) {
			const from = n === s ? this.startOffset : 0,
				to = n === e ? this.endOffset : n.length;
			c.data = n.data.slice(from, to);
			if (take) n.deleteData(from, to - from);
		} else for (const k of this._inside(n)) c.appendChild(this._part(k, take));
		return c;
	}
	_contents(take: boolean) {
		const f = new DocumentFragment_(),
			top = this.commonAncestorContainer;
		if (this.collapsed) return f;
		let at = this.startContainer,
			off = this.startOffset;
		if (!at.contains(this.endContainer)) {
			while (!at.parentNode.contains(this.endContainer)) at = at.parentNode;
			off = this._index(at) + 1;
			at = at.parentNode;
		}
		if (top.data !== undefined) f.appendChild(this._part(top, take));
		else for (const k of this._inside(top)) f.appendChild(this._part(k, take));
		if (take) {
			this.startContainer = this.endContainer = at;
			this.startOffset = this.endOffset = off;
		}
		return f;
	}
	cloneContents() {
		return this._contents(false);
	}
	extractContents() {
		return this._contents(true);
	}
	deleteContents() {
		this._contents(true);
	}
	toString() {
		const { startContainer: s, endContainer: e } = this;
		if (this.collapsed) return "";
		if (s === e && s.nodeType === 3)
			return s.data.slice(this.startOffset, this.endOffset);
		return this._contents(false).textContent;
	}
	surroundContents(n: any) {
		const f = this.extractContents();
		n.textContent = "";
		this.insertNode(n);
		n.appendChild(f);
		this.selectNode(n);
	}
	insertNode(n: any) {
		const c = this.startContainer,
			was = this.collapsed,
			last = n.nodeType === 11 ? n.lastChild : n;
		if (c.nodeType === 3)
			c.parentNode.insertBefore(n, c.splitText(this.startOffset));
		else c.insertBefore(n, c.childNodes[this.startOffset] ?? null);
		if (was && last) {
			this.endContainer = last.parentNode;
			this.endOffset = this._index(last) + 1;
		}
	}
	createContextualFragment(h: string) {
		const f = new DocumentFragment_();
		setInner(f, h);
		return f;
	}
	detach() {}
}
class Selection_ {
	_r: any = null;
	_back = false;
	get rangeCount() {
		return this._r ? 1 : 0;
	}
	get isCollapsed() {
		return !this._r || this._r.collapsed;
	}
	get type() {
		return !this._r ? "None" : this._r.collapsed ? "Caret" : "Range";
	}
	get anchorNode() {
		return this._r
			? this._back
				? this._r.endContainer
				: this._r.startContainer
			: null;
	}
	get anchorOffset() {
		return this._r ? (this._back ? this._r.endOffset : this._r.startOffset) : 0;
	}
	get focusNode() {
		return this._r
			? this._back
				? this._r.startContainer
				: this._r.endContainer
			: null;
	}
	get focusOffset() {
		return this._r ? (this._back ? this._r.startOffset : this._r.endOffset) : 0;
	}
	getRangeAt() {
		if (!this._r) throw new DOMException("no range", "IndexSizeError");
		return this._r;
	}
	addRange(r: any) {
		if (!this._r) this._r = r;
	}
	removeAllRanges() {
		this._r = null;
	}
	empty() {
		this._r = null;
	}
	removeRange() {
		this._r = null;
	}
	setBaseAndExtent(a: any, ao: number, f: any, fo: number) {
		const r = new Range_();
		this._back = r._cmp(a, ao, f, fo) > 0;
		Object.assign(
			r,
			this._back
				? { startContainer: f, startOffset: fo, endContainer: a, endOffset: ao }
				: {
						startContainer: a,
						startOffset: ao,
						endContainer: f,
						endOffset: fo,
					},
		);
		this._r = r;
	}
	collapse(n: any, o = 0) {
		if (n) this.setBaseAndExtent(n, o, n, o);
		else this._r = null;
	}
	setPosition(n: any, o = 0) {
		this.collapse(n, o);
	}
	extend(n: any, o = 0) {
		this.setBaseAndExtent(this.anchorNode, this.anchorOffset, n, o);
	}
	selectAllChildren(n: any) {
		this.setBaseAndExtent(n, 0, n, n.childNodes.length);
	}
	collapseToStart() {
		this.collapse(this._r.startContainer, this._r.startOffset);
	}
	collapseToEnd() {
		this.collapse(this._r.endContainer, this._r.endOffset);
	}
	containsNode(n: any) {
		return !!this._r && this._r.commonAncestorContainer.contains(n);
	}
	toString() {
		return this._r ? this._r.toString() : "";
	}
	getComposedRanges() {
		return this._r ? [this._r] : [];
	}
}

// ---------- the document
let idVersion = -1;
let idAsked = -1;
let ids = new Map<string, any>();
// Between two tests: what was looked up for a page that has changed since is of no use any more, but would hold the whole tree
// of the test that has ended, and every clean-up would take it for something that lives long.
g.__forget = () => {
	if (idVersion !== version) ids = new Map();
	if (labelVersion !== version) labelMap = new Map();
};
const child = (e: any, name: RegExp) => {
	let c = e?.firstElementChild ?? null;
	while (c && !name.test(c.localName)) c = c.nextElementSibling;
	return c;
};
class Document_ extends Node_ {
	_win: any = null;
	_active: any = null;
	_script: any = null;
	_sel = new Selection_();
	get readyState() {
		return "complete";
	}
	get visibilityState() {
		return "visible";
	}
	get hidden() {
		return false;
	}
	compatMode = "CSS1Compat";
	characterSet = "UTF-8";
	contentType = "text/html";
	get styleSheets() {
		return collection(
			[...this.querySelectorAll("style")].map((e: any) => e.sheet),
		);
	}
	fullscreenElement = null;
	designMode = "off";
	referrer = "";
	adoptedStyleSheets = [];
	get documentElement() {
		return this.firstElementChild;
	}
	get head() {
		touched?.("document.head");
		return child(this.documentElement, /^head$/);
	}
	get body() {
		touched?.("document.body");
		return child(this.documentElement, /^(body|frameset)$/);
	}
	get scrollingElement() {
		return this.documentElement;
	}
	get activeElement() {
		let a = this._active;
		if (a && shadows) for (let h: any; (h = a.getRootNode()._host); ) a = h;
		return a ?? this.body;
	}
	hasFocus() {
		return true;
	}
	get defaultView() {
		return g;
	}
	get location() {
		return old.location;
	}
	get URL() {
		return old.location.href;
	}
	get documentURI() {
		return old.location.href;
	}
	get domain() {
		return old.location.hostname;
	}
	get cookie() {
		return oldDoc.cookie;
	}
	set cookie(v) {
		oldDoc.cookie = v;
	}
	get title() {
		return (this.head.querySelector("title")?.textContent ?? "")
			.replace(/[\t\n\f\r ]+/g, " ")
			.replace(/^ | $/g, "");
	}
	set title(v) {
		let t = this.head.querySelector("title");
		if (!t) t = this.head.appendChild(make("title"));
		t.textContent = v;
	}
	createElement(t: string, o?: any) {
		t = String(t).toLowerCase();
		const e = custom?.create(t, o?.is) ?? make(t);
		if (t === "script" && !g.__noScripts) {
			e._ran = false;
			scripts++;
		}
		if (this !== document_) e.ownerDocument = this;
		return e;
	}
	createElementNS(ns: string, t: string) {
		const e = make(t, ns ?? HTML);
		if (this !== document_) e.ownerDocument = this;
		return e;
	}
	createTextNode(d: string) {
		return this._own(new Text_(d));
	}
	createComment(d: string) {
		return this._own(new Comment_(d));
	}
	createDocumentFragment() {
		return this._own(new DocumentFragment_());
	}
	_own(n: any) {
		if (this !== document_) n.ownerDocument = this;
		return n;
	}
	createEvent(n: string) {
		const C = events[n.replace(/s$/, "")] ?? events[n] ?? Event_;
		return new C("");
	}
	createRange() {
		return new Range_();
	}
	getSelection() {
		return this._sel;
	}
	createAttribute(n: string) {
		return attr(null, n, "");
	}
	importNode(n: any, deep = false) {
		if (!(n instanceof Node_)) return convert(n);
		const c = n.cloneNode(deep);
		// Brought into this document, its `on…` attributes work.
		const here = (e: any) => {
			if (!e._apart) return;
			e._apart = false;
			e._mute = undefined;
		};
		here(c);
		if (deep) walk(c, here);
		return c;
	}
	adoptNode(n: any) {
		n.remove();
		return n;
	}
	getElementById(id: string) {
		if (idVersion !== version) {
			// The first question after a change is most often the only one: a walk that stops at the answer. The second makes the list.
			if (idAsked !== version) {
				idAsked = version;
				const key = String(id);
				return key ? first(this, (e) => e._a.get("id") === key) : null;
			}
			ids = new Map();
			idVersion = version;
			walk(this, (e) => {
				const i = e._a.get("id");
				if (i && !ids.has(i)) ids.set(i, e);
			});
		}
		return ids.get(String(id)) ?? null;
	}
	getElementsByName(n: string) {
		const o: any[] = [];
		walk(this, (e) => {
			if (e._a.get("name") === n) o.push(e);
		});
		return list(o);
	}
	get forms() {
		return collection(this.querySelectorAll("form"));
	}
	get images() {
		return collection(this.querySelectorAll("img"));
	}
	get links() {
		return collection(this.querySelectorAll("a[href]"));
	}
	get scripts() {
		return collection(this.querySelectorAll("script"));
	}
	createTreeWalker(root: any, show = 0xffffffff, filter: any = null) {
		return new TreeWalker_(root, show, filter) as any;
	}
	createNodeIterator(root: any, show = 0xffffffff, filter: any = null) {
		return new NodeIterator_(root, show, filter) as any;
	}
	execCommand() {
		return false;
	}
	queryCommandSupported() {
		return false;
	}
	_text: string | undefined; // what was written since it was opened
	write(...parts: any[]) {
		this._text = (this._text ?? "") + parts.join("");
		clear(this);
		fill(this, this._text);
	}
	open() {
		this._text = "";
		clear(this);
		return this;
	}
	close() {
		this._text = undefined;
	}
	implementation = {
		createHTMLDocument: (t = "") => {
			const d = page("<!DOCTYPE html>");
			d.title = t;
			return d;
		},
		createDocument: (ns: any, name: any) => {
			const d: any = new Document_();
			d.ownerDocument = null;
			d.contentType = "application/xml";
			Object.defineProperty(d, "defaultView", {
				value: null,
				configurable: true,
			});
			if (name) {
				d.appendChild(make(name, ns ?? ""));
				walk(d, (e) => (e.ownerDocument = d));
			}
			return d;
		},
		createDocumentType: () => new Comment_(""),
		hasFeature: () => true,
	};
	_clone() {
		return this;
	}
}
Object.assign(Document_.prototype, { nodeType: 9, nodeName: "#document" });
// A node may be handed to `JSON.stringify` (a failed assertion, a key made of an argument): a browser's is "{}", and
// ours would go round in circles through parentNode.
Object.defineProperty(Node_.prototype, "toJSON", {
	configurable: true,
	writable: true,
	// One with nothing of its own, that has all the rest from the node: a replacer handed it still sees an element.
	value() {
		return Object.create(this);
	},
});
tag(Document_, "Document");
const fill = (d: any, source: string) => {
	const parsed = new old.DOMParser().parseFromString(
		source,
		"text/html",
	).documentElement;
	d._insert(convert(parsed), null);
};
// The <!DOCTYPE> a text begins with: its name and, after PUBLIC or SYSTEM, its ids.
const doctypeOf = (source: string, d: any) => {
	const m =
		/^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype\s+([^\s>]+)(?:\s+(public|system)\s+(?:"([^"]*)"|'([^']*)')(?:\s+(?:"([^"]*)"|'([^']*)'))?)?/i.exec(
			source,
		);
	if (!m) return null;
	const name = m[1]!.toLowerCase(),
		first = m[3] ?? m[4] ?? "",
		open = m[2]?.toLowerCase() === "public";
	return Object.create(
		Node_.prototype,
		Object.fromEntries(
			Object.entries({
				nodeType: 10,
				nodeName: name,
				name,
				publicId: open ? first : "",
				systemId: open ? (m[5] ?? m[6] ?? "") : first,
				ownerDocument: d,
			}).map(([k, value]) => [k, { value, enumerable: true }]),
		),
	);
};
const page = (source: string): any => {
	const d: any = new Document_();
	d.ownerDocument = null;
	fill(d, source);
	Object.defineProperty(d, "doctype", { value: doctypeOf(source, d) });
	Object.defineProperty(d, "defaultView", { value: null, configurable: true });
	return d;
};
// The window's own page from a whole HTML text. A script runs as soon as it is on the page, with what came before it,
// as when a browser reads the file.
g.__load = (source: string, run: boolean) => {
	const root = new old.DOMParser().parseFromString(
		source,
		"text/html",
		run,
	).documentElement;
	// Its <html>, <head> and <body> stay the same elements: a package that is kept may hold on to them.
	const mine = [html, document_.head, document_.body];
	for (const e of [document_, ...mine])
		for (const c of [...e.childNodes]) c.remove();
	if (!/^\s*(<!--[\s\S]*?-->\s*)*<!doctype\s+html[^>]*>/i.test(source)) {
		document_.compatMode = "BackCompat";
		Object.defineProperty(document_, "doctype", {
			configurable: true,
			value: null,
		});
	}
	const add = (into: any, n: any) => {
		if (n.nodeType !== 1 || n.localName === "template")
			return into.appendChild(convert(n));
		if (n.localName === "script") {
			const e = convert(n);
			if (run) {
				e._ran = false;
				scripts++;
			}
			into.appendChild(e);
			if (run) runScripts(e);
			return;
		}
		const e =
			((into === document_ || into === html) &&
				mine.find((m) => m.localName === n.localName)) ||
			make(n.localName, n.namespaceURI);
		for (const a of n.attributes) {
			if (a.ns) (e._ns ??= new Map()).set(a.name, a.ns);
			e._put(a.name, a.value);
		}
		into.appendChild(e);
		for (const c of n.childNodes) add(e, c);
	};
	add(document_, root);
};
// What a test file asks of its page, by jsdom's names. `__fresh` takes it back.
g.__open = ({ url, userAgent, referrer, html: source }: any) => {
	if (url !== undefined) g.jsdom.reconfigure({ url });
	if (userAgent !== undefined)
		Object.defineProperty(g.Navigator.prototype, "userAgent", {
			get: () => userAgent,
			configurable: true,
			enumerable: true,
		});
	if (referrer !== undefined) document_.referrer = new URL(referrer).href;
	if (source !== undefined) g.__load(source, true);
};
g.__reportError = report;
// ---------- walking the page: 1 = take it, 2 = leave it and all inside, 3 = leave it only
const verdict = (w: any, n: any) =>
	!((1 << (n.nodeType - 1)) & (w.whatToShow >>> 0))
		? 3
		: !w.filter
			? 1
			: typeof w.filter === "function"
				? w.filter(n)
				: w.filter.acceptNode(n);
class TreeWalker_ {
	currentNode: any;
	constructor(
		public root: any,
		public whatToShow: number,
		public filter: any,
	) {
		this.currentNode = root;
	}
	_take(n: any) {
		return (this.currentNode = n);
	}
	parentNode() {
		let n = this.currentNode;
		while (n && n !== this.root) {
			n = n.parentNode;
			if (n && verdict(this, n) === 1) return this._take(n);
		}
		return null;
	}
	_child(a: string, b: string) {
		let n = this.currentNode[a];
		while (n) {
			const v = verdict(this, n);
			if (v === 1) return this._take(n);
			if (v === 3 && n[a]) {
				n = n[a];
				continue;
			}
			while (n) {
				if (n[b]) {
					n = n[b];
					break;
				}
				const p = n.parentNode;
				if (!p || p === this.root || p === this.currentNode) return null;
				n = p;
			}
		}
		return null;
	}
	_beside(a: string, b: string) {
		let n = this.currentNode;
		if (n === this.root) return null;
		for (;;) {
			let s = n[b];
			while (s) {
				n = s;
				const v = verdict(this, n);
				if (v === 1) return this._take(n);
				s = n[a];
				if (v === 2 || !s) s = n[b];
			}
			n = n.parentNode;
			if (!n || n === this.root || verdict(this, n) === 1) return null;
		}
	}
	firstChild() {
		return this._child("firstChild", "nextSibling");
	}
	lastChild() {
		return this._child("lastChild", "previousSibling");
	}
	nextSibling() {
		return this._beside("firstChild", "nextSibling");
	}
	previousSibling() {
		return this._beside("lastChild", "previousSibling");
	}
	nextNode() {
		let n = this.currentNode,
			v = 1;
		for (;;) {
			while (v !== 2 && n.firstChild) {
				n = n.firstChild;
				v = verdict(this, n);
				if (v === 1) return this._take(n);
			}
			let s = null,
				t = n;
			while (t) {
				if (t === this.root) return null;
				s = t.nextSibling;
				if (s) {
					n = s;
					break;
				}
				t = t.parentNode;
			}
			if (!s) return null;
			v = verdict(this, n);
			if (v === 1) return this._take(n);
		}
	}
	previousNode() {
		let n = this.currentNode;
		while (n !== this.root) {
			let s = n.previousSibling;
			while (s) {
				n = s;
				let v = verdict(this, n);
				while (v !== 2 && n.lastChild) {
					n = n.lastChild;
					v = verdict(this, n);
				}
				if (v === 1) return this._take(n);
				s = n.previousSibling;
			}
			if (n === this.root || !n.parentNode) return null;
			n = n.parentNode;
			if (verdict(this, n) === 1) return this._take(n);
		}
		return null;
	}
}
class NodeIterator_ {
	referenceNode: any;
	pointerBeforeReferenceNode = true;
	constructor(
		public root: any,
		public whatToShow: number,
		public filter: any,
	) {
		this.referenceNode = root;
	}
	// Its place survives the removal of the node it stands on: it goes on from where that node was.
	_after(n: any) {
		if (n.firstChild) return n.firstChild;
		while (n && n !== this.root) {
			if (n.nextSibling) return n.nextSibling;
			n = n.parentNode;
		}
		return null;
	}
	_before(n: any) {
		if (n === this.root) return null;
		let p = n.previousSibling;
		if (!p) return n.parentNode;
		while (p.lastChild) p = p.lastChild;
		return p;
	}
	_next: any = null;
	_prev: any = null;
	nextNode() {
		let n = this.referenceNode,
			before = this.pointerBeforeReferenceNode;
		if (n !== this.root && !this.root.contains(n)) {
			n = this._prev;
			before = false;
			if (n && n !== this.root && !this.root.contains(n)) n = this.root;
		}
		for (;;) {
			if (before) before = false;
			else {
				n = this._after(n);
				if (!n) return null;
			}
			if (verdict(this, n) === 1) {
				this._prev = this._before(n);
				this.referenceNode = n;
				this.pointerBeforeReferenceNode = false;
				return n;
			}
		}
	}
	previousNode() {
		let n = this.referenceNode,
			before = this.pointerBeforeReferenceNode;
		for (;;) {
			if (!before) before = true;
			else {
				n = this._before(n);
				if (!n) return null;
			}
			if (verdict(this, n) === 1) {
				this.referenceNode = n;
				this.pointerBeforeReferenceNode = true;
				return n;
			}
		}
	}
	detach() {}
}
// ---------- XML: names keep their case, every tag is closed, and a mistake gives a <parsererror> page
const readXml = (source: string) => {
	const d: any = new Document_();
	d.ownerDocument = null;
	Object.defineProperty(d, "defaultView", { value: null, configurable: true });
	d.contentType = "text/xml";
	const text = (t: string) =>
		t.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) =>
			e[0] === "#"
				? String.fromCodePoint(
						e[1] === "x" ? parseInt(e.slice(2), 16) : +e.slice(1),
					)
				: ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as any)[e],
		);
	const token =
		/<!--([\s\S]*?)-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/y;
	let at: any = d,
		ok = true;
	const spaces: Record<string, string>[] = [{}];
	while (token.lastIndex < source.length) {
		const m = token.exec(source);
		if (!m) {
			ok = false;
			break;
		}
		if (m[1] !== undefined) at.appendChild(new Comment_(m[1]));
		else if (m[2] !== undefined) at.appendChild(new Text_(m[2]));
		else if (m[3]) {
			if (at.nodeName !== m[3]) {
				ok = false;
				break;
			}
			at = at.parentNode;
			spaces.pop();
		} else if (m[4]) {
			const a = [
					...m[5]!.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),
				].map((x) => [x[1]!, text(x[2] ?? x[3] ?? "")] as const),
				ns = { ...spaces.at(-1) };
			for (const [k, v] of a)
				if (k === "xmlns") ns[""] = v;
				else if (k.startsWith("xmlns:")) ns[k.slice(6)] = v;
			const e = make(
				m[4],
				ns[m[4].includes(":") ? m[4].split(":")[0]! : ""] ?? "",
			);
			for (const [k, v] of a) e.setAttribute(k, v);
			at.appendChild(e);
			if (!m[6]) {
				at = e;
				spaces.push(ns);
			}
		} else if (m[7] && at !== d) at.appendChild(new Text_(text(m[7])));
		else if (m[7]?.trim()) {
			ok = false;
			break;
		}
	}
	if (!ok || at !== d || !d.firstElementChild) {
		d.textContent = "";
		for (const c of [...d.childNodes]) c.remove();
		const e = make(
			"parsererror",
			"http://www.mozilla.org/newlayout/xml/parsererror.xml",
		);
		e.textContent = "the document is not well-formed";
		d.appendChild(e);
	}
	walk(d, (e) => (e.ownerDocument = d));
	return d;
};
var document_: any = new Document_();
document_.ownerDocument = null;
let html = make("html");
html.ownerDocument = document_;
document_.appendChild(html);
for (const t of ["head", "body"]) {
	const e = make(t);
	html.appendChild(e);
}
walk(document_, (e) => (e.ownerDocument = document_));

// Code asks whether an event exists by looking for its on… property.
for (const n of Object.getOwnPropertyNames(old.HTMLElement.prototype))
	if (n.startsWith("on"))
		for (const C of [Document_, HTMLElement_, SVGElement_] as any[])
			C.prototype[n] = null;
// ---------- the window
const windowTarget: any = new EventTarget_();
document_._win = windowTarget;
Object.setPrototypeOf(
	windowTarget,
	new Proxy(EventTarget_.prototype, {
		get: (t: any, k: any) =>
			k in t
				? t[k]
				: typeof k === "string" && k.startsWith("on")
					? g[k]
					: undefined,
	}),
);
g.addEventListener = (t: string, f: any, o: any) => {
	windowTarget.addEventListener(t, f, o);
	if (/^(popstate|hashchange|storage|message)$/.test(t))
		old.addEventListener(t, f, o);
};
g.removeEventListener = (t: string, f: any, o: any) => {
	windowTarget.removeEventListener(t, f, o);
	if (/^(popstate|hashchange|storage|message)$/.test(t))
		old.removeEventListener(t, f, o);
};
g.dispatchEvent = (e: any) => {
	if (!(e instanceof Event_)) return old.dispatchEvent(e);
	const r = dispatch(windowTarget, e);
	return r;
};
g.getComputedStyle = getComputedStyle_;
g.getSelection = () => document_._sel;
const names: Record<string, any> = {
	...events,
	...classes,
	EventTarget: EventTarget_,
	Node: Node_,
	NodeList: NodeList_,
	HTMLCollection: HTMLCollection_,
	Element: Element_,
	SVGElement: SVGElement_,
	SVGSVGElement: SVGElement_,
	SVGGraphicsElement: SVGElement_,
	CharacterData: CharacterData_,
	Text: Text_,
	Comment: Comment_,
	DocumentFragment: DocumentFragment_,
	ShadowRoot: ShadowRoot_,
	Document: Document_,
	HTMLDocument: Document_,
	MutationObserver: MutationObserver_,
	Range: Range_,
	Selection: Selection_,
	CSSStyleDeclaration: Style_,
	CSSStyleSheet: Sheet_,
	CSSRule: Rule_,
	CSSStyleRule: StyleRule_,
	CSSMediaRule: Media_,
	CSSImportRule: Import_,
	CSSKeyframesRule: Keyframes_,
	CSSSupportsRule: Supports_,
	CSSFontFaceRule: FontFace_,
	TreeWalker: TreeWalker_,
	NodeIterator: NodeIterator_,
	DOMTokenList: TokenList_,
};
for (const [n, v] of Object.entries(names)) {
	if (!events[n] && !classes[n])
		Object.defineProperty(v, "name", { value: n, configurable: true });
	Object.defineProperty(g, n, { configurable: true, writable: true, value: v });
}
Object.defineProperty(g, "document", {
	configurable: true,
	writable: true,
	value: document_,
});
// The global is a Window by name too: Vue, among others, makes a proxy of what calls itself a plain object.
Object.defineProperty(g, Symbol.toStringTag, {
	configurable: true,
	value: "Window",
});
// Its prototype is the img element's own, as in a browser: a test that fakes `src` there means `new Image()` too.
g.Image = function Image(w?: number, h?: number) {
	const i = make("img");
	if (w) i.width = w;
	if (h) i.height = h;
	return i;
};
g.Image.prototype = HTMLImageElement_.prototype;
// The values a form would send.
const called = (v: any, name: any[]) =>
	v instanceof Blob && !name.length && typeof (v as any).name !== "string"
		? [new File([v], "blob", { type: v.type })]
		: [v, ...name];
const Data: any = g.FormData;
g.FormData = class FormData extends Data {
	constructor(form?: any, by: any = null) {
		super();
		if (form === undefined) return;
		if (!(form instanceof HTMLFormElement_))
			throw new TypeError(
				"Failed to construct 'FormData': parameter 1 is not of type 'HTMLFormElement'.",
			);
		for (const e of form.elements) {
			const name = e._a.get("name"),
				type = e.type;
			if (
				!name ||
				e.disabled ||
				inFieldset(e) ||
				e.closest("datalist") ||
				/^(fieldset|output)$/.test(e.localName) ||
				(/^(submit|button|reset|image)$/.test(type) && e !== by) ||
				(/^(checkbox|radio)$/.test(type) && !e.checked)
			)
				continue;
			if (e.localName === "select") {
				for (const o of e.selectedOptions)
					if (!o.disabled) this.append(name, o.value);
			} else if (type === "file") {
				const f = [...e.files];
				if (f.length) for (const x of f) this.append(name, x);
				else
					this.append(
						name,
						new File([], "", { type: "application/octet-stream" }),
					);
			} else this.append(name, e.value);
		}
		// An image button sends where it was clicked.
		if (by?.localName === "input" && by.type === "image" && by.form === form) {
			const n = by._a.get("name");
			this.append(n ? `${n}.x` : "x", "0");
			this.append(n ? `${n}.y` : "y", "0");
		}
		const told: any = new Event_("formdata", { bubbles: true });
		told.formData = this;
		dispatch(form, told);
	}
	// A Blob added to a form gets the name "blob", as the standard says; Bun leaves it out.
	append(n: any, v: any, ...name: any[]) {
		super.append(n, ...called(v, name));
	}
	set(n: any, v: any, ...name: any[]) {
		super.set(n, ...called(v, name));
	}
};
g.Option = function Option(t = "", v?: string, d = false, on = false) {
	if (!new.target)
		throw new TypeError(
			"Failed to construct 'Option': Please use the 'new' operator.",
		);
	const o = make("option");
	if (t) o.textContent = t;
	if (v !== undefined) o.value = v;
	if (d) o.defaultSelected = true;
	o.selected = on;
	return o;
};
g.Option.prototype = g.HTMLOptionElement.prototype;
Object.defineProperty(
	Node_.prototype,
	Symbol.for("nodejs.util.inspect.custom"),
	{ value: g.__brief },
);
g.DOMParser = class {
	parseFromString(source: string, type: string) {
		return type === "text/html" ? page(source) : readXml(source);
	}
};
g.XMLSerializer = class {
	serializeToString(n: any) {
		return n instanceof Node_
			? serialize(n)
			: new old.XMLSerializer().serializeToString(n);
	}
};
// Libraries that guard against tampering look these getters up on Node itself.
for (const k of [
	"nodeType",
	"nodeName",
	"parentNode",
	"firstChild",
	"lastChild",
	"nextSibling",
	"previousSibling",
	"ownerDocument",
])
	Object.defineProperty(Node_.prototype, k, {
		configurable: true,
		enumerable: true,
		get() {
			return this === Node_.prototype
				? undefined
				: k === "nodeName" && this.nodeType === 1
					? this.tagName
					: Object.hasOwn(this, k) || k === "nodeType" || k === "nodeName"
						? this[k]
						: null;
		},
	});
// ---------- one page for many test files: put back what a file changed
let all: string[] = [];
g.__whole = () => {
	all = Object.getOwnPropertyNames(g).filter(
		(n) =>
			!n.startsWith("__") &&
			!/^(process|console|global|globalThis|self|window)$/.test(n),
	);
};
let asNew: [any, PropertyKey, PropertyDescriptor][] | undefined,
	own: [any, Set<PropertyKey>][] = [],
	listened: Map<string, L[]> | undefined;
let docOwn: Map<PropertyKey, PropertyDescriptor> | undefined;
let language = [0, 0];
const putBack = (had: typeof own, was: NonNullable<typeof asNew>) => {
	for (const [o, keys] of had)
		for (const k of Reflect.ownKeys(o))
			if (!keys.has(k))
				try {
					delete o[k];
				} catch {}
	for (const [o, k, d] of was) {
		const now = Object.getOwnPropertyDescriptor(o, k);
		if (!now || now.value !== d.value || now.get !== d.get || now.set !== d.set)
			try {
				Object.defineProperty(o, k, d);
			} catch {}
	}
};
// Only the language's own objects: where the test runner shares them, a changed Array would break the runner itself.
g.__freshLanguage = () =>
	asNew && putBack(own.slice(language[0]), asNew.slice(language[1]));
// A property defined on one of these without `configurable` would stay for every later file: a page of a file's own
// would have taken it along. `configurable: undefined` counts as not said, `false` as said.
const keepRemovable = (shared: unknown[]) => {
	const theirs = new Set(shared),
		define = Object.defineProperty;
	const removable = (o: any, k: PropertyKey, d: PropertyDescriptor) => {
		if (!theirs.has(o) || d?.configurable !== undefined) return false;
		const now = Object.getOwnPropertyDescriptor(o, k);
		return now ? now.configurable && "configurable" in d : true;
	};
	Object.defineProperty = <T>(o: T, k: PropertyKey, d: PropertyDescriptor) =>
		define(o, k, removable(o, k, d) ? { ...d, configurable: true } : d);
};
g.__fresh = () => {
	g.__freshCustom?.();
	g.__freshNavigator?.();
	for (const o of [...observers]) o.disconnect();
	g.__clearTimers?.();
	g.__freshBase?.();
	if (!asNew) {
		home = [html, document_.head, document_.body];
		docOwn = new Map(
			Reflect.ownKeys(document_).map((k) => [
				k,
				Object.getOwnPropertyDescriptor(document_, k)!,
			]),
		);
		asNew = [];
		listened = windowTarget._l && new Map(windowTarget._l);
		const seen = new Set(),
			note = (o: any, keys: PropertyKey[] = Reflect.ownKeys(o)) => {
				if (seen.has(o)) return;
				seen.add(o);
				if (o !== g) own.push([o, new Set(keys)]);
				for (const k of keys) {
					const d = Object.getOwnPropertyDescriptor(o, k);
					if (d?.configurable) asNew!.push([o, k, d]);
				}
			};
		keepRemovable(
			[g.navigator, g.history, g.location, g.performance].concat(
				Object.values(names).map((C: any) => C?.prototype),
			),
		);
		note(g, all);
		note(g.navigator);
		if (g.Navigator) note(g.Navigator.prototype);
		note(g.history);
		note(g.location);
		note(g.performance);
		note(g.Storage.prototype);
		note(Object.getPrototypeOf(g.location));
		for (const C of [...Object.values(names), Style_])
			if (C?.prototype) {
				note(C);
				note(C.prototype);
			}
		// The language's own objects too: a page of its own would have had new ones.
		language = [own.length, asNew.length];
		for (const k of "Object Array String Number Boolean Symbol Function Date RegExp Promise Map Set WeakMap WeakSet Error TypeError Proxy Math JSON Reflect Intl URL URLSearchParams Blob File FormData Headers Request Response AbortController AbortSignal TextEncoder TextDecoder crypto console".split(
			" ",
		)) {
			const C = g[k];
			if (C && (typeof C === "object" || typeof C === "function")) {
				note(C);
				if (C.prototype) note(C.prototype);
			}
		}
		for (const k of Object.getOwnPropertyNames(Intl))
			if ((Intl as any)[k]?.prototype) note((Intl as any)[k].prototype);
		return;
	}
	putBack(own, asNew);
	// New <html>, <head> and <body>: nothing a file did to the old ones can stay.
	document_._active = null;
	document_._sel = new Selection_();
	document_._l = undefined;
	// The same three elements as before, as good as new: a package that is kept may hold on to them.
	put = [];
	const who = from;
	from = null;
	for (const c of [...document_.childNodes]) c.remove();
	for (const [i, e] of home!.entries()) {
		for (const c of [...e.childNodes]) c.remove();
		const n: any = make(e.localName);
		// What a file defined for good can't be taken off: that one is replaced.
		if (
			Reflect.ownKeys(e).some(
				(k) => !Object.getOwnPropertyDescriptor(e, k)!.configurable,
			)
		) {
			home![i] = n;
			continue;
		}
		for (const k of Reflect.ownKeys(e)) if (!Object.hasOwn(n, k)) delete e[k];
		for (const k of Reflect.ownKeys(n)) e[k] = n[k];
	}
	html = home![0];
	document_.appendChild(html);
	html.appendChild(home![1]);
	html.appendChild(home![2]);
	from = who;
	added = [];
	walk(document_, (e) => (e.ownerDocument = document_));
	for (const k of Reflect.ownKeys(document_))
		if (!docOwn!.has(k))
			try {
				delete document_[k];
			} catch {}
	for (const [k, d] of docOwn!)
		if (
			/^(readyState|visibilityState|hidden|compatMode|characterSet|contentType|fullscreenElement|designMode|referrer|adoptedStyleSheets|implementation)$/.test(
				String(k),
			)
		)
			try {
				Object.defineProperty(document_, k, {
					...d,
					...(k === "adoptedStyleSheets" ? { value: [] } : {}),
				});
			} catch {}
	windowTarget._l = listened && new Map(listened);
};
g.__minidom = true;

// What loading a package did to the page, for a runner that loads it once for many files:
// `did()` before, `did(before)` after, and `again` on the page of each later file that uses it.
type Did = {
	props: [any, PropertyKey, PropertyDescriptor][];
	put: any[];
	nodes: any[][];
	tags: [string, any, any][];
};
const same = (a: PropertyDescriptor, b: PropertyDescriptor) =>
	Object.is(a.value, b.value) && a.get === b.get && a.set === b.set;
g.__did = (before?: Did): Did | undefined => {
	if (!asNew) return;
	const props: Did["props"] = [];
	const look = (o: any, had?: { has(k: PropertyKey): boolean }) => {
		for (const k of Reflect.ownKeys(o))
			if (!had?.has(k) && !String(k).startsWith("_"))
				props.push([o, k, Object.getOwnPropertyDescriptor(o, k)!]);
	};
	look(g);
	look(document_, docOwn);
	for (const [o, had] of own) look(o, had);
	for (const [o, k, d] of asNew) {
		const now = o === g ? undefined : Object.getOwnPropertyDescriptor(o, k);
		if (now && !same(now, d)) props.push([o, k, now]);
	}
	const now: Did = {
		props,
		put: put.filter((p) => p !== GONE),
		nodes: [document_.head, document_.body].map((e) => [...e.childNodes]),
		tags: g.__tags(),
	};
	if (!before) return now;
	const had = new Map<any, Map<PropertyKey, PropertyDescriptor>>();
	for (const [o, k, d] of before.props) {
		if (!had.has(o)) had.set(o, new Map());
		had.get(o)!.set(k, d);
	}
	return {
		props: props.filter(([o, k, d]) => {
			const was = had.get(o)?.get(k);
			return !was || !same(was, d);
		}),
		put: now.put.filter((l) => !before.put.includes(l)),
		nodes: now.nodes.map((l, i) =>
			l.filter((n) => !before.nodes[i]!.includes(n)),
		),
		tags: now.tags.filter(([n]) => !before.tags.some(([m]) => m === n)),
	};
};
g.__again = (did: Did) => {
	for (const [o, k, d] of did.props) Object.defineProperty(o, k, d);
	for (const [target, type, fn, o] of did.put)
		target.addEventListener(type, fn, o);
	document_.head.append(...did.nodes[0]!);
	document_.body.append(...did.nodes[1]!);
	for (const [name, C, o] of did.tags) g.customElements.define(name, C, o);
};

// The DOM gives these to the nodes that can hold elements, or stand among them, and to no others: a library that asks a node whether it
// has `querySelectorAll` takes an element's methods for granted when it does.
for (const [names, on] of [
	[
		"append prepend replaceChildren children childElementCount firstElementChild lastElementChild querySelector querySelectorAll",
		[Element_, Document_, DocumentFragment_],
	],
	["getElementsByTagName getElementsByClassName", [Element_, Document_]],
	["nextElementSibling previousElementSibling", [Element_, CharacterData_]],
] as const)
	for (const name of names.split(" ")) {
		const d = Object.getOwnPropertyDescriptor(Node_.prototype, name);
		if (!d) continue;
		for (const C of on)
			if (!Object.getOwnPropertyDescriptor(C.prototype, name))
				Object.defineProperty(C.prototype, name, d);
		delete (Node_.prototype as any)[name];
	}

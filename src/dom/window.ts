// The rest of the names a jsdom window has, so that code asking "is there a …?" gets the same answer.
const g = globalThis as any,
	d = g.document;
const add = (o: Record<string, any>) => {
	for (const k in o)
		if (!(k in g))
			Object.defineProperty(g, k, {
				value: o[k],
				configurable: true,
				writable: true,
				enumerable: false,
			});
};
for (const n of "abort afterprint auxclick beforeinput beforematch beforeprint beforetoggle beforeunload blur cancel canplay canplaythrough change click close contextlost contextmenu contextrestored copy cuechange cut dblclick drag dragend dragenter dragleave dragover dragstart drop durationchange emptied ended error focus formdata gotpointercapture hashchange input invalid keydown keypress keyup languagechange load loadeddata loadedmetadata loadstart lostpointercapture message messageerror mousedown mouseenter mouseleave mousemove mouseout mouseover mouseup offline online pagehide pageshow paste pause play playing pointercancel pointerdown pointerenter pointerleave pointermove pointerout pointerover pointerrawupdate pointerup popstate progress ratechange rejectionhandled reset resize scroll scrollend securitypolicyviolation seeked seeking select slotchange stalled storage submit suspend timeupdate toggle touchcancel touchend touchmove touchstart unhandledrejection unload volumechange waiting wheel".split(
	" ",
))
	add({ ["on" + n]: null });
// A page of its own class each, so what a test hangs on them does not reach Node's.
g.URL = class URL extends g.URL {
	static createObjectURL = undefined; // jsdom has neither, and tests put their own here
	static revokeObjectURL = undefined;
};
g.AbortController = class AbortController extends g.AbortController {
	abort(
		reason: any = new g.DOMException(
			"The operation was aborted.",
			"AbortError",
		),
	) {
		super.abort(reason);
	}
};
const kinds = (Base: any, names: string) => {
	for (const n of names.split(" "))
		add({ [n]: { [n]: class extends Base {} }[n] });
};
kinds(
	g.Event,
	"TransitionEvent PromiseRejectionEvent CloseEvent BeforeUnloadEvent",
);
kinds(
	g.SVGElement,
	"SVGGElement SVGTitleElement SVGDefsElement SVGSymbolElement",
);
kinds(g.HTMLElement, "HTMLFontElement HTMLFrameElement HTMLMarqueeElement");
kinds(
	Object,
	"Attr NamedNodeMap DOMStringMap DocumentType CDATASection ProcessingInstruction CustomElementRegistry Screen StyleSheetList MutationRecord Performance Crypto DOMImplementation HTMLFormControlsCollection HTMLOptionsCollection RadioNodeList XPathResult",
);
// The window is its own `Window.prototype`: what a test puts there (a `matchMedia` of its own) is found on the window.
function Window_() {
	throw new TypeError("Illegal constructor");
}
Window_.prototype = g;
Object.defineProperty(Window_, "name", { value: "Window" });
Object.defineProperty(Window_, Symbol.hasInstance, {
	value: (v: unknown) => v === g,
});
add({
	XMLDocument: g.Document,
	StyleSheet: g.CSSStyleSheet,
	Window: Window_,
	Location: class Location {},
	History: class History {},
	CSS: {
		escape: (s: string) =>
			String(s).replace(/^\d|[^\w\u0080-\uffff-]/g, (c, i) =>
				i === 0 && /\d/.test(c)
					? `\\${c.charCodeAt(0).toString(16)} `
					: `\\${c}`,
			),
		supports: () => false,
	},
});
add({
	name: "",
	length: 0,
	origin: g.location.origin,
	screenX: 0,
	screenY: 0,
	screenLeft: 0,
	screenTop: 0,
	status: "",
	frameElement: null,
	webkitURL: g.URL,
	close() {},
	focus() {},
	blur() {},
	stop() {},
	scroll() {},
	moveTo() {},
	moveBy() {},
	resizeTo() {},
	resizeBy() {},
	captureEvents() {},
	releaseEvents() {},
	Audio: class {
		constructor(src?: string) {
			const a = d.createElement("audio");
			if (src) a.src = src;
			return a;
		}
	},
	postMessage(data: any) {
		g.setTimeout(
			() =>
				g.dispatchEvent(
					new g.MessageEvent("message", { data, origin: "", source: null }),
				),
			0,
		);
	},
});
// Node has these and Jest's jsdom window does not; code that finds them takes another road. The other runners leave them.
if (!g.__nodeToo)
	for (const k of [
		"fetch",
		"Request",
		"Response",
		"MessageChannel",
		"MessagePort",
		"BroadcastChannel",
		"ReadableStream",
		"WritableStream",
		"TransformStream",
		"structuredClone",
		"setImmediate",
		"clearImmediate",
	])
		delete g[k];

// These names are only asked for with `instanceof`: a wrong no switches a sanitizer off.
const is: Record<string, (v: any) => boolean> = {
	NamedNodeMap: (v) => typeof v?.getNamedItem === "function",
	Attr: (v) => v?.nodeType === 2,
	DocumentType: (v) => v?.nodeType === 10,
	CDATASection: (v) => v?.nodeType === 4,
	ProcessingInstruction: (v) => v?.nodeType === 7,
	Window: (v) => v === g,
	Location: (v) => v === g.location,
	History: (v) => v === g.history,
	Screen: (v) => v === g.screen,
	Performance: (v) => v === g.performance,
	Crypto: (v) => v === g.crypto,
	DOMImplementation: (v) => typeof v?.createHTMLDocument === "function",
	MutationRecord: (v) => !!v && "addedNodes" in v && "attributeName" in v,
	StyleSheetList: (v) => v === d.styleSheets,
	XMLDocument: (v) => v?.nodeType === 9 && v.contentType === "application/xml",
};
for (const n in is) {
	if (n === "XMLDocument") g[n] = class XMLDocument {};
	// Bun's compiled mode allows no change to its own classes.
	if (g[n])
		Reflect.defineProperty(g[n], Symbol.hasInstance, {
			value: is[n],
			configurable: true,
		});
}

// jsdom has no innerText (it is just a property you can set there), and tests are written to that.
delete g.HTMLElement.prototype.innerText;
delete g.Element.prototype.innerText;

// The rest of what jsdom's elements answer. Nothing here replaces what the page already has: only names that are missing are filled in.
// Most are mirrors of an attribute, so they are tables, not code.
const g = globalThis as any,
	d = g.document;
const proto = (tag: string) => Object.getPrototypeOf(d.createElement(tag));
const def = (
	p: any,
	k: string,
	get: (this: any) => any,
	set?: ((this: any, v: any) => void) | undefined,
) => {
	if (!(k in p))
		Object.defineProperty(p, k, {
			get,
			...(set && { set }),
			configurable: true,
			enumerable: true,
		});
};
const fn = (p: any, k: string, value: any) => {
	if (!(k in p))
		Object.defineProperty(p, k, {
			value,
			configurable: true,
			writable: true,
			enumerable: true,
		});
};
const each = (table: string, f: (p: any, k: string, a: string) => void) => {
	for (const line of table.trim().split("\n")) {
		const [tags, props] = line.split(":");
		for (const t of tags!.trim().split(" ")) {
			const p = proto(t);
			for (const w of props!.trim().split(" ")) {
				const [k, a] = w.split("=");
				f(p, k!, a ?? k!.toLowerCase());
			}
		}
	}
};
const text = (p: any, k: string, a: string) =>
	def(
		p,
		k,
		function () {
			return this._at(a) ?? "";
		},
		function (v) {
			this._put(a, String(v));
		},
	);
const flag = (p: any, k: string, a: string) =>
	def(
		p,
		k,
		function () {
			return this.hasAttribute(a);
		},
		function (v) {
			this.toggleAttribute(a, !!v);
		},
	);
const num =
	(or: number, min = -Infinity) =>
	(p: any, k: string, a: string) =>
		def(
			p,
			k,
			function () {
				const n = parseInt(this._at(a) ?? "", 10);
				return n >= min ? n : or;
			},
			function (v) {
				this._put(a, String(Math.trunc(Number(v)) || 0));
			},
		);
const base = () => d.baseURI ?? g.location.href;
const link = (p: any, k: string, a: string) =>
	def(
		p,
		k,
		function () {
			const v = this._at(a);
			if (v === null) return "";
			try {
				return new URL(v, base()).href;
			} catch {
				return v;
			}
		},
		function (v) {
			this._put(a, String(v));
		},
	);
each(
	`
caption col div embed h1 hr iframe img input legend object p table tbody td tr: align
col tbody td tr: ch=char chOff=charoff vAlign
body table td tr: bgColor
a embed form frame img map meta object output param slot iframe: name
embed li link object ol script source style ul a: type
col embed hr iframe object table td: width
embed iframe object td: height
a link script: charset
a link: hreflang rev
area link: rel
area base link form: target
link source style: media
a area: coords shape
td: abbr axis headers scope
frame iframe: frameBorder marginHeight marginWidth scrolling
del ins time: dateTime
img object table: border
img input object: useMap
body: aLink=alink background link text vLink=vlink
form: acceptCharset=accept-charset
img: lowsrc
area: alt
object: archive code codeBase codeType standby data
hr: color size
br: clear
meta: content httpEquiv=http-equiv scheme
script: event htmlFor=for integrity
table: cellPadding cellSpacing frame rules summary
html: version
optgroup track: label
track: srclang
source: sizes srcset
textarea: wrap
link: as integrity
button input: formTarget
input textarea: dirName=dirname
data: value
`,
	text,
);
each(
	`
dl menu ol ul: compact
object: declare
script: defer noModule
track: default
area: noHref
td: noWrap
frame: noResize
hr: noShade
img: isMap
ol: reversed
optgroup style link: disabled
button input: formNoValidate
iframe: allowFullscreen
audio video: autoplay loop controls defaultMuted=muted
video: playsInline
`,
	flag,
);
each(
	`
frame iframe img: longDesc
area link: href
audio video embed frame script source track: src
blockquote del ins q: cite
video: poster
`,
	link,
);
each(
	"img object: hspace vspace\nvideo: width height\npre: width\nli: value",
	num(0),
);
each("col ol: span start", num(1));
each("input textarea: minLength", num(-1, 0));
for (const t of ["audio", "video", "img", "link", "script"])
	def(
		proto(t),
		"crossOrigin",
		function () {
			const v = this._at("crossorigin");
			return v === null ? null : v === "use-credentials" ? v : "anonymous";
		},
		function (v) {
			v === null ? this._drop("crossorigin") : this._put("crossorigin", v);
		},
	);
for (const t of ["a", "area", "link"])
	def(proto(t), "relList", function () {
		const on = () => this.rel.split(/\s+/).filter(Boolean);
		const l: any = on();
		l.contains = (x: string) => on().includes(x);
		l.add = (...x: string[]) =>
			(this.rel = [...new Set([...on(), ...x])].join(" "));
		l.remove = (...x: string[]) =>
			(this.rel = on()
				.filter((y: any) => !x.includes(y))
				.join(" "));
		l.toggle = (x: string) =>
			l.contains(x) ? (l.remove(x), false) : (l.add(x), true);
		l.supports = () => true;
		return l;
	});
for (const t of ["a", "area"])
	for (const k of [
		"pathname",
		"search",
		"hash",
		"host",
		"hostname",
		"protocol",
		"origin",
		"port",
		"username",
		"password",
	])
		def(proto(t), k, function () {
			try {
				return (new URL(this.href) as any)[k];
			} catch {
				return k === "protocol" ? ":" : "";
			}
		});
def(
	proto("base"),
	"href",
	function () {
		try {
			return new URL(this._at("href") ?? "", g.location.href).href;
		} catch {
			return "";
		}
	},
	function (v) {
		this._put("href", v);
	},
);
for (const t of ["script", "title"])
	def(
		proto(t),
		"text",
		function () {
			return this.textContent;
		},
		function (v) {
			this.textContent = v;
		},
	);
// ---------- sound and video: nothing is ever loaded, as in jsdom
const media = Object.getPrototypeOf(proto("video")),
	kept = new WeakMap<any, any>(),
	of = (e: any) => {
		let s = kept.get(e);
		if (!s)
			kept.set(
				e,
				(s = {
					currentTime: 0,
					volume: 1,
					playbackRate: 1,
					defaultPlaybackRate: 1,
					muted: undefined,
				}),
			);
		return s;
	};
for (const k of [
	"currentTime",
	"playbackRate",
	"defaultPlaybackRate",
	"volume",
])
	def(
		media,
		k,
		function () {
			return of(this)[k];
		},
		function (v) {
			const n = Number(v);
			if (!Number.isFinite(n))
				throw new TypeError(
					`Failed to set the '${k}' property: The provided double value is non-finite.`,
				);
			if (k === "volume" && (n < 0 || n > 1))
				throw new g.DOMException(
					"The volume must be between 0 and 1.",
					"IndexSizeError",
				);
			of(this)[k] = n;
		},
	);
def(
	media,
	"muted",
	function () {
		return of(this).muted ?? this.hasAttribute("muted");
	},
	function (v) {
		of(this).muted = !!v;
	},
);
const fixed = (p: any, o: Record<string, any>) => {
	for (const k in o) def(p, k, () => o[k]);
};
const none = () =>
	Object.assign([] as any[], {
		start() {
			throw new g.DOMException(
				"The index is not in the allowed range.",
				"IndexSizeError",
			);
		},
		end() {
			throw new g.DOMException(
				"The index is not in the allowed range.",
				"IndexSizeError",
			);
		},
		addEventListener() {},
		removeEventListener() {},
		getTrackById: () => null,
	});
fixed(media, {
	duration: NaN,
	readyState: 0,
	networkState: 0,
	paused: true,
	ended: false,
	seeking: false,
	currentSrc: "",
	HAVE_NOTHING: 0,
	HAVE_METADATA: 1,
	HAVE_CURRENT_DATA: 2,
	HAVE_FUTURE_DATA: 3,
	HAVE_ENOUGH_DATA: 4,
	NETWORK_EMPTY: 0,
	NETWORK_IDLE: 1,
	NETWORK_LOADING: 2,
	NETWORK_NO_SOURCE: 3,
});
for (const k of [
	"buffered",
	"played",
	"seekable",
	"textTracks",
	"audioTracks",
	"videoTracks",
])
	def(media, k, none);
def(media, "error", () => null);
fn(media, "canPlayType", () => "");
fn(media, "addTextTrack", () => ({ cues: null, mode: "hidden" }));
text(media, "preload", "preload");
fixed(proto("video"), { videoWidth: 0, videoHeight: 0 });
fixed(proto("track"), {
	readyState: 0,
	NONE: 0,
	LOADING: 1,
	LOADED: 2,
	ERROR: 3,
});
// ---------- measured values
const real = (e: any, a: string, or: number) => {
		const n = parseFloat(e.getAttribute(a));
		return Number.isFinite(n) ? n : or;
	},
	clamp = (n: number, a: number, b: number) => Math.min(Math.max(n, a), b);
const set = (a: string) =>
	function (this: any, v: any) {
		this._put(a, String(v));
	};
{
	const p = proto("progress");
	def(
		p,
		"max",
		function () {
			const m = real(this, "max", 1);
			return m > 0 ? m : 1;
		},
		set("max"),
	);
	def(
		p,
		"value",
		function () {
			return clamp(real(this, "value", 0), 0, this.max);
		},
		set("value"),
	);
	def(p, "position", function () {
		return this.hasAttribute("value") ? this.value / this.max : -1;
	});
}
{
	const p = proto("meter");
	def(
		p,
		"min",
		function () {
			return real(this, "min", 0);
		},
		set("min"),
	);
	def(
		p,
		"max",
		function () {
			return Math.max(real(this, "max", 1), this.min);
		},
		set("max"),
	);
	def(
		p,
		"value",
		function () {
			return clamp(real(this, "value", 0), this.min, this.max);
		},
		set("value"),
	);
	def(
		p,
		"low",
		function () {
			return clamp(real(this, "low", this.min), this.min, this.max);
		},
		set("low"),
	);
	def(
		p,
		"high",
		function () {
			return clamp(real(this, "high", this.max), this.low, this.max);
		},
		set("high"),
	);
	def(
		p,
		"optimum",
		function () {
			return clamp(
				real(this, "optimum", (this.min + this.max) / 2),
				this.min,
				this.max,
			);
		},
		set("optimum"),
	);
}
for (const t of ["meter", "progress", "output"])
	def(proto(t), "labels", function () {
		return [...this.getRootNode().querySelectorAll("label")].filter(
			(l: any) =>
				l.control === this ||
				(l.htmlFor ? l.htmlFor === this.id && this.id : l.contains(this)),
		);
	});
for (const t of ["legend", "object", "output"])
	def(proto(t), "form", function () {
		return (
			(t === "legend"
				? this.closest("fieldset")?.closest("form")
				: this.hasAttribute("form")
					? d.getElementById(this._at("form"))
					: this.closest("form")) ?? null
		);
	});
for (const t of ["object", "output"]) {
	const p = proto(t);
	fixed(p, { willValidate: false, validationMessage: "" });
	def(p, "validity", () => ({ valid: true, customError: false }));
	for (const k of ["checkValidity", "reportValidity"]) fn(p, k, () => true);
	fn(p, "setCustomValidity", () => {});
}
{
	const p = proto("output");
	def(p, "type", () => "output");
	def(
		p,
		"value",
		function () {
			return this.textContent;
		},
		function (v) {
			this.textContent = v;
		},
	);
	def(
		p,
		"defaultValue",
		function () {
			return this.textContent;
		},
		function (v) {
			this.textContent = v;
		},
	);
	def(p, "htmlFor", function () {
		return (this._at("for") ?? "").split(/\s+/).filter(Boolean);
	});
}
def(proto("datalist"), "options", function () {
	return this.querySelectorAll("option");
});
def(proto("map"), "areas", function () {
	return this.querySelectorAll("area");
});
{
	const p = proto("form");
	def(
		p,
		"enctype",
		function () {
			const v = (this._at("enctype") ?? "").toLowerCase();
			return v === "multipart/form-data" || v === "text/plain"
				? v
				: "application/x-www-form-urlencoded";
		},
		set("enctype"),
	);
}
{
	const p = proto("select");
	fn(p, "item", function (this: any, i: number) {
		return this.options[i] ?? null;
	});
	fn(p, "namedItem", function (this: any, n: string) {
		return (
			[...this.options].find(
				(o: any) => o.id === n || o.getAttribute("name") === n,
			) ?? null
		);
	});
}
// ---------- tables
const at = (list: any[], i: number, what: string) => {
	if (i < -1 || i > list.length)
		throw new g.DOMException(
			`Cannot ${what}: index out of range.`,
			"IndexSizeError",
		);
};
const insert = (tag: string, list: (e: any) => any[], into?: (e: any) => any) =>
	function (this: any, i = -1) {
		const all = [...list(this)];
		at(all, i, "insert");
		const n = d.createElement(tag);
		const next = i === -1 ? null : (all[i] ?? null);
		next
			? next.parentNode.insertBefore(n, next)
			: (all.at(-1)?.parentNode ?? into?.(this) ?? this).appendChild(n);
		return n;
	};
const drop = (list: (e: any) => any[]) =>
	function (this: any, i: number) {
		const all = [...list(this)];
		at(all, i, "delete");
		if (i === all.length)
			throw new g.DOMException(
				"Cannot delete: index out of range.",
				"IndexSizeError",
			);
		(i === -1 ? all.at(-1) : all[i])?.remove();
	};
const kids =
	(...tags: string[]) =>
	(e: any) =>
		[...e.children].filter((c: any) => tags.includes(c.localName));
{
	const t = proto("table"),
		s = proto("tbody"),
		r = proto("tr"),
		part = (tag: string) =>
			function (this: any) {
				return kids(tag)(this)[0] ?? null;
			};
	def(s, "rows", function () {
		return kids("tr")(this);
	});
	fn(s, "insertRow", insert("tr", kids("tr")));
	fn(s, "deleteRow", drop(kids("tr")));
	fn(
		t,
		"insertRow",
		insert(
			"tr",
			(e) => [...e.rows],
			(e) =>
				e.tBodies[e.tBodies.length - 1] ??
				e.appendChild(d.createElement("tbody")),
		),
	);
	fn(
		t,
		"deleteRow",
		drop((e) => [...e.rows]),
	);
	fn(r, "insertCell", insert("td", kids("td", "th")));
	fn(r, "deleteCell", drop(kids("td", "th")));
	def(r, "sectionRowIndex", function () {
		return this.parentNode ? kids("tr")(this.parentNode).indexOf(this) : -1;
	});
	def(t, "caption", part("caption"));
	def(t, "tFoot", part("tfoot"));
	for (const [n, tag] of [
		["Caption", "caption"],
		["THead", "thead"],
		["TFoot", "tfoot"],
	]) {
		fn(t, "create" + n, function (this: any) {
			const had = part(tag!).call(this);
			if (had) return had;
			const e = d.createElement(tag);
			n === "TFoot"
				? this.appendChild(e)
				: this.insertBefore(
						e,
						n === "Caption"
							? this.firstChild
							: ([...this.children].find(
									(c: any) => !/^(caption|colgroup)$/.test(c.localName),
								) ?? null),
					);
			return e;
		});
		fn(t, "delete" + n, function (this: any) {
			part(tag!).call(this)?.remove();
		});
	}
	fn(t, "createTBody", function (this: any) {
		const e = d.createElement("tbody");
		const last = kids("tbody")(this).at(-1);
		last ? last.after(e) : this.appendChild(e);
		return e;
	});
}
// ---------- on every element and node
const E = g.Element.prototype,
	H = g.HTMLElement.prototype,
	N = g.Node.prototype;
for (const o of [g.Node, N])
	for (const [k, v] of Object.entries({
		ENTITY_REFERENCE_NODE: 5,
		ENTITY_NODE: 6,
		NOTATION_NODE: 12,
		DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: 32,
	}))
		if (!(k in o)) Object.defineProperty(o, k, { value: v, enumerable: true });
for (const o of [g.Event, g.Event.prototype])
	for (const [k, v] of Object.entries({
		NONE: 0,
		CAPTURING_PHASE: 1,
		AT_TARGET: 2,
		BUBBLING_PHASE: 3,
	}))
		if (!(k in o)) Object.defineProperty(o, k, { value: v, enumerable: true });
for (const [n, o] of [
	["WheelEvent", { DOM_DELTA_PIXEL: 0, DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 }],
	[
		"KeyboardEvent",
		{
			DOM_KEY_LOCATION_STANDARD: 0,
			DOM_KEY_LOCATION_LEFT: 1,
			DOM_KEY_LOCATION_RIGHT: 2,
			DOM_KEY_LOCATION_NUMPAD: 3,
		},
	],
	[
		"Range",
		{ START_TO_START: 0, START_TO_END: 1, END_TO_END: 2, END_TO_START: 3 },
	],
] as any)
	for (const t of [g[n], g[n]?.prototype])
		if (t)
			for (const k in o)
				if (!(k in t))
					Object.defineProperty(t, k, { value: o[k], enumerable: true });
for (const k of [
	"ColIndexText",
	"Invalid",
	"PosInSet",
	"Relevant",
	"RowIndexText",
])
	def(
		E,
		"aria" + k,
		function () {
			return this._at("aria-" + k.toLowerCase());
		},
		function (v) {
			v === null
				? this._drop("aria-" + k.toLowerCase())
				: this._put("aria-" + k.toLowerCase(), v);
		},
	);
fn(E, "webkitMatchesSelector", function (this: any, s: string) {
	return this.matches(s);
});
fn(E, "getAttributeNodeNS", function (this: any, _: any, n: string) {
	return this.getAttributeNode(n);
});
fn(E, "setAttributeNodeNS", function (this: any, a: any) {
	return this.setAttributeNode(a);
});
for (const p of [E, g.Document.prototype])
	fn(p, "getElementsByTagNameNS", function (this: any, ns: string, n: string) {
		return [...this.querySelectorAll("*")].filter(
			(e: any) =>
				(ns === "*" || e.namespaceURI === ns) &&
				(n === "*" || e.localName === n),
		);
	});
text(H, "nonce", "nonce");
def(
	H,
	"translate",
	function () {
		const v = this.closest("[translate]")?.getAttribute("translate");
		return v !== "no";
	},
	function (v) {
		this._put("translate", v ? "yes" : "no");
	},
);
fn(N, "isDefaultNamespace", function (this: any, ns: string) {
	return (this.lookupNamespaceURI(null) ?? "") === (ns ?? "");
});
fn(N, "lookupPrefix", () => null);
fn(N, "lookupNamespaceURI", function (this: any, p: string | null) {
	const e =
		this.nodeType === 1
			? this
			: this.nodeType === 9
				? this.documentElement
				: this.parentElement;
	if (p === "xml") return "http://www.w3.org/XML/1998/namespace";
	for (let x = e; x; x = x.parentElement) {
		const v = x.getAttribute(p ? "xmlns:" + p : "xmlns");
		if (v !== null) return v || null;
	}
	return p ? null : (e?.namespaceURI ?? null);
});
const slot = (p: any, names: string) => {
	for (const n of names.split(" ")) {
		const at = Symbol();
		def(
			p,
			"on" + n,
			function () {
				return kept.get(this)?.[at] ?? null;
			},
			function (f) {
				const s = kept.get(this) ?? {};
				kept.set(this, s);
				if (s[at]) this.removeEventListener(n, s.run);
				s[at] = typeof f === "function" ? f : null;
				if (s[at])
					this.addEventListener(
						n,
						(s.run = (e: any) => {
							if (s[at].call(this, e) === false) e.preventDefault();
						}),
					);
			},
		);
	}
};
slot(
	E,
	"webkitanimationend webkitanimationiteration webkitanimationstart webkittransitionend beforematch beforetoggle contextlost contextrestored pointerrawupdate securitypolicyviolation",
);
slot(
	g.Document.prototype,
	"readystatechange webkitanimationend webkitanimationiteration webkitanimationstart webkittransitionend",
);
// jsdom has the property and calls it for nothing.
fn(g.Document.prototype, "onvisibilitychange", null);
// On <body> these belong to the window.
for (const n of "afterprint beforeprint beforeunload hashchange languagechange message messageerror offline online pagehide pageshow popstate rejectionhandled storage unhandledrejection unload".split(
	" ",
))
	def(
		proto("body"),
		"on" + n,
		() => g["on" + n] ?? null,
		(f) => {
			g["on" + n] = f;
		},
	);
// ---------- the document, the window
{
	const p = g.Document.prototype;
	def(p, "currentScript", function () {
		return this._script;
	});
	def(p, "charset", () => "UTF-8");
	def(p, "inputEncoding", () => "UTF-8");
	def(
		p,
		"dir",
		function () {
			return this.documentElement?.dir ?? "";
		},
		function (v) {
			this.documentElement.dir = v;
		},
	);
	def(p, "lastModified", () => {
		const t = new Date(),
			z = (n: number) => String(n).padStart(2, "0");
		return `${z(t.getMonth() + 1)}/${z(t.getDate())}/${t.getFullYear()} ${z(t.getHours())}:${z(t.getMinutes())}:${z(t.getSeconds())}`;
	});
	def(p, "embeds", function () {
		return this.querySelectorAll("embed");
	});
	def(p, "plugins", function () {
		return this.querySelectorAll("embed");
	});
	def(p, "anchors", function () {
		return this.querySelectorAll("a[name]");
	});
	def(p, "applets", () => []);
	for (const k of ["captureEvents", "releaseEvents", "clear"])
		fn(p, k, () => {});
	fn(p, "writeln", function (this: any, ...a: string[]) {
		this.write(...a, "\n");
	});
}
for (const k of [
	"locationbar",
	"menubar",
	"personalbar",
	"scrollbars",
	"statusbar",
	"toolbar",
])
	if (!(k in g))
		Object.defineProperty(g, k, {
			value: { visible: true },
			configurable: true,
			writable: true,
			enumerable: true,
		});
if (typeof g.NodeFilter === "object")
	g.NodeFilter = Object.assign(function NodeFilter() {
		throw new TypeError("Illegal constructor");
	}, g.NodeFilter);
for (const [n, o] of [
	["TransitionEvent", { propertyName: "", elapsedTime: 0, pseudoElement: "" }],
] as any)
	if (g[n]) {
		const Old = g[n];
		g[n] = {
			[n]: class extends Old {
				constructor(t: string, i: any = {}) {
					super(t, i);
					for (const k in o) (this as any)[k] = i?.[k] ?? o[k];
				}
			},
		}[n];
	}
fn(g.PointerEvent.prototype, "getCoalescedEvents", () => []);
fn(g.PointerEvent.prototype, "getPredictedEvents", () => []);
fn(
	Object.getPrototypeOf(g.getSelection()),
	"deleteFromDocument",
	function (this: any) {
		if (this.rangeCount) this.getRangeAt(0).deleteContents();
	},
);
fn(proto("iframe"), "getSVGDocument", () => null);
fixed(proto("object"), { contentDocument: null });
fixed(proto("frame"), { contentDocument: null, contentWindow: null });
fixed(g.SVGElement.prototype, { viewportElement: null });
fixed(g.Text.prototype, { assignedSlot: null });
fn(g.SVGElement.prototype, "getElementById", function (this: any, id: string) {
	return this.querySelector("#" + g.CSS.escape(id));
});
// ---------- the old way to fill in an event
const fill = (name: string, method: string, keys: string) =>
	fn(
		g[name].prototype,
		method,
		function (
			this: any,
			type: any,
			bubbles = false,
			cancelable = false,
			...a: any[]
		) {
			this.initEvent(String(type), !!bubbles, !!cancelable);
			for (const [i, k] of keys.split(" ").entries())
				if (i < a.length)
					Object.defineProperty(this, k, {
						value: a[i],
						configurable: true,
						enumerable: true,
						writable: true,
					});
		},
	);
fill("UIEvent", "initUIEvent", "view detail");
fill(
	"MouseEvent",
	"initMouseEvent",
	"view detail screenX screenY clientX clientY ctrlKey altKey shiftKey metaKey button relatedTarget",
);
fill(
	"KeyboardEvent",
	"initKeyboardEvent",
	"view key location ctrlKey altKey shiftKey metaKey",
);
fill("CompositionEvent", "initCompositionEvent", "view data");
fill(
	"MessageEvent",
	"initMessageEvent",
	"data origin lastEventId source ports",
);
fill(
	"StorageEvent",
	"initStorageEvent",
	"key oldValue newValue url storageArea",
);

// ---------- parts of a range
const order = (a: any, i: number, b: any, j: number): number => {
	if (a === b) return Math.sign(i - j);
	const where = a.compareDocumentPosition(b);
	// b is inside a: it depends on which child of a holds b.
	if (where & 16) {
		let c = b;
		while (c.parentNode !== a) c = c.parentNode;
		return [...a.childNodes].indexOf(c) < i ? 1 : -1;
	}
	if (where & 8) return -order(b, j, a, i);
	return where & 4 ? -1 : 1;
};
fn(
	g.Range.prototype,
	"compareBoundaryPoints",
	function (this: any, how: number, other: any) {
		const end = (r: any, e: boolean) =>
			e ? [r.endContainer, r.endOffset] : [r.startContainer, r.startOffset];
		const [a, i] = end(this, how === 1 || how === 2),
			[b, j] = end(other, how === 2 || how === 3);
		return order(a, i, b, j);
	},
);
fn(g.Range.prototype, "intersectsNode", function (this: any, n: any) {
	const p = n.parentNode;
	if (!p) return n.contains(this.startContainer);
	const i = [...p.childNodes].indexOf(n);
	return (
		order(p, i, this.endContainer, this.endOffset) < 0 &&
		order(p, i + 1, this.startContainer, this.startOffset) > 0
	);
});

// ---------- smaller things libraries look for
def(g.Document.prototype, "doctype", function () {
	return this === d ? doctype : null;
});
const doctype = Object.create(g.Node.prototype);
for (const [k, value] of Object.entries({
	nodeType: 10,
	nodeName: "html",
	name: "html",
	publicId: "",
	systemId: "",
	ownerDocument: d,
}))
	Object.defineProperty(doctype, k, { value, enumerable: true });
fn(
	g.Document.prototype,
	"createAttributeNS",
	function (this: any, _: any, name: string) {
		return this.createAttribute(name);
	},
);
fixed(g.PointerEvent.prototype, { persistentDeviceId: 0 });
Object.defineProperty(g.Document.prototype, "textContent", {
	get: () => null,
	set() {},
	configurable: true,
	enumerable: true,
});
fn(g, "event", undefined);
fn(g, "external", { AddSearchProvider() {}, IsSearchProviderInstalled() {} });
fn(
	g,
	"QuotaExceededError",
	class QuotaExceededError extends g.DOMException {
		quota: number | null;
		requested: number | null;
		constructor(message = "", o: any = {}) {
			super(message, "QuotaExceededError");
			this.quota = o.quota ?? null;
			this.requested = o.requested ?? null;
		}
	},
);
fixed(proto("link"), { sheet: null });
text(proto("textarea"), "inputMode", "inputmode");
text(proto("track"), "kind", "kind");
text(g.SVGElement.prototype, "nonce", "nonce");
const nothing = (name: string) => ({
	length: 0,
	item: () => null,
	namedItem: () => null,
	[Symbol.iterator]: () => [][Symbol.iterator](),
	[Symbol.toStringTag]: name,
});
fn(g.Navigator.prototype, "plugins", nothing("PluginArray"));
fn(g.Navigator.prototype, "mimeTypes", nothing("MimeTypeArray"));
{
	const S = Object.getPrototypeOf(
		d.createElementNS("http://www.w3.org/2000/svg", "svg"),
	);
	def(S, "viewBox", function () {
		const [x = 0, y = 0, width = 0, height = 0] = (this._at("viewBox") ?? "")
			.trim()
			.split(/[\s,]+/)
			.map((n: string) => Number(n) || 0);
		const box = { x, y, width, height };
		return { baseVal: box, animVal: box };
	});
	fn(S, "createSVGRect", () => ({ x: 0, y: 0, width: 0, height: 0 }));
	fn(S, "createSVGNumber", () => ({ value: 0 }));
	for (const k of [
		"suspendRedraw",
		"unsuspendRedraw",
		"unsuspendRedrawAll",
		"forceRedraw",
	])
		fn(S, k, () => 0);
}
for (const k of "beforematch beforetoggle contextlost contextrestored pointerrawupdate securitypolicyviolation webkitanimationend webkitanimationiteration webkitanimationstart webkittransitionend".split(
	" ",
))
	for (const o of [g.Document.prototype, g]) fn(o, `on${k}`, null);

// Classes that exist only to be asked about with `instanceof`.
for (const n of "AbstractRange BarProp BlobEvent CSSConditionRule CSSContainerRule CSSCounterStyleRule CSSGroupingRule CSSKeyframeRule CSSLayerBlockRule CSSLayerStatementRule CSSNamespaceRule CSSNestedDeclarations CSSPageRule CSSRuleList CSSScopeRule DeviceMotionEvent DeviceOrientationEvent External HTMLDirectoryElement HTMLFrameSetElement HTMLParamElement MediaList MimeType MimeTypeArray Plugin PluginArray SVGAnimatedPreserveAspectRatio SVGAnimatedRect SVGAnimatedString SVGDescElement SVGMetadataElement SVGNumber SVGPreserveAspectRatio SVGRect SVGStringList SVGSwitchElement StaticRange".split(
	" ",
))
	fn(
		g,
		n,
		{
			[n]: class {
				constructor() {
					throw new TypeError("Illegal constructor");
				}
			},
		}[n],
	);
Object.defineProperty(g.AbstractRange, Symbol.hasInstance, {
	value: (v: any) => v instanceof g.Range,
	configurable: true,
});

// ---------- not built: say so instead of answering undefined
const no = (p: any, names: string) => {
	for (const n of names.split(" "))
		fn(p, n, () => {
			throw new Error(`page simulator: ${n} is not supported yet`);
		});
};
no(
	g.Document.prototype,
	"evaluate createExpression createNSResolver createCDATASection createProcessingInstruction",
);

export {};

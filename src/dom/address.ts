// What the page simulator used to borrow from jsdom: the address, storage, cookies, HTML parsing and lists of names.
const g = globalThis as any;
const clone = g.structuredClone; // taken now: like jsdom, the finished page does not have it

// ---------- address and history
let here = new URL(g.__url ?? "http://localhost/");
let entries: { url: string; state: any }[] = [{ url: here.href, state: null }];
let at = 0;
const tell = (type: string, extra: object) =>
	g.dispatchEvent(Object.assign(new g.Event(type), extra));
const unsupported = (what: string) =>
	(g.__report ?? console.error)(new Error(`Not implemented: ${what}`));
const go = (to: string) => {
	const next = new URL(to, here.href),
		old = here.href;
	if (next.href.split("#")[0] !== old.split("#")[0])
		return unsupported("navigation to another Document");
	if (next.href === old) return;
	here = next;
	entries = [...entries.slice(0, ++at), { url: here.href, state: null }];
	setTimeout(() => tell("hashchange", { oldURL: old, newURL: next.href }), 0);
};
const location: any = {
	assign: go,
	replace: go,
	reload: () => unsupported("navigation to another Document"),
	toString: () => here.href,
};
for (const p of [
	"href",
	"hash",
	"search",
	"pathname",
	"host",
	"hostname",
	"port",
	"protocol",
	"origin",
])
	Object.defineProperty(location, p, {
		enumerable: true,
		configurable: true,
		get: () => (here as any)[p],
		set: (v) => {
			const u = new URL(here.href);
			if (p === "href") return go(v);
			(u as any)[p] = v;
			go(u.href);
		},
	});
const state = (add: boolean) => (data: any, _: string, to?: string | null) => {
	const next = new URL(to ?? here.href, here.href);
	if (next.origin !== here.origin)
		throw new DOMException(
			`cannot go to ${next.href} from ${here.href}`,
			"SecurityError",
		);
	here = next;
	const entry = { url: here.href, state: clone(data) };
	if (add) entries = [...entries.slice(0, ++at), entry];
	else entries[at] = entry;
};
const history = {
	get length() {
		return entries.length;
	},
	get state() {
		return entries[at]!.state;
	},
	scrollRestoration: "auto",
	pushState: state(true),
	replaceState: state(false),
	go(n = 0) {
		setTimeout(() => {
			if (!n || !entries[at + n]) return;
			at += n;
			here = new URL(entries[at]!.url);
			tell("popstate", { state: entries[at]!.state });
		}, 0);
	},
	back() {
		this.go(-1);
	},
	forward() {
		this.go(1);
	},
};

// ---------- storage
class Storage {
	constructor() {
		const kept = new Map<string, string>();
		Object.defineProperty(this, "_kept", { value: kept, configurable: true });
		return new Proxy(this, {
			get: (t: any, k) =>
				typeof k === "symbol" || k in t ? t[k] : kept.get(k),
			set: (_, k, v) => (kept.set(String(k), String(v)), true),
			deleteProperty: (_, k) => (kept.delete(String(k)), true),
			has: (t, k) => k in t || kept.has(String(k)),
			ownKeys: () => [...kept.keys()],
			getOwnPropertyDescriptor: (_, k) =>
				kept.has(String(k))
					? {
							value: kept.get(String(k)),
							enumerable: true,
							configurable: true,
							writable: true,
						}
					: undefined,
		});
	}
	get length() {
		return (this as any)._kept.size;
	}
	key(i: number) {
		return [...(this as any)._kept.keys()][i] ?? null;
	}
	getItem(k: string) {
		return (this as any)._kept.get(String(k)) ?? null;
	}
	setItem(k: string, v: string) {
		(this as any)._kept.set(String(k), String(v));
	}
	removeItem(k: string) {
		(this as any)._kept.delete(String(k));
	}
	clear() {
		(this as any)._kept.clear();
	}
}

// ---------- cookies
const jar = new Map<string, { value: string; path: string; ends: number }>();
const cookies = {
	read: () =>
		[...jar]
			.filter(
				([, c]) => c.ends > Date.now() && here.pathname.startsWith(c.path),
			)
			.map(([k, c]) => (k ? `${k}=${c.value}` : c.value))
			.join("; "),
	write: (text: string) => {
		const [pair = "", ...rest] = String(text)
			.split(";")
			.map((s) => s.trim());
		const cut = pair.indexOf("="),
			name = cut < 0 ? "" : pair.slice(0, cut);
		const o = Object.fromEntries(
			rest.map((r) => {
				const i = r.indexOf("=");
				return [
					(i < 0 ? r : r.slice(0, i)).toLowerCase(),
					i < 0 ? "" : r.slice(i + 1),
				];
			}),
		);
		if (
			"secure" in o &&
			here.protocol !== "https:" &&
			here.hostname !== "localhost"
		)
			return;
		if (
			o.domain &&
			!`.${here.hostname}`.endsWith(`.${o.domain.replace(/^\./, "")}`)
		)
			return;
		const ends =
			o["max-age"] !== undefined
				? Date.now() + Number(o["max-age"]) * 1000
				: o.expires
					? Date.parse(o.expires)
					: Infinity;
		if (ends <= Date.now()) jar.delete(name);
		else
			jar.set(name, { value: pair.slice(cut + 1), path: o.path || "/", ends });
	},
};

// Back to a page nobody has used.
g.__freshBase = () => {
	here = new URL(g.__url ?? "http://localhost/");
	entries = [{ url: here.href, state: null }];
	at = 0;
	jar.clear();
	for (const k of ["localStorage", "sessionStorage"])
		try {
			g[k].clear();
		} catch {}
};

// ---------- HTML parsing: well-formed HTML, unclosed <p>, <li>, <td> and the like, and tables written without <tbody>
const VOID = new Set(
	"area base br col embed frame hr img input link meta source track wbr".split(
		" ",
	),
);
const FORMAT = new Set(
	"a b big code em font i nobr s small strike strong tt u".split(" "),
);
const RAW = new Set([
	"script",
	"style",
	"textarea",
	"title",
	"iframe",
	"noembed",
	"noframes",
	"xmp",
]);
const closesP = new Set(
	"address article aside blockquote details dialog div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr main menu nav ol p pre section table ul".split(
		" ",
	),
);
// A new one of these ends an open one, as far up as the tag that contains the group.
const ends: Record<string, [string[], string[]]> = {
	li: [["li"], ["ul", "ol", "menu"]],
	dt: [["dt", "dd"], ["dl"]],
	dd: [["dt", "dd"], ["dl"]],
	button: [["button"], ["td", "th", "caption", "object", "template"]],
	a: [["a"], ["div", "td", "th", "caption", "object", "template"]],
	option: [["option"], ["select", "datalist", "optgroup"]],
	optgroup: [["option", "optgroup"], ["select"]],
	tr: [
		["td", "th", "tr"],
		["table", "tbody", "thead", "tfoot"],
	],
	td: [["td", "th"], ["tr"]],
	th: [["td", "th"], ["tr"]],
	tbody: [["td", "th", "tr", "tbody", "thead", "tfoot"], ["table"]],
	thead: [["td", "th", "tr", "tbody", "thead", "tfoot"], ["table"]],
	tfoot: [["td", "th", "tr", "tbody", "thead", "tfoot"], ["table"]],
};
const byLower = (names: string) =>
	new Map(names.split(" ").map((n) => [n.toLowerCase(), n]));
const svgNames = byLower(
	"altGlyph altGlyphDef altGlyphItem animateColor animateMotion animateTransform clipPath feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence foreignObject glyphRef linearGradient radialGradient textPath",
);
const svgAttributes = byLower(
	"attributeName attributeType baseFrequency baseProfile calcMode clipPathUnits diffuseConstant edgeMode filterUnits glyphRef gradientTransform gradientUnits kernelMatrix kernelUnitLength keyPoints keySplines keyTimes lengthAdjust limitingConeAngle markerHeight markerUnits markerWidth maskContentUnits maskUnits numOctaves pathLength patternContentUnits patternTransform patternUnits pointsAtX pointsAtY pointsAtZ preserveAlpha preserveAspectRatio primitiveUnits refX refY repeatCount repeatDur requiredExtensions requiredFeatures specularConstant specularExponent spreadMethod startOffset stdDeviation stitchTiles surfaceScale systemLanguage tableValues targetX targetY textLength viewBox viewTarget xChannelSelector yChannelSelector zoomAndPan",
);
const spaces: Record<string, string> = {
	xlink: "http://www.w3.org/1999/xlink",
	xml: "http://www.w3.org/XML/1998/namespace",
	xmlns: "http://www.w3.org/2000/xmlns/",
};
const named: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	trade: "\u2122",
	hellip: "\u2026",
	mdash: "\u2014",
	ndash: "\u2013",
	lsquo: "\u2018",
	rsquo: "\u2019",
	ldquo: "\u201c",
	rdquo: "\u201d",
	bull: "\u2022",
	Cross: "\u2a2f",
	euro: "\u20ac",
	larr: "\u2190",
	rarr: "\u2192",
	uarr: "\u2191",
	darr: "\u2193",
	check: "\u2713",
	ensp: "\u2002",
	emsp: "\u2003",
	thinsp: "\u2009",
	zwnj: "\u200c",
	zwj: "\u200d",
	// The ASCII punctuation, which templates write by name.
	excl: "!",
	num: "#",
	dollar: "$",
	percnt: "%",
	lpar: "(",
	rpar: ")",
	ast: "*",
	plus: "+",
	comma: ",",
	period: ".",
	sol: "/",
	colon: ":",
	semi: ";",
	equals: "=",
	quest: "?",
	commat: "@",
	lsqb: "[",
	lbrack: "[",
	bsol: "\\",
	rsqb: "]",
	rbrack: "]",
	Hat: "^",
	lowbar: "_",
	grave: "`",
	lcub: "{",
	lbrace: "{",
	verbar: "|",
	vert: "|",
	rcub: "}",
	rbrace: "}",
};
// The names of the characters from U+00A0 to U+00FF, in order.
"nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml"
	.split(" ")
	.forEach((n, i) => {
		named[n] = String.fromCharCode(0xa0 + i);
	});
const decode = (s: string) =>
	s.includes("&")
		? s.replace(
				/&(?:#x([\da-f]+)|#(\d+)|([a-z][a-z\d]*));?/gi,
				(all, hex, dec, name) => {
					if (hex || dec)
						return String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec));
					if (Object.hasOwn(named, name)) return named[name]!;
					if (all.endsWith(";"))
						throw new Error(
							`page simulator: the entity ${all} is not supported yet`,
						);
					return all;
				},
			)
		: s;
type Parsed = {
	nodeType: number;
	data?: string;
	localName?: string;
	namespaceURI?: string;
	attributes?: { name: string; value: string; ns?: string }[] | undefined;
	childNodes: Parsed[];
	content?: any;
};
const NS = {
	html: "http://www.w3.org/1999/xhtml",
	svg: "http://www.w3.org/2000/svg",
	math: "http://www.w3.org/1998/Math/MathML",
};
const element = (
	localName: string,
	namespaceURI = NS.html,
	attributes: any[] = [],
): Parsed => ({
	nodeType: 1,
	localName,
	namespaceURI,
	attributes,
	childNodes: [],
});
// `scripting`: a page that runs scripts keeps what is in <noscript> as text.
export const parse = (html: string, scripting = true): Parsed[] => {
	if (html.includes("\r")) html = html.replace(/\r\n?/g, "\n");
	const root = element("#root"),
		open = [root];
	const top = () => open[open.length - 1]!;
	// What a table can't hold goes in front of it.
	const add = (n: Parsed) => {
		let kids = top().childNodes,
			i = kids.length;
		if (
			/^(table|tbody|thead|tfoot|tr)$/.test(top().localName!) &&
			(n.nodeType === 3
				? n.data!.trim()
				: n.nodeType === 1 &&
					!/^(caption|colgroup|col|thead|tbody|tfoot|tr|td|th|script|style|template|form)$/.test(
						n.localName!,
					))
		) {
			const t = open.findLastIndex((e) => e.localName === "table");
			kids = open[t - 1]!.childNodes;
			i = kids.indexOf(open[t]!);
		}
		const before = kids[i - 1];
		if (n.nodeType === 3 && before?.nodeType === 3) before.data += n.data!;
		else kids.splice(i, 0, n);
	};
	let first = false; // right after <pre>, where a line break is not part of the text
	const text = (data: string) => {
		if (data.includes("\0")) data = data.replaceAll("\0", "");
		if (first && data[0] === "\n") data = data.slice(1);
		first = false;
		if (data) add({ nodeType: 3, data, childNodes: [] });
	};
	const end = (names: string[], stop: string[]) => {
		for (let i = open.length - 1; i > 0; i--) {
			const n = open[i]!.localName!;
			if (stop.includes(n)) return;
			if (names.includes(n)) {
				open.length = i;
				if (names.length === 1) return;
				i = open.length;
			}
		}
	};
	const re =
		/<!--([\s\S]*?)-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[!?][^>]*>|<\/([a-z][^\s/>]*)[^>]*>|<([a-z][^\s/>]*)((?:\s+|\/(?!>)|[^\s>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/gi;
	let last = 0;
	for (let m = re.exec(html); m; m = re.exec(html)) {
		if (m.index > last) text(decode(html.slice(last, m.index)));
		first = false;
		last = re.lastIndex;
		if (m[1] !== undefined) {
			top().childNodes.push({ nodeType: 8, data: m[1], childNodes: [] });
			continue;
		}
		if (/^<(\?|!(?!doctype|\[))/i.test(m[0])) {
			add({
				nodeType: 8,
				data: m[0].slice(m[0][1] === "?" ? 1 : 2, -1),
				childNodes: [],
			});
			continue;
		}
		if (m[3]) {
			const name = m[3].toLowerCase();
			if (name === "br") {
				top().childNodes.push(element("br"));
				continue;
			}
			const i = open.findLastIndex((e) => e.localName!.toLowerCase() === name);
			if (i > 0) {
				// <b>1<i>2</b>3</i>: the <i> goes on after the </b>.
				const again = FORMAT.has(name)
					? open.slice(i + 1).filter((e) => FORMAT.has(e.localName!))
					: [];
				open.length = i;
				for (const e of again) {
					const copy = element(e.localName!, NS.html, e.attributes);
					add(copy);
					open.push(copy);
				}
			} else if (name === "p") top().childNodes.push(element("p"));
			continue;
		}
		if (!m[4]) continue;
		let name = m[4].toLowerCase();
		// Where HTML begins again inside SVG or MathML (the standard's "integration points").
		const parent = top(),
			html5 =
				parent.namespaceURI === NS.svg
					? /^(foreignObject|desc|title)$/.test(parent.localName!)
					: parent.namespaceURI === NS.math &&
						(/^m[ions]$|^mtext$/.test(parent.localName!)
							? !/^(mglyph|malignmark)$/.test(name)
							: parent.localName === "annotation-xml" &&
								/^(text\/html|application\/xhtml\+xml)$/i.test(
									parent.attributes?.find((a: any) => a.name === "encoding")
										?.value ?? "",
								));
		const inside =
			parent.namespaceURI !== NS.html && !html5
				? parent.namespaceURI!
				: NS.html;
		const ns = name === "svg" ? NS.svg : name === "math" ? NS.math : inside;
		if (ns === NS.html) {
			if (scripting && /^(frame|frameset)$/.test(name)) continue; // only a whole document has frames
			if (closesP.has(name))
				end(["p"], ["button", "td", "th", "caption", "object", "template"]);
			if (Object.hasOwn(ends, name)) end(...ends[name]!);
			if (/^h[1-6]$/.test(name) && /^h[1-6]$/.test(top().localName!))
				open.pop();
			if (name === "form" && open.some((e) => e.localName === "form")) continue; // a form in a form is left out
			if (name === "tr" && top().localName === "table") {
				const body = element("tbody");
				top().childNodes.push(body);
				open.push(body);
			}
			if (name === "image") name = "img";
		} else name = svgNames.get(name) ?? name;
		const attributes: any[] = [],
			seen = new Set<string>();
		for (const a of (m[5] ?? "").matchAll(
			/([^\s>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g,
		)) {
			const key = a[1]!.toLowerCase(),
				n = ns === NS.html ? key : (svgAttributes.get(key) ?? key);
			if (!seen.has(n)) {
				seen.add(n);
				const space = ns !== NS.html && spaces[n.split(":")[0]!];
				attributes.push({
					name: n,
					value: decode(a[2] ?? a[3] ?? a[4] ?? "").replaceAll("\0", "\ufffd"),
					...(space && { ns: space }),
				});
			}
		}
		const e = element(name, ns, attributes);
		add(e);
		if (ns === NS.html ? VOID.has(name) : m[6]) continue;
		if (
			ns === NS.html &&
			(RAW.has(name) || (scripting && name === "noscript"))
		) {
			const close = new RegExp(`</${name}[\\s/>]`, "i").exec(html.slice(last)),
				to = close ? last + close.index : html.length;
			let data = html.slice(last, to);
			if (name === "textarea" || name === "title") data = decode(data);
			if (data)
				e.childNodes.push({
					nodeType: 3,
					data: name === "textarea" ? data.replace(/^\n/, "") : data,
					childNodes: [],
				});
			last = close ? html.indexOf(">", to) + 1 : html.length;
			re.lastIndex = last;
			continue;
		}
		open.push(e);
		first = name === "pre" || name === "listing";
	}
	// A tag that the text ends inside of is dropped.
	text(decode(html.slice(last).replace(/<\/?[a-z][^>]*$/i, "")));
	return root.childNodes;
};
const parseDocument = (source: string, scripting = false) => {
	const html = element("html"),
		head = element("head"),
		body = element("body");
	// Comments written between </head> and <body>, or just after </body>, stay beside the body, as in a browser.
	const before: Parsed[] = [],
		after: Parsed[] = [];
	let beside: Parsed[] | undefined;
	const place = (n: Parsed) => {
		if (n.nodeType === 8 && beside) return void beside.push(n);
		if (n.nodeType === 1) beside = undefined;
		if (n.localName === "html") {
			html.attributes = n.attributes;
			n.childNodes.forEach(place);
		} else if (n.localName === "head") {
			head.attributes = n.attributes;
			head.childNodes.push(...n.childNodes);
			beside = before;
		} else if (n.localName === "frameset") {
			Object.assign(body, n);
		} else if (n.localName === "body") {
			body.attributes = n.attributes;
			body.childNodes.push(...n.childNodes);
			beside = after;
		} else if (
			!body.childNodes.length &&
			/^(title|meta|link|style|script|base)$/.test(n.localName ?? "")
		)
			head.childNodes.push(n);
		else if (body.childNodes.length || n.nodeType !== 3 || n.data!.trim())
			body.childNodes.push(n);
	};
	parse(source, scripting).forEach(place);
	html.childNodes.push(head, ...before, body, ...after);
	return html;
};

// ---------- names
const byName: Record<string, string> = {
	a: "Anchor",
	area: "Area",
	audio: "Audio",
	base: "Base",
	body: "Body",
	br: "BR",
	button: "Button",
	canvas: "Canvas",
	data: "Data",
	datalist: "DataList",
	del: "Mod",
	details: "Details",
	dialog: "Dialog",
	div: "Div",
	dl: "DList",
	embed: "Embed",
	fieldset: "FieldSet",
	font: "Font",
	form: "Form",
	frame: "Frame",
	frameset: "FrameSet",
	marquee: "Marquee",
	h1: "Heading",
	h2: "Heading",
	h3: "Heading",
	h4: "Heading",
	h5: "Heading",
	h6: "Heading",
	head: "Head",
	hr: "HR",
	html: "Html",
	iframe: "IFrame",
	img: "Image",
	input: "Input",
	ins: "Mod",
	label: "Label",
	legend: "Legend",
	li: "LI",
	link: "Link",
	map: "Map",
	menu: "Menu",
	meta: "Meta",
	meter: "Meter",
	object: "Object",
	ol: "OList",
	optgroup: "OptGroup",
	option: "Option",
	output: "Output",
	p: "Paragraph",
	picture: "Picture",
	pre: "Pre",
	progress: "Progress",
	q: "Quote",
	blockquote: "Quote",
	script: "Script",
	select: "Select",
	slot: "Slot",
	source: "Source",
	span: "Span",
	style: "Style",
	table: "Table",
	caption: "TableCaption",
	td: "TableCell",
	th: "TableCell",
	col: "TableCol",
	colgroup: "TableCol",
	tr: "TableRow",
	tbody: "TableSection",
	thead: "TableSection",
	tfoot: "TableSection",
	template: "Template",
	textarea: "TextArea",
	time: "Time",
	title: "Title",
	track: "Track",
	ul: "UList",
	video: "Video",
};
const known = new Set(
	"abbr address article aside b bdi bdo cite code dd dfn dt em figcaption figure footer header hgroup i kbd main mark nav noscript rp rt ruby s samp search section small strong sub summary sup u var wbr acronym big center nobr noembed noframes plaintext rb rtc strike tt".split(
		" ",
	),
);
const className = (tag: string) =>
	Object.hasOwn(byName, tag)
		? `HTML${byName[tag]}Element`
		: known.has(tag) || tag.includes("-")
			? "HTMLElement"
			: "HTMLUnknownElement";
const handlers =
	"abort animationcancel animationend animationiteration animationstart auxclick beforeinput blur cancel canplay canplaythrough change click close contextmenu copy cuechange cut dblclick drag dragend dragenter dragleave dragover dragstart drop durationchange emptied ended error focus formdata gotpointercapture input invalid keydown keypress keyup load loadeddata loadedmetadata loadstart lostpointercapture mousedown mouseenter mouseleave mousemove mouseout mouseover mouseup paste pause play playing pointercancel pointerdown pointerenter pointerleave pointermove pointerout pointerover pointerup progress ratechange reset resize scroll scrollend seeked seeking select selectionchange selectstart slotchange stalled submit suspend timeupdate toggle touchcancel touchend touchmove touchstart transitioncancel transitionend transitionrun transitionstart volumechange waiting wheel".split(
		" ",
	);
const css =
	"accentColor alignContent alignItems alignSelf all animation animationDelay animationDirection animationDuration animationFillMode animationIterationCount animationName animationPlayState animationTimingFunction appearance aspectRatio backdropFilter backfaceVisibility background backgroundAttachment backgroundClip backgroundColor backgroundImage backgroundOrigin backgroundPosition backgroundRepeat backgroundSize blockSize border borderBlock borderBottom borderBottomColor borderBottomLeftRadius borderBottomRightRadius borderBottomStyle borderBottomWidth borderCollapse borderColor borderImage borderInline borderLeft borderLeftColor borderLeftStyle borderLeftWidth borderRadius borderRight borderRightColor borderRightStyle borderRightWidth borderSpacing borderStyle borderTop borderTopColor borderTopLeftRadius borderTopRightRadius borderTopStyle borderTopWidth borderWidth bottom boxShadow boxSizing breakAfter breakBefore breakInside captionSide caretColor clear clip clipPath color colorScheme columnCount columnFill columnGap columnRule columnSpan columnWidth columns contain container content counterIncrement counterReset cursor direction display emptyCells fill fillOpacity filter flex flexBasis flexDirection flexFlow flexGrow flexShrink flexWrap float font fontFamily fontFeatureSettings fontKerning fontSize fontStretch fontStyle fontVariant fontWeight gap grid gridArea gridAutoColumns gridAutoFlow gridAutoRows gridColumn gridColumnEnd gridColumnGap gridColumnStart gridGap gridRow gridRowEnd gridRowGap gridRowStart gridTemplate gridTemplateAreas gridTemplateColumns gridTemplateRows height hyphens inlineSize inset insetBlock insetInline isolation justifyContent justifyItems justifySelf left letterSpacing lineBreak lineHeight listStyle listStyleImage listStylePosition listStyleType margin marginBlock marginBottom marginInline marginInlineEnd marginInlineStart marginLeft marginRight marginTop mask maskImage maxBlockSize maxHeight maxInlineSize maxWidth minBlockSize minHeight minInlineSize minWidth mixBlendMode objectFit objectPosition offset opacity order orphans outline outlineColor outlineOffset outlineStyle outlineWidth overflow overflowAnchor overflowWrap overflowX overflowY overscrollBehavior padding paddingBlock paddingBottom paddingInline paddingInlineEnd paddingInlineStart paddingLeft paddingRight paddingTop perspective placeContent placeItems placeSelf pointerEvents position quotes resize right rotate rowGap scale scrollBehavior scrollMargin scrollPadding scrollSnapAlign scrollSnapType stroke strokeDasharray strokeDashoffset strokeLinecap strokeLinejoin strokeOpacity strokeWidth tabSize tableLayout textAlign textDecoration textDecorationColor textDecorationLine textDecorationStyle textIndent textOverflow textShadow textTransform textUnderlineOffset textWrap top touchAction transform transformOrigin transformStyle transition transitionDelay transitionDuration transitionProperty transitionTimingFunction translate unicodeBidi userSelect verticalAlign visibility whiteSpace widows width willChange wordBreak wordSpacing wordWrap writingMode zIndex zoom WebkitAppearance WebkitBoxOrient WebkitFontSmoothing WebkitLineClamp WebkitOverflowScrolling WebkitTextFillColor WebkitTransform WebkitUserSelect MozAppearance".split(
		" ",
	);

// ---------- the window's own parts
const w: any = {
	location,
	addEventListener() {},
	removeEventListener() {},
	dispatchEvent: () => true,
	// An error thrown by a listener is reported, not thrown, as in a browser.
	_virtualConsole: {
		emit: (_: string, e: any) => (g.__report ?? console.error)(e),
	},
	HTMLElement: {
		prototype: Object.fromEntries(handlers.map((n) => [`on${n}`, null])),
	},
	document: {
		createElement: (tag: string) => {
			if (!/^[a-z][^\s/>\0]*$/i.test(tag)) throw new Error("name");
			return {
				constructor: { name: className(tag) },
				// Made when asked for: hundreds of names, and most callers want only the constructor's name.
				get style() {
					return Object.fromEntries(css.map((n) => [n, ""]));
				},
				content: { childNodes: [] as Parsed[] },
				set innerHTML(h: string) {
					this.content.childNodes = parse(h);
				},
			};
		},
		get cookie() {
			return cookies.read();
		},
		set cookie(v) {
			cookies.write(v);
		},
		implementation: {
			createDocument: () => {
				throw new Error("page simulator: XML documents are not supported yet");
			},
		},
	},
	DOMParser: class {
		parseFromString(source: string, type: string, scripting?: boolean) {
			if (type !== "text/html")
				throw new Error(`page simulator: parsing ${type} is not supported yet`);
			return { documentElement: parseDocument(source, scripting) };
		}
	},
	XMLSerializer: class {
		serializeToString() {
			throw new Error("page simulator: only its own nodes can be written out");
		}
	},
};
for (const n of new Set([
	...Object.keys(byName).map(className),
	"HTMLUnknownElement",
	"HTMLMediaElement",
]))
	w[n] = class {};
g.jsdom = {
	window: w,
	reconfigure: ({ url }: any) => {
		if (url !== undefined) {
			here = new URL(url);
			entries[at] = { url: here.href, state: entries[at]!.state };
		}
	},
};
g.__brief = function (this: any, depth?: number) {
	if (depth === 0 && this.nodeType === 1) return `${this.constructor.name} {}`; // as in `console.log("%s", element)`
	return this.outerHTML?.slice(0, 2000) ?? `#${this.nodeName}`;
};
const define = (k: string, value: any) =>
	Object.defineProperty(g, k, { configurable: true, writable: true, value });
for (const k of ["window", "self", "parent", "top", "frames"]) define(k, g);
define("history", history);
define("Storage", Storage);
define("localStorage", new Storage());
define("sessionStorage", new Storage());
Object.defineProperty(g, "location", {
	configurable: true,
	get: () => location,
	set: (v) => location.assign(String(v)),
});
if (!/jsdom|Mozilla/.test(g.navigator?.userAgent ?? ""))
	define("navigator", {
		userAgent: "Mozilla/5.0 (test page) jsdom-compatible",
		language: "en-US",
		languages: ["en-US", "en"],
		platform: "",
		onLine: true,
		cookieEnabled: true,
		maxTouchPoints: 0,
		hardwareConcurrency: 1,
		vendor: "",
	});
for (const [k, v] of Object.entries({
	innerWidth: 1024,
	innerHeight: 768,
	outerWidth: 1024,
	outerHeight: 768,
	devicePixelRatio: 1,
	scrollX: 0,
	scrollY: 0,
	pageXOffset: 0,
	pageYOffset: 0,
	screen: { width: 1024, height: 768 },
}))
	define(k, v);
for (const k of ["alert", "confirm", "prompt", "print", "scrollTo", "scrollBy"])
	define(k, () => unsupported(`window.${k}`));
// Everything asked for in one frame runs together, as when a browser paints. A frame asked for outside a frame comes next,
// behind the timers already waiting; one asked for inside a frame (a loop) comes a frame later. Frames never land on a clock a test has put in place.
let shown = -1e9,
	painting = false,
	frameId = 0,
	asked = new Map<number, any>();
// One wait for the next frame at a time: what was asked for and then cancelled leaves its wait behind, and that one
// must not draw what is asked for later.
let waiting = 0;
const later = (f: () => void, ms: number) => {
	const mine = ++waiting;
	((globalThis as any).__pageTimeout ?? setTimeout)(
		() => mine === waiting && f(),
		ms,
	);
};
// Frames are the screen's: they are timed on the page's own clock, as jsdom times them on Node's. A test's fake timers
// put their own `performance.now` in place, which starts near zero: a frame asked for before them would be seconds away.
const time = (): number => (globalThis as any).__now?.() ?? performance.now();
// There is no screen to wait for, so a frame comes as soon as the running code is done. Frames asked for by a frame
// come at once a few times (an entry animation that is skipped needs two), then at a screen's pace, so that an
// animation that never ends does not keep the processor busy.
const QUICK_FRAMES = 4,
	// As jsdom's: 1000 / 60, which its timer rounds up.
	FRAME = 17,
	// What the clock takes a short wait to be over after, while there is work: a third of its time.
	FASTER = 3,
	// Rounds of zero timers that can run before a frame: the one waiting, and what those ask for.
	ROUNDS = 2;
let nested = 0,
	rounds = 0,
	due = 0,
	// Zero timers set before this moment of the real clock were set before the frame's time came.
	ahead = 0;
const paint = () => {
	if (!asked.size) return;
	// The order on jsdom: a frame is a timer on Node's own clock. What was set before its time came runs first, what is
	// set after waits behind it. A step of a test takes long there, so a frame falls inside a row of zero timers (a
	// click by user-event is such a row). Here the steps are quick, so two rounds of them are enough.
	const g = globalThis as any;
	// (in a round after the first, any zero timer holds it: one that ran has asked for it)
	if (
		nested <= QUICK_FRAMES &&
		rounds < ROUNDS &&
		g.__queuedBefore?.(rounds ? Infinity : ahead)
	) {
		rounds++;
		return void later(paint, 0);
	}
	const left = Math.max(0, due - time());
	// With no row to fall into, it is a short timer like any other: behind what is due before it, and over after a third
	// of its time or once there is nothing else to do. Not at the next turn: a runner may take one between a test and
	// its hooks, and on jsdom no frame is that close.
	// (testoise runner takes no turn there: only a longer timer that is due first goes before the frame.)
	if (g.__turnTimers) {
		if (!g.__queuedBefore?.(Infinity) && g.__dueBy?.(due))
			return void later(paint, left);
	} else if (left > 1 && g.__idle?.())
		return void later(paint, Math.ceil(left));
	// The clock comes along, so that what is asked for next is counted from this frame.
	if (left > 0) g.__skip?.(left);
	const all = asked;
	asked = new Map();
	shown = time();
	painting = true;
	try {
		for (const [id, f] of all) {
			all.delete(id);
			f(shown);
		}
	} finally {
		painting = false;
		if (all.size) {
			for (const [id, f] of asked) all.set(id, f);
			asked = all;
			later(paint, 0);
		}
	}
};
define("requestAnimationFrame", (f: any) => {
	asked.set(++frameId, f);
	if (asked.size === 1) {
		const g = globalThis as any;
		nested = painting ? nested + 1 : 0;
		rounds = 0;
		due = time() + FRAME;
		ahead = (g.__realNow?.() ?? 0) + (g.__realTime ? FRAME : FRAME / FASTER);
		later(paint, nested > QUICK_FRAMES || g.__realTime ? FRAME : 0);
	}
	return frameId;
});
define("cancelAnimationFrame", (id: any) => {
	asked.delete(id);
});
(globalThis as any).__clearFrames = () => {
	asked = new Map();
	painting = false;
	shown = -1e9;
	due = ahead = 0;
};

// ---------- small browser parts that need no page
class DOMRect_ {
	constructor(
		public x = 0,
		public y = 0,
		public width = 0,
		public height = 0,
	) {}
	get left() {
		return Math.min(this.x, this.x + this.width);
	}
	get right() {
		return Math.max(this.x, this.x + this.width);
	}
	get top() {
		return Math.min(this.y, this.y + this.height);
	}
	get bottom() {
		return Math.max(this.y, this.y + this.height);
	}
	toJSON() {
		const { x, y, width, height, left, right, top, bottom } = this;
		return { x, y, width, height, left, right, top, bottom };
	}
	static fromRect(r: any = {}) {
		return new DOMRect_(r.x, r.y, r.width, r.height);
	}
}
if (!g.DOMRect) {
	define("DOMRect", DOMRect_);
	define("DOMRectReadOnly", DOMRect_);
}
if (!g.NodeFilter)
	define("NodeFilter", {
		FILTER_ACCEPT: 1,
		FILTER_REJECT: 2,
		FILTER_SKIP: 3,
		SHOW_ALL: 0xffffffff,
		SHOW_ELEMENT: 1,
		SHOW_TEXT: 4,
		SHOW_COMMENT: 128,
		SHOW_DOCUMENT: 256,
	});
if (!g.open)
	define("open", () => {
		unsupported("window.open");
		return null;
	});
if (!g.FileReader)
	define(
		"FileReader",
		class FileReader {
			result: any = null;
			error: any = null;
			readyState = 0;
			_l: Record<string, any[]> = {};
			addEventListener(t: string, f: any) {
				(this._l[t] ??= []).push(f);
			}
			removeEventListener(t: string, f: any) {
				this._l[t] = (this._l[t] ?? []).filter((x) => x !== f);
			}
			dispatchEvent(e: any) {
				Object.defineProperty(e, "target", { configurable: true, value: this });
				(this as any)[`on${e.type}`]?.(e);
				for (const f of this._l[e.type] ?? [])
					(f.handleEvent ?? f).call(this, e);
				return !e.defaultPrevented;
			}
			_tell(type: string) {
				const e = {
					type,
					target: this,
					currentTarget: this,
					loaded: 0,
					total: 0,
				};
				(this as any)[`on${type}`]?.(e);
				for (const f of this._l[type] ?? []) (f.handleEvent ?? f).call(this, e);
			}
			_read(blob: Blob, turn: (b: ArrayBuffer) => any) {
				this.readyState = 1;
				blob.arrayBuffer().then(
					(b) => {
						if (this.readyState !== 1) return;
						this.result = turn(b);
						this.readyState = 2;
						this._tell("load");
						this._tell("loadend");
					},
					(e) => {
						this.error = e;
						this.readyState = 2;
						this._tell("error");
						this._tell("loadend");
					},
				);
			}
			readAsArrayBuffer(b: Blob) {
				this._read(b, (x) => x);
			}
			readAsText(b: Blob) {
				this._read(b, (x) => new TextDecoder().decode(x));
			}
			readAsDataURL(b: Blob) {
				this._read(
					b,
					(x) =>
						`data:${b.type || "application/octet-stream"};base64,${Buffer.from(x).toString("base64")}`,
				);
			}
			abort() {
				if (this.readyState === 1) {
					this.readyState = 2;
					this.result = null;
					this._tell("abort");
					this._tell("loadend");
				}
			}
		},
	);

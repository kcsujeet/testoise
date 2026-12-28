// Which values a style takes. A browser drops a value it cannot read (`width: "NaNpx"`), and so must a test's page.
// Only what is surely wrong is dropped: a property that is not listed here takes anything.
const words = (s: string) => new Set(s.split(" "));
const ANYWHERE = words("inherit initial unset revert revert-layer");
const COLOURS = words(
	"transparent currentcolor aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen accentcolor accentcolortext activetext buttonborder buttonface buttontext canvas canvastext field fieldtext graytext highlight highlighttext linktext mark marktext selecteditem selecteditemtext visitedtext",
);
const LENGTH =
		/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?(px|r?em|r?ex|r?ch|r?cap|r?ic|r?lh|[sld]?v(w|h|i|b|min|max)|cq(w|h|i|b|min|max)|cm|mm|q|in|pt|pc)$/,
	PERCENT = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?%$/,
	NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/,
	ZERO = /^[+-]?0*\.?0*$/,
	HEX = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/;

type Check = (v: string) => boolean;
const table = new Map<string, Check>();
const say = (names: string, check: Check) => {
	for (const n of names.split(" ")) table.set(n, check);
};
const oneOf = (s: string): Check => {
	const w = words(s);
	return (v) => w.has(v);
};
// Up to `most` lengths, percentages or the words given.
const length = (s: string, most = 1, negative = true): Check => {
	const w = words(s);
	return (v) => {
		const parts = v.split(/\s+/);
		return (
			parts.length <= most &&
			parts.every(
				(p) =>
					w.has(p) ||
					ZERO.test(p) ||
					((LENGTH.test(p) || PERCENT.test(p)) && (negative || p[0] !== "-")),
			)
		);
	};
};
const number =
	(also: Check, negative = true): Check =>
	(v) =>
		(NUMBER.test(v) && (negative || v[0] !== "-")) || also(v);

const SIZES =
	"auto min-content max-content fit-content stretch contain -webkit-fill-available -moz-available";
say(
	"width height block-size inline-size min-width min-height min-block-size min-inline-size",
	length(SIZES, 1, false),
);
say(
	"max-width max-height max-block-size max-inline-size",
	length(SIZES.replace("auto", "none"), 1, false),
);
say(
	"top right bottom left inset-block-start inset-block-end inset-inline-start inset-inline-end margin-top margin-right margin-bottom margin-left margin-block-start margin-block-end margin-inline-start margin-inline-end",
	length("auto"),
);
say("margin inset", length("auto", 4));
say("margin-block margin-inline inset-block inset-inline", length("auto", 2));
say(
	"padding-top padding-right padding-bottom padding-left padding-block-start padding-block-end padding-inline-start padding-inline-end",
	length("", 1, false),
);
say("padding", length("", 4, false));
say("padding-block padding-inline", length("", 2, false));
say(
	"font-size",
	length(
		"xx-small x-small small medium large x-large xx-large xxx-large larger smaller math",
		1,
		false,
	),
);
say("letter-spacing word-spacing", length("normal"));
say("row-gap column-gap", length("normal", 1, false));
say("gap", length("normal", 2, false));
say(
	"border-top-width border-right-width border-bottom-width border-left-width outline-width",
	length("thin medium thick", 1, false),
);
say("border-width", length("thin medium thick", 4, false));
say(
	"color background-color border-top-color border-right-color border-bottom-color border-left-color outline-color caret-color text-decoration-color fill-color stop-color flood-color lighting-color",
	(v) => COLOURS.has(v) || HEX.test(v),
);
table.set("caret-color", (v) => v === "auto" || COLOURS.has(v) || HEX.test(v));
table.set(
	"outline-color",
	(v) => v === "auto" || v === "invert" || COLOURS.has(v) || HEX.test(v),
);
say(
	"opacity",
	number((v) => PERCENT.test(v)),
);
say("z-index", (v) => v === "auto" || /^[+-]?\d+$/.test(v));
say("order", (v) => /^[+-]?\d+$/.test(v));
say(
	"flex-grow flex-shrink",
	number(() => false, false),
);
say(
	"font-weight",
	(v) =>
		/^(normal|bold|bolder|lighter)$/.test(v) ||
		(NUMBER.test(v) && +v >= 1 && +v <= 1000),
);
say("line-height", number(length("normal", 1, false), false));
say("position", oneOf("static relative absolute fixed sticky -webkit-sticky"));
say("visibility", oneOf("visible hidden collapse"));
say("overflow-x overflow-y", oneOf("visible hidden clip scroll auto overlay"));
say("overflow", (v) =>
	/^(visible|hidden|clip|scroll|auto|overlay)(\s+(visible|hidden|clip|scroll|auto|overlay))?$/.test(
		v,
	),
);
say(
	"pointer-events",
	oneOf(
		"auto none visiblepainted visiblefill visiblestroke visible painted fill stroke all bounding-box",
	),
);
say(
	"text-align",
	oneOf(
		"start end left right center justify justify-all match-parent -webkit-center -webkit-left -webkit-right",
	),
);
say("float", oneOf("none left right inline-start inline-end"));
say("clear", oneOf("none left right both inline-start inline-end"));
say("flex-direction", oneOf("row row-reverse column column-reverse"));
say("flex-wrap", oneOf("nowrap wrap wrap-reverse"));
say("box-sizing", oneOf("content-box border-box"));
say("text-transform", (v) =>
	/^(none|math-auto|((capitalize|uppercase|lowercase|full-width|full-size-kana)(\s+|$))+)$/.test(
		v,
	),
);
say("user-select", oneOf("auto none text all contain"));
say("object-fit", (v) =>
	/^(fill|none|contain|cover|scale-down)(\s+scale-down)?$/.test(v),
);
say("border-collapse", oneOf("separate collapse"));
say(
	"border-top-style border-right-style border-bottom-style border-left-style",
	oneOf("none hidden dotted dashed solid double groove ridge inset outset"),
);
say("display", (v) =>
	/^((none|contents|block|inline|flow|flow-root|table|flex|grid|ruby|math|list-item|run-in|table-(row-group|header-group|footer-group|row|cell|column-group|column|caption)|ruby-(base|text|base-container|text-container)|inline-(block|table|flex|grid)|-webkit-(inline-)?(box|flex)|-ms-(inline-)?(flexbox|grid))(\s+|$)){1,3}$/.test(
		v,
	),
);

// One way of writing for what means the same: keywords in small letters, colours as rgb().
export const written = (property: string, value: string) => {
	if (!table.has(property)) return value;
	if (/^[a-z-]+$/i.test(value)) return value.toLowerCase();
	const rgb =
		/^rgba?\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)\s*)?\)$/i.exec(value);
	if (rgb) return colour(+rgb[1]!, +rgb[2]!, +rgb[3]!, rgb[4]);
	const hsl =
		/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%\s*(?:[/,]\s*([\d.]+)\s*)?\)$/i.exec(
			value,
		);
	if (!hsl) return value;
	const [h, s, l] = [+hsl[1]!, +hsl[2]! / 100, +hsl[3]! / 100],
		part = (n: number) => {
			const k = (n + h / 30) % 12;
			return Math.round(
				255 *
					(l -
						s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))),
			);
		};
	return colour(part(0), part(8), part(4), hsl[4]);
};
const colour = (r: number, g: number, b: number, a?: string) =>
	a === undefined || +a === 1
		? `rgb(${r}, ${g}, ${b})`
		: `rgba(${r}, ${g}, ${b}, ${+a})`;

export const takes = (property: string, value: string) => {
	const check = table.get(property);
	if (!check) return true;
	const v = value.trim().toLowerCase();
	// What is worked out later cannot be judged here: var(), calc(), light-dark() and so on.
	return v.includes("(") || ANYWHERE.has(v) || check(v);
};

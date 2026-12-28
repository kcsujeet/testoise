// user-event writes what an event was made with once more onto each event, as one accessor per name: thirty `defineProperty` calls
// for a pointer event, a dozen events for a click. The page's own events keep those values in one record (`_f`) that accessors on
// their class read, so writing them there reads the same. Read back to be sure: where a test's own class or accessor lies in
// between, or the value is not kept as it was given, the event gets its accessors as before.
// Each replacement is bound to the text of the function it was made for (sha1).
import { createHash } from "node:crypto";
import { block } from "./edits-g5";

const sha = (s: string) =>
	createHash("sha1").update(s).digest("hex").slice(0, 16);
export const WAS_L1: Record<string, [string, string]> = {
	initFocusEvent: [
		"function initFocusEvent(event, { relatedTarget }) {",
		"0377867caf985e4e",
	],
	initInputEvent: [
		"function initInputEvent(event, { data, inputType, isComposing }) {",
		"68b86b60540e2cdb",
	],
	initUIEvent: [
		"function initUIEvent(event, { view, detail }) {",
		"b8185b5cbd5ce00c",
	],
	initUIEventModifiers: [
		"function initUIEventModifiers(event, {",
		"3ad263104b73cf4d",
	],
	initKeyboardEvent: [
		"function initKeyboardEvent(event, {",
		"e98b573962a150cb",
	],
	initMouseEvent: ["function initMouseEvent(event, {", "78a6855a8e4c7a81"],
	initPointerEvent: ["function initPointerEvent(event, {", "51f2253c863db086"],
};
// The body between the function's head and its closing brace, with a shorter way put before it.
const before = (name: string, quick: string) => (source: string) => {
	const [head, hash] = WAS_L1[name]!,
		body = block(source, head);
	if (!body || sha(body) !== hash) return source;
	const at = body.indexOf(") {\n") + 4;
	return source.replace(
		body,
		() => `${body.slice(0, at)}${quick}\n${body.slice(at)}`,
	);
};
// When `event` is one of the page's own (and `only` holds), every name is written to the record, then read from the event.
const kept = (values: Record<string, string>, only = "", also = "") => {
	const names = Object.keys(values);
	return `    const f = event._f;
    if (f !== void 0${only && ` && ${only}`}) {
${names.map((n) => `        const ${n}_ = ${values[n]};\n        f.${n} = ${n}_;`).join("\n")}
        if (${names.map((n) => `event.${n} === ${n}_`).join(" && ")}${also && ` && ${also}`}) return;
    }`;
};
const number = (n: string) => `sanitizeNumber(${n})`,
	flag = (n: string) => `Boolean(${n})`;
const or = (n: string, other: string) =>
	`${n} !== null && ${n} !== void 0 ? ${n} : ${other}`;
const NO_OTHER = "(relatedTarget === null || relatedTarget === void 0)";
export const EDITS_L1: [string, RegExp, ((source: string) => string)[]][] = [
	[
		"event values",
		/@testing-library\/user-event\/dist\/(cjs|esm)\/event\/createEvent\.js$/,
		[
			// Another element stays an accessor: the page names it anew at a shadow root, which user-event's never does.
			before(
				"initFocusEvent",
				`    if (${NO_OTHER} && event._f !== void 0 && event.relatedTarget === null) return;`,
			),
			before(
				"initInputEvent",
				kept({
					data: or("data", "null"),
					isComposing: flag("isComposing"),
					inputType: "String(inputType)",
				}),
			),
			before(
				"initUIEvent",
				kept({ view: or("view", "null"), detail: number(or("detail", "0")) }),
			),
			// `getModifierState` on the class knows the four usual keys; asked for another, the event gets the one that knows them all.
			before(
				"initUIEventModifiers",
				kept(
					{
						altKey: flag("altKey"),
						ctrlKey: flag("ctrlKey"),
						metaKey: flag("metaKey"),
						shiftKey: flag("shiftKey"),
					},
					"!(modifierAltGraph || modifierCapsLock || modifierFn || modifierFnLock || modifierNumLock || modifierScrollLock || modifierSymbol || modifierSymbolLock)",
					"event.getModifierState === __modifiers",
				),
			),
			before(
				"initKeyboardEvent",
				kept(
					{
						key: "String(key)",
						code: "String(code)",
						location: number("location"),
						repeat: flag("repeat"),
						isComposing: flag("isComposing"),
					},
					"",
					`(event._charCode = ${or("charCode", "null")}) === event.charCode`,
				),
			),
			before(
				"initMouseEvent",
				kept(
					{
						screenX: number("screenX"),
						screenY: number("screenY"),
						clientX: number("clientX"),
						x: number("clientX"),
						clientY: number("clientY"),
						y: number("clientY"),
						button: number("button"),
						buttons: number("buttons"),
						offsetX: number("offsetX"),
						offsetY: number("offsetY"),
						pageX: number("pageX"),
						pageY: number("pageY"),
					},
					NO_OTHER,
					"event.relatedTarget === null",
				),
			),
			before(
				"initPointerEvent",
				kept({
					pointerId: number("pointerId"),
					width: number(or("width", "1")),
					height: number(or("height", "1")),
					pressure: number(or("pressure", "buttons ? 0.5 : 0")),
					tangentialPressure: number("tangentialPressure"),
					tiltX: number("tiltX"),
					tiltY: number("tiltY"),
					twist: number("twist"),
					pointerType: `String(${or("pointerType", "''")})`,
					isPrimary: flag("isPrimary"),
				}),
			),
		],
	],
];

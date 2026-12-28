// Popular libraries (after edits-g5.ts and edits-h6.ts, same rules): a piece is replaced only inside a function whose whole
// text is the one the change was made for (sha1); any other text runs untouched.
import { createHash } from "node:crypto";
import { block } from "./edits-g5";

export const WAS_S14: Record<string, [string, string[]]> = {};
const sha = (s: string) =>
	createHash("sha1").update(s).digest("hex").slice(0, 16);
const bound = (
	name: string,
	head: string,
	hashes: string,
	change: (body: string) => string,
) => {
	const known = hashes.split(" ");
	WAS_S14[name] = [head, known];
	return (source: string) => {
		const body = block(source, head);
		return body && known.includes(sha(body))
			? source.replace(body, () => change(body))
			: source;
	};
};

// TanStack Hotkeys takes its definitions apart and puts them together again on every commit of a component with hotkeys, and
// almost always finds what it had: then all it does is to hand each registration its callback. That case is found first, by
// comparing the inputs, value for value, with a copy of those of last time (objects among the values by identity, so a fresh
// one, or anything this does not know, goes the old way).
const STILL = `let s14Last = null;
    const s14Flat = (object) => {
        const flat = [];
        if (object !== null && typeof object === "object") for (const name of Object.keys(object)) flat.push(name, object[name]);
        return flat;
    };
    const s14Matches = (object, flat) => {
        if (object === null || typeof object !== "object") return flat.length === 0;
        const names = Object.keys(object);
        if (names.length * 2 !== flat.length) return false;
        for (let i = 0; i < names.length; i++) if (flat[i * 2] !== names[i] || !Object.is(flat[i * 2 + 1], object[names[i]])) return false;
        return true;
    };
    const s14Hotkey = (now, then) => {
        if (typeof now === "string") return now === then;
        if (!Array.isArray(now) || !Array.isArray(then) || now.length !== then.length) return false;
        for (let i = 0; i < now.length; i++) if (typeof now[i] !== "string" || now[i] !== then[i]) return false;
        return true;
    };
    const s14Still = (definitions, commonOptions) => {
        const last = s14Last;
        if (!Array.isArray(definitions) || definitions.length !== last.entries.length || !s14Matches(commonOptions, last.common)) return false;
        if (registrations.size !== last.size || (typeof document === "undefined" ? null : document) !== last.document) return false;
        for (let i = 0; i < definitions.length; i++) {
            const definition = definitions[i], entry = last.entries[i];
            if (!definition || !s14Hotkey(definition.hotkey, entry.hotkey) || !s14Matches(definition.options, entry.options)) return false;
            if (entry.platform !== null && PLATFORM() !== entry.platform) return false;
            if (entry.registration !== null && !entry.registration.handle.isActive) return false;
        }
        for (let i = 0; i < definitions.length; i++) {
            const registration = last.entries[i].registration;
            if (registration !== null) registration.handle.callback = definitions[i].callback;
        }
        return true;
    };
    const s14Take = (definitions, commonOptions) => {
        if (!Array.isArray(definitions)) return null;
        const entries = [];
        for (let i = 0; i < definitions.length; i++) {
            const definition = definitions[i];
            if (!definition) return null;
            const hotkey = definition.hotkey;
            const given = definition.options?.platform ?? commonOptions?.platform;
            entries.push({
                hotkey: Array.isArray(hotkey) ? hotkey.slice() : hotkey,
                options: s14Flat(definition.options),
                platform: given === void 0 || given === null ? PLATFORM() : null,
                registration: null
            });
        }
        for (const [key, registration] of registrations) entries[parseInt(key, 10)].registration = registration;
        return { entries, common: s14Flat(commonOptions), size: registrations.size, document: typeof document === "undefined" ? null : document };
    };
    `;
const unchanged = (body: string) => {
	const platform = body.match(
		/\(0, _platform\.detectPlatform\)\(\)|detectPlatform\(\)/g,
	);
	const open = body.match(/update ?\(definitions, commonOptions = \{\}\) \{/g);
	const end = body.match(/\n\s*\},?\s*destroy ?\(\) \{/g);
	if (
		platform?.length !== 1 ||
		open?.length !== 1 ||
		end?.length !== 1 ||
		body.split("return {").length !== 2
	)
		throw new Error("edits-s14: createHotkeyBindings is not as expected");
	return body
		.replace(
			"return {",
			() => STILL.replace(/PLATFORM\(\)/g, () => platform[0]!) + "return {",
		)
		.replace(
			open[0]!,
			(found) =>
				`${found}\n            if (s14Last !== null && s14Still(definitions, commonOptions)) return;\n            s14Last = null;`,
		)
		.replace(
			end[0]!,
			(found) =>
				`\n            s14Last = s14Take(definitions, commonOptions);${found}`,
		);
};

export const EDITS_S14: [string, RegExp, ((source: string) => string)[]][] = [
	[
		"hotkey still",
		/\/@tanstack\/hotkeys\/dist\/adapter\.js$/,
		[
			bound(
				"createHotkeyBindings",
				"function createHotkeyBindings() {",
				"1c009db77f3cef1a 2bce0252fad1850e",
				unchanged,
			),
		],
	],
];

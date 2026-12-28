// Popular libraries (after edits-libraries.ts and edits-hotkeys-routes.ts, same rules): a piece is replaced only inside a function whose whole
// text is the one the change was made for (sha1); any other text runs untouched.
import { bound } from "./edit-tools";

// TanStack Hotkeys takes its definitions apart and puts them together again on every commit of a component with hotkeys, and
// almost always finds what it had: then all it does is to hand each registration its callback. That case is found first, by
// comparing the inputs, value for value, with a copy of those of last time (objects among the values by identity, so a fresh
// one, or anything this does not know, goes the old way).
const STILL = `let testoiseLast = null;
    const testoiseFlat = (object) => {
        const flat = [];
        if (object !== null && typeof object === "object") for (const name of Object.keys(object)) flat.push(name, object[name]);
        return flat;
    };
    const testoiseMatches = (object, flat) => {
        if (object === null || typeof object !== "object") return flat.length === 0;
        const names = Object.keys(object);
        if (names.length * 2 !== flat.length) return false;
        for (let i = 0; i < names.length; i++) if (flat[i * 2] !== names[i] || !Object.is(flat[i * 2 + 1], object[names[i]])) return false;
        return true;
    };
    const testoiseHotkey = (now, then) => {
        if (typeof now === "string") return now === then;
        if (!Array.isArray(now) || !Array.isArray(then) || now.length !== then.length) return false;
        for (let i = 0; i < now.length; i++) if (typeof now[i] !== "string" || now[i] !== then[i]) return false;
        return true;
    };
    const testoiseStill = (definitions, commonOptions) => {
        const last = testoiseLast;
        if (!Array.isArray(definitions) || definitions.length !== last.entries.length || !testoiseMatches(commonOptions, last.common)) return false;
        if (registrations.size !== last.size || (typeof document === "undefined" ? null : document) !== last.document) return false;
        for (let i = 0; i < definitions.length; i++) {
            const definition = definitions[i], entry = last.entries[i];
            if (!definition || !testoiseHotkey(definition.hotkey, entry.hotkey) || !testoiseMatches(definition.options, entry.options)) return false;
            if (entry.platform !== null && PLATFORM() !== entry.platform) return false;
            if (entry.registration !== null && !entry.registration.handle.isActive) return false;
        }
        for (let i = 0; i < definitions.length; i++) {
            const registration = last.entries[i].registration;
            if (registration !== null) registration.handle.callback = definitions[i].callback;
        }
        return true;
    };
    const testoiseTake = (definitions, commonOptions) => {
        if (!Array.isArray(definitions)) return null;
        const entries = [];
        for (let i = 0; i < definitions.length; i++) {
            const definition = definitions[i];
            if (!definition) return null;
            const hotkey = definition.hotkey;
            const given = definition.options?.platform ?? commonOptions?.platform;
            entries.push({
                hotkey: Array.isArray(hotkey) ? hotkey.slice() : hotkey,
                options: testoiseFlat(definition.options),
                platform: given === void 0 || given === null ? PLATFORM() : null,
                registration: null
            });
        }
        for (const [key, registration] of registrations) entries[parseInt(key, 10)].registration = registration;
        return { entries, common: testoiseFlat(commonOptions), size: registrations.size, document: typeof document === "undefined" ? null : document };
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
		throw new Error(
			"edits-hotkey-updates: createHotkeyBindings is not as expected",
		);
	return body
		.replace(
			"return {",
			() => STILL.replace(/PLATFORM\(\)/g, () => platform[0]!) + "return {",
		)
		.replace(
			open[0]!,
			(found) =>
				`${found}\n            if (testoiseLast !== null && testoiseStill(definitions, commonOptions)) return;\n            testoiseLast = null;`,
		)
		.replace(
			end[0]!,
			(found) =>
				`\n            testoiseLast = testoiseTake(definitions, commonOptions);${found}`,
		);
};

export const EDITS_HOTKEY_UPDATES: [
	string,
	RegExp,
	((source: string) => string)[],
][] = [
	[
		"hotkey still",
		/\/@tanstack\/hotkeys\/dist\/adapter\.js$/,
		[
			bound(
				"function createHotkeyBindings() {",
				"1c009db77f3cef1a 2bce0252fad1850e",
				unchanged,
			),
		],
	],
];

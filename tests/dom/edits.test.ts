import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { edit } from "../../src/dom/edits.js";

const require = createRequire(import.meta.url);
const read = (name: string, file: string) => {
	const path = require
		.resolve(`${name}/package.json`)
		.replace("package.json", file);
	return { path, source: readFileSync(path, "utf8") };
};

describe("speed edits", () => {
	const stderr = spyOn(process.stderr, "write").mockImplementation(() => true);
	afterEach(() => stderr.mockClear());

	it.each([
		["react", "cjs/react.development.js"],
		["react", "cjs/react-jsx-runtime.development.js"],
		["react", "cjs/react-jsx-dev-runtime.development.js"],
		["react-dom", "cjs/react-dom-client.development.js"],
	])("fit the installed %s (%s)", (name, file) => {
		const { path, source } = read(name, file);
		expect(edit(path, source)).not.toBe(source);
		expect(stderr).not.toHaveBeenCalled();
	});

	it("leave every other file alone", () => {
		expect(edit("/x/node_modules/other/index.js", "now()")).toBe("now()");
	});

	it("are skipped, and said once, when a version does not fit", () => {
		const path =
			"/x/node_modules/react-dom/cjs/react-dom-client.development.js";
		expect(edit(path, "something new")).toBe("something new");
		const said = stderr.mock.calls.map(([line]) => String(line));
		expect(said.length).toBeGreaterThan(0);
		expect(new Set(said).size).toBe(said.length);
		edit(path, "something new");
		expect(stderr).toHaveBeenCalledTimes(said.length);
	});
});

// The hand-over of a props object (`__adopt`) against `createElement`, which copies it name by name.
describe("React.__adopt", () => {
	const { path, source } = read("react", "cjs/react.development.js");
	const React: any = {};
	new Function("module", "exports", "require", "process", edit(path, source))(
		{ exports: React },
		React,
		require,
		{ env: { NODE_ENV: "development" } },
	);
	const seen = (element: any) => ({
		proto: Object.getPrototypeOf(element.props),
		keys: Reflect.ownKeys(element.props),
		props: { ...element.props },
		key: element.key,
	});

	it.each([
		["plain props", () => ({ id: "a", children: "b" })],
		["a key", () => ({ key: "k", id: "a" })],
		["no prototype", () => Object.assign(Object.create(null), { id: "a" })],
	])("makes what createElement makes (%s)", (_, config) => {
		expect(seen(React.__adopt(React, "div", config()))).toEqual(
			seen(React.createElement("div", config())),
		);
	});
});

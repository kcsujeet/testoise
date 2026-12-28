import { expect, it } from "bun:test";
import { giving } from "../../src/vitest/given.js";

it("takes back only what no later file has given again, to what was there first", () => {
	const names: Record<string, string> = { toBe: "original" },
		holds = new WeakMap();
	const file = (file: string, keys: string[]) => {
		const undo: (() => void)[] = [];
		giving(holds, undo)(names, keys);
		for (const k of keys) names[k] = file;
		return () => {
			for (const u of undo) u();
		};
	};
	const first = file("first", ["toBe", "toBeSeen", "toBeAlone"]);
	// The next file's setup file runs before the first one is taken back.
	const second = file("second", ["toBe", "toBeSeen"]);
	first();
	expect(names).toEqual({ toBe: "second", toBeSeen: "second" });
	second();
	expect(names).toEqual({ toBe: "original" });
});

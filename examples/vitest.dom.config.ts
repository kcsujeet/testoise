// The page's tests (shared with Jest) and these examples on testoise's own page, then with every shortcut switched off.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { type DomOptions, testoiseDom } from "../dist/vitest/plugin.js";

const page = (name: string, exclude: string[] = [], options?: DomOptions) => ({
	plugins: [testoiseDom(options)],
	resolve: {
		alias: {
			"@jest/globals": fileURLToPath(
				new URL("./jest-globals.ts", import.meta.url),
			),
		},
	},
	test: {
		name,
		globals: true,
		exclude: [
			// Jest only
			"**/inline-snapshot*",
			"**/mock-package*",
			"**/own-environment*",
			"**/settings-*",
			...exclude,
		],
		include: ["vitest/{,dom/}*.test.{ts,tsx}", "jest/dom/*.test.{ts,tsx}"],
	},
});

export default defineConfig({
	test: {
		projects: [
			// `speedEdits`, so the examples cover them too.
			page("page", [], { speedEdits: true }),
			page("page, no shortcuts", ["**/short-waits*"], {
				speedEdits: false,
				keepPackages: false,
				realTime: true,
			}),
		],
	},
});

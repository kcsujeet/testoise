import { defineConfig } from "tsup";

export default defineConfig([
	{
		entry: {
			bun: "src/bun.ts",
			vitest: "src/vitest.ts",
			jest: "src/jest.ts",
			node: "src/node.ts",
			core: "src/core.ts",
			"vitest/plugin": "src/vitest/plugin.ts",
			"lint/index": "src/lint/index.ts",
			"overdraw/setup": "src/overdraw/setup.ts",
			"overdraw/cli": "src/overdraw/cli.ts",
		},
		format: ["esm"],
		dts: true,
		splitting: true,
		removeNodeProtocol: false, // "node:test" has no name without it
		external: [
			"bun:test",
			"vitest",
			"jest",
			"@jest/globals",
			"react",
			"@testing-library/react",
		],
		outDir: "dist",
	},
	// The page: one plain script, run inside each test worker's page.
	{
		entry: { page: "src/dom/index.ts" },
		format: ["iife"],
		platform: "browser",
		target: "esnext",
		outExtension: () => ({ js: ".js" }),
		outDir: "dist/dom",
	},
	{
		entry: ["src/vitest/environment.ts", "src/vitest/start.ts"],
		format: ["esm"],
		platform: "node",
		target: "node22",
		external: ["vitest"],
		splitting: false,
		removeNodeProtocol: false, // a project may alias the bare names: Base UI does
		outDir: "dist/vitest",
	},
	{
		entry: ["src/bun/config.ts", "src/bun/start.ts"],
		format: ["esm"],
		dts: true,
		platform: "node",
		target: "esnext",
		external: ["bun:test", "bun:jsc"],
		splitting: false,
		outDir: "dist/bun",
	},
	// `bun test --aot` lets only files that import "bun:test" change what is built in.
	{
		entry: { page: "src/dom/index.ts" },
		format: ["esm"],
		platform: "browser",
		target: "esnext",
		banner: { js: 'import "bun:test";' },
		outDir: "dist/bun",
	},
	// The stand-in for `require("jsdom")`, for both kinds of loading.
	{
		entry: ["src/jsdom.ts"],
		format: ["esm", "cjs"],
		// Plain properties, as jsdom's own: code replaces `JSDOM` on the module (React's tests do).
		footer: ({ format }) =>
			format === "cjs" ? { js: "module.exports = { ...module.exports };" } : {},
		platform: "node",
		target: "node22",
		dts: true,
		splitting: false,
		removeNodeProtocol: false,
		outDir: "dist",
	},
	// Jest loads these with `require`.
	{
		entry: [
			"src/jest/environment.ts",
			"src/jest/runtime.ts",
			"src/jest/preset.ts",
		],
		format: ["cjs"],
		platform: "node",
		target: "node22",
		outDir: "dist/jest",
	},
	{
		entry: ["src/jest/early.ts"],
		format: ["cjs"],
		platform: "node",
		target: "node22",
		// The one environment, not a second copy of it.
		external: ["./environment.cjs"],
		outDir: "dist/jest",
		outExtension: () => ({ js: ".cjs" }),
	},
	// Jest loads overdraw's setup file with `require`.
	{
		entry: { "overdraw/setup-cjs": "src/overdraw/setup-cjs.ts" },
		format: ["cjs"],
		target: "node20",
		external: ["react", "@testing-library/react"],
		outDir: "dist",
	},
]);

import { defineConfig } from "tsup";

const external = [
	"bun:test",
	"vitest",
	"jest",
	"@jest/globals",
	"react",
	"@testing-library/react",
];

export default defineConfig([
	{
		entry: {
			bun: "src/bun.ts",
			vitest: "src/vitest.ts",
			jest: "src/jest.ts",
			core: "src/core.ts",
			"overdraw/setup": "src/overdraw/setup.ts",
			"overdraw/cli": "src/overdraw/cli.ts",
		},
		format: ["esm"],
		dts: true,
		splitting: true,
		external,
		outDir: "dist",
	},
	{
		// Jest loads setup files with `require`.
		entry: { "overdraw/setup-cjs": "src/overdraw/setup-cjs.ts" },
		format: ["cjs"],
		target: "node20",
		external,
		outDir: "dist",
	},
]);

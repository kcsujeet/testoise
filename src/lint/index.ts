import type { ESLint, Linter } from "eslint";
import noRealSleep from "./rules/no-real-sleep.js";
import noRepeatedRender from "./rules/no-repeated-render.js";
import noWaitForAbsence from "./rules/no-wait-for-absence.js";

const plugin = {
	meta: { name: "testoise" },
	rules: {
		"no-real-sleep": noRealSleep,
		"no-repeated-render": noRepeatedRender,
		"no-wait-for-absence": noWaitForAbsence,
	},
} satisfies ESLint.Plugin;

// no-repeated-render is left out: it pays off only where a render is slow.
const recommended: Linter.Config = {
	name: "testoise/recommended",
	files: [
		"**/*.{test,spec}.{js,jsx,ts,tsx}",
		"**/__tests__/**/*.{js,jsx,ts,tsx}",
	],
	plugins: { testoise: plugin },
	rules: {
		"testoise/no-real-sleep": "error",
		"testoise/no-wait-for-absence": "error",
	},
};

export default { ...plugin, configs: { recommended } };

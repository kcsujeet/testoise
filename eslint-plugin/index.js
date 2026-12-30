import noRealSleep from "./rules/no-real-sleep.js";
import noRepeatedRender from "./rules/no-repeated-render.js";
import noWaitForAbsence from "./rules/no-wait-for-absence.js";

const plugin = {
	meta: { name: "eslint-plugin-slow-tests" },
	rules: {
		"no-real-sleep": noRealSleep,
		"no-repeated-render": noRepeatedRender,
		"no-wait-for-absence": noWaitForAbsence,
	},
	configs: {},
};

// no-repeated-render is left out: it pays off only where a render is slow.
plugin.configs.recommended = {
	name: "slow-tests/recommended",
	files: [
		"**/*.{test,spec}.{js,jsx,ts,tsx}",
		"**/__tests__/**/*.{js,jsx,ts,tsx}",
	],
	plugins: { "slow-tests": plugin },
	rules: {
		"slow-tests/no-real-sleep": "error",
		"slow-tests/no-wait-for-absence": "error",
	},
};

export default plugin;

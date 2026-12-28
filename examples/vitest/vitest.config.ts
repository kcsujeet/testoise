import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		environment: "happy-dom",
		exclude: ["dom/**", "node_modules/**"],
	},
});

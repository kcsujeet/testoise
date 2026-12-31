// One worker runs both files, one after the other.
import { defineConfig } from "vitest/config";
import { testoiseDom } from "../dist/vitest/plugin.js";

export default defineConfig({
	plugins: [testoiseDom()],
	test: { include: ["vitest/leftovers/*.test.ts"], maxWorkers: 1 },
});

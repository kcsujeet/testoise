import fs from "node:fs";
import { fileURLToPath } from "node:url";

const built = (name: string) =>
	fileURLToPath(new URL(`./${name}.js`, import.meta.url));

// Vitest's own names for an environment.
const REPLACED = /^(node|jsdom|happy-dom)$/;

export type DomOptions = {
	/** `true`: speed edits to React, Emotion and other packages as they load. Off unless asked for. */
	speedEdits?: boolean;
	/** `false`: every test file loads its packages again. */
	keepPackages?: boolean;
	/** `true`: timers take their full time. */
	realTime?: boolean;
};

/**
 * Vitest plugin: tests get testoise's DOM instead of jsdom or happy-dom.
 *
 * `plugins: [testoiseDom()]` in your Vitest config, or in each project of it that needs a DOM.
 */
export const testoiseDom = (options: DomOptions = {}) => ({
	name: "testoise-dom",
	config(config: { test?: any }) {
		config.test ??= {};
		const { test } = config,
			own = test.environment;
		// A real browser needs no DOM of ours. Twice in one config: once is enough.
		if (test.browser?.enabled || own === built("environment")) return;
		if (own && !REPLACED.test(own))
			throw new Error(
				`testoise: the environment "${own}" is your own, and only jsdom and happy-dom can be replaced.`,
			);
		// Changed in place: what a plugin returns is put after the project's own set-up files, and ours has to run first.
		test.environment = built("environment");
		test.environmentOptions = {
			...test.environmentOptions,
			testoise: { ...options, was: own },
		};
		test.setupFiles = [built("start"), ...[test.setupFiles ?? []].flat()];
		if (options.keepPackages === false) return;
		// One worker runs many files: `start` gives each a clean page and loads the project's own files again.
		test.pool = /threads/i.test(test.pool) ? "threads" : "forks";
		test.isolate = false;
		delete test.vmMemoryLimit;
	},
	// Vite reads no file outside the project's own folder. A linked testoise is outside it, so its file is handed over here.
	load: (id: string) =>
		id.split("?")[0] === built("start")
			? fs.readFileSync(built("start"), "utf8")
			: undefined,
});

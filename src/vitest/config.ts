import fs from "node:fs";
import { fileURLToPath } from "node:url";

const built = (name: string) =>
	fileURLToPath(new URL(`./${name}.js`, import.meta.url));

// Vitest's own names for an environment.
const REPLACED = /^(node|jsdom|happy-dom)$/;

// Vite reads no file outside the project's own folder. A linked testoise is outside it, so its file is handed over here.
const plugin = {
	name: "testoise",
	load: (id: string) =>
		id.split("?")[0] === built("start")
			? fs.readFileSync(built("start"), "utf8")
			: undefined,
};

export type PageOptions = {
	/** `false`: React and Emotion run exactly as published. */
	speedEdits?: boolean;
	/** `false`: every test file loads its packages again. */
	keepPackages?: boolean;
	/** `true`: timers take their full time. */
	realTime?: boolean;
};

/**
 * Runs a project's Vitest tests on testoise's page instead of jsdom or happy-dom.
 *
 * Give it your Vitest config as it is, or one project of it.
 */
export const withTestoiseDom = <Config extends { test?: any; plugins?: any }>(
	config: Config,
	options: PageOptions = {},
): Config => {
	const test = config.test ?? {},
		own = test.environment;
	// A real browser needs no page. Wrapped twice (a shared config and the project's own): once is enough.
	if (test.browser?.enabled || own === built("environment")) return config;
	if (own && !REPLACED.test(own))
		throw new Error(
			`testoise: the environment "${own}" is your own, and only jsdom and happy-dom can be replaced.`,
		);
	const { vmMemoryLimit, ...rest } = test;
	return {
		...config,
		plugins: [...(config.plugins ?? []), plugin],
		test: {
			...rest,
			environment: built("environment"),
			environmentOptions: {
				...test.environmentOptions,
				testoise: { ...options, was: own },
			},
			setupFiles: [built("start"), ...[test.setupFiles ?? []].flat()],
			// One worker runs many files: `start` gives each a clean page and loads the project's own files again.
			...(options.keepPackages === false
				? vmMemoryLimit && { vmMemoryLimit }
				: {
						pool: /threads/i.test(test.pool) ? "threads" : "forks",
						isolate: false,
					}),
		},
	};
};

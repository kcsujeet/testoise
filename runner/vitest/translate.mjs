// One module's code as Vitest's server translates it, asked for as collect.mjs asked. Used by patch.mjs and report.mjs.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
export const vitestOf = async (root) =>
	import(
		pathToFileURL(createRequire(root + "/x.js").resolve("vitest/node")).href
	);
export const translate = async (vitest, project, envn, url) => {
	const environment = project.vite.environments[envn];
	// (5.1 has a service, 4.1 and 5.0 one function each, which differ in their fourth argument)
	const r = await (project._transformService
		? project._transformService.fetch(url, undefined, environment, false)
		: vitest.version.startsWith("4.")
			? project._fetcher(url, undefined, environment, false)
			: project._fetcher(url, undefined, environment, new Map(), {}));
	const transformed = environment.moduleGraph.getModuleById(
		r.id,
	)?.transformResult;
	return { code: r.code ?? transformed?.code, map: transformed?.map };
};

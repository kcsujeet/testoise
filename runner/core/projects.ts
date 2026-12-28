// Several projects in one config: each is a program of its own. A config file is made for each, which takes the project's entry out of the
// original; the launcher runs once per project with `--raw`, and one report (report.cjs) is made of what they all leave.
import { existsSync, mkdirSync, readFileSync, rmSync } from "fs";
import { dirname, resolve } from "path";
import { pathToFileURL } from "url";
import { keep } from "./called-off";

// What a config says for the whole run; a project takes nothing else from outside its own entry.
const GLOBAL = [
	"bail",
	"collectCoverage",
	"coverageThreshold",
	"globalSetup",
	"globalTeardown",
	"maxWorkers",
	"notify",
	"passWithNoTests",
	"reporters",
	"silent",
	"testResultsProcessor",
	"testTimeout",
	"verbose",
];
const source = (
	config: string,
	i: number,
) => `const { dirname, resolve } = require('node:path')
module.exports = async () => {
  let c = await import(${JSON.stringify(pathToFileURL(config).href)}); c = c.default ?? c
  if (typeof c === 'function') c = await c()
  if (${config.endsWith("package.json")}) c = c.jest
  const root = resolve(${JSON.stringify(dirname(config))}, c.rootDir ?? '.'), p = c.projects[${i}]
  const all = Object.fromEntries(${JSON.stringify(GLOBAL)}.filter((k) => k in c).map((k) => [k, c[k]]))
  return { ...all, ...p, rootDir: p.rootDir ? resolve(root, p.rootDir.replace('<rootDir>', root)) : root }
}
`;
export type Part = {
	results: any[];
	total: number;
	obsolete: string[];
	dir: string;
};
// Runs `launch(config of the project, its cache, the file for its results)` for every project, one after the other. null: one of them left no results.
export const projects = async (
	config: string,
	count: number,
	cwd: string,
	dir: string,
	own: string,
	launch: (config: string, cache: string, raw: string) => Promise<number>,
) => {
	const made = `${cwd}/node_modules/.cache/testoise-projects/${Bun.hash(config).toString(36)}`,
		parts: Part[] = [];
	mkdirSync(made, { recursive: true });
	for (let i = 0; i < count; i++) {
		const file = `${made}/project-${i}.cjs`,
			text = source(config, i),
			cache = `${dir}/project-${i}`,
			raw = `${own}/project-${i}.json`;
		if (!existsSync(file) || readFileSync(file, "utf8") !== text)
			keep(file, text);
		rmSync(raw, { force: true });
		await launch(file, cache, raw);
		if (!existsSync(raw)) return null;
		parts.push({
			...JSON.parse(readFileSync(raw, "utf8")),
			dir: resolve(cache),
		});
		rmSync(raw, { force: true });
	}
	return parts;
};

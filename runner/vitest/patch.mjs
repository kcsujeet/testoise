// patch.mjs <out dir> <edited files...>: translates the edited modules again, as collect.mjs did. Exit 3: build everything again.
import fs from "node:fs";
import { translate, vitestOf } from "./translate.mjs";

const [out, ...changed] = process.argv.slice(2);
const T = JSON.parse(fs.readFileSync(out + "/mods.json", "utf8")),
	no = (why) => {
		console.error(why);
		process.exit(3);
	};
const known = new Set(
	T.projects.flatMap((p) => Object.values(p.fetched).map((m) => m.file)),
);
for (const f of changed)
	if (!known.has(f) || T.settings.includes(f) || f.includes("/node_modules/"))
		no("not a module of the program: " + f);
const { createVitest } = await vitestOf(T.root);
const vitest = await createVitest("test", {
	watch: false,
	run: true,
	reporters: [],
	config: process.env.TESTOISE_CONFIG,
	root: process.env.TESTOISE_ROOT,
});
// Every name a module asks for as it is written: imports, and what it mocks.
const asks = (code) =>
	new Set(
		[
			...code.matchAll(
				/__vite_ssr_(?:dynamic_)?import__\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\.(?:mock|doMock|unmock|doUnmock|importActual|importMock)\(\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')/g,
			),
		].map((m) => (m[1] ?? m[2]).slice(1, -1)),
	);
const patched = [];
for (const [i, p] of T.projects.entries())
	for (const [key, m] of Object.entries(p.fetched)) {
		if (!changed.includes(m.file) || m.code == null) continue;
		const project = vitest.projects.find(
				(x) => x.name === p.name.replace(/ \(.*$/s, ""),
			),
			envn = key.slice(0, key.indexOf("\0")),
			url = key.slice(key.indexOf("\0") + 1);
		if (!project?.vite.environments[envn]) no("no such project: " + p.name);
		const { code } = await translate(vitest, project, envn, url);
		if (code == null) no("no code for " + url);
		const had = asks(m.code);
		for (const a of asks(code)) if (!had.has(a)) no(`${url} now asks for ${a}`);
		// (a compiler that works over the whole project, asked for one file, can give less than the file: every name it gave before)
		const gives = (text) =>
			[
				...text.matchAll(
					/__vite_ssr_exportName__\(\s*["']([^"']+)["']|defineProperty\(\s*__vite_ssr_exports__\s*,\s*["']([^"']+)["']/g,
				),
			].map((x) => x[1] ?? x[2]);
		const now = new Set(gives(code));
		for (const name of gives(m.code))
			if (!now.has(name)) no(`${url} no longer gives ${name}`);
		patched.push({ project: i, id: m.id, file: m.file, code });
	}
fs.writeFileSync(out + "/patch.new.json", JSON.stringify(patched));
await vitest.close();
process.exit(0);

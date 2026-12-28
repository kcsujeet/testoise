// map.cjs's table on disk (frames.json of the program; a new program starts without one), and the parser and source map reader that the
// project's Jest brings, taken only when a place is not in the table.
const fs = require("node:fs"),
	{ createRequire } = require("node:module");
const chain = (from, ...names) =>
	names.reduce((r, n) => createRequire(r.resolve(n)), createRequire(from));
module.exports = (config, dirs) => {
	const file = dirs.base + "/frames.json";
	let table = {};
	try {
		table = JSON.parse(fs.readFileSync(file, "utf8"));
	} catch {}
	const core = () => chain(config, "jest", "jest-cli", "@jest/core");
	let babel, trace;
	const need = {
		get babel() {
			return (babel ??= chain(
				core().resolve("jest-snapshot"),
				"@babel/core",
			)("@babel/parser"));
		},
		get trace() {
			return (trace ??= createRequire(core().resolve("@jest/transform"))(
				"@jridgewell/trace-mapping",
			));
		},
	};
	const map = require("./map.cjs")(dirs, need, table);
	return {
		...map,
		save: () => {
			if (!table.$new) return;
			delete table.$new;
			try {
				fs.writeFileSync(file, JSON.stringify(table));
			} catch {}
		},
	};
};

// node mkcache.cjs <dir>: V8's compiled form of every module script, made once at build time.
const fs = require("node:fs"),
	vm = require("node:vm"),
	v8 = require("node:v8");
const d = process.argv[2],
	src = fs.readFileSync(d + "/src.bin"),
	at = JSON.parse(fs.readFileSync(d + "/src.json")),
	out = [],
	to = {};
if (process.env.EAGER) v8.setFlagsFromString("--no-lazy");
let n = 0;
for (const [id, [path, a, b]] of Object.entries(at)) {
	const c = new vm.Script(src.toString("utf8", a, b), {
		filename: path,
		importModuleDynamically: vm.constants?.USE_MAIN_CONTEXT_DEFAULT_LOADER,
	}).createCachedData();
	out.push(c);
	to[id] = [n, (n += c.length)];
}
fs.writeFileSync(d + "/cache.bin", Buffer.concat(out));
fs.writeFileSync(d + "/cache.json", JSON.stringify(to));

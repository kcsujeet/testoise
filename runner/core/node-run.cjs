// The same program on Node: `node node-run.cjs full.cjs`. Bun wraps the file in a function it calls itself; here it is
// called by us, from a copy, so that V8's compile cache (kept beside the program) covers it.
const fs = require("node:fs"),
	Module = require("node:module"),
	path = require("node:path");
const src = process.argv[2],
	out = src + ".node.cjs";
if (
	!fs.existsSync(out) ||
	fs.statSync(out).mtimeMs < fs.statSync(src).mtimeMs
) {
	const s = fs.readFileSync(src, "utf8"),
		at = s.lastIndexOf("})");
	fs.writeFileSync(
		out + process.pid,
		s.slice(0, at) +
			"}).call(exports, exports, require, module, __filename, __dirname)" +
			s.slice(at + 2),
	);
	fs.renameSync(out + process.pid, out);
}
if (!process.env.TESTOISE_NO_CC)
	Module.enableCompileCache?.(path.dirname(src) + "/v8cache");
require(out);

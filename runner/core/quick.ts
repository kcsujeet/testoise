// The few files that cannot run in the compiled program need a worker that reads the program as text. Most of such a worker's time goes to reading: parsing the runner, the page and the packages.
// So after a run the parts it has read are also kept as Bun's bytecode, in the folder `quick`, for the runs after it.
// Bun prints the code anew for that, on other lines. The runner finds a stack frame's module by its line, so the lines are counted again.
import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";

const HEAD =
		"// @bun @bun-cjs\n(function(exports, require, module, __filename, __dirname) {",
	LOAD = "(n) => require('./part' + n + '.cjs')";
const make = async (dir: string, name: string, change = (s: string) => s) => {
	const text = readFileSync(`${dir}/${name}.cjs`, "utf8").trimEnd(),
		work = `${dir}/quick/in`;
	if (!text.startsWith(HEAD) || !text.endsWith("})")) return "";
	mkdirSync(work, { recursive: true });
	writeFileSync(`${work}/${name}.cjs`, change(text.slice(HEAD.length, -2)));
	const p = Bun.spawn({
		cmd: [
			process.execPath,
			"build",
			"--bytecode",
			"--target=bun",
			"--format=cjs",
			"--tree-shaking=false",
			"--external",
			"*",
			"--outdir",
			work + "/out",
			`${work}/${name}.cjs`,
		],
		stdout: "ignore",
		stderr: "ignore",
	});
	if ((await p.exited) || !existsSync(`${work}/out/${name}.js.jsc`)) return "";
	return readFileSync(`${work}/out/${name}.js`, "utf8");
};
const keep = (dir: string, name: string) => {
	for (const end of [".jsc", ""])
		renameSync(
			`${dir}/quick/in/out/${name}.js${end}`,
			`${dir}/quick/${name}.cjs${end}`,
		);
};
export const quick = async (
	dir: string,
	wanted: number[],
	ran: number[] = [],
) => {
	const to = dir + "/quick",
		table = to + "/lines.json",
		have: Record<string, number[]> = existsSync(table)
			? JSON.parse(readFileSync(table, "utf8"))
			: {};
	const jobs = wanted
		.filter((n) => n && !have[n])
		.map((n) => async () => {
			const was = [
					...readFileSync(`${dir}/part${n}.cjs`, "utf8").matchAll(
						/^__d\((\d+),/gm,
					),
				].map((m) => m[1]),
				text = await make(dir, "part" + n);
			if (!text) return;
			const ids: string[] = [],
				lines: number[] = [];
			text.split("\n").forEach((l, i) => {
				const m = /^__d\((\d+),/.exec(l);
				if (m) {
					ids.push(m[1]!);
					lines.push(i + 1);
				}
			});
			if (ids.join() !== was.join()) return; // a part that came out otherwise stays as it is
			keep(dir, "part" + n);
			have[n] = [...lines, text.split("\n").length];
		});
	// part0: only the modules the worker has used, a tenth of the parts they are in: it reads that instead of them.
	const usedAt = to + "/used.json",
		used: number[] = existsSync(usedAt)
			? JSON.parse(readFileSync(usedAt, "utf8")).ids
			: [],
		more = ran.filter((i) => !used.includes(i));
	if (more.length)
		jobs.push(async () => {
			const want = new Set([...used, ...more]);
			let head = "",
				body = "";
			for (let n = 1; existsSync(`${dir}/part${n}.cjs`); n++) {
				const text = readFileSync(`${dir}/part${n}.cjs`, "utf8")
						.trimEnd()
						.slice(0, -2),
					starts = [...text.matchAll(/^__d\((\d+),/gm)];
				head ||= text.slice(0, starts[0]?.index);
				starts.forEach((m, k) => {
					if (want.has(+m[1]!))
						body += text.slice(m.index, starts[k + 1]?.index ?? text.length);
				});
			}
			writeFileSync(`${dir}/part0.cjs`, head + body + "})\n");
			const text = await make(dir, "part0");
			rmSync(`${dir}/part0.cjs`);
			if (!text) return;
			const ids: number[] = [],
				lines: number[] = [];
			text.split("\n").forEach((l, i) => {
				const m = /^__d\((\d+),/.exec(l);
				if (m) {
					ids.push(+m[1]!);
					lines.push(i + 1);
				}
			});
			if (ids.length !== want.size) return;
			keep(dir, "part0");
			writeFileSync(
				usedAt,
				JSON.stringify({ ids, lines: [...lines, text.split("\n").length] }),
			);
		});
	if (!existsSync(to + "/plain.cjs"))
		jobs.push(async () => {
			let fits = false;
			const text = await make(dir, "plain", (s) => {
				fits = s.split(LOAD).length === 2;
				return s.replace(
					LOAD,
					() =>
						`(n) => { const l = require('./lines.json')[n]; if (l) __R.parts['part' + n + '.cjs'].lines = l; return require((l ? './part' : '../part') + n + '.cjs') }, (() => { try { const u = require('./used.json'); return { ...u, read: () => require('./part0.cjs') } } catch {} })()`,
				);
			});
			if (text && fits) keep(dir, "plain");
		});
	if (!jobs.length) return;
	await Promise.all(
		Array.from({ length: 2 }, async () => {
			for (let j; (j = jobs.shift()); ) await j();
		}),
	);
	writeFileSync(table, JSON.stringify(have));
	rmSync(to + "/in", { recursive: true, force: true });
};

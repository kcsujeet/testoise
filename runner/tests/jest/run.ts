// The runner against stock Jest: each case is a tiny project, run by both, and compared by what a user sees: output (without times), exit code, files.
//   bun run.ts [case name...]      SHOW=1 prints both outputs. (Jest and what the cases need: examples/jest/node_modules)
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "fs";
import { dirname, join, resolve } from "path";
import { cases } from "./cases";

const only = process.argv.slice(2),
	here = import.meta.dir,
	testoise = resolve(here, "../../.."),
	modules = resolve(testoise, "examples/jest/node_modules"),
	core = resolve(here, "../../core"),
	work = join(here, ".work");
const node = Bun.which("node")!;
const write = (dir: string, files: Record<string, string>) => {
	for (const [name, text] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, name)), { recursive: true });
		writeFileSync(
			join(dir, name),
			text.replaceAll(
				"@ilamy/testoise/jest/config",
				`${testoise}/dist/jest/config.js`,
			),
		);
	}
};
const tree = (dir: string, at = ""): Record<string, string> =>
	Object.assign(
		{},
		...readdirSync(join(dir, at), { withFileTypes: true })
			.filter((e) => !["node_modules", ".cache", "coverage"].includes(e.name))
			.map((e) =>
				e.isDirectory()
					? tree(dir, join(at, e.name))
					: { [join(at, e.name)]: readFileSync(join(dir, at, e.name), "utf8") },
			),
	);
// What differs between two runs of the same thing: times, the project's folder, and our own lines about how we run.
const clean = (s: string, dir: string) =>
	s
		.replaceAll(dir, "<dir>")
		.replace(process.env.RAW_COLOR ? /(?!)/g : /\x1b\[[0-9;]*m/g, "")
		.split("\n")
		.filter(
			(l) =>
				!/^(COPIES|WORK|TESTS|TIDY|RESULT|testoise: building|collect |patched |program is up to date|note: |NOTE )/.test(
					l,
				),
		)
		.join("\n")
		.replace(/ \(\d+(\.\d+)? ?m?s\)/g, "")
		.replace(/^((?:\x1b\[[0-9;]*m)*Time:).*$/gm, "$1")
		.replace(/^(PASS|FAIL) (.*?)\s*$/gm, "$1 $2")
		.replace(/\b\d+ ms\b/g, "N ms");
// Both report file by file in the order files end: compare each file's part wherever it stands.
const parts = (s: string) => {
	const [body, ...end] = s.split(
		/^(?=(?:\x1b\[[0-9;]*m)*(?:Test Suites:|Snapshot Summary))/m,
	);
	return [
		...(body ?? "")
			.split(/^(?=(?:\x1b\[[0-9;]*m)*\s?(?:PASS|FAIL) )/m)
			.map((p) => p.trim())
			.sort(),
		end.join("").trim(),
	]
		.filter(Boolean)
		.join("\n\n");
};

const run = async (
	cmd: string[],
	dir: string,
	env: Record<string, string | undefined>,
	kill?: NodeJS.Signals,
) => {
	if (kill) rmSync(dir + "/started", { force: true });
	const p = Bun.spawn(cmd, {
		cwd: dir,
		env: {
			...process.env,
			CI: undefined,
			FORCE_COLOR: process.env.RAW_COLOR ? "1" : "0",
			AI_AGENT: "",
			CLAUDECODE: "",
			CLAUDE_CODE: "",
			...env,
		},
		stdout: "pipe",
		stderr: "pipe",
	});
	if (kill) {
		for (let i = 0; i < 600 && !existsSync(dir + "/started"); i++)
			await Bun.sleep(100);
		p.kill(kill);
		await p.exited;
		await Bun.sleep(kill === "SIGKILL" ? 2500 : 700);
		// Whatever of this run is still there names the case's folder; it is counted, then ended.
		const left = Bun.spawnSync(["ps", "-A", "-o", "pid=,command="])
			.stdout.toString()
			.split("\n")
			.filter((l) => l.includes(dirname(dir) + "/"));
		for (const l of left)
			try {
				process.kill(Number.parseInt(l), "SIGKILL");
			} catch {}
		return {
			code: p.exitCode,
			out: "",
			err: "",
			files: { ...tree(dir), "left running": String(left.length) },
		};
	}
	const [out, err] = await Promise.all([
		new Response(p.stdout).text(),
		new Response(p.stderr).text(),
	]);
	await p.exited;
	return {
		code: p.exitCode,
		out: parts(clean(out, dir)),
		err: parts(clean(err, dir)),
		files: tree(dir),
	};
};
let failed = 0;
for (const c of cases.filter(
	(c) => !only.length || only.some((o) => c.name.includes(o)),
)) {
	if (c.color) process.env.RAW_COLOR = "1";
	else delete process.env.RAW_COLOR;
	const got: Record<string, Awaited<ReturnType<typeof run>>[]> = {};
	for (const who of ["jest", "ours"]) {
		const dir = join(work, c.name, who);
		rmSync(join(work, c.name, who), { recursive: true, force: true });
		mkdirSync(dir, { recursive: true });
		symlinkSync(modules, dir + "/node_modules");
		if (who === "ours")
			rmSync(join(work, c.name, "cache"), { recursive: true, force: true });
		write(dir, {
			"package.json": '{"name":"case"}',
			"jest.config.js": `module.exports = ${JSON.stringify({ testEnvironment: "node", transform: { "^.+\\.[jt]sx?$": "@swc/jest" } })}`,
			...c.files,
		});
		got[who] = [];
		// Steps run one after another in the same folder, so that what one leaves behind (a program, a snapshot) meets the next.
		for (const step of c.steps ?? [{}]) {
			write(dir, step.write ?? {});
			for (const f of step.remove ?? []) rmSync(join(dir, f), { force: true });
			const args = step.args ?? [];
			got[who]!.push(
				await run(
					who === "jest"
						? [
								node,
								dir + "/node_modules/jest/bin/jest.js",
								"--watchman=false",
								...args,
							]
						: [
								process.execPath,
								"--no-install",
								core + "/cli.ts",
								"--testoise",
								testoise,
								"--testoise-cache",
								join(work, c.name, "cache"),
								...(c.ours ?? []),
								...args,
							],
					dir,
					step.env ?? {},
					step.kill,
				),
			);
		}
	}
	const bad: string[] = [];
	got.jest!.forEach((j, i) => {
		const o = got.ours![i]!,
			see = c.see ?? ((s: string) => s);
		const want = c.steps?.[i]?.exit ?? j.code;
		if (want !== o.code)
			bad.push(
				`step ${i}: exit code ${want} (${want === j.code ? "Jest" : "expected"}) ${o.code} (ours)`,
			);
		for (const k of ["out", "err"] as const)
			if (see(j[k]) !== see(o[k])) {
				bad.push(`step ${i}: ${k} differs`);
				writeFileSync(join(work, c.name, `${i}.${k}.jest`), see(j[k]));
				writeFileSync(join(work, c.name, `${i}.${k}.ours`), see(o[k]));
			}
		for (const f of new Set([...Object.keys(j.files), ...Object.keys(o.files)]))
			if (j.files[f] !== o.files[f]) bad.push(`step ${i}: file ${f} differs`);
		for (const [k, re] of Object.entries(c.expect?.[i] ?? {}))
			if (!re.test(k === "all" ? o.out + o.err : (o as any)[k]))
				bad.push(`step ${i}: ours lacks ${re}`);
		if (process.env.SHOW)
			console.log(
				`--- step ${i} jest (${j.code})\n${j.err}\n${j.out}\n--- step ${i} ours (${o.code})\n${o.err}\n${o.out}`,
			);
	});
	if (bad.length) failed++;
	console.log(
		`${bad.length ? "FAIL" : "ok  "} ${c.name}${bad.length ? "\n     " + bad.join("\n     ") : ""}`,
	);
}
console.log(failed ? `${failed} case(s) differ` : "all cases agree");
process.exit(failed ? 1 : 0);

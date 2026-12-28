// The runner's way in, on projects of a few lines: `bun test ./runner/tests/entry.test.ts`.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
	chmodSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { claim, lock, runDir } from "../core/cache";

setDefaultTimeout(60000);
const runner = resolve(import.meta.dir, "..");
const root = realpathSync(mkdtempSync(join(tmpdir(), "testoise-entry-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));

let made = 0;
const project = (files: Record<string, string>) => {
	const dir = `${root}/p${made++}`;
	for (const [f, text] of Object.entries({ "package.json": "{}", ...files })) {
		mkdirSync(dirname(`${dir}/${f}`), { recursive: true });
		writeFileSync(`${dir}/${f}`, text);
	}
	return dir;
};
const env = () => {
	const e: Record<string, string | undefined> = {
		...process.env,
		NO_COLOR: "1",
		TESTOISE_VERBOSE: "1",
	};
	for (const k of ["CLAUDECODE", "AI_AGENT", "CI", "NODE_ENV", "FORCE_COLOR"])
		delete e[k];
	return e;
};
const start = (cwd: string, ...args: string[]) =>
	Bun.spawn([process.execPath, `${runner}/testoise.ts`, ...args], {
		cwd,
		env: env(),
		stdout: "pipe",
		stderr: "pipe",
	});
const end = async (p: ReturnType<typeof start>) => {
	const [out, err, code] = await Promise.all([
		new Response(p.stdout as ReadableStream).text(),
		new Response(p.stderr as ReadableStream).text(),
		p.exited,
	]);
	return { code, said: out + err };
};
const run = (cwd: string, ...args: string[]) => end(start(cwd, ...args));
const is = (what: string, value: string) =>
	`import { expect, test } from "bun:test";\n${what}\ntest("is", () => expect(String(x)).toBe(${JSON.stringify(value)}));\n`;

describe("the program is built anew", () => {
	for (const [name, file] of [
		["an imported .json was edited", "v.json"],
		["an imported .txt was edited", "v.txt"],
	] as const)
		test(name, async () => {
			const json = file.endsWith("json");
			const dir = project({
				[file]: json ? '"one"' : "one",
				"a.test.ts": is(`import x from "./${file}";`, "one"),
			});
			expect((await run(dir)).code).toBe(0);
			expect((await run(dir)).said).not.toContain("built ");
			writeFileSync(`${dir}/${file}`, json ? '"three"' : "three");
			const after = await run(dir);
			expect(after.said).toContain("built ");
			expect(after.code).toBe(1);
		});

	test("a new a.ts wins over a/index.ts", async () => {
		const dir = project({
			"src/a/index.ts": "export const x = 'folder';",
			"src/a.test.ts": is('import { x } from "./a";', "folder"),
		});
		expect((await run(dir)).code).toBe(0);
		writeFileSync(`${dir}/src/a.ts`, "export const x = 'file';");
		const after = await run(dir);
		expect(after.said).toContain('Received: "file"');
	});

	test("another Bun made it", async () => {
		const dir = project({ "a.test.ts": is("const x = 1;", "1") });
		await run(dir);
		const at = `${dir}/node_modules/.cache/testoise-bun/inputs.json`;
		const was = JSON.parse(readFileSync(at, "utf8"));
		expect(was.bun).toBe(`${Bun.version} ${Bun.revision}`);
		writeFileSync(at, JSON.stringify({ ...was, bun: "0" }));
		expect((await run(dir)).said).toContain("built ");
	});
});

test("a Bun project's tests see .env, as under `bun test`", async () => {
	const dir = project({
		".env": "FROM_DOTENV=yes",
		"a.test.ts": is("const x = process.env.FROM_DOTENV;", "yes"),
	});
	expect((await run(dir)).code).toBe(0);
});

test("two runs at once, and a lock left by a dead process", async () => {
	const dir = project({ "a.test.ts": is("const x = 1;", "1") });
	const cache = `${dir}/node_modules/.cache/testoise-bun`;
	mkdirSync(`${cache}/run-999999999`, { recursive: true });
	writeFileSync(`${cache}/lock`, "999999999");
	for (const r of await Promise.all([run(dir), run(dir)])) {
		expect(r.said).toContain("1 pass");
		expect(r.code).toBe(0);
	}
	expect(readdirSync(cache).filter((f) => /^(run-|lock)/.test(f))).toEqual([]);
});

test("the second run waits for the lock, and says so", async () => {
	const dir = project({ "a.test.ts": is("const x = 1;", "1") });
	const cache = `${dir}/node_modules/.cache/testoise-bun`;
	mkdirSync(cache, { recursive: true });
	const held = await lock(cache);
	const p = start(dir);
	await Bun.sleep(2500);
	expect(existsSync(`${cache}/prog`)).toBe(false);
	held.free();
	const r = await end(p);
	expect(r.said).toContain("waiting for another run");
	expect(r.code).toBe(0);
});

test("settings of another runner are said not to be read, unless there is a bunfig.toml", async () => {
	const files = {
		"vitest.config.ts": "",
		"a.test.ts": 'import { test } from "bun:test";\ntest("a", () => {});\n',
	};
	const said = "vitest.config.ts is not read";
	const one = await run(project(files));
	expect(one.said).toContain(said);
	expect(one.code).toBe(0);
	const two = await run(project({ ...files, "bunfig.toml": "[test]\n" }));
	expect(two.said).not.toContain(said);
	expect(two.code).toBe(0);
});

test("a filter that is also a flag's value is taken out by its place", async () => {
	const dir = project({
		"save.test.ts":
			'import { test, vi } from "bun:test";\ntest("save", () => void vi.resetModules);\n',
	});
	const r = await run(dir, "-t", "save", "save");
	expect(r.said).toContain("1 pass");
	expect(r.code).toBe(0);
});

test("--bail that has to be handed over starts nothing first", async () => {
	const dir = project({
		"a.test.ts":
			'import { test, vi } from "bun:test";\ntest("a", () => void vi.resetModules);\n',
	});
	const r = await run(dir, "--bail");
	expect(r.said).toContain("running your `bun test`");
	expect(r.said).not.toContain("built ");
	expect(existsSync(`${dir}/node_modules/.cache/testoise-bun/prog`)).toBe(
		false,
	);
});

describe("a run that is called off", () => {
	const script = (text: string) =>
		`${project({
			"s.ts": `import { give, takeAlong } from ${JSON.stringify(`${runner}/core/called-off.ts`)};\n${text}`,
		})}/s.ts`;

	test("ends by its signal where there is no `ps`", async () => {
		const p = Bun.spawn(
			[
				process.execPath,
				script(
					'takeAlong(); process.kill(process.pid, "SIGTERM"); await Bun.sleep(5000);',
				),
			],
			{ env: { ...process.env, PATH: "/nowhere" }, stderr: "pipe" },
		);
		await p.exited;
		expect(await new Response(p.stderr).text()).toBe("");
		expect(p.signalCode ?? p.exitCode).toBe("SIGTERM");
	});

	test("once handed over, the signal goes on and its end is waited for", async () => {
		const theirs = `process.on("SIGTERM", () => setTimeout(() => process.exit(7), 300)); console.log("up"); setInterval(() => {}, 1000)`;
		const p = Bun.spawn(
			[
				process.execPath,
				script(
					`takeAlong(); await give([process.execPath, "-e", ${JSON.stringify(theirs)}]);`,
				),
			],
			{ stdout: "pipe" },
		);
		await p.stdout.getReader().read();
		p.kill("SIGTERM");
		expect(await p.exited).toBe(7);
	});
});

test("the C library: a read-only install, and no compiler", async () => {
	const dir = `${root}/install`;
	mkdirSync(`${dir}/core`, { recursive: true });
	for (const f of [
		"native.ts",
		"core/rewind.c",
		"core/rewind-linux.c",
		"core/board.c",
	])
		cpSync(`${runner}/${f}`, `${dir}/${f}`);
	writeFileSync(
		`${dir}/say.ts`,
		'import { rewind } from "./native"; process.stdout.write(rewind((s) => process.stderr.write(s)));',
	);
	const say = (more: Record<string, string>) => {
		const r = Bun.spawnSync([process.execPath, `${dir}/say.ts`], {
			env: { ...process.env, ...more },
		});
		return { path: r.stdout.toString(), err: r.stderr.toString() };
	};
	chmodSync(`${dir}/core`, 0o555);
	try {
		const none = say({ PATH: "", XDG_CACHE_HOME: `${dir}/none` });
		expect(none.path).toBe("");
		expect(none.err.trim().split("\n")).toHaveLength(1);
		const { path } = say({ XDG_CACHE_HOME: `${dir}/cache` });
		expect(path).toMatch(/\/cache\/testoise\/rewind-\w+\.(so|dylib)$/);
		expect(say({ XDG_CACHE_HOME: `${dir}/cache` }).path).toBe(path);
		expect(readdirSync(dirname(path))).toHaveLength(1);
	} finally {
		chmodSync(`${dir}/core`, 0o755);
	}
});

test("a folder of somebody's own is no cache; a run's folder goes", () => {
	const theirs = project({ "keep.txt": "" });
	expect(claim(theirs, true)).toBe(false);
	const cache = `${root}/cache`;
	expect(claim(cache, true)).toBe(true);
	expect(claim(cache, true)).toBe(true);
	expect(existsSync(runDir(cache))).toBe(true);
});

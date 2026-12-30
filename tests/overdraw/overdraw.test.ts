// Runs the same tests with overdraw in Jest, Vitest and Bun, on the built package.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const screens = join(import.meta.dir, "screens");
const limits = join(screens, "overdraw.json");
const bin = (name: string) => join(root, "node_modules/.bin", name);

const run = (command: string[], stacksOff = "", cwd = screens) => {
	const env: Record<string, string | undefined> = {
		...process.env,
		// (What `screens/stacks.setup.tsx` goes by.)
		STACKS_OFF: stacksOff,
	};
	// (Bun sets it for its tests, and React then changes what it exports.)
	delete env.NODE_ENV;
	const { exitCode, stdout, stderr } = Bun.spawnSync(command, { cwd, env });
	return { exitCode, out: `${stdout}`, err: `${stderr}` };
};
const overdraw = (args: string[], stacksOff = "") =>
	run(["node", join(root, "dist/overdraw/cli.js"), ...args], stacksOff);
const runners = {
	jest: (screen: string) => [
		bin("jest"),
		"--config",
		"jest.config.json",
		screen,
	],
	vitest: (screen: string) => [bin("vitest"), "run", screen],
	bun: (screen: string) => ["bun", "test", `./${screen}.screen.tsx`],
};
const reportIn = (out: string) =>
	out.slice(out.indexOf("Overdraw:")).replaceAll(" > ", " ");

beforeAll(() => {
	const { exitCode, err } = run(["bun", "run", "build"], "", root);
	if (exitCode) throw new Error(err);
}, 60_000);
afterAll(() => rmSync(limits, { force: true }));

describe.each(Object.entries(runners))("overdraw in %s", (_, command) => {
	it("flags the tests that need only the price, and no other", () => {
		const { exitCode, out, err } = overdraw(["--all", ...command("BigForm")]);
		expect(err).not.toContain("overdraw:");
		expect(exitCode).toBe(0);
		expect(reportIn(out)).toMatchSnapshot("report");
	}, 60_000);

	it("does not name a wrapper for what was handed to it", () => {
		const { exitCode, out } = overdraw(["--all", ...command("Wrappers")]);
		expect(exitCode).toBe(0);
		const report = reportIn(out);
		expect(report).not.toContain("handed");
		expect(report).not.toContain("<Box>");
		expect(report).not.toContain("<Drawn>");
		expect(report).toMatch(/which is inside a panel\n.*only inside <Price>/);
		expect(report).toMatch(/a title the panel writes\n.*only inside <Panel>/);
	}, 60_000);

	it("still sees who drew what when a setup file turns React's notes off", () => {
		const report = (stacksOff: string) =>
			reportIn(overdraw(["--all", ...command("BigForm")], stacksOff).out);
		expect(report("in CI")).toBe(report(""));
	}, 60_000);

	it("fails, and gives no share, when it cannot see who drew what", () => {
		rmSync(limits, { force: true });
		const { exitCode, out, err } = overdraw(
			["--save", ...command("BigForm")],
			"for good",
		);
		expect(exitCode).toBe(1);
		expect(err).toContain("overdraw: could not tell which component drew");
		expect(out).not.toContain("Overdraw:");
		expect(existsSync(limits)).toBe(false);
	}, 60_000);

	it("changes nothing without the command", () => {
		const { exitCode, out, err } = run(command("BigForm"));
		expect(exitCode).toBe(0);
		expect(out + err).not.toContain("Overdraw");
	}, 60_000);
});

describe("the overdraw command", () => {
	const bun = runners.bun("BigForm");

	it("fails when a file is over its limit, until that is accepted", () => {
		writeFileSync(limits, JSON.stringify({ limit: 500, files: {} }));
		const over = overdraw(bun);
		expect(over.exitCode).toBe(1);
		expect(over.err).toContain(
			"BigForm.screen.tsx: 1,407 elements of overdraw, over its limit of 500",
		);

		expect(overdraw(["--save", ...bun]).exitCode).toBe(0);
		expect(JSON.parse(readFileSync(limits, "utf8"))).toEqual({
			limit: 500,
			files: { "BigForm.screen.tsx": 1478 },
		});
		expect(overdraw(bun).exitCode).toBe(0);
	}, 60_000);

	it("fails with the tests' own code, and does not save what they drew", () => {
		rmSync(limits, { force: true });
		const failing = overdraw(["--save", "node", "-e", "process.exit(3)"]);
		expect(failing.exitCode).toBe(3);
		expect(existsSync(limits)).toBe(false);
	});

	it("says so when nothing was recorded", () => {
		const nothing = overdraw(["node", "-e", "0"]);
		expect(nothing.exitCode).toBe(1);
		expect(nothing.err).toContain("is the first setup file");
	});

	it("refuses an option it does not know", () => {
		expect(overdraw(["--sav", "node"]).exitCode).toBe(2);
	});
});

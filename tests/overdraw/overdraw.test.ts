// Runs the same tests with overdraw in Jest, Vitest and Bun, on the built package.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const screens = join(import.meta.dir, "screens");
const limits = join(screens, "overdraw.json");
const bin = (name: string) => join(root, "node_modules/.bin", name);
const TEST = "./BigForm.screen.tsx";

const run = (command: string[], cwd = screens) => {
	const env: Record<string, string | undefined> = { ...process.env };
	// (Bun sets it for its tests, and React then changes what it exports.)
	delete env.NODE_ENV;
	const { exitCode, stdout, stderr } = Bun.spawnSync(command, { cwd, env });
	return { exitCode, out: `${stdout}`, err: `${stderr}` };
};
const overdraw = (...args: string[]) =>
	run(["node", join(root, "dist/overdraw/cli.js"), ...args]);
const runners = {
	jest: [bin("jest"), "--config", "jest.config.json"],
	vitest: [bin("vitest"), "run"],
	bun: ["bun", "test", TEST],
};

beforeAll(() => {
	const { exitCode, err } = run(["bun", "run", "build"], root);
	if (exitCode) throw new Error(err);
}, 60_000);
afterAll(() => rmSync(limits, { force: true }));

describe.each(Object.entries(runners))("overdraw in %s", (_, command) => {
	it("flags the tests that need only the price, and no other", () => {
		const { exitCode, out, err } = overdraw("--all", ...command);
		expect(err).not.toContain("overdraw:");
		expect(exitCode).toBe(0);
		const report = out.slice(out.indexOf("Overdraw:")).replaceAll(" > ", " ");
		expect(report).toMatchSnapshot("report");
	}, 60_000);

	it("changes nothing without the command", () => {
		const { exitCode, out, err } = run(command);
		expect(exitCode).toBe(0);
		expect(out + err).not.toContain("Overdraw");
	}, 60_000);
});

describe("the overdraw command", () => {
	it("fails when a file is over its limit, until that is accepted", () => {
		writeFileSync(limits, JSON.stringify({ limit: 500, files: {} }));
		const over = overdraw(...runners.bun);
		expect(over.exitCode).toBe(1);
		expect(over.err).toContain(
			"BigForm.screen.tsx: 1,407 elements of overdraw, over its limit of 500",
		);

		expect(overdraw("--save", ...runners.bun).exitCode).toBe(0);
		expect(JSON.parse(readFileSync(limits, "utf8"))).toEqual({
			limit: 500,
			files: { "BigForm.screen.tsx": 1478 },
		});
		expect(overdraw(...runners.bun).exitCode).toBe(0);
	}, 60_000);

	it("fails with the tests' own code, and does not save what they drew", () => {
		rmSync(limits, { force: true });
		const failing = overdraw("--save", "node", "-e", "process.exit(3)");
		expect(failing.exitCode).toBe(3);
		expect(existsSync(limits)).toBe(false);
	});

	it("says so when nothing was recorded", () => {
		const nothing = overdraw("node", "-e", "0");
		expect(nothing.exitCode).toBe(1);
		expect(nothing.err).toContain("is the first setup file");
	});

	it("refuses an option it does not know", () => {
		expect(overdraw("--sav", "node").exitCode).toBe(2);
	});
});

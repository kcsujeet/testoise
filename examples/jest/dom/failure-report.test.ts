import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, it } from "@jest/globals";

// Two files and no record of their times, so that Jest uses workers, whose failures reach the main process as plain copies.
it("writes Jest's report of checks that failed on page nodes, in an environment of ours and in one that borrows the window", () => {
	const jest = require
		.resolve("jest/package.json")
		.replace(/package\.json$/, "bin/jest.js");
	const { stdout, stderr } = spawnSync(
		process.execPath,
		[
			jest,
			"-c",
			path.join(__dirname, "fixtures/failures/jest.config.cjs"),
			"--maxWorkers=2",
			"--json",
		],
		{ encoding: "utf8" },
	);
	expect(stderr).not.toContain("circular structure");
	const suites = JSON.parse(stdout).testResults.map(
		(s: { name: string; message: string; assertionResults: unknown[] }) =>
			// A suite that did not run says why.
			`${path.basename(s.name)}: ${s.assertionResults.length || s.message}`,
	);
	expect(suites.sort()).toEqual([
		"one.case.js: 1",
		"one.case.js: 1",
		"two.case.js: 1",
		"two.case.js: 1",
	]);
}, 60_000);

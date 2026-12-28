// `testoise compare [jest flags]`: the same tests by the project's Jest and by this runner, one after the other, and every difference in what they
// say, by file, test name and status. A way to try the runner that risks nothing: both run with --ci, so neither writes a snapshot.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

export const compare = async (
	jest: string[],
	ours: string[],
	args: string[],
) => {
	const dir = mkdtempSync(join(tmpdir(), "testoise-compare-")),
		cwd = process.cwd();
	const side = async (who: string, cmd: string[]) => {
		process.stderr.write(`running ${who}...\n`);
		const t = performance.now(),
			p = Bun.spawn(cmd, {
				cwd,
				stdin: "ignore",
				stdout: "ignore",
				stderr: "pipe",
			});
		const said = await new Response(p.stderr).text();
		await p.exited;
		let report: any;
		const cannot = said.match(/^testoise cannot run this: .*$/m)?.[0];
		if (cannot) throw new Error(cannot);
		try {
			report = JSON.parse(readFileSync(`${dir}/${who}.json`, "utf8"));
		} catch {
			throw new Error(
				`${who} left no report (exit ${p.exitCode}):\n${said.slice(-3000)}`,
			);
		}
		const tests = new Map<string, string>();
		for (const f of report.testResults) {
			const file = relative(cwd, f.name);
			if (!f.assertionResults.length)
				tests.set(file + "  (the file)", f.status);
			for (const a of f.assertionResults) {
				let key = `${file}  ${a.fullName}`;
				while (tests.has(key)) key += " (again)";
				tests.set(
					key,
					a.status === "skipped" || a.status === "disabled"
						? "pending"
						: a.status,
				);
			}
		}
		process.stderr.write(
			`${who}: ${tests.size} tests in ${((performance.now() - t) / 1000).toFixed(1)} s\n`,
		);
		return tests;
	};
	let a: Map<string, string>, b: Map<string, string>;
	try {
		a = await side("jest", [
			...jest,
			...args,
			"--ci",
			"--json",
			`--outputFile=${dir}/jest.json`,
		]);
		b = await side("testoise", [
			...ours,
			...args,
			"--ci",
			"--json",
			`--outputFile=${dir}/testoise.json`,
		]);
	} catch (e: any) {
		console.error(e.message);
		rmSync(dir, { recursive: true, force: true });
		return 1;
	}
	const differ = [...new Set([...a.keys(), ...b.keys()])]
		.sort()
		.filter((k) => a.get(k) !== b.get(k));
	for (const k of differ.slice(0, 200))
		console.log(
			`jest ${(a.get(k) ?? "not there").padEnd(9)} testoise ${(b.get(k) ?? "not there").padEnd(9)} ${k}`,
		);
	console.log(
		differ.length
			? `${differ.length} differences`
			: `no differences: ${a.size} tests, the same names and the same results`,
	);
	rmSync(dir, { recursive: true, force: true });
	return differ.length ? 1 : 0;
};

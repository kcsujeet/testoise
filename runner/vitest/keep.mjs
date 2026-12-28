// The reporter of the second run under Node (node-too.ts): keeps each file's tasks as a copy does (results.ts), for finish.ts.
import fs from "node:fs";

// The ways back up are left out; report.mjs puts them back.
const cut = (task) => {
	task.file = task.suite = task.context = undefined;
	task.tasks?.forEach(cut);
};
const logs = [];
// A launcher that was killed (SIGKILL) can ask nothing of us any more: what is left to write is not written (core/called-off.ts).
const caller = +(process.env.TESTOISE_CALLER || 0);
if (caller)
	setInterval(() => {
		try {
			process.kill(caller, 0);
		} catch {
			process.exit(1);
		}
	}, 200).unref();
export default class {
	onUserConsoleLog(log) {
		logs.push(log);
	}
	onTestRunEnd(modules, unhandled) {
		const dir = process.env.TT_KEEP,
			ids = (task) => [task.id, ...(task.tasks ?? []).flatMap(ids)];
		const index = modules.map((module, i) => {
			// (an error nobody caught says nothing of which file is at fault: none of them counts as passed)
			const passed = !unhandled.length && module.state() !== "failed",
				own = new Set(ids(module.task)),
				at = `${dir}/node-${i}.json`;
			cut(module.task);
			fs.writeFileSync(
				at,
				JSON.stringify(
					{
						files: [module.task],
						logs: logs.filter((l) => own.has(l.taskId)),
						snapshots: [],
						unhandled: [],
					},
					(_, v) => (typeof v === "bigint" ? `${v}n` : v),
				),
			);
			return {
				project: module.project.name,
				file: module.moduleId,
				at,
				passed,
			};
		});
		fs.writeFileSync(`${dir}/index.json`, JSON.stringify(index));
	}
}

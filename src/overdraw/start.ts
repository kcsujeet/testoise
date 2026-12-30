import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
	type Chai,
	type Expect,
	watchEvents,
	watchExpect,
	watchScreen,
} from "./looks.js";
import { listenToReact, noteEveryTag } from "./react.js";
import { Recording } from "./record.js";

export interface Runner {
	expect: Expect;
	chai?: Chai;
	beforeAll(fn: () => void): void;
	beforeEach(fn: () => void): void;
	afterEach(fn: () => void): void;
}

/** The folder to write to. The `overdraw` command sets it; without it, the setup file does nothing. */
export const folder = () =>
	typeof document === "undefined" ? undefined : process.env.OVERDRAW;

/** Starts to listen to React, and gives what starts the recording. react-dom may load in between. */
export const start = (to: string) => {
	const root = process.cwd();
	let now: Recording;
	const framework = listenToReact({
		drawn: () => now.drawn(),
		leaving: () => now.read(),
	});
	now = new Recording(framework, root);

	return (
		runner: Runner,
		react: Record<string, unknown> | undefined,
		screen: Record<string, unknown> | undefined,
	) => {
		const { expect } = runner;
		const noteTags = () => noteEveryTag(react);
		noteTags();
		const wrapMatchers = watchExpect(runner, (value, others) =>
			now.assert(value, others),
		);
		const look = (value: unknown) => now.look(value);
		watchEvents(look);
		if (screen) watchScreen(screen, look);
		mkdirSync(to, { recursive: true });
		const log = join(to, `${process.pid}.jsonl`);

		runner.beforeAll(noteTags);
		runner.beforeEach(() => {
			noteTags();
			now = new Recording(framework, root);
			wrapMatchers();
		});
		runner.afterEach(() => {
			now.read();
			const { testPath = "", currentTestName = "" } = expect.getState();
			const entry = now.entry(testPath, currentTestName);
			if (entry.drew) appendFileSync(log, `${JSON.stringify(entry)}\n`);
		});
	};
};

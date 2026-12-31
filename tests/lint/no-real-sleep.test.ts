import rule from "../../src/lint/rules/no-real-sleep.js";
import { tester } from "./tester.js";

const inTest = (body: string, before = "") =>
	`${before}\nit("works", async () => { ${body} });`;

const sleeps = (code: string, ms: number, options?: object) => ({
	code,
	options: options ? [options] : [],
	errors: [{ messageId: "sleep", data: { ms: String(ms) } }],
});

tester.run("no-real-sleep", rule, {
	valid: [
		// Short waits cost little.
		inTest("await new Promise((r) => setTimeout(r, 0));"),
		inTest("await new Promise((r) => setTimeout(r));"),
		inTest("await new Promise((r) => setTimeout(r, 49));"),
		{ code: inTest("await sleep(500);"), options: [{ minimum: 501 }] },
		// The length is not known.
		inTest("await new Promise((r) => setTimeout(r, getDelay()));"),
		inTest("let ms = 500; ms = 0; await sleep(ms);"),
		// Nothing waits for it.
		inTest("new Promise((r) => setTimeout(r, 500));"),
		inTest("setTimeout(() => save(), 500);"),
		inTest("await Promise.race([load(), sleep(500)]);"),
		// The promise ends some other way.
		inTest(
			"await new Promise((r) => { stream.on('end', r); setTimeout(fail, 500); });",
		),
		inTest("await new Promise((r, reject) => setTimeout(reject, 500));"),
		inTest(
			"await new Promise((r) => { setTimeout(r, 500); socket.on('open', r); });",
		),
		// A stand-in for a slow server: the test may never wait for it.
		inTest("const load = async () => { await sleep(500); return 1; }; load();"),
		"jest.mock('./api', () => ({ load: async () => { await sleep(500); } }));",
		// A helper with the same name that does something else.
		inTest("await sleep(500);", "const sleep = (id) => api.sleep(id);"),
		inTest("await wait(() => expect(a).toBe(1));"),
		inTest(
			"await new Promise((r) => setTimeout(r, 500));",
			"const setTimeout = (fn) => fn();",
		),
		// Polling: it stops as soon as it can.
		inTest("while (!isReady()) { await sleep(50); }"),
		inTest(
			"for (let i = 0; i < 40; i++) { if (ready) break; await sleep(50); }",
		),
		// Fake clocks.
		inTest("await sleep(500);", "jest.useFakeTimers();"),
		inTest("await sleep(500);", "beforeEach(() => { vi.useFakeTimers(); });"),
		inTest("vi.useFakeTimers(); await sleep(500);"),
		inTest(
			"await sleep(500);",
			"beforeEach(setupFakeTimers); beforeEach(() => { setupFakeTimers(); });",
		),
		"describe('a', () => { beforeEach(() => { jest.useFakeTimers(); }); describe('b', () => { it('c', async () => { await sleep(500); }); }); });",
		// A mocked helper returns at once.
		inTest(
			"await sleep(500);",
			"import { sleep } from './utils'; jest.mock('./utils');",
		),
		inTest(
			"await sleep(500);",
			"import { sleep } from './utils'; vi.mock('./utils', () => ({ sleep: vi.fn() }));",
		),
		inTest(
			"jest.spyOn(window, 'setTimeout').mockImplementation((fn) => fn()); await new Promise((r) => setTimeout(r, 500));",
		),
		inTest("while (!ready) { await sleep(50); }"),
		inTest("while (rows.length < 3) { await sleep(50); }"),
		"it.skip('a', async () => { await sleep(500); });",
		"describe.skip('a', () => { it('b', async () => { await sleep(500); }); });",
		inTest("await flush();", "const flush = () => act(() => sleep(0));"),
		inTest(
			"await until(ready);",
			"const until = async (f) => { while (!f()) { await sleep(50); } };",
		),
		inTest("await a();", "const a = () => b(); const b = () => a();"),
	],
	invalid: [
		sleeps(
			inTest("await new Promise((resolve) => setTimeout(resolve, 500));"),
			500,
		),
		sleeps(
			inTest("await new Promise((r) => { setTimeout(r, 1_000); });"),
			1000,
		),
		sleeps(
			inTest("await new Promise((r) => setTimeout(() => r(), 500));"),
			500,
		),
		sleeps(
			inTest(
				"await new Promise<void>(function (r) { setTimeout(() => { r(); }, 500); });",
			),
			500,
		),
		sleeps(inTest("await new Promise((r) => window.setTimeout(r, 500));"), 500),
		sleeps(
			inTest(
				"const DELAY = 300; await new Promise((r) => setTimeout(r, DELAY));",
			),
			300,
		),
		sleeps(
			inTest(
				"await new Promise((r) => setTimeout(r, DELAY + 50));",
				"const DELAY = 300;",
			),
			350,
		),
		sleeps(inTest("return new Promise((r) => setTimeout(r, 500));"), 500),
		sleeps("it('works', () => sleep(500));", 500),
		sleeps(inTest("await act(async () => { await sleep(500); });"), 500),
		sleeps(
			inTest("await act(() => new Promise((r) => setTimeout(r, 500)));"),
			500,
		),
		sleeps(
			inTest("await sleep(500);", "import { sleep } from './utils';"),
			500,
		),
		sleeps(
			inTest(
				"await setTimeout(500);",
				"import { setTimeout } from 'node:timers/promises';",
			),
			500,
		),
		sleeps(
			inTest(
				"await pause(500);",
				"import { setTimeout as pause } from 'timers/promises';",
			),
			500,
		),
		sleeps(inTest("await Bun.sleep(500);"), 500),
		sleeps(
			inTest(
				"await pause(500);",
				"const pause = (ms) => new Promise((r) => setTimeout(r, ms));",
			),
			500,
		),
		sleeps(
			inTest(
				"await settle();",
				"function settle() { return new Promise((r) => setTimeout(r, 500)); }",
			),
			500,
		),
		sleeps(
			inTest(
				"await pause();",
				"const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));",
			),
			200,
		),
		sleeps(inTest("await settle(500);", ""), 500, { helpers: ["settle"] }),
		sleeps("beforeEach(async () => { await sleep(500); });", 500),
		sleeps(
			"it.each([1, 2])('works %d', async () => { await sleep(500); });",
			500,
		),
		sleeps(
			"describe('a', () => { it.only('b', async () => { for (const x of y) { await sleep(500); } }); });",
			500,
		),
		sleeps(
			inTest("for (let i = 0; i < 3; i++) { click(); await sleep(50); }"),
			50,
		),
		sleeps(inTest("let i = 0; while (i < 3) { i++; await sleep(50); }"), 50),
		sleeps(inTest("await Promise.all([load(), sleep(500)]);"), 500),
		sleeps(inTest("await sleep(1000 / 2);"), 500),
		sleeps(inTest("await sleep(500 as number);"), 500),
		sleeps(
			inTest(
				"await settle();",
				"const settle = () => act(() => new Promise((r) => setTimeout(r, 500)));",
			),
			500,
		),
		sleeps(
			inTest(
				"await settle();",
				"const settle = async () => { await act(async () => { await sleep(500); }); await flush(); };",
			),
			500,
		),
		sleeps(
			inTest(
				"await settle('why', 500);",
				"const pause = (ms) => new Promise((r) => setTimeout(r, ms)); const settle = (why, time) => pause(time);",
			),
			500,
		),
		sleeps(
			inTest("await utils.sleep(500);", "import * as utils from './utils';"),
			500,
		),
		sleeps(
			inTest(
				"await timers.setTimeout(500);",
				"import timers from 'node:timers/promises';",
			),
			500,
		),
		sleeps(
			inTest("await sleep(500);", "vi.useFakeTimers({ toFake: ['Date'] });"),
			500,
		),
		sleeps(
			inTest(
				"await sleep(500);",
				"jest.useFakeTimers({ doNotFake: ['setTimeout'] });",
			),
			500,
		),
		// Real again, or fake somewhere else.
		sleeps(
			inTest("vi.useRealTimers(); await sleep(500);", "vi.useFakeTimers();"),
			500,
		),
		sleeps(inTest("await sleep(500); vi.useFakeTimers();"), 500),
		sleeps(
			"describe('a', () => { beforeEach(() => { vi.useFakeTimers(); }); }); it('b', async () => { await sleep(500); });",
			500,
		),
	],
});

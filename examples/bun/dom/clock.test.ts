// Bun's own clock tools next to the page's clock, and what Node offers.
import { afterEach, expect, it, jest, setSystemTime } from "bun:test";
import { readFile } from "node:fs/promises";

afterEach(() => {
	jest.useRealTimers();
	setSystemTime();
});

it("ends a long wait as soon as nothing is left to do", async () => {
	const start = Date.now(),
		began = process.hrtime.bigint();
	await new Promise((done) => setTimeout(done, 3000));
	expect(Date.now() - start).toBeGreaterThanOrEqual(3000);
	expect(Number(process.hrtime.bigint() - began) / 1e6).toBeLessThan(1000);
});

it("obeys fake timers", () => {
	jest.useFakeTimers();
	let over = false;
	setTimeout(() => {
		over = true;
	}, 100);
	jest.advanceTimersByTime(99);
	expect(over).toBe(false);
	jest.advanceTimersByTime(1);
	expect(over).toBe(true);
});

it("goes back to its own clock after them", async () => {
	jest.useFakeTimers();
	jest.useRealTimers();
	await new Promise((done) => setTimeout(done, 2000));
});

it("keeps a date that is set by hand", async () => {
	setSystemTime(new Date("2020-01-02T03:04:05Z"));
	await new Promise((done) => setTimeout(done, 500));
	expect(new Date().toISOString()).toStartWith("2020-01-02T03:04:0");
	expect(new Date().constructor).toBe(Date);
});

it("runs what setImmediate asked for before a zero timer", async () => {
	const order: string[] = [];
	setTimeout(() => order.push("timer"), 0);
	setImmediate(() => {
		order.push("one");
		setImmediate(() => order.push("two"));
	});
	await new Promise((done) => setTimeout(done, 5));
	expect(order).toEqual(["one", "two", "timer"]);
});

it("keeps what Node offers", async () => {
	expect(structuredClone({ a: [1] })).toEqual({ a: [1] });
	expect(typeof ReadableStream).toBe("function");
	const server = Bun.serve({
		port: 0,
		fetch: () => new Response("answer"),
	});
	const limit = new Promise((done) => setTimeout(() => done("late"), 2000));
	const answer = fetch(server.url).then((r) => r.text());
	expect(await Promise.race([answer, limit])).toBe("answer");
	server.stop(true);
});

// Reading a file or loading a module takes turns of the loop, and real time: a zero timer's 1 ms is over after it.
it("runs a zero timer after its 1 ms, not after a turn or two", async () => {
	const order: string[] = [];
	await Promise.all([
		new Promise<void>((done) =>
			setTimeout(() => {
				order.push("timer");
				done();
			}, 0),
		),
		readFile(import.meta.path).then(() => order.push("file")),
	]);
	expect(order).toEqual(["file", "timer"]);
});

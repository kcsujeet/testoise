import { setImmediate as turn } from "node:timers";
import { expect, it, jest } from "@jest/globals";

const frame = () => new Promise((done) => requestAnimationFrame(done));
const work = (ms: number) => {
	const end = process.hrtime.bigint() + BigInt(ms * 1e6);
	while (process.hrtime.bigint() < end);
};

// A runner may take a turn of the loop between a test and its hooks. On jsdom the next frame is 16 ms away, so with
// nothing else waiting one must not be drawn there. (First in the file: a frame after others may wait for another reason.)
it("does not draw a frame a few turns after the last zero timer", async () => {
	let drawn = false;
	const id = requestAnimationFrame(() => {
		drawn = true;
	});
	await new Promise((done) => setTimeout(done, 0));
	for (let i = 0; i < 6; i++) await new Promise<void>((done) => turn(done));
	cancelAnimationFrame(id);
	expect(drawn).toBe(false);
});

it("draws a waiting frame when the test's fake timers have taken the clock", async () => {
	let drawn = false;
	requestAnimationFrame(() => {
		drawn = true;
	});
	const later = setTimeout;
	jest.useFakeTimers();
	// Real time, as a test waits for work that the fake timers do not hold.
	await new Promise((done) => later(done, 100));
	jest.useRealTimers();
	expect(drawn).toBe(true);
});

it("runs a timer before a frame that would come later", async () => {
	const order: string[] = [];
	setTimeout(() => order.push("10 ms"), 10);
	await frame();
	order.push("frame");
	expect(order).toEqual(["10 ms", "frame"]);
});

it("runs zero timers that ask for more before a frame", async () => {
	const order: string[] = [];
	const frames = frame().then(() => order.push("frame"));
	setTimeout(() => {
		order.push("first");
		setTimeout(() => order.push("second"), 0);
	}, 0);
	await frames;
	expect(order).toEqual(["first", "second", "frame"]);
});

it("draws a frame inside a long row of zero timers, as a click by user-event is", async () => {
	let drawn = false;
	const id = requestAnimationFrame(() => {
		drawn = true;
	});
	// Each step of a click takes time, so the row as a whole outlasts a frame.
	for (let i = 0; i < 8; i++) {
		work(4);
		await new Promise((done) => setTimeout(done, 0));
	}
	// A frame left waiting would be the next test's first.
	cancelAnimationFrame(id);
	expect(drawn).toBe(true);
});

it("draws a frame whose time has come before a timer set after that", async () => {
	const order: string[] = [];
	const drawn = frame().then(() => order.push("frame"));
	work(20);
	const later = new Promise((done) => setTimeout(done, 0)).then(() =>
		order.push("timer"),
	);
	await Promise.all([drawn, later]);
	expect(order).toEqual(["frame", "timer"]);
});

it("does not draw a frame early on what cancelled ones left behind", async () => {
	for (let i = 0; i < 3; i++)
		cancelAnimationFrame(requestAnimationFrame(() => {}));
	const order: string[] = [];
	const timer = new Promise((done) => setTimeout(done, 0)).then(() =>
		order.push("timer"),
	);
	const drawn = frame().then(() => order.push("frame"));
	await Promise.all([timer, drawn]);
	expect(order).toEqual(["timer", "frame"]);
});

it("cuts the fraction off a timer's wait, as a browser does", async () => {
	const order: string[] = [];
	setTimeout(() => order.push("20.9 ms"), 20.9);
	await new Promise<void>((done) =>
		setTimeout(() => {
			order.push("20 ms");
			done();
		}, 20),
	);
	expect(order).toEqual(["20.9 ms", "20 ms"]);
});

it("counts two frames as two frames", async () => {
	const order: string[] = [];
	setTimeout(() => order.push("33 ms"), 33);
	await frame();
	await frame();
	order.push("two frames");
	expect(order).toEqual(["33 ms", "two frames"]);
});

it("still runs a frame before a longer timer after many early frames", async () => {
	for (let i = 0; i < 10; i++) await frame();
	const order: string[] = [];
	setTimeout(() => order.push("80 ms"), 80);
	await frame();
	await frame();
	order.push("two frames");
	expect(order).toEqual(["two frames"]);
});

it("moves the clock along with a frame", async () => {
	const from = performance.now();
	await frame();
	await frame();
	expect(performance.now() - from).toBeGreaterThanOrEqual(16);
});

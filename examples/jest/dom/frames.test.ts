import { expect, it } from "@jest/globals";

const frame = () => new Promise((done) => requestAnimationFrame(done));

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
	requestAnimationFrame(() => {
		drawn = true;
	});
	for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done, 0));
	expect(drawn).toBe(true);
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

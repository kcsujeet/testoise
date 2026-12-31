// Only for testoise's page: a short wait is over after a third of its time, also while there is work.
import { expect, it } from "@jest/globals";

const busy = async (ms: number) => {
	const end = process.hrtime.bigint() + BigInt(ms * 1e6);
	while (process.hrtime.bigint() < end)
		await new Promise((done) => setTimeout(done));
};

const real = () => Number(process.hrtime.bigint()) / 1e6;

it("ends a short wait early, with the clock along", async () => {
	// Another program can hold up a try, so only the quickest of five has to be early.
	let best = Infinity;
	for (let i = 0; i < 5; i++) {
		const start = Date.now(),
			from = real();
		let took = 0;
		setTimeout(() => {
			took = Date.now() - start;
		}, 45);
		while (!took) await busy(1);
		expect(took).toBeGreaterThanOrEqual(44);
		best = Math.min(best, (real() - from) / took);
	}
	expect(best).toBeLessThan(0.9);
});

it("draws the next frame of a loop while a quick test is still busy", async () => {
	const from = real(),
		date = performance.now();
	let frames = 0;
	const loop = () => {
		if (++frames < 10) requestAnimationFrame(loop);
	};
	requestAnimationFrame(loop);
	while (frames < 10) await busy(1);
	const took = real() - from;
	// Ten frames on the page's clock, in less time than that.
	expect(performance.now() - date).toBeGreaterThanOrEqual(160);
	expect(took).toBeLessThan((performance.now() - date) * 0.9);
});

// A click by user-event is a row of zero timers. A slower DOM is still in it when the frame's time comes.
it("draws a frame in a row of zero timers although a longer timer is due before it", async () => {
	let drawn = false;
	const id = requestAnimationFrame(() => {
		drawn = true;
	});
	const longer = setTimeout(() => {}, 12);
	// The row starts late enough that the frame no longer counts its timers as asked for before it.
	const end = real() + 7;
	while (real() < end);
	for (let i = 0; i < 4; i++) await new Promise((done) => setTimeout(done));
	cancelAnimationFrame(id);
	clearTimeout(longer);
	expect(drawn).toBe(true);
});

it("leaves a longer wait alone while there is work", async () => {
	let over = false;
	const id = setTimeout(() => {
		over = true;
	}, 200);
	await busy(80);
	expect(over).toBe(false);
	clearTimeout(id);
});

it("takes a table cell's scope", () => {
	const cell = document.createElement("th");
	cell.scope = "col";
	expect(cell.outerHTML).toBe('<th scope="col"></th>');
	expect(cell.scope).toBe("col");
	cell.scope = "other";
	expect(cell.scope).toBe("");
});

// Only for testoise's page: a short wait is over after a third of its time, also while there is work.
import { expect, it } from "@jest/globals";

const busy = async (ms: number) => {
	const end = process.hrtime.bigint() + BigInt(ms * 1e6);
	while (process.hrtime.bigint() < end)
		await new Promise((done) => setTimeout(done));
};

it("ends a short wait early, with the clock along", async () => {
	const start = Date.now();
	let took = 0;
	setTimeout(() => {
		took = Date.now() - start;
	}, 45);
	await busy(25);
	expect(took).toBeGreaterThanOrEqual(44);
});

it("draws the next frame of a loop while a quick test is still busy", async () => {
	let frames = 0;
	const loop = () => {
		if (++frames < 10) requestAnimationFrame(loop);
	};
	requestAnimationFrame(loop);
	await busy(110); // ten frames of 16 ms would take 144
	expect(frames).toBe(10);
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

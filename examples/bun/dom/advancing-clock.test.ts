// A faked clock with `shouldAdvanceTime` goes on by itself. It does not make a test sit out the time in between.
import { afterEach, expect, jest, test, vi } from "bun:test";
import { vi as other } from "vitest";

const later = setTimeout,
	real = Bun.nanoseconds,
	turn = setImmediate;
const FAKED = ["setTimeout", "clearTimeout", "setInterval", "Date"];
afterEach(() => {
	for (const api of [jest, vi, other] as any[]) api.useRealTimers();
});
for (const [name, api] of Object.entries({ jest, vi, "vitest's vi": other }))
	test(`${name}: fifty waits do not take fifty steps of the clock`, async () => {
		(api as any).useFakeTimers({ shouldAdvanceTime: true, toFake: FAKED });
		const from = real(),
			date = Date.now();
		for (let i = 0; i < 50; i++) await new Promise((ok) => setTimeout(ok, 0));
		expect(Date.now() - date).toBeGreaterThanOrEqual(50);
		expect((real() - from) / 1e6).toBeLessThan(500); // 50 steps of 20 ms are 1000
	});
test("work that is under way comes before the next step", async () => {
	vi.useFakeTimers({ shouldAdvanceTime: true, toFake: FAKED } as any);
	const seen: string[] = [];
	setTimeout(() => seen.push("clock"), 20);
	await new Promise<void>((ok) => turn(() => turn(() => turn(() => ok()))));
	seen.push("work");
	await new Promise((ok) => setTimeout(ok, 40));
	expect(seen).toEqual(["work", "clock"]);
});
test("advanceTimeDelta is the size of a step", async () => {
	vi.useFakeTimers({
		shouldAdvanceTime: true,
		advanceTimeDelta: 100,
		toFake: FAKED,
	} as any);
	const date = Date.now();
	await new Promise((ok) => setTimeout(ok, 5));
	expect(Date.now() - date).toBe(100);
});
test("without shouldAdvanceTime it stands", async () => {
	vi.useFakeTimers({ toFake: FAKED } as any);
	const date = Date.now();
	await new Promise((ok) => later(ok, 60));
	expect(Date.now()).toBe(date);
});

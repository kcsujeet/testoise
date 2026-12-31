// Fake timers wait with the timers they found when they were made, and `useRealTimers` puts those back:
// both have to be the page's clock's, on which nobody sits idle.
import { expect, jest, test } from "@jest/globals";

const afterwards = async (legacyFakeTimers: boolean) => {
	jest.useFakeTimers({ legacyFakeTimers });
	let ran = 0;
	for (let i = 0; i < 200; i++) setTimeout(() => ran++, i * 5);
	if (legacyFakeTimers) jest.advanceTimersByTime(1000);
	else await jest.advanceTimersByTimeAsync(1000);
	expect(ran).toBe(200);
	jest.useRealTimers();
	const real = process.hrtime.bigint,
		from = real(),
		date = Date.now();
	await new Promise((done) => setTimeout(done, 1000));
	expect(Date.now() - date).toBeGreaterThanOrEqual(1000);
	if (!(globalThis as any).__realTime)
		expect(Number(real() - from) / 1e6).toBeLessThan(900);
};

test("the page's clock stands again after fake timers", () =>
	afterwards(false));
test("and after the older ones", () => afterwards(true));

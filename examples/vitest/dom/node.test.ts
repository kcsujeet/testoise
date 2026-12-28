// What Node itself offers stays, and a real request is waited for before the clock jumps.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it, vi } from "vitest";

vi.mock("vue", () => ({ version: "mocked" }));

it("mocks an installed package", async () => {
	expect((await import("vue")).version).toBe("mocked");
});

it("keeps Node's own globals", () => {
	expect(structuredClone({ a: [1] })).toEqual({ a: [1] });
	expect(typeof ReadableStream).toBe("function");
});

it("lets a slow answer win from a longer limit", async () => {
	const server = http.createServer((_, answer) => {
		answer.write("a");
		setTimeoutReal(() => answer.end("b"), 80);
	});
	await new Promise<void>((done) => server.listen(0, done));
	const { port } = server.address() as AddressInfo;
	const limit = new Promise((done) => setTimeout(() => done("too late"), 2000));
	const answer = fetch(`http://localhost:${port}`).then((r) => r.text());
	expect(await Promise.race([answer, limit])).toBe("ab");
	server.close();
});
// The server is not part of the page, so it keeps real time.
const setTimeoutReal = (f: () => void, ms: number) => {
	const end = process.hrtime.bigint() + BigInt(ms * 1e6);
	const look = () =>
		process.hrtime.bigint() < end ? void setImmediate(look) : f();
	look();
};

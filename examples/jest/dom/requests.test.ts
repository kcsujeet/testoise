import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";

let server: Server, base: string;
const seen: string[] = [];
beforeAll(async () => {
	server = createServer((q, r) => {
		seen.push(`${q.method} ${q.url}`);
		const open = { "Access-Control-Allow-Origin": "*" };
		if (q.url === "/closed") return r.end("secret");
		if (q.url === "/slow") return;
		if (q.method === "OPTIONS") {
			r.writeHead(204, {
				...open,
				"Access-Control-Allow-Headers": "content-type, x-mine",
				"Access-Control-Allow-Methods": "PUT",
			});
			return r.end();
		}
		if (q.url === "/move") {
			r.writeHead(302, { ...open, Location: "/json" });
			return r.end();
		}
		if (q.url === "/json") {
			r.writeHead(200, {
				...open,
				"Content-Type": "application/json",
				"Content-Encoding": "gzip",
				"X-Hidden": "1",
			});
			return r.end(gzipSync('{"a":"é"}'));
		}
		let body = "";
		q.on("data", (d) => {
			body += d;
		});
		q.on("end", () => {
			r.writeHead(q.url === "/missing" ? 404 : 200, {
				...open,
				"Content-Type": "text/plain",
			});
			r.end(`${q.method} ${q.headers["content-type"]} ${body}`);
		});
	});
	await new Promise<void>((done) => server.listen(0, done));
	base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
	server.closeAllConnections();
	server.close();
});

const ask = (
	path: string,
	{
		method = "GET",
		body,
		before,
	}: {
		method?: string;
		body?: any;
		before?: (x: XMLHttpRequest) => void;
	} = {},
) =>
	new Promise<{ x: XMLHttpRequest; events: string[] }>((done) => {
		const x = new XMLHttpRequest(),
			events: string[] = [];
		for (const k of ["loadstart", "load", "error", "timeout", "abort"])
			x.addEventListener(k, () => events.push(k));
		x.onloadend = () => done({ x, events });
		x.open(method, base + path);
		before?.(x);
		x.send(body);
	});

describe("XMLHttpRequest", () => {
	it("reads an answer", async () => {
		const { x, events } = await ask("/json", {
			before: (x) => {
				x.responseType = "json";
			},
		});
		expect(events).toEqual(["loadstart", "load"]);
		expect([x.status, x.statusText, x.readyState]).toEqual([200, "OK", 4]);
		expect(x.response).toEqual({ a: "é" });
		expect(x.getResponseHeader("Content-Type")).toBe("application/json");
		expect(x.getResponseHeader("X-Hidden")).toBeNull();
	});

	it("sends text and forms", async () => {
		const text = await ask("/echo", { method: "POST", body: "hi" });
		expect(text.x.responseText).toBe("POST text/plain;charset=UTF-8 hi");
		const query = await ask("/echo", {
			method: "POST",
			body: new URLSearchParams({ a: "1" }),
		});
		expect(query.x.responseText).toMatch(/ a=1$/);
		const form = new FormData();
		form.append("name", "value");
		const sent = await ask("/echo", { method: "POST", body: form });
		expect(sent.x.responseText).toMatch(
			/^POST multipart\/form-data; ?boundary=[\s\S]*name="name"\r\n\r\nvalue/,
		);
	});

	it("follows a move and hands on a 404", async () => {
		const moved = await ask("/move");
		expect(moved.x.responseURL).toBe(`${base}/json`);
		const missing = await ask("/missing");
		expect([missing.x.status, missing.events]).toEqual([
			404,
			["loadstart", "load"],
		]);
	});

	it("asks another origin first, and stays out when not allowed", async () => {
		seen.length = 0;
		const put = await ask("/echo", {
			method: "PUT",
			body: "{}",
			before: (x) => {
				x.setRequestHeader("Content-Type", "application/json");
				x.setRequestHeader("X-Mine", "1");
			},
		});
		expect(put.x.responseText).toBe("PUT application/json {}");
		expect(seen).toEqual(["OPTIONS /echo", "PUT /echo"]);
		const closed = await ask("/closed");
		expect([closed.x.status, closed.x.responseText, closed.events]).toEqual([
			0,
			"",
			["loadstart", "error"],
		]);
	});

	it("gives up in time, or when told", async () => {
		const late = await ask("/slow", {
			before: (x) => {
				x.timeout = 60;
			},
		});
		expect(late.events).toEqual(["loadstart", "timeout"]);
		const stopped = await ask("/slow", {
			before: (x) => {
				setTimeout(() => x.abort(), 60);
			},
		});
		expect(stopped.events).toEqual(["loadstart", "abort"]);
		expect(stopped.x.readyState).toBe(0);
	});
});

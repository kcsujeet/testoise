// XMLHttpRequest, sent with Node's own http: what stands in for the network in a test (nock, msw) stands in there.
import { serialize } from "./elements.js";

const g = globalThis as any;
const FORBIDDEN =
	/^(accept-charset|accept-encoding|access-control-.*|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|set-cookie|te|trailer|transfer-encoding|upgrade|via|proxy-.*|sec-.*)$/i;
const SIMPLE = /^(accept|accept-language|content-language|content-type)$/i;
const SIMPLE_TYPE =
	/^(application\/x-www-form-urlencoded|multipart\/form-data|text\/plain)(;|$)/i;
// What another origin may read without being told so.
const READABLE =
	/^(cache-control|content-language|content-length|content-type|expires|last-modified|pragma)$/i;

type Answer = {
	status: number;
	statusText: string;
	headers: Record<string, string>;
	body: Buffer;
	url: string;
};

const unzip = (type: string | undefined, body: Buffer): Buffer => {
	const { zlib } = g.__http;
	if (!body.length) return body;
	if (type === "gzip" || type === "x-gzip") return zlib.gunzipSync(body);
	if (type === "deflate") return zlib.inflateSync(body);
	if (type === "br") return zlib.brotliDecompressSync(body);
	return body;
};

class XMLHttpRequestEventTarget extends g.EventTarget {
	onloadstart: any = null;
	onprogress: any = null;
	onabort: any = null;
	onerror: any = null;
	onload: any = null;
	ontimeout: any = null;
	onloadend: any = null;
}
// Says to the dispatcher that the `on…` properties here are handlers.
(XMLHttpRequestEventTarget.prototype as any)._handlers = true;
class XMLHttpRequestUpload extends XMLHttpRequestEventTarget {}

class XMLHttpRequest extends XMLHttpRequestEventTarget {
	static UNSENT = 0;
	static OPENED = 1;
	static HEADERS_RECEIVED = 2;
	static LOADING = 3;
	static DONE = 4;
	onreadystatechange: any = null;
	readyState = 0;
	timeout = 0;
	withCredentials = false;
	upload = new XMLHttpRequestUpload();
	_type = "";
	_method = "GET";
	_url: URL | null = null;
	_headers = new Map<string, [string, string]>();
	_answer: Answer | null = null;
	_mime: string | null = null;
	_made: any;
	_sent = false;
	_request: any = null;
	_timer: any;
	_open = false; // counted as a request that is out

	open(method: string, url: string, async = true) {
		if (!async)
			throw new g.DOMException(
				"testoise: only asynchronous requests are supported.",
				"NotSupportedError",
			);
		this._stop();
		this._method = /^(get|post|put|delete|head|options)$/i.test(method)
			? method.toUpperCase()
			: String(method);
		try {
			this._url = new URL(String(url), g.location.href);
		} catch {
			throw new g.DOMException("Invalid URL", "SyntaxError");
		}
		this._headers.clear();
		this._answer = null;
		this._made = undefined;
		this._sent = false;
		this._to(1);
	}
	setRequestHeader(name: string, value: string) {
		if (this.readyState !== 1 || this._sent)
			throw new g.DOMException(
				"The object's state must be OPENED.",
				"InvalidStateError",
			);
		name = String(name);
		if (FORBIDDEN.test(name)) return;
		const k = name.toLowerCase(),
			had = this._headers.get(k);
		value = String(value).trim();
		this._headers.set(k, [name, had ? `${had[1]}, ${value}` : value]);
	}
	send(body: any = null) {
		if (this.readyState !== 1 || this._sent)
			throw new g.DOMException(
				"The object's state must be OPENED.",
				"InvalidStateError",
			);
		this._sent = true;
		if (/^(GET|HEAD)$/.test(this._method)) body = null;
		this._count(true);
		this._tell("loadstart");
		if (body !== null) this._tell("loadstart", 0, 0, this.upload);
		if (this.timeout > 0)
			this._timer = g.setTimeout(() => this._fail("timeout"), this.timeout);
		const run = (this._request = { gone: false, now: null as any });
		this._go(run, body).then(
			(a) => run.gone || this._done(a),
			(e) => {
				if (run.gone) return;
				g.jsdom?.window?._virtualConsole?.emit?.("jsdomError", e);
				this._fail("error");
			},
		);
	}
	abort() {
		if (this._sent && this.readyState !== 4) this._fail("abort");
		if (this.readyState === 4) {
			this.readyState = 0;
			this._answer = null;
		}
	}
	overrideMimeType(type: string) {
		this._mime = String(type);
	}
	getResponseHeader(name: string) {
		return this._answer?.headers[String(name).toLowerCase()] ?? null;
	}
	getAllResponseHeaders() {
		return Object.entries(this._answer?.headers ?? {})
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.map(([k, v]) => `${k}: ${v}\r\n`)
			.join("");
	}
	get status() {
		return this._answer?.status ?? 0;
	}
	get statusText() {
		return this._answer?.statusText ?? "";
	}
	get responseURL() {
		return this._answer?.url ?? "";
	}
	get responseType() {
		return this._type;
	}
	set responseType(v: string) {
		if (this.readyState > 2)
			throw new g.DOMException(
				"The response type cannot be set once the response is loading.",
				"InvalidStateError",
			);
		if (/^(|arraybuffer|blob|document|json|text)$/.test(v)) this._type = v;
	}
	get responseText() {
		if (this._type !== "" && this._type !== "text")
			throw new g.DOMException(
				"The response is not text.",
				"InvalidStateError",
			);
		return this._text();
	}
	get responseXML() {
		if (this._type !== "" && this._type !== "document")
			throw new g.DOMException(
				"The response is not a document.",
				"InvalidStateError",
			);
		if (this.readyState !== 4 || !this._answer) return null;
		const type = (this._mime ?? this.getResponseHeader("content-type") ?? "")
			.split(";")[0]!
			.trim();
		if (type === "text/html")
			return this._type === "document"
				? (this._made ??= new g.DOMParser().parseFromString(this._text(), type))
				: null;
		return /^((text|application)\/xml|.*\+xml)$/.test(type)
			? (this._made ??= new g.DOMParser().parseFromString(
					this._text(),
					"text/xml",
				))
			: null;
	}
	get response() {
		if (this._type === "" || this._type === "text") return this._text();
		if (this.readyState !== 4 || !this._answer) return null;
		if (this._type === "document") return this.responseXML;
		if (this._made !== undefined) return this._made;
		const { body } = this._answer;
		if (this._type === "json") {
			try {
				return (this._made = g.JSON.parse(this._text()));
			} catch {
				return null;
			}
		}
		if (this._type === "arraybuffer") {
			this._made = new g.ArrayBuffer(body.length);
			new g.Uint8Array(this._made).set(body);
			return this._made;
		}
		return (this._made = new g.Blob([body], {
			type: this._mime ?? this.getResponseHeader("content-type") ?? "",
		}));
	}

	_text() {
		if (this.readyState < 3 || !this._answer) return "";
		const charset = /charset=["']?([\w-]+)/i.exec(
			this._mime ?? this.getResponseHeader("content-type") ?? "",
		)?.[1];
		try {
			return new TextDecoder(charset ?? "utf-8").decode(this._answer.body);
		} catch {
			return new TextDecoder().decode(this._answer.body);
		}
	}
	_to(state: number) {
		this.readyState = state;
		this.dispatchEvent(new g.Event("readystatechange"));
	}
	_tell(type: string, loaded = 0, total = 0, on: any = this) {
		on.dispatchEvent(
			new g.ProgressEvent(type, {
				lengthComputable: total > 0,
				loaded,
				total,
			}),
		);
	}
	_count(out: boolean) {
		if (this._open === out) return;
		this._open = out;
		g.__requestOut?.(out ? 1 : -1);
	}
	_stop() {
		if (this._request) {
			this._request.gone = true;
			this._request.now?.destroy();
			this._request = null;
		}
		g.clearTimeout(this._timer);
		this._count(false);
	}
	_fail(type: string) {
		this._stop();
		this._sent = false;
		this._answer = null;
		this._to(4);
		this._tell(type, 0, 0, this.upload);
		this._tell("loadend", 0, 0, this.upload);
		this._tell(type);
		this._tell("loadend");
	}
	_done(a: Answer) {
		const n = a.body.length,
			total = +(a.headers["content-length"] ?? 0);
		this._stop();
		this._answer = a;
		this._to(2);
		if (n) {
			this._to(3);
			this._tell("progress", n, total);
		}
		// A listener may have started the next request, or called abort().
		if (this._answer !== a) return;
		this._sent = false;
		this._to(4);
		this._tell("load", n, total);
		this._tell("loadend", n, total);
	}

	async _go(run: any, body: any): Promise<Answer> {
		let url = this._url!;
		const headers: Record<string, string> = {},
			has = (k: string) => this._headers.has(k);
		for (const [k, v] of this._headers.values()) headers[k] = v;
		let data: Uint8Array | null = null;
		if (body !== null && body !== undefined) {
			let type = "text/plain;charset=UTF-8";
			if (body.nodeType) {
				type =
					body.contentType === "text/html"
						? "text/html;charset=UTF-8"
						: "application/xml;charset=UTF-8";
				data = Buffer.from(serialize(body));
			} else if (typeof body === "string") data = Buffer.from(body);
			else {
				// A form, a blob, bytes or a query: Response knows how each is written.
				const r = new g.__http.Response(body);
				type = r.headers.get("content-type") ?? "";
				data = Buffer.from(await r.arrayBuffer());
			}
			if (type && !has("content-type")) headers["Content-Type"] = type;
			headers["Content-Length"] = String(data!.length);
		}
		if (!has("accept")) headers.Accept = "*/*";
		headers["User-Agent"] = g.navigator.userAgent;
		headers["Accept-Language"] = "en";
		headers["Accept-Encoding"] = "gzip, deflate";
		headers.Referer = g.location.href;

		const home = g.location.origin;
		let method = this._method,
			away = false;
		for (let hops = 0; ; hops++) {
			if (url.protocol === "data:" || url.protocol === "blob:") {
				const r = await g.__http.fetch(url.href);
				return {
					status: 200,
					statusText: "OK",
					headers: Object.fromEntries(r.headers),
					body: Buffer.from(await r.arrayBuffer()),
					url: url.href,
				};
			}
			if (!/^https?:$/.test(url.protocol))
				throw new Error(`Cannot request ${url.href}`);
			away ||= url.origin !== home;
			if (away) headers.Origin = home;
			else if (!/^(GET|HEAD)$/.test(method)) headers.Origin = home;
			if (
				(!away || this.withCredentials) &&
				url.hostname === g.location.hostname
			) {
				const c = g.document.cookie;
				if (c) headers.Cookie = c;
			}
			const special = [...this._headers.keys()].filter(
				(k) =>
					!SIMPLE.test(k) ||
					(k === "content-type" && !SIMPLE_TYPE.test(this._headers.get(k)![1])),
			);
			if (away && (special.length || !/^(GET|HEAD|POST)$/.test(method))) {
				const ok = await this._ask(run, url, "OPTIONS", null, {
					Origin: home,
					"Access-Control-Request-Method": method,
					...(special.length && {
						"Access-Control-Request-Headers": special.sort().join(","),
					}),
				});
				this._allowed(ok, home);
				const may = (h: string) =>
					(ok.headers[h] ?? "").toLowerCase().split(/\s*,\s*/);
				const names = may("access-control-allow-headers"),
					star = !this.withCredentials && names.includes("*");
				if (ok.status < 200 || ok.status > 299)
					throw new Error(
						"Response for preflight has invalid HTTP status code",
					);
				const no = special.find((k) => !star && !names.includes(k));
				if (no)
					throw new Error(
						`Headers ${no} forbidden: not allowed by Access-Control-Allow-Headers`,
					);
				const methods = may("access-control-allow-methods");
				if (
					!/^(GET|HEAD|POST)$/.test(method) &&
					!methods.includes(method.toLowerCase()) &&
					!(methods.includes("*") && !this.withCredentials)
				)
					throw new Error(`Method ${method} is not allowed by preflight`);
			}
			const a = await this._ask(run, url, method, data, headers);
			if (away) this._allowed(a, home);
			const to = /^30[12378]$/.test(String(a.status)) && a.headers.location;
			if (!to) {
				if (away) {
					const shown = (a.headers["access-control-expose-headers"] ?? "")
						.toLowerCase()
						.split(/\s*,\s*/);
					for (const k of Object.keys(a.headers))
						if (
							!READABLE.test(k) &&
							!shown.includes(k) &&
							(!shown.includes("*") || this.withCredentials)
						)
							delete a.headers[k];
				}
				delete a.headers["set-cookie"];
				return a;
			}
			if (hops === 20) throw new Error("Too many redirects");
			url = new URL(to, url);
			if (a.status === 303 || (a.status < 303 && method === "POST")) {
				method = method === "HEAD" ? "HEAD" : "GET";
				data = null;
				delete headers["Content-Length"];
				delete headers["Content-Type"];
			}
		}
	}
	_allowed(a: Answer, home: string) {
		const who = a.headers["access-control-allow-origin"];
		if (who !== home && (who !== "*" || this.withCredentials))
			throw new Error(`Cross origin ${home} forbidden`);
		if (
			this.withCredentials &&
			a.headers["access-control-allow-credentials"] !== "true"
		)
			throw new Error("Credentials forbidden");
	}
	_ask(
		run: any,
		url: URL,
		method: string,
		data: Uint8Array | null,
		headers: Record<string, string>,
	) {
		return new Promise<Answer>((done, failed) => {
			if (run.gone) return;
			const { http, https } = g.__http;
			const r = (run.now = (url.protocol === "https:" ? https : http).request(
				url.href,
				{ method, headers },
				(res: any) => {
					const parts: Buffer[] = [];
					res.on("data", (d: any) => parts.push(Buffer.from(d)));
					res.on("error", failed);
					res.on("end", () => {
						const own: Record<string, string> = {};
						for (const [k, v] of Object.entries<any>(res.headers))
							own[k] = Array.isArray(v) ? v.join(", ") : String(v);
						if (own["set-cookie"] && url.origin === g.location.origin)
							for (const c of [res.headers["set-cookie"]].flat())
								if (!/;\s*httponly/i.test(c)) g.document.cookie = c;
						try {
							done({
								status: res.statusCode,
								statusText: res.statusMessage ?? "",
								headers: own,
								body: unzip(own["content-encoding"], Buffer.concat(parts)),
								url: url.href.split("#")[0]!,
							});
						} catch (e) {
							failed(e);
						}
					});
				},
			));
			r.on("error", failed);
			if (data) r.write(data);
			r.end();
		});
	}
}
for (const [k, value] of Object.entries({
	UNSENT: 0,
	OPENED: 1,
	HEADERS_RECEIVED: 2,
	LOADING: 3,
	DONE: 4,
}))
	Object.defineProperty(XMLHttpRequest.prototype, k, {
		value,
		enumerable: true,
	});

for (const [k, value] of Object.entries({
	XMLHttpRequestEventTarget,
	XMLHttpRequestUpload,
	XMLHttpRequest,
}))
	Object.defineProperty(g, k, { configurable: true, writable: true, value });

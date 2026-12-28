// What the engine's number formatters wrote, kept between runs: (locales, options, value) -> parts. It is a function of those
// and of the engine with its language data, so a table made by the same engine says what the engine would say.
// The page asks (testoise src/dom/grouping.ts). A file that is damaged, or made by another engine, is left alone.
import {
	appendFileSync,
	readdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { release } from "node:os";

// One engine: versions, the system (on macOS its language library comes with it), the default locale, the language data
// named by the environment, and what a few formats come out as.
const identity = () => {
	const v = process.versions as Record<string, string>;
	const probes = ["en", "de-CH", "ar-EG", "hi-IN", "ja", undefined].flatMap(
		(l) =>
			[
				{},
				{ style: "currency", currency: "EUR", currencyDisplay: "name" },
				{ notation: "compact", compactDisplay: "long" },
				{ style: "unit", unit: "day", unitDisplay: "long" },
			].map((o) => new Intl.NumberFormat(l, o as any).format(1234567.5)),
	);
	return String(
		Bun.hash(
			JSON.stringify([
				4 /* raise when what is stored or how it is made changes */,
				v.bun,
				v.webkit,
				v.node,
				v.icu,
				v.unicode,
				process.platform,
				process.arch,
				release(),
				new Intl.NumberFormat().resolvedOptions().locale,
				process.env.ICU_DATA,
				process.env.NODE_ICU_DATA,
				probes,
			]),
		),
	);
};

// The file: a line of JSON, then 32-bit numbers (hash of each formatter's key in order, where each record starts, where each
// output starts), then the records (`key \n {"value": output number}`), then the outputs (`type \u0002 value \u0001 ...`).
type Table = {
	n: number;
	hashes: Uint32Array;
	at: Uint32Array;
	outAt: Uint32Array;
	records: Buffer;
	outputs: Buffer;
};
const hash = (s: string) => {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++)
		h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
	return h >>> 0;
};
const read = (
	file: string,
	id?: string,
): (Table & { id: string }) | undefined => {
	try {
		// mapped, not read: the copies share the pages and they are not counted as anybody's memory
		const map = Bun.mmap(file, { shared: true }),
			all = Buffer.from(map.buffer, map.byteOffset, map.byteLength),
			end = all.indexOf(10),
			head = JSON.parse(all.toString("utf8", 0, end));
		if (id !== undefined && head.id !== id) return;
		const body = all.subarray(end + 1);
		if (String(Bun.hash(body)) !== head.sum) return;
		const words = 3 * head.n + 2 + head.m - head.n;
		// (the first line is padded so that the numbers start at a multiple of 4)
		const buf =
				body.byteOffset % 4
					? body.buffer.slice(body.byteOffset, body.byteOffset + 4 * words)
					: body.buffer,
			from = body.byteOffset % 4 ? 0 : body.byteOffset;
		const hashes = new Uint32Array(buf, from, head.n),
			at = new Uint32Array(buf, from + 4 * head.n, head.n + 1),
			outAt = new Uint32Array(buf, from + 8 * head.n + 4, head.m + 1);
		const records = body.subarray(4 * words, 4 * words + at[head.n]!);
		return {
			id: head.id,
			n: head.n,
			hashes,
			at,
			outAt,
			records,
			outputs: body.subarray(4 * words + at[head.n]!),
		};
	} catch {
		return;
	}
};
const recordOf = (t: Table, key: string) => {
	const h = hash(key);
	let a = 0,
		b = t.n;
	while (a < b) {
		const m = (a + b) >> 1;
		if (t.hashes[m]! < h) a = m + 1;
		else b = m;
	}
	// (the whole key is compared: a hash says where to look, not what is there)
	for (; a < t.n && t.hashes[a] === h; a++) {
		const text = t.records.toString("utf8", t.at[a]!, t.at[a + 1]!),
			end = text.indexOf("\n");
		if (end === key.length && text.startsWith(key))
			return JSON.parse(text.slice(end + 1)) as Record<string, number>;
	}
};
const output = (t: Table, i: number) =>
	t.outputs.toString("utf8", t.outAt[i]!, t.outAt[i + 1]!);
const parts = (text: string) =>
	text.split("\u0001").map((p) => {
		const i = p.indexOf("\u0002");
		return { type: p.slice(0, i), value: p.slice(i + 1) };
	});

// In the program: hands the page its lookup, and keeps what the engine had to be asked.
export const serve = (file: string, dir: string) => {
	const mode = process.env.TESTOISE_FORMATS;
	if (mode === "0") return () => {};
	const id = identity(),
		table = read(file, id),
		verify = mode === "verify";
	// Each output taken apart once; what is handed out is new every time, as the engine's is.
	const made = new Map<number, { type: string; value: string }[]>();
	const texts = new Map<number, string>(),
		OPTIONS = "?options",
		LOCALE = "?locale";
	const has = (o: any, v: string): boolean =>
		Object.prototype.hasOwnProperty.call(o, v);
	const fresh = (i: number) => {
		let m = made.get(i);
		if (!m) made.set(i, (m = parts(output(table!, i))));
		const out = new Array(m.length);
		for (let j = 0; j < m.length; j++)
			out[j] = { type: m[j]!.type, value: m[j]!.value };
		return out as { type: string; value: string }[];
	};
	let news = new Map<string, Record<string, string>>(),
		stats = { hits: 0, asked: 0 };
	// A file makes the same formatter again and again: its record is read from the table once.
	const records = new Map<string, Record<string, number> | undefined>();
	(globalThis as any)[Symbol.for("testoise.formats")] = {
		verify,
		find(key: string) {
			let found = records.get(key);
			if (found === undefined && table && !records.has(key))
				records.set(key, (found = recordOf(table, key)));
			let added = news.get(key);
			// More values than this: a formatter that is used that much is worth building.
			let room = 64;
			return {
				known: found !== undefined || added !== undefined,
				get(value: string) {
					const text = added?.[value];
					if (text !== undefined) {
						stats.hits++;
						return parts(text);
					}
					if (!found || !Object.prototype.hasOwnProperty.call(found, value))
						return;
					stats.hits++;
					return fresh(found[value]!);
				},
				// What `format` gives: the parts joined, once for each output.
				text(value: string | undefined) {
					if (value === undefined || !found || !has(found, value)) return;
					const i = found[value]!;
					let text = texts.get(i);
					if (text === undefined)
						texts.set(
							i,
							(text = parts(output(table!, i))
								.map((p) => p.value)
								.join("")),
						);
					stats.hits++;
					return text;
				},
				// What `resolvedOptions` gives: strings, numbers and booleans, the locale first. Kept in two halves: many locales share the second.
				options() {
					const of = (v: string) =>
							added?.[v] ??
							(found && has(found, v) ? output(table!, found[v]!) : undefined),
						rest = of(OPTIONS);
					return rest === undefined
						? undefined
						: (JSON.parse(
								`{"locale":${JSON.stringify(of(LOCALE))},${rest}`,
							) as Record<string, unknown>);
				},
				addOptions(o: Record<string, unknown>) {
					const { locale, ...rest } = o,
						text = JSON.stringify(rest).slice(1);
					if (
						Object.keys(o)[0] !== "locale" ||
						typeof locale !== "string" ||
						!Object.values(o).every(
							(v) =>
								typeof v === "string" ||
								typeof v === "boolean" ||
								Number.isFinite(v),
						)
					)
						return;
					if (!added)
						news.set(
							key,
							(added = Object.create(null) as Record<string, string>),
						);
					added[LOCALE] = locale;
					added[OPTIONS] = text;
				},
				add(value: string, made: { type: string; value: string }[]) {
					stats.asked++;
					if (!added)
						news.set(
							key,
							(added = Object.create(null) as Record<string, string>),
						);
					if (room-- <= 0) return;
					let text = "";
					for (let i = 0; i < made.length; i++)
						text +=
							(i ? "\u0001" : "") + made[i]!.type + "\u0002" + made[i]!.value;
					// (the engine cuts some digits of two halves apart: such text would not survive the file)
					if (text.isWellFormed()) added[value] = text;
				},
			};
		},
	};
	// What was learnt since the last call, to the journal (the memory it is in may be put back after this).
	return () => {
		if (process.env.FORMATS_SHOW)
			process.stderr.write(`FORMATS ${JSON.stringify(stats)}\n`);
		if (!news.size) return;
		let out = "";
		for (const [key, values] of news)
			out += JSON.stringify([key, values]) + "\n";
		const journal = `${dir}/formats-${process.pid}.log`;
		appendFileSync(journal, (Bun.file(journal).size ? "" : id + "\n") + out);
		news = new Map();
	};
};

// In the launcher, after the copies: the journals and the old table become the new one, newest first up to the limit.
export const merge = (file: string, dir: string) => {
	const names = readdirSync(dir).filter((n) => /^formats-\d+\.log$/.test(n));
	if (!names.length) return;
	const t0 = performance.now(),
		records = new Map<string, Record<string, string>>(),
		limit = 1e6 * +(process.env.TESTOISE_FORMATS_MB || 256);
	let id = "";
	for (const name of names) {
		const lines = readFileSync(`${dir}/${name}`, "utf8").split("\n");
		id = lines[0]!;
		for (let i = 1; i < lines.length; i++)
			if (lines[i]) {
				const [key, values] = JSON.parse(lines[i]!);
				const had = records.get(key);
				if (had) Object.assign(had, values);
				else records.set(key, Object.assign(Object.create(null), values));
			}
	}
	const outputs = new Map<string, number>(),
		texts: string[] = [],
		made: { h: number; text: string }[] = [];
	let size = 0;
	const number = (text: string) => {
		let i = outputs.get(text);
		if (i === undefined) {
			outputs.set(text, (i = texts.length));
			texts.push(text);
			size += text.length + 4;
		}
		return i;
	};
	const put = (key: string, values: Record<string, string>) => {
		if (size > limit) return;
		const ids: Record<string, number> = Object.create(null);
		for (const v in values) ids[v] = number(values[v]!);
		const text = key + "\n" + JSON.stringify(ids);
		size += text.length + 8;
		made.push({ h: hash(key), text });
	};
	const old = read(file, id);
	const added = [...records];
	// Too little to be worth writing the whole table again (a value that is new on every run, say).
	if (
		old &&
		Object.values(Object.fromEntries(records)).reduce(
			(n, v) => n + Object.keys(v).length,
			0,
		) < +(process.env.TESTOISE_FORMATS_MIN ?? 200)
	)
		return;
	if (old)
		for (let i = 0; i < old.n; i++) {
			const text = old.records.toString("utf8", old.at[i]!, old.at[i + 1]!),
				end = text.indexOf("\n"),
				key = text.slice(0, end),
				now = records.get(key);
			// (an old record of a formatter that learnt something: joined with it)
			if (now)
				for (const [v, o] of Object.entries(
					JSON.parse(text.slice(end + 1)) as Record<string, number>,
				))
					now[v] ??= output(old, o);
		}
	for (const [key, values] of added) put(key, values);
	if (old)
		for (let i = 0; i < old.n && size <= limit; i++) {
			const text = old.records.toString("utf8", old.at[i]!, old.at[i + 1]!),
				end = text.indexOf("\n"),
				key = text.slice(0, end);
			if (records.has(key)) continue;
			const values: Record<string, string> = Object.create(null);
			for (const [v, o] of Object.entries(
				JSON.parse(text.slice(end + 1)) as Record<string, number>,
			))
				values[v] = output(old, o);
			put(key, values);
		}
	made.sort((a, b) => a.h - b.h);
	const n = made.length,
		m = texts.length,
		words = new Uint32Array(3 * n + 2 + m - n);
	const rec = made.map((r) => Buffer.from(r.text)),
		out = texts.map((t) => Buffer.from(t));
	let at = 0;
	made.forEach((r, i) => {
		words[i] = r.h;
		words[n + i] = at;
		at += rec[i]!.length;
	});
	words[2 * n] = at;
	at = 0;
	out.forEach((b, i) => {
		words[2 * n + 1 + i] = at;
		at += b.length;
	});
	words[2 * n + 1 + m] = at;
	const body = Buffer.concat([Buffer.from(words.buffer), ...rec, ...out]);
	const tmp = `${file}.${process.pid}`;
	const head = JSON.stringify({ id, n, m, sum: String(Bun.hash(body)) });
	writeFileSync(
		tmp,
		Buffer.concat([
			Buffer.from(head + " ".repeat(3 - (head.length % 4)) + "\n"),
			body,
		]),
	);
	renameSync(tmp, file);
	console.log(
		`NOTE number formats kept: ${records.size} formatters learnt, ${n} in the table, ${(body.length / 1e6).toFixed(0)} MB, ${Math.round(performance.now() - t0)} ms`,
	);
};

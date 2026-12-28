// The page's own shortcuts, each against what is there without it.
import { expect, it } from "bun:test";
import { format, plugins } from "pretty-format";

const page = globalThis as any;

it.each([
	"en-US",
	"de-DE",
	"hi-IN",
	"ar-EG",
	"de-CH",
])("writes numbers without grouping as the engine does (%s)", (locale) => {
	for (const options of [
		{},
		{ style: "percent" },
		{ style: "currency", currency: "EUR" },
		{ minimumFractionDigits: 2 },
	]) {
		const formatter = new Intl.NumberFormat(locale, {
			...options,
			useGrouping: false,
		});
		for (const value of [
			0,
			-0,
			7,
			1234.5,
			-9876543.21,
			Number.NaN,
			12345678901234567890n,
		]) {
			const engine = value.toLocaleString(locale, {
				...options,
				useGrouping: false,
			});
			// more often than the twin is used for: the formatter's own takes over
			for (let i = 0; i < 2; i++)
				expect(formatter.format(value as number)).toBe(engine);
			expect(
				formatter
					.formatToParts(value as number)
					.map((part) => part.value)
					.join(""),
			).toBe(engine);
			expect(
				formatter.formatToParts(value as number).map((part) => part.type),
			).not.toContain("group");
		}
		expect(formatter.resolvedOptions().useGrouping).toBe(false);
	}
});

it("prints the start of a page as pretty-format does", () => {
	document.body.innerHTML =
		'<div id="a" class=\'q "x" \\\'><!-- note --><script>x()</script><style>a{}</style><p data-b="2" data-a="1">t &lt; u &gt; v</p><br><input value="v"></div>';
	const ignore = "script, style";
	const skip = {
		test: (node: any) =>
			node.nodeType === 8 || (node.nodeType === 1 && node.matches(ignore)),
		serialize: () => "",
	};
	for (const max of [1e6, 120, 40, 0]) {
		const printed = page.__printStart(document.body, max, ignore, false);
		const whole = format(document.body, {
			plugins: [
				{
					test: plugins.DOMElement.test,
					serialize: (node: any, ...rest: any[]) => {
						const children = [...node.childNodes].filter(
							(child) => !skip.test(child),
						);
						const seen =
							node.nodeType === 1
								? new Proxy(node, {
										get: (target, key) =>
											key === "childNodes" || key === "children"
												? children
												: Reflect.get(target, key, target),
									})
								: node;
						return (plugins.DOMElement.serialize as any)(seen, ...rest);
					},
				},
			],
		});
		const long = document.body.outerHTML.length > max;
		expect(printed).toBe(long ? `${whole.slice(0, max)}...` : whole);
	}
});

it("leaves a page it cannot print to the long way", () => {
	document.body.innerHTML = "<div __proto__=1></div>";
	expect(
		page.__printStart(document.body, 1000, "script, style", false),
	).toBeNull();
	document.body.innerHTML = "<my-element></my-element>";
	expect(
		page.__printStart(document.body, 1000, "script, style", false),
	).toBeNull();
});

it("looks things up anew after __forget, and keeps what still holds", () => {
	document.body.innerHTML =
		'<label for="one">First</label><input id="one" class="c">';
	const first = document.getElementById("one");
	page.__forget();
	expect(document.getElementById("one")).toBe(first);
	document.body.innerHTML =
		'<label for="one">Second</label><input id="one" class="d">';
	page.__forget();
	expect(document.getElementById("one")).not.toBe(first);
	expect(document.body.getElementsByClassName("d")).toHaveLength(1);
	expect(
		(document.getElementById("one") as HTMLInputElement).labels?.[0]
			?.textContent,
	).toBe("Second");
});

it("lets a wait that is added during a long one end first", async () => {
	const order: string[] = [];
	const long = new Promise<void>((done) =>
		setTimeout(() => (order.push("long"), done()), 4_000),
	);
	await new Promise((done) => setTimeout(done, 20));
	await new Promise<void>((done) =>
		setTimeout(() => (order.push("short"), done()), 2),
	);
	await long;
	expect(order).toEqual(["short", "long"]);
});

it("calls the listeners that were there when the event arrived", () => {
	const calls: string[] = [];
	const target = document.createElement("div");
	const late = () => calls.push("late");
	const second = () => calls.push("second");
	const first = () => {
		calls.push("first");
		target.addEventListener("go", late);
		target.removeEventListener("go", second);
	};
	target.addEventListener("go", first);
	target.addEventListener("go", first);
	target.addEventListener("go", second);
	target.addEventListener("go", () => calls.push("once"), { once: true });
	target.dispatchEvent(new Event("go"));
	expect(calls).toEqual(["first", "once"]);
	target.dispatchEvent(new Event("go"));
	expect(calls).toEqual(["first", "once", "first", "late"]);
});

test("a template writes its content, not the children script has put under it", () => {
	const t = document.createElement("template");
	t.appendChild(document.createTextNode("put here"));
	expect(t.outerHTML).toBe("<template></template>");
	t.innerHTML = "<b>in content</b>";
	expect(t.outerHTML).toBe("<template><b>in content</b></template>");
});

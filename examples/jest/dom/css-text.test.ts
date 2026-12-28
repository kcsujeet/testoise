import { expect, it } from "@jest/globals";

it("keeps a semicolon or a comment mark that is inside a CSS string", () => {
	document.body.innerHTML = "<p></p>";
	const p = document.querySelector("p")!;
	p.setAttribute(
		"style",
		'content: "a;b /* c */"; /* width: 1px; */ color: red',
	);
	expect(p.style.getPropertyValue("content")).toBe('"a;b /* c */"');
	expect(p.style.width).toBe("");
	expect(p.style.color).toBe("red");
	const s = document.head.appendChild(document.createElement("style"));
	s.textContent = 'a { content: "/* c */" } /* b { } */';
	const rules = s.sheet!.cssRules;
	expect(rules.length).toBe(1);
	expect((rules[0] as CSSStyleRule).style.getPropertyValue("content")).toBe(
		'"/* c */"',
	);
	s.remove();
});

it("gives a parsed document the doctype its text begins with", () => {
	const read = (html: string) =>
		new DOMParser().parseFromString(html, "text/html").doctype;
	expect(read("<!-- a --><!DOCTYPE html><p></p>")?.name).toBe("html");
	expect(read('<!doctype html PUBLIC "p" "s">')).toMatchObject({
		publicId: "p",
		systemId: "s",
	});
	expect(read("<p></p>")).toBeNull();
	expect(document.implementation.createHTMLDocument("x").doctype?.name).toBe(
		"html",
	);
});

it("closes a CSS block that the text leaves open", () => {
	const s = document.head.appendChild(document.createElement("style"));
	s.textContent = "@media screen { a { color: red; /* b: c; }";
	const media = s.sheet!.cssRules[0] as CSSMediaRule;
	expect((media.cssRules[0] as CSSStyleRule).style.color).toBe("red");
	s.remove();
});

it("takes what is written into <style> and <script> as text", () => {
	for (const tag of ["style", "script"]) {
		const e = document.createElement(tag);
		e.innerHTML = 'a::after { content: "<svg></svg>&amp;" }';
		expect(e.childNodes.length).toBe(1);
		expect(e.textContent).toBe('a::after { content: "<svg></svg>&amp;" }');
	}
});

it("drops a tag that the text ends inside of", () => {
	const d = document.createElement("div");
	for (const h of ["<p>1</p", '<p>1<b x="a', "<p>1</p><i"]) {
		d.innerHTML = h;
		expect(d.innerHTML).toBe("<p>1</p>");
	}
	d.innerHTML = "1 < 2 <";
	expect(d.textContent).toBe("1 < 2 <");
});

it("makes SVG elements from what is written into an SVG element", () => {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.innerHTML = "<circle></circle>";
	expect(svg.firstElementChild!.namespaceURI).toBe(svg.namespaceURI);
});

it("iterates a select, and writes a node as {} in JSON", () => {
	const s = document.createElement("select");
	s.innerHTML = "<option>a</option><option>b</option>";
	expect([...(s as any)].map((o) => o.text)).toEqual(["a", "b"]);
	expect(JSON.stringify([s])).toBe("[{}]");
});

it("finds on the window what is put on Window.prototype", () => {
	(Window.prototype as any).added = () => 1;
	expect((window as any).added()).toBe(1);
	expect(window instanceof Window).toBe(true);
	delete (Window.prototype as any).added;
});

it("puts plain text written into a <template> into its content", () => {
	const t = document.createElement("template");
	t.innerHTML = "plain";
	expect(t.content.textContent).toBe("plain");
	expect(t.childNodes.length).toBe(0);
});

it("replaces what a <template> holds, and copies it with the template", () => {
	const t = document.createElement("template");
	t.innerHTML = "<i>old</i>";
	t.innerHTML = '<template id="in">1<b></b></template>';
	const copy = document.importNode(t.content, true);
	expect(
		(copy.firstChild as HTMLTemplateElement).content.childNodes.length,
	).toBe(2);
	expect(t.content.childNodes.length).toBe(1);
});

it("lets the last of several marked options have a single choice, and resets it", () => {
	const form = document.createElement("form");
	form.innerHTML =
		"<select><option selected>a</option><option selected>b</option></select><select multiple><option selected>c</option></select>";
	const [one, many] = form.querySelectorAll("select");
	expect([...one!.options].map((o) => o.selected)).toEqual([false, true]);
	many!.options[0]!.selected = false;
	form.reset();
	expect(many!.options[0]!.selected).toBe(true);
});

it("tells of muting, trims the title and has no steps for a text field", () => {
	const audio = document.createElement("audio");
	let told = 0;
	audio.addEventListener("volumechange", () => told++);
	audio.muted = true;
	audio.muted = true;
	expect(told).toBe(1);
	document.title = "  a \n b ";
	expect(document.title).toBe("a b");
	expect(() => document.createElement("input").stepUp()).toThrow();
});

it("takes no children into text, and forgets the other choices of a select made single", () => {
	expect(() =>
		document.createTextNode("a").appendChild(document.createElement("b")),
	).toThrow("inserted");
	const d = document.createElement("div");
	d.innerHTML =
		"<select multiple><option selected>a</option><option selected>b</option></select>";
	const s = d.querySelector("select")!;
	s.multiple = false;
	s.multiple = true;
	expect([...s.options].map((o) => o.selected)).toEqual([false, true]);
});

it("leaves an empty style attribute after an empty cssText", () => {
	const d = document.createElement("div");
	d.style.cssText = "";
	expect(d.outerHTML).toBe('<div style=""></div>');
	d.setAttribute("style", "color: red");
	d.style.cssText = "";
	expect(d.getAttribute("style")).toBe("");
});

it("lets a test name the current target of an event on its way", () => {
	const d = document.createElement("div");
	d.innerHTML = "<button></button>";
	const b = d.firstChild as HTMLButtonElement;
	const click = new Event("click", { bubbles: true });
	b.addEventListener("click", () => {
		Object.defineProperty(click, "currentTarget", {
			configurable: true,
			get: () => d,
		});
	});
	d.addEventListener("click", () => {});
	b.dispatchEvent(click);
	expect(click.currentTarget).toBe(d);
});

// (Bun's runner fails a test for anything reported, so only the others can watch this one.)
("Bun" in globalThis ? it.skip : it)(
	"reports what an inline handler throws, rather than throwing it to the caller",
	() => {
		const d = document.createElement("div");
		d.innerHTML = '<button onclick="missing()"></button>';
		const errors: string[] = [];
		const tell = (e: ErrorEvent) => {
			errors.push(e.message);
			e.preventDefault();
		};
		window.addEventListener("error", tell);
		(d.firstChild as HTMLButtonElement).click();
		window.removeEventListener("error", tell);
		expect(errors.length).toBe(1);
	},
);

it("keeps the other sides when one side of a margin is taken away", () => {
	const d = document.createElement("div");
	d.style.margin = "10px";
	d.style.removeProperty("margin-top");
	expect(d.style.marginTop).toBe("");
	expect(d.style.marginLeft).toBe("10px");
	d.style.background = "blue";
	expect(d.style.backgroundColor).toBe("blue");
});

it("keeps the choice of a single select that is made to hold several", () => {
	const d = document.createElement("div");
	d.innerHTML =
		"<select><option selected>a</option><option selected>b</option></select>";
	const s = d.querySelector("select")!;
	s.multiple = true;
	expect([...s.options].map((o) => o.selected)).toEqual([false, true]);
});

it("appends when nothing is named to insert before", () => {
	const d = document.createElement("div");
	const i = document.createElement("i");
	d.insertBefore(i, undefined as unknown as null);
	i.remove();
	expect(d.firstChild).toBeNull();
});

it("writes a comment inside <style> as one, and keeps comments beside the body there", () => {
	const s = document.createElement("style");
	s.append("a", document.createComment("x"));
	expect(s.outerHTML).toBe("<style>a<!--x--></style>");
	const d = new DOMParser().parseFromString(
		"<html><head></head><!--a--><body>t</body><!--b--></html>",
		"text/html",
	);
	expect(d.documentElement.innerHTML).toBe(
		"<head></head><!--a--><body>t</body><!--b-->",
	);
});

it("reads a sheet's rules as a browser's object model lists them", () => {
	const s = document.createElement("style");
	s.textContent =
		".a { color: red; no-such-thing: 1; padding: 1px 2px; font-family: 'A B'; background-image: url(a.png); .b { color: blue } }";
	document.head.append(s);
	const rule = s.sheet!.cssRules[0] as CSSStyleRule;
	const names = Array.from(
		{ length: rule.style.length },
		(_, i) => rule.style[i],
	);
	expect(names).not.toContain("no-such-thing");
	expect(names).toContain("padding-left");
	expect(rule.style.getPropertyValue("padding-left")).toBe("2px");
	expect(rule.style.getPropertyValue("font-family")).toBe('"A B"');
	expect(rule.style.getPropertyValue("background-image")).toBe('url("a.png")');
	expect((rule as any).cssRules[0].selectorText).toBe(".b");
	s.remove();
});

it("computes a style from the sheets too, and lets no one write to it", () => {
	const s = document.createElement("style");
	s.textContent =
		"div { position: relative; top: 1px } #c1 { position: fixed; left: 2px }";
	const d = document.createElement("div");
	d.id = "c1";
	document.body.append(s, d);
	const computed = getComputedStyle(d);
	expect(computed.getPropertyValue("position")).toBe("fixed");
	expect(computed.getPropertyValue("top")).toBe("1px");
	d.style.position = "static";
	expect(getComputedStyle(d).getPropertyValue("position")).toBe("static");
	expect(() => computed.setProperty("top", "3px")).toThrow();
	computed.left = "9px";
	expect(computed.left).toBe("9px");
	expect(d.getAttribute("style")).toBe("position: static;");
	s.remove();
	d.remove();
});

it("decodes ASCII punctuation written by name", () => {
	const d = document.createElement("div");
	d.innerHTML = "<p>&ast;&lbrace;&rbrace;&lpar;&bsol;&grave;</p>";
	expect(d.textContent).toBe("*{}(\\`");
});

// What React's own tests found missing in the page.
import { afterEach, describe, expect, it, jest } from "@jest/globals";

const html = (h: string) => {
	const d = document.createElement("div");
	d.innerHTML = h;
	return d;
};

describe("lists", () => {
	it("are no arrays, so array methods on them fail here as in a browser", () => {
		const d = html("<p></p><p id='two'></p>");
		for (const l of [d.querySelectorAll("p"), d.children, d.childNodes]) {
			expect(Array.isArray(l)).toBe(false);
			expect((l as any).map).toBeUndefined();
			expect(l).toHaveLength(2);
			expect([...(l as any)]).toEqual([d.firstChild, d.lastChild]);
		}
		expect((d.children as any).forEach).toBeUndefined();
		expect(d.children.namedItem("two")).toBe(d.lastChild);
		const seen: Element[] = [];
		d.querySelectorAll("p").forEach((p) => {
			seen.push(p);
		});
		expect(seen).toHaveLength(2);
	});
});

describe("names", () => {
	it("says what an object is", () => {
		expect(String(document.createElement("div"))).toBe(
			"[object HTMLDivElement]",
		);
		expect(String(document.createElement("nonsense"))).toBe(
			"[object HTMLUnknownElement]",
		);
		expect(String(document)).toBe("[object Document]");
	});
});

describe("attributes", () => {
	it("keeps an empty style attribute after the last style is taken away", () => {
		const d = document.createElement("div");
		d.setAttribute("style", "color: red");
		d.style.color = "";
		expect(d.outerHTML).toBe('<div style=""></div>');
	});
	it("knows attributes by their namespace", () => {
		const x = "http://www.w3.org/1999/xlink";
		const a = html('<svg><image xlink:href="u"/></svg>').querySelector(
			"image",
		)!;
		expect(a.getAttributeNS(x, "href")).toBe("u");
		expect(a.getAttributeNS(null, "href")).toBeNull();
		a.setAttributeNS(x, "xlink:href", "v");
		expect(a.getAttribute("xlink:href")).toBe("v");
		a.removeAttributeNS(x, "href");
		expect(a.attributes).toHaveLength(0);
	});
	it("does not call a replaced setAttribute from its own setters", () => {
		const i = document.createElement("input");
		const spy = jest.spyOn(i, "setAttribute");
		i.type = "date";
		i.defaultValue = "2020-01-01";
		i.id = "a";
		expect(spy).not.toHaveBeenCalled();
	});
});

describe("forms", () => {
	it("finds fields by name", () => {
		const f = html(
			'<form><input name="a" value="1"><input type="radio" name="r" value="x"><input type="radio" name="r" value="y" checked></form>',
		).firstChild as HTMLFormElement;
		expect((f.elements as any).a.value).toBe("1");
		expect((f.elements as any).r.value).toBe("y");
		expect(f.elements.namedItem("none")).toBeNull();
	});
	it("keeps one radio button of a group checked when a name changes", () => {
		const f = html(
			'<form><input type="radio" name="a" checked><input type="radio" name="b" checked></form>',
		).firstChild as HTMLFormElement;
		const [a, b] = [...f.elements] as HTMLInputElement[];
		b!.name = "a";
		expect([a!.checked, b!.checked]).toEqual([false, true]);
	});
	it("does what a click does only for a mouse event", () => {
		const c = document.createElement("input");
		c.type = "checkbox";
		c.dispatchEvent(new Event("click"));
		expect(c.checked).toBe(false);
		c.dispatchEvent(new MouseEvent("click"));
		expect(c.checked).toBe(true);
	});
});

describe("parsing", () => {
	it("tidies line ends, null characters and the first line break of a <pre>", () => {
		expect(html("<p>a\r\nb\rc\0</p>").textContent).toBe("a\nb\nc");
		expect(html("<pre>\n\nx</pre>").textContent).toBe("\nx");
	});
	it("keeps the content of <noscript> as text", () => {
		expect(html("<noscript><p>x</p></noscript>").textContent).toBe("<p>x</p>");
	});
	it("writes a document into a frame", () => {
		const f = document.body.appendChild(document.createElement("iframe"));
		const d = f.contentDocument!;
		d.write("<!DOCTYPE html><html><body><div>hi</div></body></html>");
		d.close();
		expect(d.body.innerHTML).toBe("<div>hi</div>");
		expect(d.createTextNode("x").ownerDocument).toBe(d);
		f.remove();
	});
});

describe("scripts", () => {
	afterEach(() => {
		delete (window as any).ran;
	});
	it("runs one that code adds, not one that comes with innerHTML", () => {
		const d = document.body.appendChild(
			html("<script>window.ran = 'html'</script>"),
		);
		expect((window as any).ran).toBeUndefined();
		const s = document.createElement("script");
		s.textContent = "window.ran = document.currentScript.id";
		s.id = "mine";
		d.appendChild(s);
		expect((window as any).ran).toBe("mine");
		d.remove();
	});
});

it("joins text that stands next to each other", () => {
	const d = document.createElement("div");
	d.append("a", "", "b", document.createElement("i"), "c");
	d.normalize();
	expect(d.childNodes).toHaveLength(3);
	expect(d.firstChild!.nodeValue).toBe("ab");
});

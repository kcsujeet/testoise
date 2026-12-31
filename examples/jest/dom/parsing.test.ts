import { expect, it } from "@jest/globals";

const SVG = "http://www.w3.org/2000/svg",
	MATHML = "http://www.w3.org/1998/Math/MathML";

it("makes what is written into SVG and MathML part of them", () => {
	const svg = document.createElementNS(SVG, "svg");
	svg.innerHTML = "<g><foreignObject></foreignObject></g>";
	expect(svg.firstElementChild!.namespaceURI).toBe(SVG);
	const html = svg.firstElementChild!.firstElementChild!;
	html.innerHTML = "<p>a</p>";
	expect(html.firstElementChild).toBeInstanceOf(HTMLParagraphElement);
	const math = document.createElementNS(MATHML, "math");
	math.innerHTML = "<mi>x</mi>";
	expect(math.firstElementChild!.namespaceURI).toBe(MATHML);
});

it("knows the named characters of Latin-1", () => {
	const p = document.createElement("p");
	p.innerHTML = "&Eacute;&yuml;&nbsp;&times;&frac12;";
	expect(p.textContent).toBe("\u00c9\u00ff\u00a0\u00d7\u00bd");
});

it("reads !important in any case", () => {
	const p = document.createElement("p");
	p.setAttribute("style", "display: block !IMPORTANT");
	expect(p.style.display).toBe("block");
	expect(p.style.getPropertyPriority("display")).toBe("important");
});

it("makes a defined tag its element when written into an element off the page", () => {
	class Written extends HTMLElement {}
	customElements.define("x-written", Written);
	const off = document.createElement("div");
	off.innerHTML = "<p><x-written></x-written></p>";
	expect(off.querySelector("x-written")).toBeInstanceOf(Written);
});

it("settles promises between two timers due together", async () => {
	const order: string[] = [];
	await new Promise<void>((done) => {
		setTimeout(async () => {
			await null;
			await null;
			order.push("after the first");
		}, 10);
		setTimeout(() => {
			order.push("second");
			done();
		}, 10);
	});
	expect(order).toEqual(["after the first", "second"]);
});

it("leaves an onclick from a template alone, as jsdom does, until it is set again", () => {
	const g = globalThis as any,
		t = document.createElement("template"),
		click = (e: Element) => e.dispatchEvent(new MouseEvent("click"));
	g.clicks = 0;
	t.innerHTML = '<button onclick="clicks++">a</button>';
	const from = t.content.firstElementChild!;
	const copy = from.cloneNode(true) as Element;
	copy.setAttribute("onmouseover", "clicks++");
	document.body.append(copy);
	click(copy);
	copy.dispatchEvent(new MouseEvent("mouseover"));
	expect(g.clicks).toBe(0);
	expect(copy.getAttribute("onclick")).toBe("clicks++");
	click(document.importNode(from, true));
	expect(g.clicks).toBe(1);
	copy.setAttribute("onclick", "clicks += 10");
	click(copy);
	expect(g.clicks).toBe(11);
	copy.remove();
	delete g.clicks;
});

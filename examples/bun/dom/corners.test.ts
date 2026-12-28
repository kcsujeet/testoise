// Small things a page does that other projects' tests rely on.
import { expect, test } from "bun:test";

const g = globalThis as any;
const names = (n: any): any => [
	n.localName,
	n.namespaceURI.split("/").pop(),
	...[...n.children].map(names),
];

test("HTML begins again inside MathML and SVG integration points", () => {
	const d = g.document.createElement("div");
	d.innerHTML =
		'<math><annotation-xml encoding="text/html"><div></div><svg></svg></annotation-xml><mi><b></b></mi></math><svg><desc><p></p></desc></svg>';
	expect(names(d)).toEqual([
		"div",
		"xhtml",
		[
			"math",
			"MathML",
			["annotation-xml", "MathML", ["div", "xhtml"], ["svg", "svg"]],
			["mi", "MathML", ["b", "xhtml"]],
		],
		["svg", "svg", ["desc", "svg", ["p", "xhtml"]]],
	]);
});
test("a select set to nothing stays on nothing", () => {
	const s = g.document.createElement("select");
	s.innerHTML = "<option>a</option><option>b</option>";
	s.selectedIndex = -1;
	expect(s.selectedIndex).toBe(-1);
});
test("one side of a border set for all four", () => {
	const d = g.document.createElement("div");
	d.style.border = "1px solid green";
	expect(d.style.borderBottom).toBe("1px solid green");
});
test("!important is written out, as jsdom 30 does", () => {
	const d = g.document.createElement("div");
	d.style.setProperty("color", "red", "important");
	expect(d.style.cssText).toBe("color: red !important;");
});
test("a handler written as an attribute runs", () => {
	const d = g.document.createElement("div");
	g.__hits = [];
	d.setAttribute("onclick", "__hits.push(this.localName)");
	d.click();
	expect(g.__hits).toEqual(["div"]);
});
test("input.size", () => {
	const i = g.document.createElement("input");
	i.size = 100;
	expect(i.size).toBe(100);
	expect(() => (i.size = 0)).toThrow();
});
test("a custom element keeps fields of any name, and its prototype says what every element has", () => {
	class Own extends g.HTMLElement {
		static observedAttributes = ["x"];
		_def = { mine: 1 };
		_dirty = true;
		seen: string[] = [];
		connectedCallback() {
			this.seen.push("on");
		}
		attributeChangedCallback() {
			this.seen.push("x");
		}
	}
	g.customElements.define("own-thing", Own);
	const e = new Own() as any;
	g.document.body.appendChild(e);
	e.setAttribute("x", "1");
	expect(e.seen).toEqual(["on", "x"]);
	expect(e._def).toEqual({ mine: 1 });
	expect("tagName" in Object.getPrototypeOf(e)).toBe(true);
});
test("what is written into <html> still has a head and a body", () => {
	const root = g.document.documentElement;
	const was = [...root.childNodes];
	root.innerHTML = "";
	expect([...root.children].map((e: any) => e.localName)).toEqual([
		"head",
		"body",
	]);
	root.innerHTML = '<title>t</title><body class="a"><p></p></body>';
	expect(root.innerHTML).toBe(
		'<head><title>t</title></head><body class="a"><p></p></body>',
	);
	root.replaceChildren(...was);
});
test("new Image() has the img element's prototype", () => {
	expect(
		Object.getOwnPropertyDescriptor(g.Image.prototype, "src")?.set,
	).toBeDefined();
	expect(new g.Image() instanceof g.HTMLImageElement).toBe(true);
});
test("properties a framework sets: colSpan, rows, an emptied role", () => {
	const td = g.document.createElement("td");
	td.colSpan = 2;
	expect(td.getAttribute("colspan")).toBe("2");
	const t = g.document.createElement("textarea");
	t.rows = 3;
	expect(t.rows).toBe(3);
	t.role = "x";
	t.role = undefined;
	expect(t.hasAttribute("role")).toBe(false);
});
test("a stray quote after an attribute's value leaves the tag a tag", () => {
	const d = g.document.createElement("div");
	d.innerHTML = `<strong class="a"'>b</strong>`;
	expect(d.firstChild.localName).toBe("strong");
	expect(d.firstChild.className).toBe("a");
});
test("the global calls itself a Window", () => {
	expect(Object.prototype.toString.call(g.window)).toBe("[object Window]");
});

test("child lists someone holds follow the tree", () => {
	const d = g.document.createElement("div");
	d.innerHTML = "<i>1</i>x<i>2</i>";
	const { children, childNodes } = d;
	const texts = (l: any) => [...l].map((e: any) => e.textContent).join("");
	d.insertBefore(children[1], children[0]);
	expect([texts(children), texts(childNodes)]).toEqual(["21", "21x"]);
	d.append("y", g.document.createElement("b"));
	expect([children.length, texts(childNodes)]).toEqual([3, "21xy"]);
	d.lastChild.remove();
	children[0].remove();
	expect([children.length, childNodes.length, children[1]]).toEqual([
		1,
		3,
		undefined,
	]);
	d.textContent = "";
	expect([children.length, childNodes.length, childNodes[0]]).toEqual([
		0,
		0,
		undefined,
	]);
	d.append(g.document.createElement("b"));
	expect([children.length, childNodes.length]).toEqual([1, 1]);
});
test("filling and emptying a long list that someone holds takes time in line with its length", () => {
	const took = (n: number) => {
		const d = g.document.createElement("div");
		const { children } = d;
		const from = performance.now();
		for (let i = 0; i < n; i++) d.append(g.document.createElement("i"));
		expect(children.length).toBe(n);
		d.textContent = "";
		expect(children.length).toBe(0);
		return performance.now() - from;
	};
	took(5000);
	// listed again at every step, 20 times as many nodes would take some 400 times as long
	expect(took(40000)).toBeLessThan(Math.max(took(2000), 5) * 100);
});

test("a child added while a parent is emptied does not stay in a list someone holds", () => {
	const d = g.document.createElement("div");
	let times = 0;
	class Adder extends g.HTMLElement {
		disconnectedCallback() {
			if (!times++) d.append(g.document.createElement("b"));
		}
	}
	g.customElements.define("adds-on-leaving", Adder);
	g.document.body.append(d);
	d.append(
		g.document.createElement("adds-on-leaving"),
		g.document.createElement("i"),
	);
	const { children, childNodes } = d;
	d.textContent = "";
	expect(times).toBe(1);
	expect([children.length, childNodes.length]).toEqual([
		d.querySelectorAll("*").length,
		d.querySelectorAll("*").length,
	]);
	d.remove();
});

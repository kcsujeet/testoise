import { afterEach, describe, expect, it, jest } from "@jest/globals";

const log: string[] = [];
let n = 0;
const define = (extra: Record<string, unknown> = {}) => {
	const name = `x-element-${++n}`;
	class X extends HTMLElement {
		static observedAttributes = ["title"];
		constructor() {
			super();
			log.push("made");
		}
		connectedCallback() {
			log.push(`in ${this.isConnected}`);
		}
		disconnectedCallback() {
			log.push(`out ${this.isConnected}`);
		}
		attributeChangedCallback(k: string, was: string, now: string) {
			log.push(`${k}: ${was} -> ${now}`);
		}
	}
	Object.assign(X.prototype, extra);
	customElements.define(name, X);
	return { name, X };
};
afterEach(() => {
	document.body.innerHTML = "";
	log.length = 0;
});

describe("custom elements", () => {
	it("tells an element what happens to it", () => {
		const { name, X } = define();
		const e = document.createElement(name);
		expect(e).toBeInstanceOf(X);
		e.setAttribute("title", "a");
		e.setAttribute("lang", "en");
		document.body.append(e);
		e.removeAttribute("title");
		e.remove();
		expect(log).toEqual([
			"made",
			"title: null -> a",
			"in true",
			"title: a -> null",
			"out false",
		]);
	});

	it("upgrades what was already on the page, outside in", () => {
		document.body.innerHTML =
			"<x-later title='1'><x-later></x-later></x-later>";
		const e = document.body.firstElementChild!;
		expect(e.matches(":defined")).toBe(false);
		class Later extends HTMLElement {
			static observedAttributes = ["title"];
			connectedCallback() {
				log.push(`in ${this.children.length}`);
			}
			attributeChangedCallback(k: string) {
				log.push(k);
			}
		}
		customElements.define("x-later", Later);
		expect(e).toBeInstanceOf(Later);
		expect(e.matches(":defined")).toBe(true);
		expect(log).toEqual(["title", "in 1", "in 0"]);
	});

	it("makes them from HTML, by `new` and by cloning", () => {
		const { name, X } = define();
		document.body.innerHTML = `<p><${name} title="t"></${name}></p>`;
		expect(log).toEqual(["made", "title: null -> t", "in true"]);
		expect(new X().localName).toBe(name);
		const copy = document.querySelector(name)!.cloneNode(true);
		expect(copy).toBeInstanceOf(X);
		expect((copy as Element).getAttribute("title")).toBe("t");
	});

	it("draws in a shadow root", () => {
		const { name } = define({
			connectedCallback(this: HTMLElement) {
				this.attachShadow({ mode: "open" }).innerHTML =
					"<b>hello <slot></slot></b>";
			},
		});
		const e = document.createElement(name);
		e.textContent = "you";
		document.body.append(e);
		expect(e.shadowRoot?.querySelector("b")?.textContent).toBe("hello ");
		expect(() => e.attachShadow({ mode: "open" })).toThrow();
	});

	it("extends a built-in element", () => {
		class Fancy extends HTMLButtonElement {
			get fancy() {
				return true;
			}
		}
		customElements.define("x-fancy", Fancy, { extends: "button" });
		const e = document.createElement("button", { is: "x-fancy" }) as Fancy;
		expect(e.fancy).toBe(true);
		expect(e.tagName).toBe("BUTTON");
		document.body.innerHTML = '<button is="x-fancy">a</button>';
		expect((document.body.firstChild as Fancy).fancy).toBe(true);
	});

	it("refuses what a browser refuses", () => {
		const { name, X } = define();
		expect(() =>
			customElements.define(name, class extends HTMLElement {}),
		).toThrow(/already/);
		expect(() => customElements.define("x-again", X)).toThrow();
		expect(() =>
			customElements.define("nodash", class extends HTMLElement {}),
		).toThrow();
		expect(() => new HTMLElement()).toThrow(/constructor/);
		expect(() => new (class extends HTMLElement {})()).toThrow(/constructor/);
	});

	it("says when a name is defined", async () => {
		const then = jest.fn();
		const wait = customElements.whenDefined("x-awaited").then(then);
		await Promise.resolve();
		expect(then).not.toHaveBeenCalled();
		class Awaited_ extends HTMLElement {}
		customElements.define("x-awaited", Awaited_);
		await wait;
		expect(then).toHaveBeenCalledWith(Awaited_);
		expect(customElements.get("x-awaited")).toBe(Awaited_);
	});
});

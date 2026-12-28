// Both files define the same tag: each test file starts with none.
import { expect, it } from "@jest/globals";

it("starts without anyone's custom elements", () => {
	expect(customElements.get("x-same")).toBeUndefined();
	customElements.define("x-same", class extends HTMLElement {});
	expect(customElements.get("x-same")).toBeDefined();
});

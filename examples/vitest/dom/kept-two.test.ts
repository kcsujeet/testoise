import { enableAutoUnmount } from "@vue/test-utils";
import { afterEach, expect, it } from "vitest";

// Each file may ask for this, though the package stays loaded from one to the next.
enableAutoUnmount(afterEach);

it("starts each file with new root elements and packages that can be set up again", () => {
	const root = document.documentElement;
	expect(Object.getOwnPropertyDescriptor(root, "clientHeight")).toBeUndefined();
	// For good: the next file can't have it taken off.
	Object.defineProperty(root, "clientHeight", { value: 5 });
	expect(document.body.parentElement!.clientHeight).toBe(5);
	// Without `configurable`, on a prototype every file shares.
	expect(Object.hasOwn(HTMLElement.prototype, "offsetWeight")).toBe(false);
	Object.defineProperty(HTMLElement.prototype, "offsetWeight", {
		get: () => 3,
	});
});

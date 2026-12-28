// The same file twice: React gives a warning once, and stays loaded. The second file has to get it too.
import { expect, it, jest } from "@jest/globals";
// biome-ignore lint/correctness/noUnusedImports: this setup turns JSX into React.createElement
import React, { act } from "react";
import { createRoot } from "react-dom/client";

(globalThis as unknown as Record<string, boolean>).IS_REACT_ACT_ENVIRONMENT =
	true;

it("warns about a button in a button, and about a missing key", () => {
	const said = jest.spyOn(console, "error").mockImplementation(() => {});
	const root = createRoot(document.createElement("div"));
	act(() =>
		root.render(
			<button type="button">
				{/* biome-ignore lint/correctness/useJsxKeyInIterable: it is what React warns about */}
				{["a"].map((name) => (
					<button type="button">{name}</button>
				))}
			</button>,
		),
	);
	const all = said.mock.calls.map((call) => call.join(" ")).join("\n");
	said.mockRestore();
	expect(all).toContain("cannot be a descendant");
	expect(all).toContain('unique "key" prop');
});

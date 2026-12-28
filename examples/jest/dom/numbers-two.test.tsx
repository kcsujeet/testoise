// The same file twice: React stays loaded, so its counting has to start again for the second one.
import { expect, it } from "@jest/globals";
// biome-ignore lint/correctness/noUnusedImports: this setup turns JSX into React.createElement
import React, { act, useId } from "react";
import { createRoot } from "react-dom/client";

(globalThis as unknown as Record<string, boolean>).IS_REACT_ACT_ENVIRONMENT =
	true;

const Field = () => <input id={useId()} />;

it("starts numbering from the beginning", () => {
	const div = document.createElement("div");
	act(() => createRoot(div).render(<Field />));
	expect(div.querySelector("input")?.id).toBe("_r_0_");
});

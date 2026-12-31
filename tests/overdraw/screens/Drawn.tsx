import type { ReactNode } from "react";

/** A wrapper that is handed a function, and calls it for what goes inside. */
export function Drawn({ children }: { children: () => ReactNode }) {
	return <fieldset>{children()}</fieldset>;
}

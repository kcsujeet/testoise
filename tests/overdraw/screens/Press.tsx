import type { ReactNode } from "react";

/** A button that wraps the words it is handed once more. */
export function Press({ children }: { children: ReactNode }) {
	return (
		<button type="button">
			<i aria-hidden="true" />
			<span>{children}</span>
		</button>
	);
}

import type { ReactNode } from "react";

/** A wrapper that puts an icon beside the words it is handed. */
export function Box({ children }: { children: ReactNode }) {
	return (
		<p>
			<i aria-hidden="true" />
			{children}
		</p>
	);
}

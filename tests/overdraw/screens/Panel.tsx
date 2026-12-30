import type { ReactNode } from "react";

/** A layout: it writes its frame and title, and what goes inside is handed to it. */
export function Panel({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	return (
		<section>
			<h2>{title}</h2>
			<div>{children}</div>
		</section>
	);
}

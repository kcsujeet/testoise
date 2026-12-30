// The setup file for Jest, which loads setup files with `require` unless told otherwise.
import { folder, type Runner, start } from "./start.js";

const to = folder();
if (to) {
	const record = start(to);
	const optional = (load: () => unknown) => {
		try {
			return load() as Record<string, unknown>;
		} catch {
			return undefined;
		}
	};
	const react = optional(() => require("react"));
	const library = optional(() => require("@testing-library/react"));
	record(
		globalThis as unknown as Runner,
		react,
		library?.screen as Record<string, unknown> | undefined,
	);
}

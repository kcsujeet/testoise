// The setup file for Vitest, Bun, and Jest with ES modules.
import { noteEveryTag } from "./react.js";
import { folder, type Runner, start } from "./start.js";

const to = folder();
if (to) {
	const record = start(to);
	const optional = (module: Promise<unknown>) =>
		module.catch(() => undefined) as Promise<
			Record<string, unknown> | undefined
		>;
	const react = await optional(import("react"));
	noteEveryTag((react?.default ?? react) as Record<string, unknown>);
	const library = await optional(import("@testing-library/react"));
	// (Not written in the import itself: Vite refuses a file that names a module it can't find.)
	const bun = "bun:test";
	const runner = process.env.VITEST
		? await import("vitest")
		: process.versions.bun
			? ((await import(/* @vite-ignore */ bun)) as unknown)
			: globalThis;
	record(
		runner as unknown as Runner,
		library?.screen as Record<string, unknown> | undefined,
	);
}

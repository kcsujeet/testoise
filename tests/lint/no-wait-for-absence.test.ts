import rule from "../../src/lint/rules/no-wait-for-absence.js";
import { tester } from "./tester.js";

const inTest = (body: string, before = "") =>
	`${before}\nit("works", async () => { ${body} });`;

const absent = (code: string) => ({ code, errors: [{ messageId: "absence" }] });

tester.run("no-wait-for-absence", rule, {
	valid: [
		inTest("expect(screen.queryByText('a')).toBeNull();"),
		inTest("await expect(screen.findByText('a')).resolves.toBeVisible();"),
		inTest("await expect(load()).rejects.toThrow();"),
		inTest("await expect(repository.findById(1)).rejects.toThrow();"),
		inTest("await expect(repo.findByEmail('a')).rejects.toThrow();"),
		inTest(
			"await expect(books.findByTitle('Dune')).rejects.toThrow();",
			"import { books } from './books';",
		),
		inTest(
			"await expect(books.findByTitle('Dune')).rejects.toThrow();",
			"const books = new Books();",
		),
		"it.skip('a', async () => { await expect(screen.findByText('a')).rejects.toThrow(); });",
		// Passes at the first look, so it costs nothing.
		inTest("await waitFor(() => expect(screen.queryByText('a')).toBeNull());"),
		inTest(
			"await expect(screen.findByText('a', {}, { timeout: 20 })).rejects.toThrow();",
		),
		inTest("await expect(waitFor(check, { timeout: ms })).rejects.toThrow();"),
		inTest("await expect(waitFor(check, options)).rejects.toThrow();"),
		inTest(
			"await expect(screen.findByText('a')).rejects.toThrow();",
			"jest.useFakeTimers();",
		),
		// The page may or may not show it: nothing here says it never appears.
		inTest(
			"const a = await screen.findByText('a').catch(() => null); if (a) click(a);",
		),
		inTest("try { await screen.findByText('a'); } catch { log(); }"),
	],
	invalid: [
		absent(inTest("await expect(screen.findByText('a')).rejects.toThrow();")),
		absent(inTest("await expect(findAllByRole('row')).rejects.toBeTruthy();")),
		absent(
			inTest("await expect(within(row).findByText('a')).rejects.toThrow();"),
		),
		absent(
			inTest("await expect(() => screen.findByText('a')).rejects.toThrow();"),
		),
		absent(
			inTest(
				"await expect(async () => { await screen.findByText('a'); }).rejects.toThrow();",
			),
		),
		absent(
			inTest(
				"await expect(waitFor(() => expect(save).toHaveBeenCalled())).rejects.toThrow();",
			),
		),
		absent(
			inTest(
				"await expect(waitFor(check, { timeout: 500 })).rejects.toThrow();",
			),
		),
		absent(inTest("await expect(vi.waitFor(check)).rejects.toThrow();")),
		absent(
			inTest(
				"await expect(screen.findByText('a', {}, { interval: 5 })).rejects.toThrow();",
			),
		),
	],
});

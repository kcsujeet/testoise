import rule from "../../src/lint/rules/no-repeated-render.js";
import { tester } from "./tester.js";

const test = (body: string, title: string | number = body.length) =>
	`it("${title}", async () => { ${body} });`;
const file = (...bodies: string[]) =>
	bodies.map((body, i) => test(body, `t${i}`)).join("\n");
const repeated = (code: string, lines = "1, 2, 3", options?: object) => ({
	code,
	options: options ? [options] : [],
	errors: [
		{
			messageId: "repeated",
			data: { count: String(lines.split(",").length), lines },
		},
	],
});
const a = "expect(screen.getByText('a')).toBeVisible();";
const b = "expect(screen.getByText('b')).toBeVisible();";
const c = "expect(screen.queryByText('c')).toBeNull();";

tester.run("no-repeated-render", rule, {
	valid: [
		file(`render(<A />); ${a}`, `render(<A />); ${b}`),
		file(
			`render(<A />); ${a}`,
			`render(<A x />); ${b}`,
			`render(<A y />); ${c}`,
		),
		// Each test does something to the screen.
		file(
			`render(<A />); fireEvent.click(x); ${a}`,
			`render(<A />); await user.click(y); ${b}`,
			`render(<A />); ${c}`,
		),
		file(
			`render(<A />); ${a} screen.getByText('a').click();`,
			`render(<A />); ${b} act(() => save());`,
			`render(<A />); ${c} store.reset();`,
		),
		// Different set-up before the render.
		file(
			`mock.mockReturnValue(1); render(<A />); ${a}`,
			`mock.mockReturnValue(2); render(<A />); ${b}`,
			`render(<A />); ${c}`,
		),
		// Two renders, or a second look after a rerender.
		file(
			`render(<A />); render(<B />); ${a}`,
			`render(<A />); render(<B />); ${b}`,
			`render(<A />); render(<B />); ${c}`,
		),
		file(
			`const { rerender } = render(<A />); rerender(<A x />); ${a}`,
			`const { rerender } = render(<A />); rerender(<A y />); ${b}`,
			`const { unmount } = render(<A />); unmount(); ${c}`,
		),
		// Different describes can have different hooks.
		`describe("x", () => { ${test(`render(<A />); ${a}`)} }); describe("y", () => { ${test(`render(<A />); ${b}`)} }); ${test(`render(<A />); ${c}`)}`,
		// Different values behind the same words.
		file(
			`const p = 1; render(<A p={p} />); ${a}`,
			`const p = 2; render(<A p={p} />); ${b}`,
			`const p = 3; render(<A p={p} />); ${c}`,
		),
		// Skipped and table tests are left alone.
		`it.skip("1", () => { render(<A />); ${a} }); it.each([1])("2", () => { render(<A />); ${b} }); it.todo("3"); it.only("4", () => { render(<A />); ${c} });`,
		// No screen drawn at all.
		file(
			"expect(add(1, 2)).toBe(3);",
			"expect(add(2, 2)).toBe(4);",
			"expect(add(3, 2)).toBe(5);",
		),
		// A value from outside changes between tests.
		`let n = 0; beforeEach(() => { n += 1; }); ${file(`render(<A n={n} />); ${a}`, `render(<A n={n} />); ${b}`, `render(<A n={n} />); ${c}`)}`,
	],
	invalid: [
		repeated(
			file(`render(<A />); ${a}`, `render(<A />); ${b}`, `render(<A />); ${c}`),
		),
		repeated(file(`render(<A />); ${a}`, `render(<A />); ${b}`), "1, 2", {
			minimum: 2,
		}),
		// Formatting and what is picked from the result do not matter.
		repeated(
			file(
				`const { getByText } = render(<A x={1} />); expect(getByText('a')).toBeVisible();`,
				`const { container } = render(<A   x={1}/>); expect(container.firstChild).toMatchSnapshot();`,
				`render(<A x={1} />); const row = screen.getByRole('row'); expect(row).toBeVisible();`,
			),
		),
		repeated(
			file(
				`const p = { a: 1 }; mock.mockReturnValue(p); renderA(p); ${a}`,
				`const p = { a: 1 }; mock.mockReturnValue(p); renderA(p); ${b}`,
				`const p = { a: 1 }; mock.mockReturnValue(p); renderA(p); expect(await screen.findByText('c')).toBeVisible();`,
			),
		),
		repeated(
			file(
				`render(<A />); await waitFor(() => expect(load).toHaveBeenCalled());`,
				`render(<A />); await screen.findByText('a'); ${b}`,
				`render(<A />); expect(within(screen.getByRole('list')).getAllByRole('row')).toHaveLength(2);`,
			),
		),
		// Drawn in a hook.
		repeated(
			`describe("x", () => { beforeEach(() => { render(<A />); }); ${file(a, b, c)} });`,
		),
		// Tests that differ do not hide the ones that match.
		repeated(
			file(
				`render(<A />); ${a}`,
				`render(<B />); ${a}`,
				`render(<A />); ${b}`,
				`render(<A />); await user.click(x); ${b}`,
				`render(<A />); ${c}`,
			),
			"1, 3, 5",
		),
	],
});

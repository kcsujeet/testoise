# Lint rules for slow tests

`@ilamy/testoise/lint` finds tests that are slow for no good reason. It works on its own: you do not need to use anything else from testoise, and it does not matter whether your tests run on Jest, Vitest, Bun or Node.

[The report](./lint-report.md) says how the rules were measured, and what a lint rule cannot see.

## Use

```bash
npm install --save-dev @ilamy/testoise
```

ESLint 9 or later:

```js
// eslint.config.js
import testoise from "@ilamy/testoise/lint";

export default [testoise.configs.recommended];
```

Oxlint, whose support for JavaScript plugins is in alpha:

```json
{
	"jsPlugins": ["@ilamy/testoise/lint"],
	"overrides": [
		{
			"files": ["**/*.{test,spec}.{js,jsx,ts,tsx}"],
			"rules": {
				"testoise/no-real-sleep": "error",
				"testoise/no-wait-for-absence": "error"
			}
		}
	]
}
```

To turn on a rule that is off by default, or to change an option:

```js
export default [
	testoise.configs.recommended,
	{
		files: ["**/*.test.tsx"],
		plugins: { testoise },
		rules: { "testoise/no-repeated-render": ["warn", { minimum: 4 }] },
	},
];
```

## Rules

### `no-real-sleep` (recommended)

The test does nothing until a timer runs out.

```js
// Bad
fireEvent.change(input, { target: { value: "foo" } });
await new Promise((resolve) => setTimeout(resolve, 500));
expect(save).toHaveBeenCalled();

// Good: the 500 ms pass at once
jest.useFakeTimers();
fireEvent.change(input, { target: { value: "foo" } });
await act(() => jest.advanceTimersByTimeAsync(500));
expect(save).toHaveBeenCalled();
```

It also sees `sleep(500)`, `setTimeout` from `timers/promises`, `Bun.sleep(500)` and helpers defined in the same file, also when they wrap the sleep in `act`. It stays quiet when the clock is fake, when the helper is mocked, in skipped tests, when the length is not known, inside mocks, and in loops that poll.

Options: `minimum` (default `50`) is the shortest sleep to report, in ms. `helpers` (default `["sleep", "delay", "wait"]`) names imported sleep functions.

### `no-wait-for-absence` (recommended)

The test passes only after the whole wait has failed, one second by default.

```js
// Bad
await expect(screen.findByText("Error")).rejects.toThrow();

// Good: wait for what does happen, then look
await screen.findByText("Saved");
expect(screen.queryByText("Error")).toBeNull();
```

Option: `minimum` (default `50`) is the shortest wait to report, in ms.

### `no-repeated-render` (off by default)

Three or more tests side by side do the same set-up, draw the same screen, and only look at it.

```js
// Bad
it("shows the name", () => { render(<Card user={user} />); expect(screen.getByText("Ann")).toBeVisible(); });
it("shows the email", () => { render(<Card user={user} />); expect(screen.getByText("ann@example.com")).toBeVisible(); });
it("has no menu", () => { render(<Card user={user} />); expect(screen.queryByRole("menu")).toBeNull(); });

// Good
it("shows the user, with no menu", () => {
	render(<Card user={user} />);
	expect(screen.getByText("Ann")).toBeVisible();
	expect(screen.getByText("ann@example.com")).toBeVisible();
	expect(screen.queryByRole("menu")).toBeNull();
});
```

Turn it on only where a render is slow. With small components it saves almost nothing, and the first failed check hides the ones after it. Vitest's `expect.soft` avoids that.

Option: `minimum` (default `3`) is the smallest group to report.

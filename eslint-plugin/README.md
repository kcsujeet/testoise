# eslint-plugin-slow-tests

ESLint rules that find tests which are slow for no good reason. They work with Jest, Vitest, Bun and Node tests, and do not need testoise. Not published yet.

[REPORT.md](./REPORT.md) says how they were measured, and what a lint rule cannot see.

## Use

ESLint 9 or later:

```js
// eslint.config.js
import slowTests from "eslint-plugin-slow-tests";

export default [slowTests.configs.recommended];
```

Oxlint, whose support for JavaScript plugins is in alpha:

```json
{
	"jsPlugins": ["eslint-plugin-slow-tests"],
	"overrides": [
		{
			"files": ["**/*.{test,spec}.{js,jsx,ts,tsx}"],
			"rules": { "slow-tests/no-real-sleep": "error", "slow-tests/no-wait-for-absence": "error" }
		}
	]
}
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

It also sees `sleep(500)`, `setTimeout` from `timers/promises`, `Bun.sleep(500)` and helpers defined in the same file. It stays quiet when the clock is fake, when the length is not known, inside mocks, and in loops that poll.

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

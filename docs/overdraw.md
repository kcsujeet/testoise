# Overdraw

Overdraw is what a test draws but never looks at. A test that renders a whole form to check one field pays for the whole form, every time it runs.

A linter can't see this, because it doesn't know what a component draws. So overdraw watches your tests while they run. It counts the elements each test draws, notes the ones the test looks at, and finds the smallest part of the screen that would have done:

```
Overdraw: 75% of what the tests drew was in components they never looked at.
(9,000 of 12,000 elements, in 1 test file)

Test files with the most overdraw:
    9,000   75%  src/CheckoutForm.test.tsx  (40 tests)
                 looked only inside: <AddressFields> in 14 tests, <CardFields> in 9 tests

Tests that need only one component of what they draw:
  src/CheckoutForm.test.tsx:41  CheckoutForm hides the card number
    Drew 300 elements, but looked only inside <CardFields> (24).
    src/fields/CardFields.tsx
```

It counts and never times, so a slow machine gets the same report as a fast one.

## Set up

It works with React 18 and 19, in Jest, Vitest and `bun test`.

```sh
npm install --save-dev @ilamy/testoise
```

Make it the **first** setup file. It has to be there before React loads.

```js
// jest.config.js
setupFilesAfterEnv: ["@ilamy/testoise/overdraw", "./your-setup.js"]
```

```ts
// vitest.config.ts
test: { setupFiles: ["@ilamy/testoise/overdraw", "./your-setup.ts"] }
```

```toml
# bunfig.toml (after the file that sets up the DOM)
[test]
preload = ["./happydom.ts", "@ilamy/testoise/overdraw", "./your-setup.ts"]
```

It does nothing until you ask for a report.

## Get a report

Put `overdraw` in front of your test command:

```sh
npx overdraw npm test
npx overdraw npx vitest run src/forms
```

| Option | |
| --- | --- |
| `--all` | List every file and every test, not only the first ten. |
| `--save` | Write `overdraw.json`, with a limit for each file that has too much overdraw today. |

## Fix a test

1. Open the component that the report names.
2. Render only that component, with the props it needs.
3. **Required:** keep at least one test on the whole screen for each part you take out of it, and have it check that the part is there and gets the right values. A test of the part alone still passes when the screen leaves the part out, or passes it the wrong value.
4. Run the report again.

Leave the test in the file it is in. A new test file has to be loaded and set up by itself, which can cost more than the smaller render saves, so move a test only for another reason.

Start with the files at the top. In a big file, "looked only inside" shows which components its tests are about.

**Not every test it names should move.** A test needs the whole screen if it checks something the parent does, such as passing a saved value down. Overdraw can't know that. Say so above the test, and it is not listed again:

```tsx
// overdraw-ok: checks that the form passes the saved address down
it("starts from the saved address", () => {
```

### For AI agents

Add this to your `AGENTS.md` or `CLAUDE.md`:

> When you add or change React tests, run `npx overdraw <the test command for those files>`. For each test it names, decide whether the test checks the named component or something its parent does. In the first case, render only that component, and keep the test in the same file unless there is a reason to move it. Then you must keep at least one test on the whole screen that checks the component is there and gets the right values from it; write one if none is left. In the second case, leave the test and add an `// overdraw-ok: <reason>` comment above it. Never remove an assertion to make the number go down.

## Keep it from growing

```sh
npx overdraw --save npm test
```

This writes `overdraw.json`. Commit it, and run `npx overdraw npm test` in CI. It fails when a test file has more overdraw than its limit:

- `limit` is for every file that is not named: 2,000 elements, unless you change it.
- `files` holds the files that are over it today, each with 5% to spare. When you improve them, `--save` lowers their limits.

Single tests never make it fail, only files do.

## What it goes by

A test is named when all of this is true:

- it drew at least 100 elements;
- everything it looked at is inside one component of your own, which drew at most half of them;
- that component wrote what the test looked at, so that it would draw it when rendered alone. A layout, a form frame or a provider is not named for what it was handed: its `children`, an element in another prop, or a function that draws;
- every assertion is about elements on the page. A test that checks a request, a mock, or that something is missing may need the rest of the screen.

A test looks at an element when it passes it to `expect`, compares something with it, finds it with `screen`, or clicks, presses, hovers, drags or types in it.

## When it cannot see

Overdraw learns which component drew what from notes that React keeps in its development build. Some setups turn these off in CI to make tests faster (they set `recentlyCreatedOwnerStacks`), so overdraw turns them on again before each test. With Bun, the command also runs your tests with JavaScriptCore's tail calls off (`BUN_JSC_useTailCalls=0`), because they take the component's own call out of those notes.

If it still cannot tell which component drew more than a tenth of what a test drew, it leaves that test out of the report, says so, and the command fails.

## Limits

- **React only**, for now.
- **Some tests it should name are left out**: those that check only a text (`expect(el.textContent)`), a callback, or that something is missing. They still count in the totals.
- **An element found with `within(...)` or what `render` returns** counts only once the test asserts on it or uses it.
- **A turborepo** passes only the variables it knows to your tests: add `OVERDRAW` to `globalPassThroughEnv`. A run that comes from a cache runs no tests, so there is nothing to report.
- **A component written in a file outside the folder the tests run in** is not named, though it is counted.
- **An element kept in a constant outside its component** counts as handed to it, so a test that looks at it names no one.
- **An element around a component's `children`**, such as a dialog's frame or a button, counts as handed to it too.
- **With React 18**, a wrapper that draws what a function hands it can still be named.
- **The line number is left out** when the test's name is put together while it runs, as with `it.each`. The `overdraw-ok` comment doesn't work there either.

<div align="center">
  <h1>🐢 testoise</h1>
  <p><strong>No more slow tests.</strong></p>
  <p>A fast test runner for Jest, Vitest and <code>bun test</code> projects, and a fast stand-in for jsdom.<br />Your tests and your config stay as they are.</p>

  <p>
    <a href="https://github.com/kcsujeet/testoise"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License" /></a>
    <a href="https://www.npmjs.com/package/@ilamy/testoise"><img src="https://img.shields.io/npm/v/@ilamy/testoise" alt="npm version" /></a>
  </p>
</div>

---

Unit tests spend most of their time on things that are not your test: starting processes, loading the same packages for every file, and building a browser's DOM (`document`, `window` and the rest) in JavaScript. Testoise has two parts that cut this. You can use either one alone:

- **The runner** runs the tests of a Jest, Vitest or `bun test` project. Every test file starts from a clean state.
- **The DOM** replaces jsdom or happy-dom. It works in testoise's runner, and in Jest, Vitest and `bun test` themselves.

```bash
bun add -d @ilamy/testoise
bunx testoise            # all tests
bunx testoise button     # test files with "button" in their path
```

Testoise also has [lazy variables](#lazy-variables), like RSpec's `let`.

## Results

I ran the whole test suites of open source projects three ways, 4 test files at a time, on a Mac with an M5 Pro:

- **Today**: the project's own runner, with the project's own DOM (jsdom, unless the table says otherwise).
- **Runner only**: testoise's runner, still with the project's own jsdom.
- **Runner and DOM**: testoise's runner with testoise's DOM.

@@TABLES@@

@@NOTES@@

[How I measured](#how-i-measured) has the versions and conditions.

## The runner

```bash
bunx testoise                      # finds your Vitest or Jest config; without one it runs `bun test` files
bunx testoise jest --config x.js   # or name it, with the flags you would give that runner
bunx testoise vitest --project ui
bunx testoise bun -t "saves"
```

**It needs** [Bun](https://bun.sh) 1.5, macOS on an Apple chip or Linux, and a C compiler (`cc`) for full speed. Jest and Vitest projects also need Node.js, as they do today. On Windows, use WSL.

**The DOM:** in a Jest project it uses testoise's DOM wherever your config says `jsdom`; add `--dom jsdom` or `--dom happy-dom` to keep yours. In a Vitest or `bun test` project it uses the DOM your config names, so [set up testoise's DOM](#using-only-the-dom) too.

**What it can't do, it hands over.** With watch mode, coverage, browser mode, or a setting it doesn't know, it starts your own runner instead and says so in one line. So you can put it in front of any project.

### How it works

1. **Your own Jest or Vitest prepares the suite, on Node.js.** It reads your config, finds the test files, and translates them with your own Babel, SWC or Vite plugins. Testoise only collects the result. This step is skipped when nothing changed.
2. **Bun compiles everything into one program.** Test files, source files and packages are put together, and Bun's ahead-of-time compiler (`bun build --compile --aot`) turns them into machine code. The program is kept in `node_modules/.cache`. After an edit, only what changed is translated again.
3. **One process loads the shared parts once.** It starts that program and loads React, your other packages and the DOM. Then it copies itself with `fork()`, once for each test file that may run at a time. A copy has everything loaded from the start, and the copies share that memory.
4. **After each test file, the copy's memory is put back.** The kernel knows which memory pages the file wrote to. A small C library ([rewind.c](runner/core/rewind.c)) puts exactly those back, byte for byte. The next file finds the same clean process, without starting one or loading anything again.
5. **Your reporters print the result.** The output, exit codes, snapshots and report files are meant to be the same as from your own runner. Small test projects compare the two ([runner/tests](runner/tests)).

| | Jest and Vitest | testoise |
| --- | --- | --- |
| Clean state for a file | A new context or process, then every module is loaded again | The memory of a process that has loaded them is put back |
| Your code | Translated, then compiled while it runs, again in every worker | Compiled once, ahead of time |
| DOM | Built in JavaScript for every file | Part of the program, already loaded |

### Does it use Bun? Does it work with Node.js?

Both are involved:

- **Tests run on Bun.** The runner is written for Bun and depends on its ahead-of-time compiler. It can't run on Node.js alone.
- **Your project can stay on Node.js.** You don't have to move your scripts, packages or lockfile to Bun.
- **Tests that need Node's own engine** (V8), such as ones that compare its error messages or stack traces, can fail on Bun. With `--node-too`, a file that fails is run again by Node.js, and next time it goes there directly.
- **The DOM doesn't need Bun.** It works in Jest and Vitest on Node.js.

### What to know before you switch

- **It is new.** Run it beside your own runner for a while. `bunx testoise jest compare` runs both and lists the tests that end differently.
- **It relies on how the system manages memory.** On Linux before 6.7, or without a C compiler, every test file gets a process copy of its own instead. That is slower and just as clean.
- **A test that depends on a slow DOM can start to fail now and then.** I know of one: `groupReplays.spec.tsx` in Sentry failed in about 1 of 8 whole runs, and never with jsdom.
- **A file that uses too much memory** (4 GB, or a quarter of the machine) or stops responding is ended, and your own runner runs it.
- **`bun test` projects:** a file that fails is run again by `bun test`. That can hide a test that fails only now and then.
- **`process.execPath` is Bun.** A test that starts Node.js through it should use `"node"`.

### When to use something else

- **A real browser**: layout, scrolling, canvas, anything you want to see. Use Playwright, Cypress or Vitest's [Browser Mode](https://vitest.dev/guide/browser/). Every simulated DOM only acts like a browser.
- **Watch mode, coverage or an editor extension**: Jest and Vitest have them, testoise's runner doesn't.
- **Very small suites on Bun**: `bun test` starts in about 0.01 s and testoise in about 0.08 s.

## Using only the DOM

Testoise's DOM also works in your own Jest, Vitest or `bun test`.

### Jest

```js
// jest.config.js
export default {
	preset: "@ilamy/testoise/jest/dom",
	// your config, as it was, without `testEnvironment`
};
```

With `projects`, give the preset to each project that needs a DOM. An environment of your own has to build on testoise's: extend `TestEnvironment` from `@ilamy/testoise/jest/dom`.

Tested with Jest 30.5. On another version packages load the normal way, which is slower, and a line in the output says so.

### Vitest

```ts
// vitest.config.ts
import { testoiseDom } from "@ilamy/testoise/vitest/dom";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [testoiseDom()],
	// your config, as it was
});
```

With `projects`, add the plugin to each project that needs a DOM. The page address (`location.href`) comes from your `environmentOptions.jsdom.url`. Tested with Vitest 4.1 and 5.1.

One worker now runs many test files (`isolate: false`). Each file still gets a clean DOM and its own copy of your modules; only installed packages stay loaded, and what a test changes on their exports is put back. A setting a test gives a package from the inside (`notifyManager.setScheduler(...)`, say) stays, so set it back in an `afterEach`. In Jest you don't have to: such a package is loaded again for the next file.

### Bun

```toml
# bunfig.toml
[test]
preload = ["@ilamy/testoise/bun/dom", "./your-setup.ts"]
```

Then run `bun test --parallel`, or `bun test --isolate` for one process. Without either, Bun runs all files on one DOM, and what one leaves behind the next one finds. `--aot` works too. Tested with Bun 1.5.

To choose an address or flip a switch, call it from a preload file of your own instead:

```ts
import { startTestoiseDom } from "@ilamy/testoise/bun/dom/start";

startTestoiseDom({ url: "https://example.com/" });
```

## Why it is faster

- **A small DOM.** It has what component tests use and leaves out the rest of a browser.
- **No sitting out timers.** When a test only waits for a timer, the clock jumps ahead to it.
- **Packages stay loaded.** In Jest and Vitest, a worker loads React and other installed packages once, not once per test file. Your own modules are still fresh in every file.
- **Lighter React and Emotion**, with `speedEdits: true`. Work they do only for profiling and debugging is left out while tests run.

## Can I trust it?

A fast test run is worth nothing if it misses bugs. So I planted small bugs in the four projects and ran the tests on both setups.

| Project | Bugs planted | Caught on jsdom | Caught on testoise |
| --- | ---: | ---: | ---: |
| [React](https://github.com/facebook/react) | 19 | 13 | 13 |
| [React Hook Form](https://github.com/react-hook-form/react-hook-form) | 40 | 34 | 34 |
| [Base UI](https://github.com/mui/base-ui) | 17 | 13 | 13 |
| [Sentry](https://github.com/getsentry/sentry) | 150 | 104 | 104 |

It was the same bugs each time, and the rest were missed by both. The same tests failed too, in 225 of the 226 cases: in one React Hook Form bug, a test file crashed on jsdom and ran to the end on testoise.

Without planted bugs, React Hook Form, Base UI and Sentry pass on testoise just as they do on jsdom. In Sentry's suite a test fails now and then on both: one or two of its 29,105 in each of my jsdom runs, one in about every tenth run on testoise.

React's suite is the exception. 32 of its 7,389 tests only pass on the older jsdom it uses (26.1). They fail on the newest jsdom (31.3) and on testoise alike:

- 20 expect something old jsdom got wrong or didn't have, such as dropping `!important` from a style.
- 12 reach into old jsdom's private code.

### Switches

Each one turns off a shortcut, except `speedEdits`, which turns one on. In Jest they go in `testEnvironmentOptions`, in Vitest in the plugin (`testoiseDom({ realTime: true })`), in Bun in `startTestoiseDom`.

| Switch | What it does | When to use it |
| --- | --- | --- |
| `speedEdits: true` | Small speed edits to React, Emotion, user-event, testing-library and other popular packages as they load. Off by default | You want more speed and accept that tests run edited copies: `<Profiler>` times read 0, and React warnings lose the component that caused them |
| `keepPackages: false` | Every test file loads its packages again (Jest and Vitest; Bun always does) | A test passes alone but fails after another file |
| `realTime: true` | Timers take their full time | A test talks to a real server, or measures time |

If a test fails here and passes on jsdom, turn all of them off first. Still failing? Then the DOM itself is different: please open an issue.

### What the DOM doesn't do

- No layout: sizes are 0, as in jsdom.
- CSS values are checked for common properties only; the rest take anything.
- `XMLHttpRequest` works, but not with `async` set to `false`.
- XPath (`document.evaluate`) isn't there yet.

It was compared with jsdom and with the four projects above, not with the web standards' own test suite.

## Bun and ahead-of-time compiling

I also ran React Hook Form's tests with Bun, and with Bun's ahead-of-time compiling (`bun test --aot`). Same tests, same 4 workers:

| React Hook Form | jsdom | testoise | |
| --- | ---: | ---: | --- |
| Jest | 4.16 s | 0.96 s | 4.3x faster |
| Bun | 3.59 s | 1.01 s | 3.6x faster |
| Bun with `--aot` | not run | 1.46 s | |

**Why isn't Bun faster here?** For the same work, it is. But in Jest, testoise loads React and other packages once per worker, while Bun loads them again for every test file. With that shortcut off (`keepPackages: false`), Jest takes 1.61 s and Bun is well ahead.

**Why is compiling slower?** Bun compiles everything before it starts, on every run, and keeps nothing for the next one. Here that costs about 0.6 s, and the tests then run only about 0.1 s faster. It could pay off in a suite whose tests run long compared to the code they load. It does use the least memory: 0.9 GB, against 1.1 GB on Bun without it and 1.2 GB on Jest.

## How I measured

- **Machine:** Apple M5 Pro, 18 cores, 48 GB of memory, macOS 27. Nothing else heavy was running.
- **Workers:** 4 everywhere, to be fair to every project and close to a small CI machine.
- **Runs:** one to warm the caches, then three of each (five for React Hook Form). The tables show the middle one.
- **Time** is the whole command, from start to exit. **CPU** is the processor time of all processes together. **Memory** is the highest total of all processes, sampled while running; memory they share is counted more than once.
- **Tests:** each project's own suite and settings. Only the DOM was swapped, and the runner where the table says so.

| | React | React Hook Form | Base UI | Sentry |
| --- | --- | --- | --- | --- |
| Commit | [`599f5cd`](https://github.com/facebook/react/commit/599f5cd016e136d27f191af4312be13d20284397) | [`34bcba7`](https://github.com/react-hook-form/react-hook-form/commit/34bcba7a08dea8a83922eee44b0ccff1c0d057a6) | [`ed2f341`](https://github.com/mui/base-ui/commit/ed2f341e532ae16bfa8ff0ae4d32fc3b963f0535) | [`ddccb6d`](https://github.com/getsentry/sentry/commit/ddccb6d063456cee76bd6909ff618e9c31a99bd2) |
| Runner | Jest 30.5.1 | Jest 30.5.1, Bun 1.5.0 | Vitest 5.1.2 | Jest 30.5.1 |
| jsdom | 26.1.0 | 26.1.0 | 31.3.0 | 30.1.1 |
| React | its own | 19.2.7 | 19.3.1 | 19.3.0 |
| Node.js | 26.15.1 | 24.22.3 | 24.22.3 | 26.15.1 |

React and React Hook Form are on Jest 30.4 today. I moved both to 30.5.1, for jsdom and testoise alike. React Hook Form has no Bun setup of its own: I preloaded its existing Jest setup file and a few lines that reset mocks before each test.

More workers shrink the gain in time, not in work. With all 18 cores Base UI goes from 15.8 s to 11.2 s (1.4x faster), with 45% less CPU time and 35% less memory: some of its test files take that long by themselves.

Your numbers will differ: these depend on your tests, your machine and how many workers run. Time your own suite both ways before you decide.

---

## Lazy variables

Fully type-safe lazy test variables for Bun, Vitest, Jest and Node.js, inspired by RSpec's `let`. A modern alternative to [`bdd-lazy-var`](https://github.com/stalniy/bdd-lazy-var).

### The problem

When writing tests with complex setups, it is common to declare `let` variables and re-assign them in `beforeEach`. This is repetitive and brittle.

```ts
// ❌ The standard (but annoying) way
import { describe, beforeEach, it } from "vitest";

describe("User", () => {
    let firstName: string;
    let fullName: string;

    beforeEach(() => {
        firstName = "John";
        fullName = `${firstName} Doe`;
    });

    describe("when first name changes", () => {
        beforeEach(() => {
            firstName = "Jane";
            fullName = `${firstName} Doe`; // Manual re-evaluation!
        });
        
        it("is updated", () => { /* ... */ });
    });
});
```

### With testoise

1. **Evaluates lazily**: the factory runs only when you call `get()`.
2. **Caches per test**: the value is kept for the duration of one `it` block.
3. **Overrides cleanly**: nested blocks override their parents, and variables that depend on them follow.

Import `def`, `get`, and optionally `testoise` from your test runner's specific adapter path:

- **Bun**: `import { def, get, testoise } from "@ilamy/testoise/bun/lazy-vars"`
- **Vitest**: `import { def, get, testoise } from "@ilamy/testoise/vitest/lazy-vars"`
- **Jest**: `import { def, get, testoise } from "@ilamy/testoise/jest/lazy-vars"`
- **Node.js**: `import { def, get, testoise } from "@ilamy/testoise/node/lazy-vars"`

The shorter paths from before (`@ilamy/testoise/bun` and so on) still work.

```ts
import { describe, it } from "node:test"; 
import { def, get } from "@ilamy/testoise/node/lazy-vars"; 

describe("User", () => {
    def("firstName", () => "John");
    def("lastName", () => "Doe");
    
    // 2. Variables can depend on other lazy variables!
    def("fullName", () => `${get("firstName")} ${get("lastName")}`);

    it("uses the default name", () => {
        // Manual type casting for those not using the suite wrapper
        expect(get<string>("fullName")).toBe("John Doe");
    });

    describe("when first name changes", () => {
        // 3. Overrides the "firstName" variable for this describe block only
        def("firstName", () => "Jane");

        it("automatically updates dependent variables", () => {
            expect(get<string>("fullName")).toBe("Jane Doe");
        });
    });
});
```

### Automatic type inference

For strong type inference without manual casting, `testoise` provides a **Suite Wrapper**. This is the recommended way to use `testoise` in TypeScript projects.


```ts
import { expect, it } from "vitest";
import { testoise } from "@ilamy/testoise/vitest/lazy-vars";

// 1. Define your registry
interface MyVars {
  user: { name: string; age: number };
  isAdmin: boolean;
}

// 2. Use the wrapper for automatic inference 🐢
testoise<MyVars>("User Suite", ({ def, get }) => {
  def("user", () => ({ name: "Alice", age: 30 }));
  def("isAdmin", () => get("user").age > 21);

  it("knows Alice is an adult", () => {
    const user = get("user"); // Automatically inferred!
    expect(get("isAdmin")).toBe(true);
  });

  // Now you can use standard describe or simplified testoise!
  describe("when user is underage", () => {
    def("user", () => ({ name: "Bob", age: 15 }));

    it("knows Bob is not an admin", () => {
      expect(get("isAdmin")).toBe(false);
    });
  });
});
```

<img width="635" height="484" alt="Screenshot 2026-03-21 at 8 42 42 PM" src="https://github.com/user-attachments/assets/2158b316-5597-4ca2-84de-de4b1f211d77" />

> [!TIP]
> The suite wrapper ensures that your variable names and types are always in sync, preventing runtime errors and providing a premium developer experience.

### API

#### `def(name: string, factory: () => T): string`
Registers a variable.

#### `get<T>(name: string): T`
Evaluates and returns the factory result. Caches per test. Supports manual type casting: `get<string>("name")`.

#### `testoise<Registry>(name, suite): void`
Suite wrapper for simplified type inference across a suite. Provides a typed `api` with its own `def` and `get` methods. Use standard `describe` blocks for nesting; type safety will be maintained throughout the scope.

---

## Lint Rules for Slow Tests

These work on their own, in any codebase with Jest, Vitest, Bun or Node tests. They point out tests that are slow for no good reason, such as one that sleeps for half a second or waits for something that never appears.

```js
// eslint.config.js
import testoise from "@ilamy/testoise/lint";

export default [testoise.configs.recommended];
```

They need ESLint 9 or later, or Oxlint. See [the rules](https://github.com/kcsujeet/testoise/blob/main/docs/lint.md) and [how they were measured](https://github.com/kcsujeet/testoise/blob/main/docs/lint-report.md).

---

## Find Tests That Draw Too Much

A test that renders a whole form to check one field pays for the whole form. `overdraw` runs your React tests as they are, and tells you which ones could render a single component instead. It works on its own, with Jest, Vitest and `bun test`.

```js
// jest.config.js: make it the first setup file
setupFilesAfterEnv: ["@ilamy/testoise/overdraw", "./your-setup.js"]
```

```sh
npx overdraw npm test
```

```
src/CheckoutForm.test.tsx:41  CheckoutForm hides the card number
  Drew 300 elements, but looked only inside <CardFields> (24).
```

When you change a test to render one component, keeping a test on the whole screen is a required step: without it nothing checks that the screen still uses the component correctly. Keep the smaller test in the same file unless there is a reason to move it.

See [the guide](https://github.com/kcsujeet/testoise/blob/main/docs/overdraw.md) for the other runners, how to fix a test, and how to keep CI from letting new ones in.

---

## Support

| | Jest | Vitest | Bun | Node.js |
| :--- | :---: | :---: | :---: | :---: |
| Faster DOM | ✅ | ✅ | ✅ | not yet |
| Lazy variables | ✅ | ✅ | ✅ | ✅ |
| Tested with | 30.5 | 4.1, 5.1 | 1.5 | 25.2 |

The [examples](https://github.com/kcsujeet/testoise/tree/main/examples) folder has a setup for each runner, with React and Vue.

## License

MIT © [Sujeet KC](https://github.com/kcsujeet)

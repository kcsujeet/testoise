<div align="center">
  <h1>🐢 testoise</h1>
  <p><strong>No more slow tests.</strong></p>
  <p>A fast test DOM for Jest, Vitest and <code>bun test</code>, a test runner for Bun projects,<br />lazy test variables, and tools that find slow tests.</p>

  <p>
    <a href="https://github.com/kcsujeet/testoise"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License" /></a>
    <a href="https://www.npmjs.com/package/@ilamy/testoise"><img src="https://img.shields.io/npm/v/@ilamy/testoise" alt="npm version" /></a>
  </p>
</div>

---

Use any part alone:

- **[testoise DOM](#testoise-dom)** replaces jsdom or happy-dom. Your runner and your tests stay.
- **[testoise runner](#testoise-runner)** runs a Bun project's tests faster and in much less memory, with a clean state for every file.
- **[Lazy variables](#lazy-variables)**, like RSpec's `let`.
- **[Lint rules](#lint-rules-for-slow-tests)** and **[overdraw](#find-tests-that-draw-too-much)** find tests that are slow because of how they are written.

```bash
bun add -d @ilamy/testoise
```

## Results

Whole test suites of open source projects, first runs (every cache empty), 4 test files at a time, on a Mac with an M5 Pro. "8x faster" compares with the project's own runner and jsdom.

I aimed for 10x less time, CPU and memory. **On a first run only memory gets there, with testoise runner. Time and CPU do not.**

### testoise DOM, in the project's own Jest or Vitest

Wall time in seconds / CPU seconds / peak memory in GB. Ordered by the gain in time.

| Project | Tests | jsdom | happy-dom | testoise DOM | Faster than jsdom | Less CPU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Solid](https://github.com/solidjs/solid) | 4,678 | 82.4 / 204 / 1.68 | 80.8 / 169 / 1.50 | 11.0 / 34 / 2.20 | **7.5x** | 6.0x |
| [Ant Design](https://github.com/ant-design/ant-design) | 8,499 | 180.6 / 868 / 12.3 | 119.7 / 754 / 17.0 | 31.1 / 168 / 6.73 | **5.8x** | 5.2x |
| [Element Plus](https://github.com/element-plus/element-plus) | 2,791 | 26.3 / 127 / 2.39 | 22.8 / 111 / 2.58 | 6.4 / 31 / 4.48 | **4.1x** | 4.1x |
| [React Hook Form](https://github.com/react-hook-form/react-hook-form) | 2,276 | 5.10 / 13.9 / 2.00 | 5.87 / 11.3 / 1.71 | 1.32 / 6.2 / 1.18 | **3.9x** | 2.2x |
| [Vue](https://github.com/vuejs/core) | 1,077 | 4.87 / 20.2 / 1.22 | 3.28 / 12.8 / 0.74 | 1.26 / 4.3 / 0.85 | **3.9x** | 4.7x |
| [React](https://github.com/facebook/react) | 7,424 | 45.8 / 280 / 5.98 | 47.9 / 273 / 6.14 | 17.2 / 107 / 7.91 | **2.7x** | 2.6x |
| [Base UI](https://github.com/mui/base-ui) | 17,925 | 41.7 / 131 / 8.37 | 99.0 / 128 / 6.78 | 15.8 / 72 / 4.05 | **2.6x** | 1.8x |
| [Mantine](https://github.com/mantinedev/mantine) | 20,637 | 54.2 / 268 / 4.69 | 55.8 / 277 / 7.64 | 22.0 / 119 / 3.47 | **2.5x** | 2.3x |
| [Sentry](https://github.com/getsentry/sentry) | 29,110 | 205 / 955 / 6.79 | 454 / 1,361 / 16.4 | 87.0 / 461 / 5.79 | **2.4x** | 2.1x |
| [Svelte](https://github.com/sveltejs/svelte) | 7,645 | 12.7 / 40 / 2.04 | 11.7 / 35 / 2.17 | 9.1 / 31 / 2.03 | 1.4x | 1.3x |
| [GrapesJS](https://github.com/GrapesJS/grapesjs) | 1,868 | 9.1 / 53 / 4.12 | 51.3 / 50 / 4.11 | 7.3 / 43 / 3.57 | 1.3x | 1.2x |

Memory is not always lower: React and Element Plus take more with testoise DOM.

In Vitest projects, part of the gain comes from testoise DOM turning `isolate` off. With it off for jsdom too, the CPU lead on Vue and Solid was about 1.3x (measured on an earlier build). On Base UI it changes nothing.

### Failing tests

| Project | jsdom | happy-dom | testoise DOM |
| --- | ---: | ---: | ---: |
| Ant Design | 0 | 561-667 | 0 |
| Base UI | 0 | 3,692 | 0 |
| React Hook Form | 0 | 25-26 | 0 |
| Sentry | 1 | 1,893 | 0 |
| Vue | 0 | 29 | 0 |
| Element Plus | 34 | 165-166 | 0, 0 and 3 |
| Mantine | 0-1 | 1,893-1,895 | 1 |
| Solid | 0 | 154 | 1 |
| React | 3 | 130 | 4 (1 that jsdom passes) |
| Svelte | 0 | 312 | 4 |
| GrapesJS | 0 | 354 | 6 |

Element Plus's run with testoise DOM also ends red: 13 uncaught errors come out of testoise DOM while the carousel tests run, though the tests pass.

### testoise runner, first runs

The project's tests run as `bun test` on testoise runner with testoise DOM, against the project's own Jest or Vitest with jsdom.

| Project | jsdom: s / CPU s / GB | testoise runner: s / CPU s / GB | Time, CPU, memory | Failing (jsdom) |
| --- | ---: | ---: | --- | --- |
| Sentry | 234 / 1,102 / 6.86 | 75.9 / 250 / 0.62 | 3.1x, 4.4x, **11x** | 6 and 1 file does not load (1) |
| Sentry, Linux | 378 / 1,270 / 7.05 | 91.0 / 314 / 0.64 | 4.2x, 4.0x, **11x** | the same (0-4) |
| Base UI | 48.0 / 149 / 7.95 | 22.4 / 52 / 0.77 | 2.1x, 2.9x, **10x** | 0 (0) |
| React Hook Form | 5.25 / 14.7 / 2.00 | 2.56 / 8.3 / 0.20 | 2.1x, 1.8x, **10x** | 0 (0) |
| Mantine (older build) | 54.2 / 268 / 4.69 | 29.3 / 98 / 0.84 | 1.9x, 2.7x, 5.6x | 969 (0-1) |
| Vue, DOM tests (older build) | 4.87 / 20.2 / 1.22 | 3.24 / 11.5 / 0.28 | 1.5x, 1.8x, 4.4x | 9 (0) |

- "Linux" is an arm64 VM with 4 CPUs and 8 GB; the other rows are the Mac.
- jsdom ran slower in the Sentry round than in the one above. Against 205 s and 955 CPU s, the Mac gain is 2.7x and 3.8x.
- Mantine's failures are nearly all from its own guard against React `act` warnings, which `bun test` trips too.
- Ant Design, Element Plus, Svelte and GrapesJS do not run whole on the runner. React and Solid are not set up for `bun test`.

### testoise runner, repeat runs

Each side keeps its cache and no file changes. This is the best case for both.

| Project | Machine | jsdom: s / CPU s / GB | testoise runner: s / CPU s / GB | Time, CPU, memory |
| --- | --- | ---: | ---: | --- |
| React Hook Form | Linux | 5.03 / 12.8 / 1.69 | 0.37 / 1.3 / 0.11 | **13.6x**, 9.8x, **15x** |
| React Hook Form | Mac | 4.72 / 14.5 / 1.83 | 0.41 / 1.3 / 0.16 | **11.5x, 11x, 11x** |
| Base UI | Linux | 56.4 / 155 / 3.75 | 7.9 / 27 / 0.65 | 7.1x, 5.8x, 5.8x |
| Base UI | Mac | 42.6 / 139 / 8.08 | 8.8 / 30 / 0.67 | 4.8x, 4.6x, **12x** |
| Sentry | Linux | 350 / 1,126 / 7.66 | 80.1 / 293 / 1.09 | 4.4x, 3.8x, 7.0x |
| Sentry | Mac | 239 / 1,081 / 7.43 | 65.7 / 232 / 1.27 | 3.6x, 4.7x, 5.9x |

Everything I tried, including what did not work, is in [docs/report.md](docs/report.md).

## testoise DOM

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

With `projects`, add the plugin to each project that needs a DOM. The address (`location.href`) comes from your `environmentOptions.jsdom.url`. Tested with Vitest 4.1 and 5.1.

One worker now runs many test files (`isolate: false`). Each file still gets a clean DOM and its own copy of your modules; only installed packages stay loaded, and what a test changes on their exports is put back. A setting a test gives a package from the inside (`notifyManager.setScheduler(...)`, say) stays, so set it back in an `afterEach`. In Jest you don't have to: such a package is loaded again for the next file.

### Bun

```toml
# bunfig.toml
[test]
preload = ["@ilamy/testoise/bun/dom", "./your-setup.ts"]
```

Then run `bun test --parallel`, or `bun test --isolate` for one process. Without either, Bun runs all files on one DOM, and what one leaves behind the next one finds. Tested with Bun 1.5.

To choose an address or flip a switch, call it from a preload file of your own instead:

```ts
import { startTestoiseDom } from "@ilamy/testoise/bun/dom/start";

startTestoiseDom({ url: "https://example.com/" });
```

### Switches

In Jest they go in `testEnvironmentOptions`, in Vitest in the plugin (`testoiseDom({ realTime: true })`), in Bun in `startTestoiseDom`.

| Switch | What it does | When to use it |
| --- | --- | --- |
| `speedEdits: true` | Small speed edits to React, Emotion, testing-library and other popular packages as they load. Off by default | You want more speed and accept that tests run edited copies: `<Profiler>` times read 0, and React warnings lose the component that caused them |
| `keepPackages: false` | Every test file loads its packages again (Jest and Vitest) | A test passes alone but fails after another file |
| `realTime: true` | Timers take their full time | A test talks to a real server, or measures time |

### Can I trust it?

I planted small bugs in four projects and ran the tests on jsdom and on testoise DOM. testoise caught every bug jsdom caught: 104 in Sentry, 31 in React Hook Form, 12 in Base UI and 8 in React.

It was compared with jsdom and real projects, not with the web standards' own test suite.

### What it doesn't do

- No layout: sizes are 0, as in jsdom.
- CSS values are checked for common properties only; the rest take anything.
- `XMLHttpRequest` works, but not with `async` set to `false`.
- XPath (`document.evaluate`) isn't there yet.
- For anything you want to see, use a real browser: Playwright, Cypress or Vitest's [Browser Mode](https://vitest.dev/guide/browser/).

## testoise runner

For projects whose tests already run on `bun test`. It takes the same file filters and the common flags.

```bash
bunx testoise              # all tests
bunx testoise button       # test files with "button" in their path
bunx testoise -t "saves"
```

It needs [Bun](https://bun.sh) 1.5 on macOS or Linux (on Windows: WSL), and a C compiler (`cc`) for full speed. It does not run Jest or Vitest projects.

With a flag or a `bunfig.toml` test setting it does not support (watch mode and coverage among them), it runs your `bun test` instead and says so.

### How it works

1. **Bun compiles the suite into one program.** Test files, source files and packages go in together, compiled ahead of time (`bun build --compile --aot`). The program is kept in `node_modules/.cache` and built again when something it was made of changes.
2. **One process loads the shared parts once**: React, your other packages and the DOM. Then it copies itself with `fork()`, one copy for each test file that may run at a time. The copies share that memory.
3. **After each test file, the copy's memory is put back.** A small C library ([rewind.c](runner/core/rewind.c)) restores the memory pages the file wrote to. The next file finds the same clean process without loading anything again.
4. **A file that fails is run again by plain `bun test`**, and that result counts if it passes.
5. **Memory is kept low.** A copy that grows large is replaced, and copies take turns when memory is short.

`TESTOISE_COPIES` sets how many files run at a time (4 by default).

### What to know before you switch

- **It is new.** Run it beside `bun test` for a while.
- **Running failed files again can hide a test that fails only now and then.** `TESTOISE_NO_RECHECK=1` turns that off.
- **Without a C compiler**, every test file gets a process copy of its own: slower, with the same results.
- **x64 and Windows are untested.** I measured on Apple silicon and on an arm64 Linux VM.

## How I measured

- **Machine:** Apple M5 Pro, 18 cores, 48 GB, macOS 27. Linux: a VM on it with 4 CPUs and 8 GB.
- **First runs:** every cache removed before each run. Repeat runs keep them.
- **Runs:** two or three of each (one for happy-dom on Sentry, up to five in the later rounds); the tables show the median. A suite too big for one Jest run ran in parts, added up.
- **Time** is the whole command. **CPU** is all processes together. **Memory** is the peak of the whole process tree.
- **Tests:** each project's own suite and settings; only the DOM and the runner were swapped. Library speed edits were off.
- **Commits:** Solid `1e18a6f`, Ant Design `f46e29e`, Element Plus `e158332`, React Hook Form `34bcba7`, Vue `2f58b13`, React `599f5cd`, Base UI `ed2f341`, Mantine `2dbbffe`, Sentry `ddccb6d`, Svelte `3e8a773`, GrapesJS `01b5e54`.

Your numbers will differ: they depend on your tests, your machine and how many workers run. Time your own suite both ways before you decide.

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
| testoise DOM | ✅ | ✅ | ✅ | not yet |
| testoise runner | ❌ | ❌ | ✅ | ❌ |
| Lazy variables | ✅ | ✅ | ✅ | ✅ |
| Tested with | 30.5 | 4.1, 5.1 | 1.5 | 25.2 |

The [examples](https://github.com/kcsujeet/testoise/tree/main/examples) folder has a setup for each runner, with React and Vue.

## License

MIT © [Sujeet KC](https://github.com/kcsujeet)

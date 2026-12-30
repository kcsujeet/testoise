<div align="center">
  <h1>🐢 testoise</h1>
  <p><strong>Lightweight and fully type-safe lazy test variables for Bun, Vitest, Jest, and Node.js.<br /> Inspired by RSpec.</strong></p>

  <p>
    <a href="https://github.com/kcsujeet/testoise"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License" /></a>
    <a href="https://www.npmjs.com/package/@ilamy/testoise"><img src="https://img.shields.io/npm/v/@ilamy/testoise" alt="npm version" /></a>
  </p>
</div>

---

## The Problem

When writing tests with complex setups, we frequently declare `let` variables and re-assign them in `beforeEach`. This is repetitive and brittle.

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

## Our Solution: `testoise`

`testoise` is a modern, fully type-safe, and lightweight alternative to [`bdd-lazy-var`](https://github.com/stalniy/bdd-lazy-var). It brings the power and elegance of RSpec's `let` directly into JavaScript!
1. **Evaluates Lazily**: Factory is only executed upon `get()`.
2. **Caches Per Test**: Return value is cached for the duration of a single `it` block.
3. **Overrides Cleanly**: Nested blocks override parents; dependents react automatically.

## Installation

```bash
bun add -d @ilamy/testoise # or npm install --save-dev @ilamy/testoise
```

---

## Basic Usage

Import `def`, `get`, and optionally `testoise` from your test runner's specific adapter path:

- **Bun**: `import { def, get, testoise } from "@ilamy/testoise/bun"`
- **Vitest**: `import { def, get, testoise } from "@ilamy/testoise/vitest"`
- **Jest**: `import { def, get, testoise } from "@ilamy/testoise/jest"`
- **Node.js**: `import { def, get, testoise } from "@ilamy/testoise/node"`

```ts
import { describe, it } from "node:test"; 
import { def, get } from "@ilamy/testoise/node"; 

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

## Automatic Type Inference

For strong type inference without manual casting, `testoise` provides a **Suite Wrapper**. This is the recommended way to use `testoise` in TypeScript projects.


```ts
import { expect, it } from "vitest";
import { testoise } from "@ilamy/testoise/vitest";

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

---

## Examples

Explore our [examples/](https://github.com/kcsujeet/testoise/tree/main/examples) directory for practical, framework-specific setups:
- [Bun Examples](https://github.com/kcsujeet/testoise/tree/main/examples/bun): Native Bun testing with DOM support.
- [Vitest Examples](https://github.com/kcsujeet/testoise/tree/main/examples/vitest): Vitest integration with `happy-dom`.
- [Jest Examples](https://github.com/kcsujeet/testoise/tree/main/examples/jest): Jest integration with `jsdom` and SWC.
- [Node.js Examples](https://github.com/kcsujeet/testoise/tree/main/examples/node): Built-in Node.js test runner with `happy-dom`.

---

## Support Matrix

| Feature | Vitest | Bun | Jest | Node.js |
| :--- | :---: | :---: | :---: | :---: |
| Lazy Evaluation | ✅ | ✅ | ✅ | ✅ |
| Context Nesting | ✅ | ✅ | ✅ | ✅ |
| Automatic Inference | ✅ | ✅ | ✅ | ✅ |
| Redefinition Protection | ✅ | ✅ | ✅ | ✅ |
| React Support | ✅ | ✅ | ✅ | ✅ |
| Vue Support | ✅ | ✅ | ✅ | ✅ |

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

## API Reference

### `def(name: string, factory: () => T): string`
Registers a variable.

### `get<T>(name: string): T`
Evaluates and returns the factory result. Caches per test. Supports manual type casting: `get<string>("name")`.

### `testoise<Registry>(name, suite): void`
Suite wrapper for simplified type inference across a suite. Provides a typed `api` with its own `def` and `get` methods. Use standard `describe` blocks for nesting; type safety will be maintained throughout the scope.

---

## License

MIT © [Sujeet KC](https://github.com/kcsujeet)

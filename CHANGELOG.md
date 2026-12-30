# CHANGELOG

All notable changes to this project will be documented in this file.

## [Unreleased]
### Added
- A test runner of its own: `testoise` runs the `bun test` tests of a project, compiled ahead of time by Bun, with a clean state for every test file. It needs Bun 1.5 on macOS (Apple chips) or Linux. Packages run as published; `speedEdits = true` under `[testoise]` in `bunfig.toml` turns on the DOM's speed edits.
- testoise's own DOM, in place of jsdom or happy-dom. In Jest: `preset: "@ilamy/testoise/jest/dom"`, or the same path as `testEnvironment`. Options: `speedEdits` (off by default: it edits packages as they load), `keepPackages` and `realTime`.
- The same for Vitest: the plugin `testoiseDom` from `@ilamy/testoise/vitest/dom`.
- The same for `bun test`: `@ilamy/testoise/bun/dom` as a preload, or `startTestoiseDom` from `@ilamy/testoise/bun/dom/start`.
- Lazy variables have a path of their own: `@ilamy/testoise/<runner>/lazy-vars`. The old paths (`@ilamy/testoise/<runner>`) still work.
- `TestEnvironment` from `@ilamy/testoise/jest/dom`, for a Jest environment of your own that builds on testoise.
- `@ilamy/testoise/lint`: ESLint and Oxlint rules that find slow tests. They work without the rest of testoise.
- `overdraw`: a command and a setup file (`@ilamy/testoise/overdraw`) that find React tests which draw much more than they look at. They work without the rest of testoise, in Jest, Vitest and Bun.

### Changed
- In Jest, a package that a test file gives a setting (`notifyManager.setScheduler(...)`) is loaded again for the next file.
- The README leads with the runner and the DOM, with timings for each.

### Fixed
- `def` works in Vitest 4.1, which refused how testoise asked for the current suite.
- `@ilamy/testoise/node` was listed but missing from the package.

## [0.1.0] - 2026-03-18
### Added
- Improved project description in README and package.json.
- Modern alternative mention to `bdd-lazy-var` in documentation.
- New high-resolution branding screenshot in README.

### Changed
- **Simplified Nesting API**: Removed the redundant `testoise` callback parameter.
- **Enhanced Scoping**: Standard `describe` blocks now fully support type-safe `def` and `get` calls from the outer `testoise` scope.
- **Refactored Adapters**: Bun, Vitest, and Jest adapters now use a more efficient global registration mechanism for better nesting support.
- Updated all example files to use the new simplified pattern.

## [0.0.1] - 2026-03-17
- Initial release of `@ilamy/testoise`.
- Core lazy evaluation logic with `def` and `get`.
- Framework adapters for Bun, Vitest, and Jest.
- Scoped context management and redefinition protection.
- Support for React and Vue component testing.
- Monorepo-style examples for all supported runners.
- Automated Git hooks with `husky` and `lint-staged`.

# CHANGELOG

All notable changes to this project will be documented in this file.

## [Unreleased]
### Added
- A test runner of its own: `testoise` runs the tests of a Jest, Vitest or `bun test` project, compiled ahead of time by Bun, with a clean state for every test file. It needs Bun 1.5 on macOS (Apple chips) or Linux.
- `withTestoiseDom` from `@ilamy/testoise/jest/config`: runs a project's Jest tests on testoise's own DOM instead of jsdom. Switches: `speedEdits`, `keepPackages` and `realTime`.
- The same for Vitest: `withTestoiseDom` from `@ilamy/testoise/vitest/config`.
- The same for `bun test`: `@ilamy/testoise/bun/config` as a preload, or `startTestoiseDom` from `@ilamy/testoise/bun/start`.
- Lazy variables have a path of their own: `@ilamy/testoise/<runner>/lazy-vars`. The old paths (`@ilamy/testoise/<runner>`) still work.
- `TestEnvironment` from `@ilamy/testoise/jest/environment`, for a Jest environment of your own that builds on testoise.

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

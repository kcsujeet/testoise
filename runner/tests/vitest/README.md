# feature: what a team does with `vitest run`, on stock Vitest and on our runner

`node run.mjs [name pattern]` runs every case of `cases.mjs` by the project's own Vitest and by `../../vitest/cli.ts`, each on a
fresh copy of a small project, and compares what they print, their exit codes and the files they leave (times are taken out).
`package.json` here names the Vitest under test (`bun install`). Logs are in `work/<case>/`.
`node places.mjs vitest.json ours.json` compares, for two `--reporter=json` files, the file and line of every failure.

## Settings of Vitest 5 (`test.*`)

Every key is honoured, has no effect on `vitest run`, or sends the run to the project's own Vitest with one line. Checked by
running: the keys in `projects/settings` (case `settings`), maxWorkers, passWithNoTests, isolate, shuffle and environment. The
rest of "yes" rests on Vitest's own code applying it, not on a case here.

| mark | keys | why |
|---|---|---|
| yes | `root` `dir` `include` `exclude` `includeSource` `name` `projects` | Vitest itself finds the files |
| yes | `deps` `server` `css` `alias` `mode` `sharedViteServer` | Vite applies them while the files are translated |
| yes | `globals` `injectCjsGlobals` `setupFiles` `env` `provide` `testTimeout` `hookTimeout` `maxConcurrency` `retry` `repeats` `bail` `testNamePattern` `allowOnly` | Vitest's runtime runs in each copy |
| yes | `clearMocks` `mockReset` `restoreMocks` `unstubGlobals` `unstubEnvs` `fakeTimers` `expect` `chaiConfig` `snapshotFormat` `snapshotSerializers` `taskTitleValueFormatTruncate` `expandSnapshotDiff` | the same |
| yes | `disableConsoleIntercept` `printConsoleTrace` `includeTaskLocation` `environmentOptions` | the same |
| yes | `update` `resolveSnapshotPath` `reporters` `outputFile` `silent` `passWithNoTests` `onConsoleLog` `onStackTrace` `onUnhandledError` `dangerouslyIgnoreUnhandledErrors` `slowTestThreshold` `hideSkippedTests` `logHeapUsage` | printing and snapshot files |
| yes | `maxWorkers` `fileParallelism` | as many copies at a time; four when the settings say nothing |
| yes | `forceRerunTriggers` | --changed and related are Vitest's own search |
| no effect | `watch` `watchTriggerPatterns` `open` `ui` `uiBase` `api` | they belong to watch and UI modes, which are handed over when asked for |
| no effect | `cache` `fsModuleCache` `fsModuleCachePath` `vmMemoryLimit` `teardownTimeout` | about Vitest's own caches and workers |
| yes / hand-over | `environment` | node, jsdom, happy-dom, and testoise's own; any other is handed over |
| yes / hand-over | `pool` | forks, threads, vmForks, vmThreads (every file has a fresh copy of the process); typescript and custom pools are handed over |
| yes | `isolate` | every file has a fresh state; with `false` the run says so in one line (stricter than asked: Vitest promises no order between files) |
| yes / hand-over | `sequence` | hooks, setupFiles, concurrent; shuffle, sequencer and groupOrder are handed over |
| yes / hand-over | `diff` `snapshotEnvironment` | diff options in the settings; a diff file or a snapshot environment is handed over |
| yes / hand-over | `execArgv` | --expose-gc; any other flag is handed over |
| yes / hand-over | `experimental` | settings that change how modules run or what is printed (viteModuleRunner: false, openTelemetry, importDurations) are handed over; the rest concern Vitest's own speed |
| hand-over | `globalSetup` `browser` `runner` `detectAsyncLeaks` `tags` `strictTags` `inspect` `inspectBrk` `inspector` `coverage` `typecheck` `benchmark` `changed` `attachmentsDir` | (`coverage`, `typecheck` and the others when switched on or set, unless the command line switches coverage or typecheck off: `--coverage.enabled=false`, `--typecheck.enabled=false`; strictTags matters only with tags) |

## Known differences

Taken out of both sides before comparing (see `ignore` in `cases.mjs`, and `clean` in `run.mjs`):

- Column numbers, and so the caret under a code frame: JavaScriptCore places a few calls differently from V8 (after `await`,
  under `.rejects` and `.resolves`). The file and line are the same.
- A tail call leaves a function of the source out of a stack (test functions are protected; other code is not).
- JavaScriptCore words a `TypeError` differently; only the common forms are translated.
- A test file that imports a missing module has no code frame.
- After `--bail`, the tests that did not run show as skipped.
- Stacks written into a report file have no frames of packages.

Tests that depend on the engine or on Node's internals fail here and pass under `vitest run`. Seen in Vue's suite (11 of 4,508):

- A package that reads a Node internal Bun does not have: TypeScript 7's sync API takes `childProcess.stdout._handle.fd` (8 tests).
- A test that asks V8 itself (`%ArrayIteratorProtector()`), and 2 that expect V8's words for a `TypeError`.

`--node-too` runs them again: a file that fails here is run once more by the project's own Vitest under Node, only that file, and if
it passes there it passes, with one line that names the files (in a JSON report: `meta.testoise` on each of their tests). A file that
fails under Node too stays failed. Such files are remembered, so the next run sends them to Node beside the rest. Vue's whole suite
passes with it (cases `node-too*`). It does not work together with `--bail`.

An import of what is not there (a package that is not installed, a file that does not exist) fails the file as under Vitest, with
the line and code of the import (case `missing`). The runner's own notes about what it had to collect again are printed only with
`TT_DEBUG=1`.

Not in the cases: Vitest orders the files by the results of the last run; this runner reports them in the order it ran them.

A run that passes and says nothing is printed by `../../vitest/printer.ts` (cases `quiet*`), without the advice lines Vitest
adds under Duration (isolate, environment) and without its breakdown of the time.

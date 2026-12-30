# Which slow tests can a lint rule catch?

Three things often make component tests slow: they wait in real time, they draw the same screen again for every check, or they draw far more than they check. This says which of them a lint rule can see, measured on open source tests.

| Cause | Can lint see it? | Result |
| --- | --- | --- |
| A fixed sleep | Yes | `no-real-sleep`, recommended |
| Waiting for something that never appears | Yes, when the test says so with `.rejects` | `no-wait-for-absence`, recommended |
| A raised `waitFor` or `findBy*` timeout | No. It is a limit, not a wait | Built, measured, dropped |
| The same screen drawn for every check | Yes, but not whether it costs time | `no-repeated-render`, off by default |
| Drawing too much | No | Needs a run-time report, sketched below |

## What already exists

| Turn on | It catches |
| --- | --- |
| `playwright/no-wait-for-timeout`, or Biome's `noPlaywrightWaitForTimeout` | `page.waitForTimeout(500)` |
| `cypress/no-unnecessary-waiting` | `cy.wait(500)` |
| `sonarjs/no-fixed-wait-in-tests` | Both of the above, and nothing else |

I found no rule for a plain sleep, a wait for something absent, or a repeated render in the Testing Library, Jest, Vitest, Playwright, Cypress, SonarJS and Unicorn plugins, or in the Biome and Oxlint rule lists (December 2026).

Two existing rules pull the other way on repeated renders. `testing-library/no-render-in-lifecycle` asks for the render in each test, and `jest/max-expects` limits the checks in one test.

## Hits

I ran the rules over 9,019 test files from grafana, sentry, mantine, material-ui, cal.com, react-admin, TanStack Query and excalidraw. I read a first sample, fixed what was wrong, then read a fresh one.

| Rule | Hits | Wrong in the first sample | Wrong in the fresh sample |
| --- | --- | --- | --- |
| `no-real-sleep` | 198 | 0 of 40 | 0 of 40 |
| `no-wait-for-absence` | 2 | 0 of 2 | Too few to say |
| `no-repeated-render` | 175 groups, 632 tests | 0 of 20 | 0 of 40 |
| Raised timeout (dropped) | 115 | 43 of 66, by timing them | |

- **"Wrong" means the message is untrue.** It does not mean the fix is easy. Three of the first 40 sleeps wait for a real child process, which a fake clock cannot speed up. Two hits in hand-written polling loops led to a change: the rule now skips those.
- **The 198 sleeps add up to 53 seconds**, and react-admin has 26 of them.
- **81 of the 198 came later**, when the rule learned to follow helpers. They are calls to six helpers, such as `const settle = () => act(() => sleep(100))`. I read each helper, and all six really wait.
- **I also planted 53 cases with known answers for `no-real-sleep`.** It finds 23 of 32 sleeps and wrongly reports none of the 21 good tests. Before that it reported six of them, such as calls to a mocked `sleep`. The kinds it misses are listed under Limits.
- **For repeated renders I read up to three tests of each group.**
- **Raised timeouts were timed, not read.** I logged every wait in the 18 react-admin files with hits. Of 66 waits with a raised timeout, 23 took over a second. The other 43 finished sooner, so the rule would be wrong about two times in three.
- Oxlint 1.100 gives the same number of hits as ESLint 10 on react-admin, mantine and sentry.

## Time saved

I fixed real hits in copies of react-admin and Mantine and ran old and new in turn. The times are test time added up, as the median of five runs, or seven for the Mantine merge. All tests passed in every run.

| Fix | Files | Before | After |
| --- | --- | --- | --- |
| Sleeps on a fake clock, react-admin | 7 | 27.6 s (26.6 to 29.9) | 13.5 s (13.4 to 23.5) |
| Sleeps on a fake clock, Mantine | 1 | 5.7 s (5.1 to 5.9) | 5.4 s (4.7 to 5.5) |
| Merged tests, react-admin | 6 | 8.2 s (8.0 to 8.5) | 7.9 s (7.8 to 8.3) |
| Merged tests, Mantine | 6 | 7.7 s (6.8 to 11.1) | 7.7 s (6.8 to 10.4) |

- **Removing sleeps pays off.** The react-admin files take half the time.
- **Merging tests did not pay off here.** These components draw in a few milliseconds, so drawing them again is nearly free. That is why the rule is off by default. It may help where one render takes a large part of a second, but I have not measured that.
- The Mac was also doing other work (load 4 to 20 on 18 cores), so small differences mean nothing.
- `no-wait-for-absence` was not timed. By default each hit costs one second per run.

## What each fix costs

- **A fake clock** hides bugs that depend on real timing. It can also stall `user-event` unless you pass `advanceTimers`, which happened in Mantine. To check that nothing was lost, I made react-admin's loading bar appear too early, then too late. Each time, the old and the new tests failed equally often.
- **Merged tests** say less when they fail. The first failed check hides the rest, unless you use soft checks such as Vitest's `expect.soft`. One long test name replaces several short ones, and a single check can no longer be run or skipped alone.
- **Replacing a wait for something absent** needs something else to wait for. Without it, the check can pass before the unwanted thing appears.

## Drawing too much: a run-time report

A lint rule reads one file. How much `<Drawer />` draws depends on other files, props and mocked data, so the size of a screen is known only when the test runs.

This is a sketch and is not built. A setup file for Jest, Vitest or Bun would record, for each test:

- time spent drawing, from React's commit hook, which React DevTools also uses
- time spent in `findBy*` and `waitFor`, through Testing Library's `asyncWrapper` setting
- elements on the page, against elements the queries returned

It would print the worst few after the run:

```
Slowest for what they check
  OrderForm › shows the date error    drew 1,240 elements, looked at 2    310 ms drawing
  Profile › saves the name              waited 1,004 ms in findByText
```

Only a hint is possible, because a test may need the whole screen. I tried the waiting part by patching `waitFor`. That is how the raised timeouts were timed, and it finds the slow ones that lint cannot.

## Limits

- A sleep inside a helper from another file is seen only if it is called `sleep`, `delay` or `wait`, or is named in the options.
- These sleeps are not seen: `setInterval`, `Promise.withResolvers`, `promisify(setTimeout)`, a `done` callback run by a timer, and a promise that is kept in a variable and awaited later.
- A wait for something absent is seen only with `.rejects`. In a `try` or a `.catch()`, the file does not show whether the thing ever appears.
- A fake clock switched on in the test runner's config is not seen, so sleeps there are reported wrongly.
- Sleeps inside mocks are skipped, because the file does not show whether the test waits for them.
- `no-repeated-render` knows functions called `render…` and local helpers that call one. It does not know `mount`. It can group tests wrongly when a helper gives different data each time, or a mock is set up with `mockReturnValueOnce` outside the tests.

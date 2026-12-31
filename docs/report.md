# testoise: what I tried to make tests 10x faster and lighter

State on 30 December 2026.

## Short answer

- **First runs (every cache empty): I did not reach 10x on time or CPU on any project.** With the final build, against jsdom: Sentry 3.1x faster and 4.4x less CPU on the Mac, 4.2x and 4.0x on Linux; React Hook Form 2.1x and 1.8x; Base UI 2.1x and 2.9x (both Mac).
- **Peak memory on first runs did reach 10x** with testoise runner: 11x on Sentry (Mac and Linux), 10x on React Hook Form and Base UI (Mac).
- **Repeat runs (the built program kept):** testoise runner reaches 10x on React Hook Form (11.5x faster, 11x less CPU and memory on the Mac; 13.6x, 9.8x and 15x on Linux), not on Base UI (4.8x to 7.1x faster) or Sentry (3.6x to 4.4x). My old trial runner had reached 10x on more projects.
- testoise DOM alone, inside Jest or Vitest, was 1.3x to 7.3x faster and used 1.2x to 5.9x less CPU than jsdom on first runs.

## Words used here

- **testoise**: the whole suite. **testoise DOM**: the fast test DOM. **testoise runner**: the test runner, today for Bun projects only.
- **old runner**: my earlier trial runner. It read Jest and Vitest projects and compiled the whole suite into one program.
- **First run**: every cache emptied, the build included. **Repeat run**: the built program and caches kept from a run before.
- **Mac**: Apple M5 Pro, 48 GB, 18 cores. **Linux**: an arm64 VM with 4 processors and 8 GB on that Mac.
- 4 test files at a time on every side, unless said otherwise.
- A factor such as "8x faster" or "8x less CPU" compares with the usual setup in the same round of runs.

| Build | Date | What it is |
|---|---|---|
| 28 Dec snapshot | 28 Dec | old runner; committed afterwards as `05bd416` |
| `5b9727b` | 29 Dec | testoise DOM in Jest and Vitest (library edits still on) |
| `05bd416` | 29 Dec | old runner |
| `d30e06d` | 29 Dec | testoise runner |
| `fcffeae` | 29 Dec | testoise runner, cheaper build |
| `adcc537` | 29 Dec | first merge of the runner and DOM work |
| `c2ff4a6`, `d0811db`, `1d9cab1` | 30 Dec | three separate changes on top of `adcc537`: failures, speed, memory |
| combined build | 30 Dec | all of the above merged, plus the lint rules and `overdraw`; timed at `bf2c29c` |

## 1. The goal, and where it ended (first runs)

The goal: 10x less time, CPU and memory than the usual setup, with test files isolated from each other.

jsdom figures differ between rounds of runs, so each block below keeps its own jsdom row. Do not compare rows across blocks. Memory is the peak of the run.

### React Hook Form (2,276 tests)

| Setup | Machine | Build | Wall s | CPU s | Memory | Failing |
|---|---|---|---|---|---|---|
| jsdom (Jest) | Mac | | 5.29 | 13.9 | 1.99 GB | 0 |
| happy-dom | Mac | | 6.01 | 11.5 | 1.76 GB | 25-26 |
| testoise DOM | Mac | `5b9727b` | 1.41 | 6.0 | 1.18 GB | 0 |
| jsdom | Linux | | 5.15-5.46 | 13 | 1,720 MB | 0 |
| testoise DOM | Linux | `5b9727b` | 1.45-1.47 | 5.2 | 1,024 MB | 0 |
| | | | | | | |
| jsdom | Mac | | 5.3 | 14.6 | 2.0 GB | 0 |
| old runner | Mac | `05bd416` | 5.2 | 15.9 | 0.71 GB | 0 |
| testoise runner | Mac | `d30e06d` | 3.4 | 10.0 | 0.27 GB | 0 |
| jsdom | Linux | | 5.9 | 16.2 | 1.7 GB | 0 |
| old runner | Linux | `05bd416` | 5.0 | 12.5 | 0.54 GB | 0 |
| testoise runner | Linux | `d30e06d` | 3.3 | 7.5 | 0.22 GB | 0 |
| | | | | | | |
| testoise runner, later build | Mac | `fcffeae` | 3.2 | 8.8 | 0.21 GB | 0 |
| | | | | | | |
| jsdom (Jest) | Mac | | 5.25 | 14.7 | 2.00 GB | 0 |
| testoise runner, before the three changes | Mac | `adcc537` | 2.74 | 8.4 | 0.20 GB | 0 |
| **testoise runner, final build** | Mac | `bf2c29c` | **2.56** | **8.3** | **0.20 GB** | 0 |

The final build was not timed on Linux first runs for this project.

### Base UI (17,925 tests)

| Setup | Machine | Build | Wall s | CPU s | Memory | Failing |
|---|---|---|---|---|---|---|
| jsdom (Vitest) | Mac | | 41.43 | 127 | 8.04 GB | 0 |
| happy-dom | Mac | | 99.29 | 119 | 8.71 GB | 3,692 |
| testoise DOM | Mac | `5b9727b` | 13.20 | 61.7 | 3.60 GB | 0 |
| jsdom | Linux | | 49.3-50.4 | 132 | 6,640 MB | 0 |
| testoise DOM | Linux | `5b9727b` | 16.6-16.9 | 60 | 3,309 MB | 0 |
| | | | | | | |
| jsdom | Mac | | 44 | 149 | 8.6 GB | 0 |
| old runner | Mac | `05bd416` | 23.9 | 72 | 2.3 GB | 0 |
| testoise runner | Mac | `d30e06d` | 26.0 | 56 | 0.80 GB | 0 |
| jsdom | Linux | | 60 | 166 | 6.7 GB | 0 |
| old runner | Linux | `05bd416` | 25.9 | 63 | 2.0 GB | 0 |
| testoise runner | Linux | `d30e06d` | 22.8 | 48 | 0.53 GB | 0 |
| | | | | | | |
| testoise runner, later build | Mac (other work running) | `fcffeae` | 41.3 | 75.2 | 0.79 GB | 0 |
| testoise runner, later build | Mac (other work running) | `1d9cab1` | 23 | | 0.77 GB | 0 |
| | | | | | | |
| jsdom (Vitest) | Mac | | 47.98 | 149 | 7.95 GB | 0 |
| testoise runner, before the three changes | Mac | `adcc537` | 24.0 | 59 | 0.80 GB | 0 |
| **testoise runner, final build** | Mac | `bf2c29c` | **22.4** | **52** | **0.77 GB** | 0 |

The final build was not timed on Linux first runs for this project.

### Sentry's frontend (29,110 tests)

jsdom and testoise DOM in Jest ran the suite in 4 parts, summed, where noted.

| Setup | Machine | Build | Wall s | CPU s | Memory | Failing |
|---|---|---|---|---|---|---|
| jsdom (Jest, 4 parts) | Mac | | 205.73 | 957 | 6.85 GB | 1 |
| happy-dom (1 run) | Mac | | 442.52 | 1,323 | 16.60 GB | 1,898 |
| testoise DOM | Mac | `5b9727b` | 74.51 | 403 | 6.13 GB | 0 |
| jsdom (4 parts) | Linux | | 302-349 | 1,041-1,135 | 7,336 MB | 0 |
| testoise DOM | Linux | `5b9727b` | 106-111 | 408-420 | 4,256 MB | 0 and 1 |
| | | | | | | |
| jsdom | Mac | | 217 | 1,022 | 7.3 GB | 1 |
| old runner | Mac | `05bd416` | 87 | 277 | 6.4 GB | 0 |
| testoise runner | Mac | `d30e06d` | 75 | 284 | 1.3 GB | 209 |
| jsdom (quarters, once) | Linux | | 381 | 1,319 | 6.5 GB | |
| old runner | Linux | `05bd416` | 102 | 288 | 5.8 GB | 0 |
| testoise runner | Linux | `d30e06d` | 90 | 298 | 1.2 GB | 209 |
| | | | | | | |
| testoise runner, before the three changes (2 runs, other work running) | Mac | `adcc537` | 99 / 94 | 350 / 333 | 1.21-1.28 GB | 205-206 |
| testoise runner, before the three changes | Linux | `adcc537` | 131 / 113 | 429 / 372 | 0.92 GB | 205-206 |
| runner, speed change (median of 4, other work running) | Mac | `d0811db` | 102 | 351 | | 205-207 |
| runner, memory change | Mac | `1d9cab1` | 114 | 379-380 | 0.62-0.64 GB | 205-206 |
| runner, memory change | Linux | `1d9cab1` | 149-152 | 470-479 | 0.69 GB | 205-206 |
| runner, failure fixes | Mac | `c2ff4a6` | | | | 6, and 1 file does not load |
| | | | | | | |
| jsdom (Jest, 4 runs) | Mac | | 234.0 | 1,102 | 6.86 GB | 1 |
| testoise runner, before the three changes (3 runs) | Mac | `adcc537` | 100.8 | 342 | 1.22 GB | 206-207 |
| **testoise runner, final build (4 runs, 71-116 s)** | Mac | `bf2c29c` | **75.9** | **250** | **0.62 GB** | 7 |
| jsdom (4 parts, 3 runs) | Linux | | 378 | 1,270 | 7.05 GB | 0, 1, 4 |
| testoise runner, before the three changes (1 run) | Linux | `adcc537` | 115 | 374 | 0.93 GB | 205 |
| **testoise runner, final build (3 runs)** | Linux | `bf2c29c` | **91** | **314** | **0.64 GB** | 7 |

jsdom was slower in this round than in earlier ones (the Mac had other sessions on it at times). Against the earlier quiet 205 s and 954 CPU s, the final build's Mac lead is 2.7x on time and 3.8x on CPU, not 3.1x and 4.4x. Each Linux jsdom part started cold.

The three 30 December changes were measured one at a time. The memory change costs time and CPU: on the Mac, wall +17% and CPU +11% against the build it started from; on Linux, +25% and +19%.

Recorded for `adcc537` on quieter runs: 88 s and 300 CPU s against jsdom's 205 s and 954 on the Mac (2.3x faster, 3.2x less CPU); 90 s and 298 against 357-381 s and 1,175-1,319 on Linux (about 4x).

### React (7,424 tests)

testoise runner does not run React's suite yet (it has its own Babel preprocessor and module forks).

| Setup | Machine | Build | Wall s | CPU s | Memory | Failing |
|---|---|---|---|---|---|---|
| jsdom (Jest) | Mac | | 47.81 | 279 | 6.56 GB | 4 |
| happy-dom | Mac | | 49.45 | 282 | 6.52 GB | 130 |
| testoise DOM | Mac | `5b9727b` | 17.36 | 108 | 8.05 GB | 4 |
| jsdom | Linux | | 58.6-59.2 | 225 | 5,236 MB | 11 |
| testoise DOM | Linux | `5b9727b` | 27.1-27.8 | 105 | 5,974 MB | 12 |
| | | | | | | |
| jsdom (Jest) | Mac | | 55.2 / 54.1 | 315 / 304 | | |
| old runner | Mac | before 28 Dec | 30.5 / 30.0 | 95 | | |

### The other seven projects

testoise DOM, `5b9727b`, Mac. These were not timed again on the final build.

#### Vue (1,077 tests)

| Setup | Wall s | CPU s | Memory GB | Failing |
|---|---|---|---|---|
| jsdom | 4.94 | 20.4 | 1.20 | 0 |
| happy-dom | 3.32 | 13.0 | 0.81 | 28-29 |
| testoise DOM | 1.26 | 4.3 | 0.83 | 0 |

#### Element Plus (2,791 tests)

| Setup | Wall s | CPU s | Memory GB | Failing |
|---|---|---|---|---|
| jsdom | 25.24 | 123 | 2.05 | 39-40 |
| happy-dom | 21.47 | 107 | 2.25 | 170-171 |
| testoise DOM | 4.93 | 26.8 | 3.75 | 5 (none only here) |

#### Mantine (20,637 tests)

| Setup | Wall s | CPU s | Memory GB | Failing |
|---|---|---|---|---|
| jsdom | 54.06 | 266 | 4.43 | 0-1 |
| happy-dom | 55.72 | 275 | 7.18 | 1,894 |
| testoise DOM (older build of 28 Dec) | 19.77 | 107 | 3.54 | 1 |

#### Ant Design (8,499 tests)

| Setup | Wall s | CPU s | Memory GB | Failing |
|---|---|---|---|---|
| jsdom | 180.53 | 871 | 12.30 | 0 |
| happy-dom | 120.95 | 770 | 17.39 | 565-570 |
| testoise DOM (older build of 28 Dec) | 29.52 | 160 | 6.43 | 0 |

#### Svelte (7,645 tests)

| Setup | Wall s | CPU s | Memory GB | Failing |
|---|---|---|---|---|
| jsdom | 12.65 | 40.4 | 2.12 | 0 |
| happy-dom | 11.86 | 35.0 | 2.19 | 312 |
| testoise DOM | 8.99 | 30.5 | 2.04 | 4 (all only here) |

#### Solid (4,678 tests)

| Setup | Wall s | CPU s | Memory GB | Failing |
|---|---|---|---|---|
| jsdom | 82.15 | 206 | 1.63 | 0 |
| happy-dom | 81.10 | 171 | 1.49 | 154 |
| testoise DOM | 11.29 | 34.7 | 2.18 | 1 (only here) |

#### GrapesJS (1,868 tests)

| Setup | Wall s | CPU s | Memory GB | Failing |
|---|---|---|---|---|
| jsdom | 9.33 | 53.9 | 4.07 | 0 |
| happy-dom | 51.26 | 50.0 | 4.10 | 354 |
| testoise DOM | 7.24 | 43.3 | 3.65 | 6 (all only here) |

**Not all of testoise DOM's lead on Vitest projects is the DOM.** testoise DOM turns Vitest's `isolate` setting off. With it also off for jsdom (same build):

| Project | jsdom, isolate on: wall / CPU / failing | jsdom, isolate off | testoise DOM |
|---|---|---|---|
| Vue | 5.0 s / 20 s / 0 | 1.9 s / 5.8 s / 4 and 0 | 1.3 s / 4.3 s / 0 |
| Element Plus | 25.6 s / 123 s / 39 | does not finish | 4.8 s / 26 s / 5 |
| Base UI | 41.2 s / 126 s / 0 | 41.0 s / 127 s / 0 | 13.0 s / 62 s / 0 |
| Svelte | 12.8 s / 40 s / 0 | 12.4 s / 38 s / 2 | 9.0 s / 30 s / 4 |
| Solid | 82.5 s / 206 s / 0 | 63 s / 42-44 s / 91-93 | 11.1 s / 34 s / 1 |

So against jsdom with isolate off, the CPU lead is 1.35x on Vue and 1.25x on Solid.

## Repeat runs: where 10x was reached

**These are not first runs.** I had reported some of them as first runs; that was wrong. From 28 December I counted only first runs toward 10x.

### Final build (testoise runner), repeat runs

Each side reused its own cache, with no file changed. Three rounds each.

| Project | Machine | jsdom: s / CPU s / GB | testoise runner: s / CPU s / GB | Time, CPU, memory factor |
|---|---|---|---|---|
| React Hook Form | Mac | 4.72 / 14.5 / 1.83 | 0.41 / 1.3 / 0.16 | **11.5x, 11x, 11x** |
| React Hook Form | Linux | 5.03 / 12.8 / 1.69 | 0.37 / 1.3 / 0.11 | **13.6x**, 9.8x, **15x** |
| Base UI | Mac | 42.6 / 139 / 8.08 | 8.8 / 30 / 0.67 | 4.8x, 4.6x, **12x** |
| Base UI | Linux | 56.4 / 155 / 3.75 | 7.9 / 27 / 0.65 | 7.1x, 5.8x, 5.8x |
| Sentry | Mac | 239 / 1,081 / 7.43 | 65.7 / 232 / 1.27 | 3.6x, 4.7x, 5.9x |
| Sentry | Linux | 350 / 1,126 / 7.66 | 80.1 / 293 / 1.09 | 4.4x, 3.8x, 7.0x |

On repeat Sentry runs the runner's peak memory is higher and uneven (0.61 to 1.41 GB). The build before the three changes does the same; I did not trace why.

The rest of this section is about the old runner and the builds between it and today's.

### What had to be true for a repeat run

- The compiled program from an earlier run was still there. No cache was removed between runs, the translators' caches included.
- The runner's notes from the earlier run were there too: which packages to load before making copies, which files need their own process, and, for Base UI, a table of number-format results.
- Nothing had changed. After an edit, see the "after one edit" table. A change of settings, lock file or runner means a full build.
- On CI, the cache has to be restored. A fresh machine gets the first-run figures.

### Old runner, 28 December snapshot, a clean state per file

| Project | Machine | Usual setup: s / CPU s / MB | Old runner: s / CPU s / MB | Time, CPU, memory factor |
|---|---|---|---|---|
| React Hook Form | Mac | 4.75 / 14.7 / 1,737 | 0.34 / 1.0 / 159 | **14x, 14x, 10.9x** |
| React | Mac | 46.7 / 249 / 6.1-8.9 GB | 4.0 / 15.1 / 590 | **11.7x, 16x, 10-15x** |
| Base UI | Mac | 41.6 / 130 / 7,571 | 4.0 / 17.7 / 680 | **10.3x**, 7.3x, **11x** |
| Sentry | Mac | 202 / 948 / 7,232 | 25.7 / 116 / 691 | 7.9x, 8.2x, **10.5x** |
| React Hook Form | Linux | 4.75 / 12.7 / 1,454 | 0.27 / 0.91 / 119 | **17.6x, 14x, 12x** |
| React | Linux | 50.25 / 196.5 / 5,399 | 4.85 / 18.0 / 497 | **10.4x, 10.9x, 10.9x** |
| Base UI | Linux | 51.45 / 139.5 / 6,610 | 5.26 / 20.4 / 484 | 9.8x, 6.8x, **13.7x** |
| Sentry | Linux | 311 / 1,081 / 7,106 | 35.1 / 136.5 / 580 | 8.9x, 7.9x, **12.3x** |
| Vue | Mac, in use | 9.6 / 47.7 / 1,327 | 1.1 / 3.2 / 594 | 8.7x, **15x**, 2.2x |
| Element Plus | Mac, in use | 28.6 / 147 / 2,001 | 2.7 / 11 / 0.9 GB | **10.8x, 13x**, 2.2x |
| Mantine | Mac, in use | 56 / 293 / 3,557 | 9.1 / 36 / 711 | 6.2x, 8.1x, 5.0x |
| Ant Design | Mac, in use | 173 / 918 / 8,668 | 13.3 / 53 / 1,046 | **13x, 17x**, 8.3x |
| date-fns (no DOM) | Mac | 6.18 / 26.4 / | 0.35 / 1.18 / | **17.7x, 22x** |
| Zod (no DOM, all files) | Mac | 18.4 / 79 / | 6.4 / 16 / | 2.9x, 4.9x |
| TanStack Query (27 Dec) | Mac | 30.55 / 111 / 1,795 | 3.86-4.31 / 17 / 893-977 | 7.1-7.9x, 6.5x, 1.8-2x |

Caveats:

- Part of the wall-time gain is better use of the cores. A day earlier, average cores in use (jsdom against old runner) were 3.1 against 4.5 on Base UI, 3.0 against about 3.8 on React Hook Form, 5.6 against 3.8 on React and 4.7 against 4.7 on Sentry. CPU seconds are the fairer number.
- date-fns shares state between files in two of its three packages. Shared on both sides it is 4.8x faster, not 17.7x.
- Zod waits for a native checker in one file, so 10x of the whole suite is not possible at 4 files at a time.
- Prettier did not gain: its own setup took 6.53 s and 39.8 CPU s, the old runner with a clean state 13 s and 49 (27 December, Mac in use).

### Old runner after one edit (the whole suite again)

| Project | Usual setup | Old runner |
|---|---|---|
| React Hook Form | 4.6 s | 0.63 s |
| Base UI | 41.8 s | 4.7 s |
| Sentry | 204 s | 27.8 s |

An earlier round (25 December) measured 5.9x, 3.8x, 5.5x and 5.8x faster after one edit on React Hook Form, Base UI, React and Sentry. From empty caches the same round gave only 2.1x, 2.7x, 2.8x and 3.7x.

### Later builds, repeat runs, same day and same machine

testoise runner lost part of the old runner's repeat-run speed.

| Project, machine | Old runner `05bd416`: s / CPU s / GB | testoise runner `d30e06d`: s / CPU s / GB |
|---|---|---|
| React Hook Form, Linux | 0.52 / 1.2 / 0.10 | 1.11 / 3.6 / 0.13 |
| Base UI, Mac | 4.9 / 20 / 1.5 | 6.8 / 24 / 1.1 |
| Base UI, Linux | 6.1 / 22 / 1.0 | 9.1 / 28 / 0.72 |
| Sentry, Linux | 36 / 139 / 0.57 | 69 / 249 / 1.2 |

No jsdom repeat run was taken in that round, so I give no factor. On Sentry the gap is in running the files, not in the build. About 40 CPU s of it came from running the 209 failing files a second time. The rest I have not explained. Compiling more ahead is ruled out.

## 2. What worked

### testoise DOM

| Change | Measured gain |
|---|---|
| My own DOM, holding what tests use | 1.3x-7.3x faster, 1.2x-5.9x less CPU than jsdom (table above) |
| Keeping installed packages loaded between files | Sentry 964 to 530 CPU s and 155 to 103 s (45% less CPU); Base UI 231 to 101 CPU s and 46 to 22 s (56%) |
| Edits to React, Emotion and other libraries (off by default now) | CPU: 1.09x on Sentry and Mantine, 1.05x on Ant Design, 1.02x on React Hook Form, nothing seen on Base UI |
| Using Bun's own zero timer under `bun test` | fixes 1,174 Sentry tests; costs wall +16% and CPU +9% |

Planted bugs on `5b9727b`, testoise DOM against jsdom: Sentry 104 and 104 caught (the same tests fail on all 150), React Hook Form 31 and 31, Base UI 12 and 12, React 8 and 8.

### Running tests

| Change | Measured gain |
|---|---|
| One compiled program and a copy of one loaded process per file (old runner against Vitest, jsdom in both, Base UI) | CPU 149 to 88 s, memory 8.6 to 1.5 GB, wall the same |
| Old runner with jsdom (repeat runs) | React Hook Form 1,738 to 329 MB; Base UI 7,380 to 645 MB; time only 1.2x-1.4x |
| Putting a copy's memory back after a file, not making a new copy (Sentry) | 3 ms against 110-140 ms of CPU per file |
| Compiling the program as many files of about 1 MB (Sentry) | compile 64 s to 4 s |
| Loading the usual packages before copying (React Hook Form) | 0.54 to 0.45 s |
| Full clean-up of the parent before copying (Sentry) | 55.5 to 42.9 s; memory written per copy 63 to 30 MB |
| New copy when one passes a memory limit (Sentry) | 4.10 to 1.54 GB, 33.2 to 35.1 s |
| testoise DOM answering `require('jsdom')` (React) | 12.73 to 10.90 s, 72.3 to 60.0 CPU s, 7.9 to 6.0 GB |
| Base UI's one giant test file split into 16 parts (off by default) | 0.66 GB for the suite against 1.66 GB; 7.93 s |

### testoise runner, first runs

| Change | Measured gain |
|---|---|
| Building module by module, not one bundle | Sentry build peak 4.0 to 0.56 GB, whole run 4.0 to 1.3 GB, 82 / 106 s to 79 / 80 s; Base UI build 1.17 to 0.51 GB |
| Skipping parse and regex work in the build where it cannot matter (Mac) | build step CPU: React Hook Form 3.3 to 0.7 s, Base UI 11.2 to 5.9, Ant Design 10.7 to 7.8, Sentry 24.2 to 13.1. No change to Sentry's total on Linux |
| Writing number-format results to disk in parts (Base UI peak) | Mac 2.15 to 0.80 GB (2 s slower on 22 s), Linux 1.86 to 0.57 GB |
| Copies exit when large, and a memory gate (Sentry) | Mac 1.21-1.28 to 0.62-0.64 GB, Linux 0.92 to 0.69 GB, at a cost in time (section 1) |
| Taking away `console.timeStamp`, so React 19.3 skips its performance tracks; a cheaper clock (Sentry) | 15% fewer instructions in the run; median 111 to 102 s and 390 to 351 CPU s on a loaded Mac; nothing to see on noisy Linux |
| Sleeping turns, not a spinning clock, while waiting for timers | 273 CPU s against 274-279 before the timers change (Sentry); the spin had cost about 30% |
| Fixing Jest behaviour that Bun or the runner did differently (Sentry) | 205-209 failing to 6; second run of failing files 70-83 CPU s to 3.3-3.6 |

### Finding slow tests: lint rules and `overdraw`

These change the tests, so they are not part of the same-tests factor.

| What | Measured |
|---|---|
| `overdraw` on Sentry | 68% of 1.70 million drawn elements are never looked at |
| `overdraw` after its fix | names 595 tests in 207 files, down from 800 in 238; none names a generic wrapper from my list (277 before) |
| Lint rules on Sentry | 10 sleeps, 1 wait for absence, 41 groups of repeated renders |
| Fixing 15 of the worst files by hand | jsdom 33.9 to 27.6 s, testoise runner 4.15 to 3.78 s (warm caches); what that gives a whole suite is in section 3 |

### Plain `bun test`

Each `--isolate` file throws away the engine's optimised code. The testoise preload now tells the engine to optimise later (`Bun.unsafe.setJITPolicy(100)`). Measured on Linux:

| Suite | CPU s | Wall s |
|---|---|---|
| React Hook Form | 9.0 to 5.4 | 2.33 to 1.42 |
| Base UI | 92.5 to 70.0 | 23.8 to 17.9 |
| two folders of Sentry | 32.0 to 24.7 | 8.25 to 6.34 |

One of 8 further Base UI runs showed no gain. On a machine with more cores than workers it can cost wall time.

## 3. What did not work

### Built or run, and dropped

| Idea | Measured | Why it failed |
|---|---|---|
| Long-lived warm workers in testoise runner | Base UI run CPU 20.9 to 19.3 s (modules run again) or 18.1 (kept, with failures); whole Sentry did not finish (15 GB) | little to win, and state leaks |
| Keeping the preload loaded in plain `bun test` | React Hook Form about 10 to 5.0 CPU s; Base UI 100.7 to 53.3 with 31-33 failures; Sentry does not start | leaks and crashes |
| Running in the parent the modules that every copy loads again (Prettier) | 20 of 24 made tests fail | not a fresh state per file |
| Copying the process at a shared test beginning | 5-6% at the real price of a copy | too little |
| Drawing once and copying the result | 1% where provably the same, 6% at most | too little |
| New copy after 20, 50 or 150 files | +0.8, +3.9, +8.8% CPU | slower in every round |
| A fork per file in place of putting memory back | instructions +2%, mean copy memory 127 to 47 MB | more work |
| Compiling everything ahead | run instructions -5%, build about +10 CPU s | cancels out |
| Compiling little or nothing ahead | React Hook Form 9.5 to 5.5 CPU s; Base UI 62 to 73 | good for small suites only; I found no safe rule |
| `bun build --no-builtin-modules` | 2.4-3.6 CPU s less to compile on Mac | 3 of 3 Sentry runs on Linux gave no result |
| A memory cap on the copies' engine | Linux copy CPU 447 against 303 s | much slower |
| The engine's "mini VM" mode | copies 0.61 GB | 1.6x the CPU |
| 80 MB budget per copy | 0.63 GB | 126 against 90 s |
| Memory put-back for every copy with only a start gate | 214-259 s against 136 s on Linux | slower |
| A turn of the event loop after every test | broke 13 tests in 5 files | Jest does not do it |
| Heap cap under Jest / Vitest | Base UI worker memory -30% | Sentry's workers ran out of memory, 19 tests lost |
| Garbage collection on one thread | Base UI 7-20 CPU s less | Sentry got slower (472 against 442) |
| V8 flags (Sentry, DOM, base 448 CPU s) | 64 MB young space +19 to +25; no Maglev +43 to +52; no TurboFan +84 to +95 | all worse |
| Putting memory back written in the Blood language | 12% more instructions and 3% more time than C | no gain |
| Laying out code by use | +3% | worse |
| Three small speed-ups of my own code (mock getters, clock polling, listener stacks) | real in microbenchmarks, whole suites inside the noise | too small (kept anyway) |
| Bun built with profile-guided optimisation | -4.7% instructions, -2.2% CPU on Sentry | too small, and it means shipping my own Bun |
| All unmerged small gains of the old runner added up | Sentry 115.2 to 113.2 CPU s, needed 93 | small gains do not add up to 10x |
| Rewriting tests that draw more than they check, and sleeps (15 worst Sentry files) | jsdom 33.9 to 27.6 s, testoise runner 4.15 to 3.78 s (warm caches). **Projected** for the whole suite: about 11 of 591 s of test time, about 1% CPU | moving checks to smaller tests first lost 3 planted bugs until a whole-screen test was put back |

### Probed only for the ceiling, never built

| Idea | Ceiling found |
|---|---|
| Virtual clock, skipping idle waits | 0.1 s per worker on Sentry, under 1 s of 64 on Base UI |
| My own faster `getByRole` and other queries | all queries are 1.1-1.3% of CPU |
| My own `user-event` or `expect` | 1.1-3% and 0.9% |
| Native code for the DOM | no DOM function above 0.6% of sampled JavaScript |
| Cheaper export getters in the bundle | 7.7-13.7 ns a read, no variant better; it needs the engine |
| A run-wide shared cache (Emotion, `Intl`, dates, parsers) | under 2% |
| No garbage collection at all | 0% instructions; a copy grows from 0.27 to 2.5 GB |
| No tidy-up, or none after a file's last test | 0% and about 0.2% |
| Loading shared modules in the parent (testoise runner, 198 Sentry files) | 8.94 against 10.54 s, CPU 37.5 against 36.9 |
| Modules whose loading has no effect, kept loaded | at most 1.7% on Sentry |
| Production build of React | about 13% on Sentry, but warnings and `act` behave differently: not the same tests |
| Another engine (V8) for the same code | 1.8x to 5x slower than compiled code |
| Faster property reads or calls in the engine | a read is already about 0.5 ns; calls 5-6% of samples |

### A warm cache between CI runs (not counted)

Reusing results of unchanged tests can cut far more than 10x on a typical change: in a replay of 100 Sentry commits, the median test time to run again fell from 3.0% to 0.3% (mean 27.2% to 9.7%). This was emulated, not run end to end, and it is not a first run, so I set it aside.

## 4. Why I did not reach 10x on time and CPU

**Most of the work is the suite's own JavaScript**: React in development mode, the app, its libraries and the test bodies. It is 55-70% of the JavaScript in every profile. With testoise, the build and the host runner all free, that alone is still 1.4x (Sentry) to 1.7x (Base UI) over the CPU target. jsdom runs the same code.

**Sentry with testoise DOM in Jest**, by what the machine code is doing (471 CPU s in this round):

| Share | What |
|---|---|
| 41% | running JavaScript |
| 18% | garbage collection |
| 10% | engine runtime (cache misses, object shape changes) |
| 10% | other native code in Node |
| 7% | optimising compiles |
| 4.7% | system calls |
| 3.7% | native add-ons |
| the rest | memory allocation and copies, parsing |

By whose code (main thread): react-dom 16%, testoise DOM 14%, the app 13%, Node internals 8%, SWC 7%, garbage collection 7%, Emotion 6%, Jest 6%, react-aria 4.5%.

**testoise runner, Sentry first run** (build of 29 December, 315 CPU s):

| Phase | Wall s | CPU s | Peak GB |
|---|---|---|---|
| bundle | 5.8 | 11 | 3.8 |
| rewrite the output | 1.2 | 1.4 | 1.2 |
| compile ahead | 20-21 | 45-47 | 3.2 |
| run the files | 40 | 176 | |
| run 209 failing files again under `bun test` | 20 | 79 | |

Later builds cut the build's memory and CPU and the second run (section 2). On the 30 December speed build the build is still about 36 CPU s of the 95 allowed, and the run about 200.

**The engine is already in its fastest mode.** The same bundle, Linux, wall ms:

| Passes over the code | compiled ahead | JavaScriptCore JIT | V8 |
|---|---|---|---|
| 1 (what a test file does) | 9-10 | 52-53 | 49-50 |
| 30 | 145-147 | 300-303 | 367-369 |
| 300 | 1,354-1,383 | 1,689-1,740 | 2,504-2,567 |

Making all compiled code twice as fast would give at most 1.37x (Base UI) and 1.6x (Sentry), because 25-30% of the time is in the engine's C++ code.

**Projection, not a measured run** (CPU s / wall s, upper bounds, overlaps ignored):

| | Sentry, runner | Base UI, runner | Sentry, DOM in Jest | Base UI, DOM in Vitest |
|---|---|---|---|---|
| that round | 315 / 90 | 66 / 29 | 403 / 75 | 62 / 13 |
| realistic fixes | about 205 / 60 | about 55 / 24 | about 340 | about 50 |
| everything that is not the suite's own code free | about 135 / 33 | about 22 / 7 | about 280 | about 37 |
| 10x target | 96 / 21 | 13 / 4.1 | 96 / 21 | 13 / 4.1 |

**Memory** is within reach for testoise runner, where the peak was the build. Under Jest and Vitest, 10x would mean about 170 MB per worker, which their process layout does not allow.

## 5. Where tests behave differently, and Bun gaps

### testoise DOM against jsdom

Tests that pass on jsdom and fail on testoise DOM (`5b9727b`):

- React (1): `useActionState` returning binary state in a form submission.
- Svelte (4): rich content in `optgroup` and `option`; two HTML entity cases.
- Solid (1): an event's `timeStamp` on the legacy epoch clock.
- GrapesJS (6): repeated style declarations (3), a value with semicolons, multiple font faces, a disabled label.

Also:

- Element Plus on `adcc537` (not rechecked on the final build): 13 uncaught "f is not a function" errors from testoise DOM while the carousel tests run, so the run fails although all 2,791 tests pass.
- "Not implemented" reports skipped a test's `console.error` spy. Fixed.
- testoise DOM's own timers changed what ran before a test ended (24 Sentry tests under `bun test`). Using Bun's own zero timer fixed most. With it, two tests that pass in the runner still fail under plain `bun test`. Turn-based timers fix those two and break the others, so plain `bun test` cannot have both.
- A sleeping clock in place of a spinning one saved CPU under plain `bun test` but failed 7 tests in some runs. Not kept.

### With library edits on (`speedEdits: true`)

- Emotion's `<style>` tag is missing from `renderToString` in a Jest `node` environment file.
- React Profiler durations read 0, and `captureOwnerStack()` is empty.
- `user-event` events have no own properties, and element prototypes and own property names differ.
- Stack line numbers move, and some spies see fewer calls.

Even with edits off, React, the JSX runtimes, `scheduler`, the Ant Design CSS-in-JS cache and `@vue/test-utils` get small reset edits in Jest and Vitest, because packages stay loaded between files.

### testoise runner

- Sentry on the final build: 5 test names fail (two of them reported twice) and 1 file does not load, which the runner counts as 7. jsdom fails 0 to 4 in the same rounds. About 200 tests that failed before now pass. Causes I wrote down: a setup file missing from the project's Bun preload (2 tests), V8 wording of a cycle error (1), JavaScriptCore giving errors own `line`, `column` and `sourceURL` (1), Bun gap A below (1 test) and Bun gap B (the file that does not load). The runner also counts 28,944 tests against jsdom's 29,110, because the file that does not load holds 168.
- Planted bugs: at `adcc537` it caught 100 of jsdom's 104 on Sentry. At `c2ff4a6` it misses none. React Hook Form 31 of 31, Base UI 12 of 12, Vue 8 of 8 (`adcc537`).
- Other projects on `adcc537`: Vue's DOM tests run with 9 failing (8 also fail under plain `bun test`). Mantine runs with 969 failing, on the final build too; on `adcc537` 966 of them came from the project's own guard against React `act` warnings. Ant Design, Element Plus, Svelte and GrapesJS do not run whole. React and Solid are not ported. GrapesJS's data tests take over 6 GB under Bun.
- A Sentry replay test with a race of its own failed about 1 in 8 whole runs with the old runner, and 0 of 200 with jsdom.
- When packages stayed loaded between files in the old runner, 3 of 71 planted leaks still got through.

### Bun and JavaScriptCore

The three reproductions here **have not been posted upstream**. Bun 1.5.0 (`9749a871a`).

**A. `toMatchObject` does not look into an array behind a Proxy.**

```js
import {test, expect} from 'bun:test'
test('proxy array', () => {
  expect({k: new Proxy([{a: 1, b: 2}], {})}).toMatchObject({k: [{a: 1}]}) // fails; passes without the Proxy
})
```

**B. A child process's pipes show no file descriptor.**

```js
const c = require('node:child_process').spawn('/bin/cat', [], {stdio: ['pipe', 'pipe', 'inherit']})
console.log(c.stdout._handle, c.stdout.fd) // Bun: undefined undefined. Node: _handle is a Pipe with .fd
c.kill()
```

**C. `bun test --isolate` spends much of its CPU on JIT compiles it then throws away.** Needs `react` and `react-dom`.

```sh
for i in $(seq 100); do cat > f$i.test.js <<'T'
const { expect, test } = require('bun:test');
const React = require('react');
const { renderToString } = require('react-dom/server');
const Row = ({ n }) => React.createElement('li', { className: 'row', 'data-n': n }, React.createElement('b', null, 'item ', n), ' of list');
for (let k = 0; k < 20; k++)
  test('renders ' + k, () => {
    const html = renderToString(React.createElement('ul', null, Array.from({ length: 100 }, (_, n) => React.createElement(Row, { key: n, n }))));
    expect(html).toContain('item <!-- -->99');
  });
T
done
echo 'if (process.env.JITP) Bun.unsafe.setJITPolicy(Number(process.env.JITP));' > preload.js

time bun test --isolate --parallel=4 --only-failures --preload=./preload.js
time JITP=10  bun test --isolate --parallel=4 --only-failures --preload=./preload.js
time JITP=100 bun test --isolate --parallel=4 --only-failures --preload=./preload.js
```

macOS arm64, three rounds each:

| Thresholds | CPU s | Wall s |
|---|---|---|
| default | 2.92-2.95 | 0.33-0.34 |
| `setJITPolicy(10)` | 2.24-2.25 (-24%) | 0.34-0.35 |
| `setJITPolicy(100)` | 1.72 (-41%) | 0.39 (+18%) |

Other gaps I hit:

- `bun test -c file` ignores the file and loads `bunfig.toml`. `--config=file` works.
- Compiled programs lock built-in objects. `bun test --aot` lets test code replace them; a program built with `--compile --aot` has no such switch.
- `fork`, which the runners use, keeps only one thread: the engine's collector and compiler must run on it, and the allocator's background thread has to be turned off. With `MIMALLOC_PURGE_DELAY=0`, reused copies hung on Linux.
- On Linux kernel 6.17, the page listing call (`PAGEMAP_SCAN`) returned an end address before the last range it had returned when there were more than 512 ranges. That crashed the memory put-back until I worked around it.
- Bun's profiler counts idle time as the next function's time.

Separately, on 28 December I did post three other items to Bun: comments on [#7384](https://github.com/oven-sh/bun/issues/7384) (type re-export) and [#50336](https://github.com/oven-sh/bun/issues/50336) (shape numbers), and a new issue [#51848](https://github.com/oven-sh/bun/issues/51848) (a flag to name replaceable built-ins). The fixes suggested there are untested.

## 6. What was not checked, and figures I corrected

### Not checked

- Final build: timings for Mantine, Vue, Element Plus and the other projects not listed in section 1; Linux first runs for React Hook Form and Base UI; happy-dom.
- Repeat runs after editing a file, on the final build.
- A fresh install with npm, pnpm or yarn. React 18.
- x64 (Intel, AMD). Under emulation on arm64 the memory put-back could not run. Windows was never tried; WSL is Linux but was not tested.
- Linux for testoise DOM beyond four projects.
- A quiet machine for most 29 and 30 December runner figures. Single runs differed by up to 10% and sometimes far more.
- The web platform tests. testoise DOM is checked against jsdom and real projects only.

### Corrected

| Earlier claim | What was true |
|---|---|
| 28 December old-runner figures labelled "first run" | the program from earlier sessions was still there; true first runs are far slower |
| Early "from nothing" build times | Jest's translation cache was warm; the gain fell to 1.5-2.7x |
| Early Base UI "from nothing" times | Vitest's disk cache was still full, on both sides |
| "React's first run is slower than its own Jest" | that baseline was Jest with testoise DOM; against jsdom the old runner was 1.8x faster with 3.3x less CPU |
| Zod 8.6x | it left out one file and 28 failing tests; with all files, 2.9x faster |
| date-fns 4.1x | one side shared state and the other did not; like for like 17.7x (clean) or 4.8x (shared) |
| An early 10.9x less memory on React Hook Form | 9.8x with a meter that counts shared memory once |
| "84% of time is compiled code" | the sampling tool had dropped small entries; see section 4 |
| testoise DOM is 9.1% of Sentry's time | 5.9% once idle time is taken out of the profile |
| The runner had library edits off | they were on by default; now off |
| "No difference" between old and new in one comparison | both sides had run the same code |
| `overdraw` under `CI=1` on Sentry reported 0% overdraw, silently | the project turns React's owner stacks off in CI; fixed |

Also worth knowing:

- The first-run figures for testoise DOM were taken with library edits on. They are off by default now; on those projects they were worth 1.00x to 1.09x CPU.
- The Mantine and Ant Design testoise DOM rows come from a build a day older than `5b9727b`.
- Some timings were thrown away: a flat battery halved the machine's speed, and runaway processes took cores and memory.
- At one point the runner ignored a fresh edit when it re-ran a file under Node, and caught 0 of 104 planted bugs. Planting bugs found it; passing tests had not.

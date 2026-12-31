#!/bin/bash
# configs.sh <runner/bun>: what a second set-up's bunfig says of retries and reruns holds for its files; a program built
# for some files only (TESTOISE_ONLY) is not taken for one that has them all.
front=$1; T=$(cd "$(mktemp -d)" && pwd -P); trap 'rm -rf "$T"' EXIT; cd "$T" || exit 1
export TESTOISE_NO_RECHECK=1
mkdir one two
printf '[test]\nroot = "one"\n' > one.toml
printf '[test]\nroot = "two"\nretry = 2\nrerunEach = 3\n' > two.toml
printf "import {test} from 'bun:test'\ntest('a', () => {})\n" > one/a.test.ts
printf "import {test, expect} from 'bun:test'\nlet n = 0\ntest('flaky', () => { expect(++n).toBeGreaterThan(1) })\n" > two/b.test.ts
bun --no-env-file --no-install "$front/cli.ts" -c one.toml -c two.toml > out.log 2>&1; status=$?
# (`a` once, `flaky` three times, each passing on a try again.)
if [ $status = 0 ] && grep -q "^ 4 pass" out.log; then echo "ok   each set-up's retry and rerunEach"; else echo "FAIL set-ups: exit $status"; cat out.log; exit 1; fi
rm one.toml two.toml; printf "import {test} from 'bun:test'\ntest('b', () => {})\n" > two/b.test.ts
TESTOISE_ONLY=1 bun --no-env-file --no-install "$front/cli.ts" ./one > out.log 2>&1
TESTOISE_ONLY=1 bun --no-env-file --no-install "$front/cli.ts" ./two > out.log 2>&1; status=$?
if [ $status = 0 ] && grep -q "^ 1 pass" out.log; then echo "ok   a program for some files is not one for others"; else echo "FAIL only: exit $status"; cat out.log; exit 1; fi

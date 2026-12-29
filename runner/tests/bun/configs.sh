#!/bin/bash
# configs.sh <runner/bun>: what a second set-up's bunfig says of retries and reruns holds for its files.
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

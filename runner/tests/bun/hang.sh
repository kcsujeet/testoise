#!/bin/bash
# hang.sh <runner/bun>: a file that waits for what will not come, outside any test's time limit, is ended and named.
front=$1; T=$(cd "$(mktemp -d)" && pwd -P); trap 'rm -rf "$T"' EXIT; cd "$T" || exit 1
printf "import {test} from 'bun:test'\nsetInterval(() => {}, 1000)\nawait new Promise(() => {})\ntest('never', () => {})\n" > a.test.ts
printf "import {test} from 'bun:test'\ntest('other', () => {})\n" > b.test.ts
TESTOISE_QUIET_S=3 TESTOISE_NO_RECHECK=1 perl -e 'alarm 60; exec @ARGV' bun --no-env-file --no-install "$front/cli.ts" > out.log 2>&1; status=$?
if [ $status = 1 ] && grep -q "a.test.ts gave no sign of life" out.log && grep -q "^ 1 pass" out.log; then echo "ok   an idle hang is ended"; else echo "FAIL hang: exit $status"; cat out.log; exit 1; fi

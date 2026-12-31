#!/bin/bash
# notests.sh <runner/bun>: a file that reports no tests, or fewer than it declares, fails the run and is named.
front=$1; T=$(cd "$(mktemp -d)" && pwd -P); trap 'rm -rf "$T"' EXIT; cd "$T" || exit 1
printf "import {test} from 'bun:test'\ntest('one', () => {})\n" > a.test.ts
echo 'export {}' > none.test.ts
# (Declares a failing test only here, so `bun test` passes the file with one test fewer: ours has to stand.)
printf "import {test} from 'bun:test'\ntest('a', () => {})\nif (process.env.TESTOISE_OUT) test('b', () => { throw new Error('no') })\n" > fewer.test.ts
bun --no-env-file --no-install "$front/cli.ts" > out.log 2>&1; status=$?
if [ $status != 0 ] && grep -q "none.test.ts reported no tests" out.log && ! grep -q "a.test.ts reported" out.log; then echo "ok   no tests is said"; else echo "FAIL no tests: exit $status"; cat out.log; exit 1; fi
if grep -q "(fail) b" out.log; then echo "ok   fewer tests under bun test is not a pass"; else echo "FAIL fewer tests"; cat out.log; exit 1; fi

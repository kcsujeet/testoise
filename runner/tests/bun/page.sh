#!/bin/bash
# page.sh <runner/bun>: the page started by a set-up file of the project's own, and not preloaded by itself.
front=$1; R=$(cd "$front/../.." && pwd); T=$(cd "$(mktemp -d)" && pwd -P); trap 'rm -rf "$T"' EXIT; cd "$T" || exit 1
mkdir -p node_modules/@ilamy; ln -s "$R" node_modules/@ilamy/testoise
echo '{"name":"p"}' > package.json
printf '[test]\npreload = ["./setup.ts"]\n' > bunfig.toml
printf 'import { startTestoiseDom } from "@ilamy/testoise/bun/dom/start"\nstartTestoiseDom({ url: "http://page.test/" })\n' > setup.ts
printf "import {test, expect} from 'bun:test'\ntest('page', () => { document.body.innerHTML = '<p>x</p>'; expect([document.querySelector('p')!.textContent, location.host]).toEqual(['x', 'page.test']) })\n" > a.test.ts
TESTOISE_NO_RECHECK=1 bun --no-env-file --no-install "$front/cli.ts" > out.log 2>&1; status=$?
if [ $status = 0 ] && grep -q "^ 1 pass" out.log; then echo "ok   a set-up file that starts the page"; else echo "FAIL page: exit $status"; cat out.log; exit 1; fi

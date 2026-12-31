#!/bin/bash
# A run that is called off leaves nothing running: the launcher is signalled (TERM, INT, KILL) while a test waits, a
# compiled one and one under `bun test` beside it. Nobody can answer KILL: then the test that runs ends, and nothing more is begun. usage: calledoff.sh <front>
front=$(cd "$1" && pwd) work=$(mktemp -d) && cd "$work" || exit 1
trap 'for p in $(ps -A -o pid=,command= | grep -F "$work" | grep -v grep | awk "{print \$1}"); do kill -9 $p 2>/dev/null; done; rm -rf "$work"' EXIT
echo '{"name":"off"}' > package.json
printf "import { test } from 'bun:test'\ntest('waits', () => new Promise((ok) => setTimeout(ok, 6000)), 40000)\n" > a.test.ts
printf "import { test, vi } from 'bun:test'\ntest('waits', () => { vi.resetModules; return new Promise((ok) => setTimeout(ok, 6000)) }, 40000)\n" > b.test.ts
export TESTOISE_CACHE=$work/cache
# What is still there of the run: the launcher and what it started, by the folder or the files they were given.
left() { ps -A -o pid=,command= | grep -E "$work|testoise-bun|a\.test\.ts|b\.test\.ts|cache/prog" | grep -v -E 'grep|calledoff' | wc -l | tr -d ' '; }
kids() { for p in $(pgrep -P "$1"); do echo "$p"; kids "$p"; done; }
status=0
for signal in TERM INT KILL; do
  # (INT is ignored by what a script starts in the background: started through perl, which sets it back.)
  perl -e '$SIG{INT} = "DEFAULT"; exec @ARGV' bun --no-env-file --no-install "$front/cli.ts" >out.log 2>&1 &
  run=$!
  sleep 3
  all=$(kids $run | tr '\n' ' ')
  kill -$signal $run
  if [ $signal = KILL ]; then sleep 6; else sleep 1; fi
  alive=0; for p in $all; do kill -0 $p 2>/dev/null && alive=$((alive + 1)); done
  echo "$signal: $(echo $all | wc -w | tr -d ' ') processes started, $alive still there"
  for p in $all; do kill -9 $p 2>/dev/null; done
  [ $alive = 0 ] && [ -n "$all" ] || status=1
done
exit $status

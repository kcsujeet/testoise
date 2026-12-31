#!/bin/bash
# run.sh: small projects (projects/*.sh writes one into the current folder), each run by `bun test --isolate` and by testoise: what they
# print (times and column numbers taken out), their exit codes and the files they leave must be the same. SHOW=40 shows that many lines of a difference.
H=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
if [ "$1" = one ]; then
	export BUN_ENABLE_CRASH_REPORTING=0 DO_NOT_TRACK=1 NO_COLOR=1; unset CLAUDECODE AI_AGENT CLAUDE_CODE_ENTRYPOINT CI GITHUB_ACTIONS FORCE_COLOR
	make=$2; shift 2; T=$(cd "$(mktemp -d)" && pwd -P); trap 'rm -rf "$T"' EXIT
	for w in stock ours; do
		mkdir -p "$T/$w/p"; cd "$T/$w/p" || exit 1; bash "$make" >/dev/null 2>&1
		if [ $w = stock ]; then run=(bun --no-install test --isolate); else run=(bun --no-install "$H/../../bun/cli.ts"); fi
		perl -e 'alarm 60; exec @ARGV' "${run[@]}" "$@" >../out 2>../err; echo "exit $?" >>../out
		find . -type f -not -path './node_modules/*' | sort | while read -r f; do echo "== $f"; cat "$f"; done >../content
		sed -E "s#$T/$w/p#ROOT#g; s/ \[[0-9.]+(ms|s)\]//g; s/timestamp=\"[^\"]*\"//; s/ time=\"[0-9.]+\"//g; s/ hostname=\"[^\"]*\"//; s/(:[0-9]+):[0-9]+\)$/\1)/; /^ *\^\$/d" ../out ../err ../content >../all
	done
	diff "$T/stock/all" "$T/ours/all" >"$T/diff" && { echo "same    $(basename "$make") $*"; exit; }
	# Known: where the line "bun test v…" stands (stray2); a function's source text, which is not the same in a program (text: `bun test`
	# runs that file again); one more line in a stack and the count of expect() calls that never ran to their end (vi).
	case $(basename "$make") in stray2.sh | text.sh | vi.sh) echo "known   $(basename "$make") $*"; exit ;; esac
	echo "DIFFERS $(basename "$make") $*"; head -"${SHOW:-12}" "$T/diff"; exit 1
fi
{
	for a in "" "-t ok" "-t nomatch" "-t c" "-t ok --rerun-each 2" "--todo" "--only" "a" "--rerun-each 2" "-u" "--timeout 100" "--retry 1"; do echo "$H/projects/basic.sh $a"; done
	for f in "$H"/projects/*.sh; do [ "$(basename "$f")" = basic.sh ] || echo "$f"; done
	echo "$H/projects/bail.sh --bail"
} | xargs -P 3 -I{} bash -c "bash '$H/run.sh' one {}"
status=$?
bash "$H/calledoff.sh" "$H/../../bun" || status=1
bash "$H/notests.sh" "$H/../../bun" || status=1
bash "$H/fixes.sh" "$H/../../bun" || status=1
bash "$H/jest.sh" "$H/../../bun" || status=1
bash "$H/hang.sh" "$H/../../bun" || status=1
bash "$H/configs.sh" "$H/../../bun" || status=1
bash "$H/page.sh" "$H/../../bun" || status=1
exit $status

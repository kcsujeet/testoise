#!/bin/bash
# build.sh: the collected modules in $TESTOISE_BUILD_DIR (mods.json) -> full.cjs and its parts, then compiled ahead of time to full.aot.
A=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$TESTOISE_BUILD_DIR" && bun "$A/build.ts" "$TESTOISE_BUILD_DIR" "$(cd "$A/../.." && pwd)" || exit 1
S=$SECONDS; rm -f full.aot
bun build --compile --aot --no-compile-runtime --compile-exec-argv=--no-install --aot-allow-code-from-disk full.cjs $(ls | grep -E '^part[0-9]+\.cjs$') --outfile full.aot.new 2>&1 | grep -v '^warn' | tail -30
mv -f full.aot.new full.aot; echo "compile took $((SECONDS-S)) s"; ls -la full.aot

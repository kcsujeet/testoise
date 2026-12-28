// Single parts of the runner, each on its own: seconds. `bun test ./runner/tests/parts.test.ts`
import { expect, test } from "bun:test";
import { fstatSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-ignore
import linux from "../core/linux.cjs";

const core = join(import.meta.dir, "../core");

// A C program over one of the runner's C files: what it prints and how it ends.
const c = (main: string, source: string) => {
	const dir = mkdtempSync(join(tmpdir(), "testoise-part-"));
	try {
		writeFileSync(join(dir, "main.c"), main);
		const built = Bun.spawnSync([
			"cc",
			"-O2",
			"-o",
			join(dir, "a"),
			join(dir, "main.c"),
			join(core, source),
		]);
		expect(built.stderr.toString()).not.toContain("error:");
		const r = Bun.spawnSync([join(dir, "a")]);
		return { code: r.exitCode, out: r.stdout.toString() };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};

test("the list of open descriptors holds none that the listing itself opened", () => {
	const folder = process.platform === "linux" ? "/proc/self/fd" : "/dev/fd";
	const open: number[] = linux.listed(folder);
	expect(open).toContain(2);
	// Each is still open now that the list is made (fstat throws for one that is not).
	expect(() => open.map((fd) => fstatSync(fd))).not.toThrow();
});

test("the board holds more than 64 groups and 1024 slots, and refuses what it cannot", () => {
	const r = c(
		`#include <stdio.h>
#include <stdint.h>
int32_t *board(int, int, int, int); void board_ready(void); int board_waits(int); int board_take(int); int board_done(int);
int main(void) { int32_t *f = board(2, 2000, 1000000, 0); f[0] = 1; f[3] = 100; f[8] = 1; f[11] = 5000; board_ready();
  printf("%d %d %d %d", board_waits(100), board_waits(5000), board_take(1500), board_done(1500)); fflush(stdout); board_take(1 << 20); return 0; }`,
		"board.c",
	);
	expect(r.out).toBe("1 1 0 0");
	expect(r.code).toBe(97);
});

test.if(process.platform === "darwin")(
	"a signal handler set after the snapshot is gone after a rewind",
	() => {
		const r = c(
			`#include <signal.h>
#include <stdio.h>
#include <unistd.h>
int snap(void); void back(int);
static void heard(int s) { (void)s; }
int main(void) { int k = snap(); if (k < 0) return 2; if (!k) { signal(SIGUSR2, heard); signal(SIGTERM, SIG_IGN); back(1); }
  struct sigaction a, b; sigaction(SIGUSR2, 0, &a); sigaction(SIGTERM, 0, &b);
  char q[8]; write(1, q, snprintf(q, sizeof q, "%d %d", a.sa_handler == SIG_DFL, b.sa_handler == SIG_DFL)); _exit(0); }`,
			"rewind.c",
		);
		expect(r).toEqual({ code: 0, out: "1 1" });
	},
);

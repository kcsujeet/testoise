// The board: which test file comes next. It lies in memory all copies share, so a rewind does not touch it.
// At most `lanes` files run at a time. There may be more copies than that (`ahead`): a copy that has finished its file gives its place away before it puts its memory back,
// takes its next file and loads it, and waits for a place before it runs the first test (board_go).
// Files lie in the order of the time they took last, the slowest first, and are taken from both ends: all places but one get the slowest that is left, one gets the quickest. A file that
// runs for a few milliseconds takes longer to load and to put back than to run: beside slow files the spare copies keep up with that, but many such files at the end would leave places
// empty. This way a run ends with files of middling length. One that needs more memory than the others leave of `budget` is passed over, once: from then on (`held`) others are
// only given out if they leave it its share, so it starts as soon as the files that ran before that have ended. (Without this the hungriest files, which are also the slowest, waited until
// nothing else was left and then ran one after another, places empty beside them; and as nothing pressed them to clean up there, they were noted as even hungrier for the next run. One that leaves no room for others at all still waits for the end.)
#ifdef __linux__
#define _GNU_SOURCE
#include <limits.h>
#include <linux/futex.h>
#include <sys/syscall.h>
#include <time.h>
#else
#include <mach/mach_time.h>
#include <os/os_sync_wait_on_address.h>
#endif
#include <stdatomic.h>
#include <stdint.h>
#include <sys/mman.h>
#include <unistd.h>
// (Far above what any run asks for. Pages nobody writes to take no memory, and all of it is checked on the way in.)
#define SLOTS 65536
#define GROUPS 65536
#define LEAVE 30 // MB kept free for each copy that has no file yet
enum { WAITS, SLOW, QUICK }; // state: waits, or was taken from this end
typedef struct { int32_t need, state, pages, group, _[4]; } File; // need and group are the caller's to write, before board_ready
typedef struct { _Atomic uint32_t lock, bell; int32_t files, lanes, ahead, running, loading, left, first, end, slow, slots, held, mark, turns; int64_t budget, used; int32_t mem[SLOTS]; int32_t holds[SLOTS], last[SLOTS], lane[SLOTS], ready[SLOTS], taken[SLOTS], turn[SLOTS], waits[GROUPS], most; int64_t top; File f[]; } Board;
typedef struct { uint64_t ask, take, ready, place, done, slot; } Times; // when a file was asked for, given out, loaded, given a place, done
static Board *B; static Times *T;
#ifdef __linux__
static uint64_t ticks(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (t.tv_sec * 1000000000ull + t.tv_nsec) * 3 / 125; } // in the Mac's unit, 125/3 ns
#define NOW ticks()
#define WAKE(p) syscall(SYS_futex, p, FUTEX_WAKE, INT_MAX, 0, 0, 0)
#define WAIT(p, was) syscall(SYS_futex, p, FUTEX_WAIT, was, 0, 0, 0)
#else
#define NOW mach_absolute_time()
#define WAKE(p) os_sync_wake_by_address_all((void *)(p), 4, OS_SYNC_WAKE_BY_ADDRESS_SHARED)
#define WAIT(p, was) os_sync_wait_on_address((void *)(p), was, 4, OS_SYNC_WAIT_ON_ADDRESS_SHARED)
#endif
static int G = -1; // the group this process takes files of (-1: any)
static void lock(void) { uint32_t me = getpid(), no; for (int i = 0; no = 0, !atomic_compare_exchange_strong(&B->lock, &no, me); i++) if (i > 20) usleep(20); }
static void unlock(void) { atomic_store(&B->lock, 0); }
static void ring(void) { atomic_fetch_add(&B->bell, 1); WAKE(&B->bell); }
// Gives the lock back and waits for the next bell.
static void rest(void) { uint32_t b = atomic_load(&B->bell); unlock(); WAIT(&B->bell, b); }
// Makes the board; the caller then writes each file's need. 0: could not.
static void within(int n, int max) { static const char no[] = "testoise: more copies or projects than the board holds\n"; if (n >= 0 && n < max) return; write(2, no, sizeof no - 1); _exit(97); }
int32_t *board(int files, int lanes, int budget, int ahead) { within(lanes + ahead, SLOTS); size_t n = sizeof(Board) + files * (sizeof(File) + sizeof(Times)); void *a = mmap(0, n, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANON, -1, 0); if (a == MAP_FAILED) return 0;
  B = a; T = (Times *)(B->f + files); B->files = B->left = B->end = files; B->lanes = lanes; B->budget = budget; B->ahead = ahead; return &B->f[0].need; }
// The caller has written the needs and the groups: counts what waits in each.
void board_ready(void) { for (int i = 0; i < B->files; i++) { within(B->f[i].group, GROUPS); B->waits[B->f[i].group]++; } }
void board_group(int group) { within(group, GROUPS); G = group; }
int board_waits(int group) { return B->waits[group]; }
int board_left(void) { return G < 0 ? B->left : B->waits[G]; }
// Which of the places 1 to `lanes` the file of this slot runs in: the worker's number its tests may ask for.
int board_lane(int slot) { return B->lane[slot]; }
int board_most(void) { return B->most; }
int board_top(void) { return (int)B->top; }
static void enter(int slot) { int n = 1; T[B->holds[slot] - 1].place = NOW; while (B->taken[n]) n++; B->taken[n] = 1; B->lane[slot] = n; if (++B->running > B->most) B->most = B->running; }
// Gives free places to files that are loaded: a quick one first, else the hungriest.
static void places(void) { while (B->running < B->lanes) { int s = 0; for (int i = 1; i <= B->slots; i++) if (B->ready[i]) { const File *a = &B->f[B->holds[i] - 1], *b = s ? &B->f[B->holds[s] - 1] : 0; if (!b || a->state > b->state || (a->state == b->state && a->need > b->need)) s = i; }
    if (!s) return; B->ready[s] = 0; B->loading--; enter(s); } }
void board_lanes(int lanes, int budget) { lock(); B->lanes = lanes; if (budget) B->budget = budget; places(); unlock(); ring(); }
// Which file this copy should load now, or -1: none of those left fits. `from`: the end it is taken from.
static int choose(int *from) { int busy = B->running + B->loading, tight = -1; if (busy >= B->lanes + B->ahead) return -1;
  while (B->first < B->end && B->f[B->first].state) B->first++; while (B->first < B->end && B->f[B->end - 1].state) B->end--;
  int64_t left = B->budget - B->used, room = left - (B->lanes + B->ahead - busy - 1) * LEAVE; *from = B->slow < (B->lanes > 1 ? B->lanes - 1 : 1) ? SLOW : QUICK;
  int kept = B->held - 1;
  if (kept >= 0) { int64_t n = B->f[kept].need; if (n <= left || !busy) { *from = SLOW; return kept; }
    for (int i = 1; i <= B->slots; i++) if (B->holds[i] && B->turn[i] > B->mark) n += B->f[B->holds[i] - 1].need;
    if (B->budget - n < left) left = B->budget - n; if (left < room) room = left; }
  for (int j = 0, n = B->end - B->first; j < n; j++) { int i = *from == SLOW ? B->first + j : B->end - 1 - j; const File *f = &B->f[i]; if (f->state || i == kept || (G >= 0 && f->group != G)) continue;
    if (!busy || f->need <= room) return i; if (tight < 0 && f->need <= left) tight = i;
    if (kept < 0 && *from == SLOW && f->need > left && f->need <= B->budget - (B->lanes - 1) * LEAVE) { kept = i; B->held = i + 1; B->mark = B->turns; if (B->budget - f->need < left) left = B->budget - f->need; if (left < room) room = left; if (tight >= 0 && B->f[tight].need > left) tight = -1; } }
  return tight; }
// The next file for the copy in this slot, or -1 when there are no more. It may load that file now; its tests wait for a place (board_go), which it has at once if one is free.
int board_take(int slot) { within(slot, SLOTS); uint64_t ask = NOW;
  for (;;) { lock(); if (!board_left()) { unlock(); return -1; }
    int from, k = choose(&from); if (k < 0) { rest(); continue; }
    File *f = &B->f[k]; if (B->held == k + 1) B->held = 0; B->turn[slot] = ++B->turns; f->state = from; B->left--; B->waits[f->group]--; B->used += f->need; B->holds[slot] = k + 1; T[k] = (Times){ ask, NOW, 0, 0, 0, slot }; if (slot > B->slots) B->slots = slot; B->slow += from == SLOW;
    if (B->running + B->loading < B->lanes) enter(slot); else { B->lane[slot] = 0; B->loading++; }
    if (B->used > B->top) B->top = B->used; int last = !board_left(); unlock(); if (last) ring(); return k; } }
// Waits for a place for the file this copy has loaded. Returns its number.
int board_go(int slot) { lock(); T[B->holds[slot] - 1].ready = NOW; if (!B->lane[slot]) { B->ready[slot] = 1; places(); } for (;;) { int n = B->lane[slot]; if (n) { unlock(); return n; } rest(); lock(); } }
// The file of this slot is done, or its copy is gone: the place is free. Returns which file it was, or -1.
int board_done(int slot) { lock(); int k = B->holds[slot] - 1; if (k >= 0) { T[k].done = NOW; B->ready[slot] = 0; if (B->lane[slot]) { B->taken[B->lane[slot]] = 0; B->lane[slot] = 0; B->running--; } else B->loading--;
    B->holds[slot] = 0; B->last[slot] = k + 1; B->used -= B->f[k].need; B->slow -= B->f[k].state == SLOW; places(); } unlock(); ring(); return k; }
// What this copy holds (MB), as of the end of its file. Returns what all of them hold.
int board_mem(int slot, int mb) { B->mem[slot] = mb; int n = 0; for (int i = 1; i <= B->slots; i++) n += B->mem[i]; return n; }
// A copy ended: what it held is free again, the lock too.
int board_lost(int slot, int pid) { B->mem[slot] = 0; uint32_t p = pid; atomic_compare_exchange_strong(&B->lock, &p, 0); return board_done(slot); }
// How many pages the file before needed: known once they are put back.
void board_pages(int slot, int pages) { if (B->last[slot]) B->f[B->last[slot] - 1].pages = pages; }
void *board_times(void) { return T; }

// Rewind for Linux (kernel 6.7 or newer, any processor): snap() notes the state of this process; back(k) puts its memory back to that state and returns from snap() again, with k.
// list(), in the parent before it makes copies, moves the parent's memory into a memory file and maps it privately in the same place. A page nobody has written is then a page of that
// file, a page a copy has written is its own, and the kernel lists exactly those (PAGEMAP_SCAN). What was there before can be read through a second view of the file, and
// giving a written page back to the kernel brings the old one back.
// Pages most files use stay the copy's own and are copied back, which costs a tenth of a page fault; pages that go unused are given back.
// Everything put() writes while it works lies in S or on its own stack, for all other memory changes under its hands. With no page listing in the kernel snap() says so and the caller forks per file.
#define _GNU_SOURCE
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/fs.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/rseq.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <time.h>
#include <ucontext.h>
#include <unistd.h>
#define MAXA 16384      // areas
#define TEXT (4 << 20)  // the kernel's list of areas, as text
#define RANGES 4096     // page ranges asked for at once
#define GAP 16          // so many untouched pages between touched ones go into the memory file too, rather than cutting the area there
#define KEEP 4096       // so many pages that only the last file used may be kept
#define HOTTEST 3
#define SYS(...) syscall(__VA_ARGS__)
enum { ZERO, VIEW, FILED, FIXED }; // what an unwritten page of an area holds: nothing; what the memory file says; what a file on disk says; not ours to put back (shared, or unreadable)
typedef struct { uint64_t a, e, off, ino; const uint8_t *view; uint32_t *over; uint8_t *heat; int prot, kind; } Area; // over: number of the page's own saved copy, from 1; heat: how many of the last files changed the page
typedef struct { uint64_t a, e, off, ino, dev; int prot, shared; const char *name; int length; } Seen; // name: in the text
typedef struct { uint64_t a, e; } Run;
typedef struct {
  Run *run; int runs; // the parts of the program's memory that lie in the memory file
  long page; int file; uint64_t length; const uint8_t *view; uint64_t inode; // the memory file
  int count, now, owns; uint64_t own[12][2], brk; Area area[MAXA]; Seen seen[MAXA];
  uint8_t *saved; uint64_t *savedAt; uint32_t saves, *round; // pages that were the copy's own at the snapshot
  struct page_region range[RANGES]; struct { uint64_t handler, flags, restorer, mask; } act[65];
  uint64_t back, copied, zeroed, dropped, same, need, remapped, unmapped, all, worst, snapped, took[4]; int k, press, verify, text;
  ucontext_t home, work; uint8_t stack[1 << 17] __attribute__((aligned(64))); char was[TEXT], is[TEXT];
} State;
static State *S;
static uint64_t NOW(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1000000000ull + t.tv_nsec; }
static void say(const char *what, uint64_t a) { char q[200]; SYS(SYS_write, 2, q, snprintf(q, sizeof q, "REWIND ends here: %s, %llx, after %llu\n", what, (unsigned long long)a, (unsigned long long)S->back)); }
static void work(void) { struct rusage u; const char *out = getenv("OUT"); char q[400]; if (!out || getrusage(RUSAGE_SELF, &u)) return; snprintf(q, sizeof q, "%s/work", out); int f = open(q, O_WRONLY | O_APPEND | O_CREAT, 0644); if (f < 0) return;
  write(f, q, snprintf(q, sizeof q, "0 0 %.4f %.4f 0 0 0\n", (u.ru_utime.tv_sec + u.ru_utime.tv_usec / 1e6) * 24, (u.ru_stime.tv_sec + u.ru_stime.tv_usec / 1e6) * 24)); close(f); }
// The file before did something that can't be put back: the copy ends, the caller starts another. Nothing is lost, its results are written.
static void end(const char *what, uint64_t a) { say(what, a); work(); _exit(98); }
static void lost(const char *what) { say(what, errno); _exit(97); } // rather no answer than a wrong one
static int own(uint64_t a) { for (int i = 0; i < S->owns; i++) if (a >= S->own[i][0] && a < S->own[i][1]) return 1; return 0; }
// Memory of our own, between two closed pages: otherwise the kernel would join it with a neighbour of the program's.
static void owned(uint64_t a, uint64_t n) { if (S->owns == 12) lost("own"); S->own[S->owns][0] = a; S->own[S->owns++][1] = a + n; }
static void *room(uint64_t n) { uint64_t P = sysconf(_SC_PAGESIZE); n = (n + P - 1) / P * P + 2 * P; char *p = mmap(0, n, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0); if (p == MAP_FAILED || mprotect(p + P, n - 2 * P, PROT_READ | PROT_WRITE)) return 0; if (!S) S = (State *)(p + P); owned((uint64_t)p, n); return p + P; }
static uint64_t hex(const char **p) { uint64_t v = 0; for (;; (*p)++) { int c = **p; if (c >= '0' && c <= '9') v = v * 16 + c - '0'; else if (c >= 'a' && c <= 'f') v = v * 16 + c - 'a' + 10; else return v; } }
static int text(char *to) { int f = SYS(SYS_openat, AT_FDCWD, "/proc/self/maps", O_RDONLY | O_CLOEXEC), n = 0, k; if (f < 0) lost("maps"); while ((k = SYS(SYS_read, f, to + n, TEXT - 1 - n)) > 0) n += k; SYS(SYS_close, f); if (n >= TEXT - 4096) lost("too many areas"); to[n] = 0; return n; }
static int parse(const char *p) { int n = 0; while (*p) { Seen *s = &S->seen[n]; s->a = hex(&p); p++; s->e = hex(&p); p++;
    s->prot = (p[0] == 'r' ? PROT_READ : 0) | (p[1] == 'w' ? PROT_WRITE : 0) | (p[2] == 'x' ? PROT_EXEC : 0); s->shared = p[3] == 's'; p += 5; s->off = hex(&p); p++; s->dev = hex(&p) << 32; p++; s->dev |= hex(&p); p++;
    s->ino = 0; while (*p >= '0' && *p <= '9') s->ino = s->ino * 10 + *p++ - '0'; while (*p == ' ') p++; s->name = p; while (*p && *p != '\n') p++; s->length = p - s->name; if (*p) p++;
    if (!strncmp(s->name, "[v", 2)) continue; Seen rest = *s;
    // Our own memory is left out, also where the kernel shows it as one with its neighbour.
    for (;;) { int in = own(rest.a); uint64_t e = rest.e; for (int i = 0; i < S->owns; i++) { if (in && rest.a >= S->own[i][0] && rest.a < S->own[i][1]) e = S->own[i][1] < e ? S->own[i][1] : e; if (!in && S->own[i][0] > rest.a && S->own[i][0] < e) e = S->own[i][0]; }
      if (!in) { S->seen[n] = rest; S->seen[n].e = e; if (++n == MAXA) lost("too many areas"); } if (e >= rest.e) break; rest.off += rest.ino ? e - rest.a : 0; rest.a = e; } } return n; }
// Calls f for every run of pages from a to e that this process has written (or that lie in its own memory since the fork).
static int scan(int fd, uint64_t a, uint64_t e, void (*f)(uint64_t, uint64_t, void *), void *x) {
  while (a < e) { struct pm_scan_arg q = { .size = sizeof q, .start = a, .end = e, .vec = (uint64_t)S->range, .vec_len = RANGES, .category_inverted = PAGE_IS_FILE | PAGE_IS_PFNZERO, .category_mask = PAGE_IS_FILE | PAGE_IS_PFNZERO, .category_anyof_mask = PAGE_IS_PRESENT | PAGE_IS_SWAPPED, .return_mask = PAGE_IS_PRESENT };
    long n = SYS(SYS_ioctl, fd, PAGEMAP_SCAN, &q); if (n < 0) return -1; for (long i = 0; i < n; i++) f(S->range[i].start, S->range[i].end, x); uint64_t next = q.walk_end; if (n && S->range[n - 1].end > next) next = S->range[n - 1].end; /* with more than 512 ranges the kernel (6.17) names an address before the last ones it has given */ if (next <= a) return -1; a = next; } return 0; }
// For the checks: is the page at a the same as old (0: empty)? But for the 32 bytes where the kernel keeps the processor's number for this thread.
static int alike(uint64_t a, const uint8_t *old) { uint64_t P = S->page, tls = (uint64_t)__builtin_thread_pointer() + __rseq_offset; const uint8_t *at = (void *)a; if (old ? !memcmp(at, old, P) : (!*(const uint64_t *)at && !memcmp(at, at + 8, P - 8))) return 1;
  if (tls + 32 <= a || tls >= a + P) return 0; for (uint64_t i = 0; i < P; i++) if (at[i] != (old ? old[i] : 0) && (a + i < tls || a + i >= tls + 32)) return 0; return 1; }
static int pagemap(void) { return SYS(SYS_openat, AT_FDCWD, "/proc/self/pagemap", O_RDONLY | O_CLOEXEC); }

// ---------- in the parent
typedef struct { Run *r; int n; } Runs;
static void note(uint64_t a, uint64_t e, void *x) { Runs *l = x; if (l->n && a < l->r[l->n - 1].e) lost("a page listed twice"); if (l->n && a - l->r[l->n - 1].e <= GAP * (uint64_t)S->page) l->r[l->n - 1].e = e; else if (l->n < MAXA / 2) l->r[l->n++] = (Run){ a, e }; }
static void put_in(uint64_t a, uint64_t e, void *x) { uint64_t *shift = x; for (uint64_t n; a < e; a += n) { long k = SYS(SYS_pwrite64, S->file, a, e - a, a - *shift); if (k <= 0) lost("memory file"); n = k; } }
int list(void) {
  if (!S) { if (!room(sizeof(State))) return -1; S->page = sysconf(_SC_PAGESIZE); S->file = -1; }
  if (S->file >= 0 || getenv("NOFILE")) return 0;
  static uint32_t some; __builtin___clear_cache((char *)&some, (char *)(&some + 1)); // the compiler's routine notes the processor's kind the first time: now, not in a copy
  int fd = pagemap(); if (fd < 0) return -1; Run *all = room(MAXA * sizeof(Run)); if (!all) return -1; int n = 0; text(S->is); int areas = parse(S->is); uint64_t at = 0;
  for (int i = 0; i < areas; i++) { Seen *s = &S->seen[i]; if (s->shared || !(s->prot & PROT_READ) || s->name[0] == '[') continue; Runs l = { all + n, 0 }; if (scan(fd, s->a, s->e, note, &l)) { close(fd); return -1; } n += l.n; if (n > MAXA / 2) { close(fd); return -1; } }
  for (int i = 0; i < n; i++) at += all[i].e - all[i].a;
  S->file = SYS(SYS_memfd_create, "testoise", MFD_CLOEXEC); if (S->file < 0 || ftruncate(S->file, at)) { S->file = -1; close(fd); return -1; }
  struct stat st; fstat(S->file, &st); S->inode = st.st_ino; S->length = at; at = 0;
  uint8_t *was = getenv("VERIFY") ? room(S->length) : 0; if (was) for (int i = 0; i < n; i++) { memcpy(was + at, (void *)all[i].a, all[i].e - all[i].a); at += all[i].e - all[i].a; } at = 0;
  // From here to the end nothing may write to memory outside S and this stack: what is written to an area between its copy and its new mapping is lost. So system calls only.
  for (int i = 0, k = 0; i < n; i++) { uint64_t a = all[i].a, e = all[i].e, shift = a - at; while (S->seen[k].e <= a) k++; if (S->seen[k].ino) put_in(a, e, &shift); /* a file's untouched pages between touched ones are not empty */ else if (scan(fd, a, e, put_in, &shift)) lost("copy");
    if (SYS(SYS_mmap, a, e - a, S->seen[k].prot, MAP_PRIVATE | MAP_FIXED | MAP_NORESERVE, S->file, at) != (long)a) lost("place"); at += e - a; }
  if (was) { uint64_t o = 0; for (int i = 0; i < n; i++) for (uint64_t p = all[i].a; p < all[i].e; p += S->page, o += S->page) if (!alike(p, was + o)) { char q[120]; SYS(SYS_write, 2, q, snprintf(q, sizeof q, "NOT BACK: page %llx is not the same after the move to the memory file\n", (long long)p)); } }
  SYS(SYS_close, fd); S->view = mmap(0, S->length, PROT_READ, MAP_SHARED, S->file, 0); if (S->view == MAP_FAILED) lost("view"); owned((uint64_t)S->view, S->length); S->run = all; S->runs = n; return n; }
// The engine and its allocator give memory back with this call and may count on zeros afterwards. In the memory file's areas the old contents would come back instead. (This library is loaded first, so its function is the one they call.)
int madvise(void *p, size_t n, int how) {
  if (S && S->runs && (how == MADV_DONTNEED || how == MADV_FREE)) { uint64_t a = (uint64_t)p, e = a + n; int lo = 0, hi = S->runs; while (lo < hi) { int m = (lo + hi) / 2; if (S->run[m].e <= a) lo = m + 1; else hi = m; }
    if (lo < S->runs && S->run[lo].a < e) { if (how == MADV_FREE) return 0;
      for (; a < e; lo++) { uint64_t x = lo < S->runs && S->run[lo].a < e ? S->run[lo].a : e; if (a < x) SYS(SYS_madvise, a, x - a, how); if (x == e) break; uint64_t y = S->run[lo].e < e ? S->run[lo].e : e; if (a > x) x = a; memset((void *)x, 0, y - x); a = y; } return 0; } }
  return SYS(SYS_madvise, p, n, how); }

// ---------- in a copy
static void save(uint64_t a, uint64_t e, void *x) { Area *r = x; if (!r->over) return; for (; a < e; a += S->page) { memcpy(S->saved + (uint64_t)S->saves * S->page, (void *)a, S->page); S->savedAt[S->saves] = a; r->over[(a - r->a) / S->page] = ++S->saves; } }
static uint64_t pagesOf(void) { uint64_t n = 0; for (int i = 0; i < S->now; i++) n += (S->seen[i].e - S->seen[i].a) / S->page; return n; }
int threads(void) { struct stat s; return stat("/proc/self/task", &s) ? -1 : (int)s.st_nlink - 2; }
static void put(void);
// 0: noted; more than 0: came back; less: could not.
int snap(void) {
  uint64_t t0 = NOW(); if (!S && list() < 0) return -1; if (threads() != 1) return -7; int fd = pagemap(); if (fd < 0) return -1;
  S->text = text(S->was); S->now = parse(S->was); uint64_t pages = pagesOf(); uint8_t *heat = room(pages); uint32_t *over = room(pages * 4); S->saved = room(2ull << 30); S->savedAt = room((2ull << 30) / S->page * 8); S->round = room((2ull << 30) / S->page * 4); if (!heat || !over || !S->saved || !S->savedAt || !S->round) return -3;
  S->brk = SYS(SYS_brk, 0); for (int i = 1; i < 65; i++) SYS(SYS_rt_sigaction, i, 0, &S->act[i], 8);
  S->count = 0;
  for (int i = 0; i < S->now; i++) { Seen *s = &S->seen[i]; Area *r = &S->area[S->count++]; int filed = s->ino == S->inode && S->file >= 0 && !strncmp(s->name, "/memfd:testoise", 15);
    *r = (Area){ .a = s->a, .e = s->e, .off = s->off, .ino = s->ino, .prot = s->prot, .kind = s->shared || !(s->prot & PROT_READ) ? FIXED : filed ? VIEW : s->ino ? FILED : ZERO, .view = filed ? S->view + s->off : 0, .over = over, .heat = heat }; uint64_t n = (s->e - s->a) / S->page; over += n; heat += n; }
  if (getcontext(&S->work)) return -4; S->work.uc_stack.ss_sp = S->stack; S->work.uc_stack.ss_size = sizeof S->stack; S->work.uc_link = 0; makecontext(&S->work, put, 0);
  // Comes back here after each rewind. What this function still writes to the stack after its pages are saved holds nothing the caller needs.
  if (getcontext(&S->home)) return -4; if (S->back) return S->k;
  for (int i = 0; i < S->count; i++) { Area *r = &S->area[i]; if (r->kind == FIXED) continue; if (scan(fd, r->a, r->e, save, r)) return -5; }
  SYS(SYS_close, fd); S->snapped = NOW() - t0; return 0; }
// What was mapped at the snapshot and is not any more comes back, what is new goes, and what may be done with it is as it was.
static void areas(void) {
  int n = S->now = parse(S->is), i = 0, j = 0; uint64_t x = 0;
  while (i < S->count || j < n) { Area *r = i < S->count ? &S->area[i] : 0; Seen *w = j < n ? &S->seen[j] : 0; uint64_t ra = r ? (r->a > x ? r->a : x) : ~0ull, wa = w ? (w->a > x ? w->a : x) : ~0ull;
    if (r && r->e <= x) { i++; continue; } if (w && w->e <= x) { j++; continue; }
    uint64_t a = ra < wa ? ra : wa, e = ra <= a ? r->e : ra; if (wa <= a) { if (w->e < e) e = w->e; } else if (wa < e) e = wa;
    if (ra > a) { if (w->ino && w->prot & PROT_EXEC && w->ino != S->inode) { // which libraries: so that the next run can load them before it makes copies
        const char *out = getenv("OUT"); char q[400]; int f = -1; if (out) { snprintf(q, sizeof q, "%s/libs", out); f = open(q, O_WRONLY | O_APPEND | O_CREAT, 0644); }
        for (int k = j; f >= 0 && k < n; k++) { Seen *l = &S->seen[k]; int old = !l->ino || !(l->prot & PROT_EXEC) || l->ino == S->inode; for (int m = 0; !old && m < S->count; m++) old = S->area[m].ino == l->ino; if (!old) { write(f, l->name, l->length); write(f, "\n", 1); } }
        end("a library was loaded", a); } if (SYS(SYS_munmap, a, e - a)) lost("unmap"); S->unmapped++; }
    else { int there = wa <= a && (r->kind == FIXED || w->shared == 0) && w->ino == r->ino && (!r->ino || w->off + (a - w->a) == r->off + (a - r->a)) && !(r->kind == FIXED && !r->prot && w->prot); // what could not be touched and has been opened holds the file's leavings: new
      if (!there) { if (r->kind == FIXED && (r->prot || r->ino)) end("a shared area is gone", a); if (r->kind == FILED) end("a file's area is gone", a);
        if (SYS(SYS_mmap, a, e - a, r->prot, MAP_PRIVATE | MAP_FIXED | MAP_NORESERVE | (r->kind == VIEW ? 0 : MAP_ANONYMOUS), r->kind == VIEW ? S->file : -1, r->kind == VIEW ? r->off + (a - r->a) : 0) != (long)a) lost("map"); S->remapped++; }
      else if (w->prot != r->prot && SYS(SYS_mprotect, a, e - a, r->prot)) lost("protect"); }
    x = e; } }
typedef struct { Area *r; uint64_t a, e; uint32_t cold; } Pass;
static void give(Pass *p) { if (p->e > p->a) { if (SYS(SYS_madvise, p->a, p->e - p->a, MADV_DONTNEED)) lost("give back"); S->dropped += (p->e - p->a) / S->page; } p->a = p->e = 0; }
static void drop(Pass *p, uint64_t a) { if (a != p->e) { give(p); p->a = a; } p->e = a + S->page; }
static int zeros(const uint8_t *a) { return !*(const uint64_t *)a && !memcmp(a, a + 8, S->page - 8); }
// Machine code that is put back: ARM processors keep read instructions apart from memory and must be told.
static void code(Area *r, uint8_t *at) { if (r->prot & PROT_EXEC) __builtin___clear_cache((char *)at, (char *)at + S->page); }
static void mend(uint64_t a, uint64_t e, void *x) { Pass *p = x; Area *r = p->r; long P = S->page;
  for (; a < e; a += P) { uint64_t j = (a - r->a) / P; uint32_t o = r->over[j]; const uint8_t *old = o ? S->saved + (uint64_t)(o - 1) * P : r->view ? r->view + j * P : 0; uint8_t *at = (uint8_t *)a, heat = r->heat[j];
    if (o) S->round[o - 1] = (uint32_t)S->back + 1;
    if (!o && (r->kind == FILED || !(r->prot & PROT_WRITE))) { S->need++; drop(p, a); continue; }
    int same = r->kind == ZERO && !o ? zeros(at) : !memcmp(at, old, P);
    if (same) { S->same++; if (o) continue; if (heat <= 1) { r->heat[j] = 0; drop(p, a); } else r->heat[j] = heat - 1; continue; }
    S->need++;
    if (o && !(r->prot & PROT_WRITE)) { if (SYS(SYS_mprotect, a, P, r->prot | PROT_WRITE)) lost("open"); memcpy(at, old, P); if (SYS(SYS_mprotect, a, P, r->prot)) lost("shut"); code(r, at); S->copied++; continue; }
    if (!o && !heat && (S->press || p->cold >= KEEP)) { drop(p, a); continue; } if (!heat) p->cold++; r->heat[j] = heat < HOTTEST ? heat + 1 : heat;
    if (old) { memcpy(at, old, P); S->copied++; } else { memset(at, 0, P); S->zeroed++; } code(r, at); } }
// For testing: is every page as it was? Says which are not.
static void wrong(uint64_t a, uint64_t e, void *x) { Area *r = x; for (; a < e; a += S->page) { uint64_t j = (a - r->a) / S->page; uint32_t o = r->over[j]; if (!o && r->kind == FILED) { say("NOT BACK: a file's page", a); continue; }
    { const uint8_t *old = o ? S->saved + (uint64_t)(o - 1) * S->page : r->view ? r->view + j * S->page : 0, *at = (void *)a; if (alike(a, old)) continue; uint64_t tls = (uint64_t)__builtin_thread_pointer() + __rseq_offset; int i = 0, n = 0, first; while (at[i] == (old ? old[i] : 0)) i++; first = i; for (; i < S->page; i++) n += at[i] != (old ? old[i] : 0);
        { char w[900]; int k = snprintf(w, sizeof w, "NOT BACK words (pid %d, thread's own at %llx, given to the kernel at +%llx):", (int)SYS(SYS_getpid), (unsigned long long)__builtin_thread_pointer(), (unsigned long long)(tls - a)); for (int c = 0; c < S->page && k < 800; c += 4) if (*(uint32_t *)(at + c) != (old ? *(uint32_t *)(old + c) : 0)) k += snprintf(w + k, sizeof w - k, " +%x %x was %x", c, *(uint32_t *)(at + c), old ? *(uint32_t *)(old + c) : 0); w[k++] = '\n'; SYS(SYS_write, 2, w, k); }
        { char h[20]; snprintf(h, sizeof h, "%llx-", (unsigned long long)r->a); const char *l = strstr(S->was, h), *b = l, *z = l; for (int c = 0; l && c < 6; c++) { while (b > S->was && *--b != '\n'); } for (int c = 0; l && c < 6; c++) { while (*z && *z++ != '\n'); } if (l) { SYS(SYS_write, 2, "AREAS around it:", 16); SYS(SYS_write, 2, b, z - b); } }
        char q[300]; SYS(SYS_write, 2, q, snprintf(q, sizeof q, "NOT BACK: page %llx of %llx-%llx prot %d kind %d saved %d, %d bytes from %x: %x not %x, after %llu\n", (long long)a, (long long)r->a, (long long)r->e, r->prot, r->kind, !!o, n, first, at[first], old ? old[first] : 0, (long long)S->back)); } } }
static void put(void) {
  uint64_t t0 = NOW(), t; S->need = 0; if ((uint64_t)SYS(SYS_brk, 0) != S->brk) SYS(SYS_brk, S->brk);
  for (int i = 1; i < 65; i++) { __typeof__(S->act[0]) a; if (!SYS(SYS_rt_sigaction, i, 0, &a, 8) && memcmp(&a, &S->act[i], sizeof a)) SYS(SYS_rt_sigaction, i, &S->act[i], 0, 8); }
  int n = text(S->is); if (n != S->text || memcmp(S->is, S->was, n)) { areas(); S->text = text(S->was); } S->took[0] += (t = NOW()) - t0;
  int fd = pagemap(); if (fd < 0) lost("pagemap"); Pass p = { 0 };
  for (int i = 0; i < S->count; i++) { Area *r = &S->area[i]; if (r->kind == FIXED) continue; p.r = r; if (scan(fd, r->a, r->e, mend, &p)) lost("scan"); give(&p); }
  // Saved pages that are not the copy's own any more (their area was mapped anew).
  for (uint32_t k = 0; k < S->saves; k++) if (S->round[k] != (uint32_t)S->back + 1) { uint8_t *at = (uint8_t *)S->savedAt[k]; if (!memcmp(at, S->saved + (uint64_t)k * S->page, S->page)) continue; int shut = SYS(SYS_mprotect, at, S->page, PROT_READ | PROT_WRITE); (void)shut; memcpy(at, S->saved + (uint64_t)k * S->page, S->page); for (int i = 0; i < S->count; i++) if (S->area[i].a <= S->savedAt[k] && S->savedAt[k] < S->area[i].e && S->area[i].prot != (PROT_READ | PROT_WRITE)) SYS(SYS_mprotect, at, S->page, S->area[i].prot); __builtin___clear_cache((char *)at, (char *)at + S->page); S->copied++; }
  S->took[1] += NOW() - t; if (S->verify) for (int i = 0; i < S->count; i++) if (S->area[i].kind != FIXED) scan(fd, S->area[i].a, S->area[i].e, wrong, &S->area[i]);
  SYS(SYS_close, fd); S->back++; t = NOW() - t0; S->all += t; if (t > S->worst) S->worst = t; setcontext(&S->home); lost("return"); }
void back(int k) { S->k = k; setcontext(&S->work); }
void press(int on) { S->press = on; }
void verify(int on) { if (!S) list(); S->verify = on; }
// Ends all other threads. Returns how many are left: none, or the caller must not go on with this process.
static void leave(int s) { (void)s; SYS(SYS_exit, 0); }
// Can this machine do it? Kernels before 6.7 cannot list written pages, and a sandbox may refuse the calls: then every file gets a fork of its own.
static void one(uint64_t a, uint64_t e, void *x) { (void)a; (void)e; ++*(int *)x; }
int able(void) { if (getenv("NOT_ABLE")) return 0; long P = sysconf(_SC_PAGESIZE); int f = SYS(SYS_memfd_create, "testoise", MFD_CLOEXEC), fd = pagemap(), n = 0, first = !S; if (first && !room(sizeof(State))) return 0; S->page = P;
  if (f < 0 || fd < 0 || ftruncate(f, 2 * P)) return 0; char *p = mmap(0, 2 * P, PROT_READ | PROT_WRITE, MAP_PRIVATE, f, 0); if (p == MAP_FAILED) return 0; p[P] = 1;
  int ok = !scan(fd, (uint64_t)p, (uint64_t)p + 2 * P, one, &n) && n == 1; if (ok) { ok = !SYS(SYS_madvise, p, 2 * P, MADV_DONTNEED) && !p[P]; } munmap(p, 2 * P); close(f); close(fd); return ok; }
int quiet(void) { struct sigaction a = { .sa_handler = leave }, old; int me = gettid(), sig = SIGRTMAX - 1; sigfillset(&a.sa_mask); sigaction(sig, &a, &old); DIR *d = opendir("/proc/self/task"); if (!d) return -1; for (struct dirent *e; (e = readdir(d));) { int t = atoi(e->d_name); if (t && t != me) SYS(SYS_tgkill, getpid(), t, sig); } closedir(d);
  int left; for (uint64_t t = NOW(); (left = threads() - 1) > 0 && NOW() - t < 20000000;) usleep(50); sigaction(sig, &old, 0); return left; }
void names(void) {}
uint32_t reply(void) { return 0; }
void gate(int closed) { (void)closed; }
uint64_t stat_(int i) { if (!S) return 0; uint64_t v[] = { S->back, S->all / 1000, S->took[0] / 1000, S->took[1] / 1000, S->copied, S->zeroed, S->unmapped, S->remapped, 0, S->count, S->worst / 1000, 0, S->snapped / 1000, 0, 0, 0, 0, S->same, S->saves, 0, 0, S->dropped, S->need * S->page / 16384 }; return i < (int)(sizeof v / sizeof *v) ? v[i] : 0; } // 22: in pages of 16 KB, as on macOS

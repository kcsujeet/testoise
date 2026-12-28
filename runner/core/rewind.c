// Rewind: snap() notes the state of this process; back(k) puts every byte of its memory back to that state and returns from snap() again, with k.
// The state is noted with copy-on-write views of the memory, made by the kernel, so noting costs next to nothing until something is written.
// The kernel says how many pages of an area have been written since. Pages found once are remembered, so it is asked which ones only when there are more.
// One thread only: quiet() stops the ones that were started since. What the kernel keeps (open files, event queues, ports) is the caller's to put back. macOS, 16 KB pages.
#include <mach/mach.h>
#include <mach/mach_vm.h>
#include <mach/mach_time.h>
#include <mach-o/dyld.h>
#include <mach-o/getsect.h>
#include <sys/mman.h>
#include <errno.h>
#include <pthread.h>
#include <libkern/OSCacheControl.h>
#include <sched.h>
#include <string.h>
#include <unistd.h>
#include <arm_neon.h>
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>
#include <libproc.h>
#include <sys/resource.h>
#define PAGE 16384ull
#define MAXR 16384
#define PIECE 256 // pages
#ifndef HOTSKIP
#define HOTSKIP 0 // 3: a page most files change is copied back without looking, but for one time in four. Costs 90 MB on whole Sentry: such pages never cool
#endif
#ifndef STEP
#define STEP 64 // pages asked about at once, at most
#endif
#ifndef GAP
#define GAP 6
#endif
#ifndef KEEPMORE
#define KEEPMORE 64 // so many pages more may be kept than are used again and again
#endif
#define TASK mach_task_self_
#ifndef PRESSED
#define PRESSED 16 // while the copies hold much: so many cold pages are enough to drop a piece, however many hot ones are in it
#endif
#define THERE (VM_PAGE_QUERY_PAGE_PRESENT | VM_PAGE_QUERY_PAGE_PAGED_OUT)
enum { KEPT, USED, EMPTY, SHUT }; // not writable, or shared with others on purpose: only its place counts; written memory of our own: has a view; never touched yet: all zero; memory of our own that is opened for a write now and then and shut again: has a view
enum { WAS = 1, MINE = 2, NEW = 4, HEAT = 8 }; // page marks: there at the snapshot; written since at some time, so it is a page of this process alone; found in this rewind, so the last file used it; from here on two bits: how many of the last files used it
#define ONCE 128 // the page has been written at some time, also before its area started anew: the likely ones
#define HOT(m) (((m) & ~ONCE) >= 2 * HEAT)
#define WARMER(m) ((m) + (((m) & ~ONCE) < 3 * HEAT ? HEAT : 0))
#define COOLER(m) ((m) - (((m) & ~ONCE) >= HEAT ? HEAT : 0))
typedef struct { uint64_t a, n, view; int prot, max, tag, share, kind, file; uint32_t first, seen, had, object, before, total, odd;
} Region; // seen: pages marked MINE; had: the kernel's count of them at the end of the last rewind; object: the kernel's name for the memory they are in; before: the same at the snapshot; total: all pages the kernel counted when it was last asked about each; file: comes from a file, so an untouched page is not zero but what the file says; odd: 1 or 2 for the pieces of a large area in turn, 0 for an area of its own
#define ENGINE(r) ((r)->tag == 53 || (r)->tag == 63 || (r)->tag == 64 || (r)->tag == 65 || (r)->tag == 240) // memory only the engine and its allocator use
#define LOCKED(r) ((r)->share != SM_TRUESHARED && (r)->share != SM_SHARED && (r)->share != SM_EMPTY && !((r)->prot & VM_PROT_WRITE)) // memory of our own that can't be written, but the system's loader has a way to
typedef struct {
  uint64_t ctx[32]; int count, listed; uint32_t pages; Region r[MAXR], old[MAXR];
  uint64_t back, copied, zeroed, unmapped, remapped, asked, worst, snapped, all, asking, copying, full, again, idle, renewed, reopened, dropped, need, parts[4]; uint64_t reusable, compressed, press; int sure, whole, unsure; // sure: no page was given back or put aside since the last rewind, so equal counts mean the same pages; whole: none was put aside, and the engine's own areas give none back (hold), so their counts are right in any case; unsure: a count said that there is more than was found
  uint64_t own[8][2]; int owns, parked; uint32_t images; // parked: threads stopped for good; images: libraries loaded at the snapshot
  int disp[1 << 12];
  uint8_t mark[1 << 22], piece[1 << 16];
  uint8_t stack[1 << 18] __attribute__((aligned(16)));
} State;
static State *S; // everything a rewind notes while it works must be in here or on its own stack: all other memory changes under its hands
__attribute__((naked, noinline, returns_twice)) static int save(uint64_t *c) { __asm__("stp x19,x20,[x0]\n stp x21,x22,[x0,#16]\n stp x23,x24,[x0,#32]\n stp x25,x26,[x0,#48]\n stp x27,x28,[x0,#64]\n stp x29,x30,[x0,#80]\n mov x9,sp\n str x9,[x0,#96]\n stp d8,d9,[x0,#112]\n stp d10,d11,[x0,#128]\n stp d12,d13,[x0,#144]\n stp d14,d15,[x0,#160]\n mov w0,#0\n ret"); }
__attribute__((naked, noinline, noreturn)) static void load(uint64_t *c, int k) { __asm__("ldp x19,x20,[x0]\n ldp x21,x22,[x0,#16]\n ldp x23,x24,[x0,#32]\n ldp x25,x26,[x0,#48]\n ldp x27,x28,[x0,#64]\n ldp x29,x30,[x0,#80]\n ldr x9,[x0,#96]\n mov sp,x9\n ldp d8,d9,[x0,#112]\n ldp d10,d11,[x0,#128]\n ldp d12,d13,[x0,#144]\n ldp d14,d15,[x0,#160]\n mov w0,w1\n ret"); }
__attribute__((naked, noinline, noreturn)) static void on(void *sp, void (*f)(int), int k) { __asm__("mov sp,x0\n mov x9,x1\n mov w0,w2\n mov x29,#0\n mov x30,#0\n blr x9\n brk #1"); }
static int kept; // how many of the program's ways to give memory back were closed
static uint64_t us(uint64_t t) { static mach_timebase_info_data_t tb; if (!tb.denom) mach_timebase_info(&tb); return t * tb.numer / tb.denom / 1000; }
#define NOW mach_absolute_time()
static void lost(const char *what) { char q[80]; write(2, q, snprintf(q, sizeof q, "REWIND: %s failed\n", what)); _exit(97); } // rather no answer than a wrong one
// The file before did something that can't be put back: the copy ends, the caller starts another. Nothing is lost, its results are written.
static void end(const char *what, uint64_t a, int tag) { char q[1200]; write(2, q, snprintf(q, sizeof q, "REWIND ends here: %s, %llx tag %d, after %llu\n", what, a, tag, S->back));
  struct rusage_info_v6 u; const char *out = getenv("OUT"); if (out && !proc_pid_rusage(getpid(), RUSAGE_INFO_V6, (rusage_info_t *)&u)) { snprintf(q, sizeof q, "%s/work", out); int f = open(q, O_WRONLY | O_APPEND | O_CREAT, 0644); if (f >= 0) { write(f, q, snprintf(q, sizeof q, "%llu %llu %llu %llu %llu %llu %llu\n", u.ri_instructions / 1000000, u.ri_cycles / 1000000, u.ri_user_time / 1000000, u.ri_system_time / 1000000, u.ri_user_ptime / 1000000, u.ri_system_ptime / 1000000, u.ri_pcycles / 1000000)); close(f); } }
  _exit(98); }
static int own(uint64_t a) { for (int i = 0; i < S->owns; i++) if (a >= S->own[i][0] && a < S->own[i][0] + S->own[i][1]) return 1; return 0; }
typedef struct { uint64_t a, n; struct vm_region_submap_short_info_64 i; int nested; } Now;
// The next area at or after w->a; the system libraries' shared part as one.
static int step(Now *w) { natural_t depth = 0; mach_msg_type_number_t c = VM_REGION_SUBMAP_SHORT_INFO_COUNT_64; return !mach_vm_region_recurse(TASK, &w->a, &w->n, &depth, (vm_region_recurse_info_t)&w->i, &c); }
// The next region at or after w->a; nested ones (the system libraries' shared part) too.
static int look(Now *w) { uint64_t from = w->a; for (;;) { natural_t depth = 99; mach_msg_type_number_t c = VM_REGION_SUBMAP_SHORT_INFO_COUNT_64;
    if (!mach_vm_region_recurse(TASK, &w->a, &w->n, &depth, (vm_region_recurse_info_t)&w->i, &c) && w->a + w->n > from) { w->nested = depth; return 1; }
    // Behind the last nested region of a shared part there is no answer: go on after that part.
    uint64_t a = from, n = 0; depth = 0; c = VM_REGION_SUBMAP_SHORT_INFO_COUNT_64; if (mach_vm_region_recurse(TASK, &a, &n, &depth, (vm_region_recurse_info_t)&w->i, &c) || !w->i.is_submap) return 0;
    w->a = from = a + n; } }
static vm_region_top_info_data_t top(uint64_t a) { vm_region_top_info_data_t t; mach_msg_type_number_t c = VM_REGION_TOP_INFO_COUNT; mach_vm_size_t n; mach_port_t o; if (mach_vm_region(TASK, &a, &n, VM_REGION_TOP_INFO, (vm_region_info_t)&t, &c, &o)) lost("count"); return t; }
static void vm(uint64_t *reusable, uint64_t *compressed) { task_vm_info_data_t v; mach_msg_type_number_t c = TASK_VM_INFO_COUNT; if (task_info(TASK, TASK_VM_INFO, (task_info_t)&v, &c)) lost("info"); *reusable = v.reusable; *compressed = v.compressed_lifetime; }
// What the kernel says of up to 4096 pages from a on.
static void ask(uint64_t a, uint64_t pages) { mach_vm_size_t c = pages; S->asked += c; if (mach_vm_page_range_query(TASK, a, pages * PAGE, (mach_vm_address_t)S->disp, &c)) lost("ask"); }
extern mach_port_t mig_get_reply_port(void);
uint32_t reply(void) { return mig_get_reply_port(); } // the port this thread hears the kernel's answers on: never to be replaced
int threads(void) { thread_act_array_t th; mach_msg_type_number_t n = 0; if (task_threads(TASK, &th, &n)) return -1; for (unsigned i = 0; i < n; i++) mach_port_deallocate(TASK, th[i]); vm_deallocate(TASK, (vm_address_t)th, n * sizeof(*th)); return n - (S ? S->parked : 0); }
// Ends all other threads: what they were doing in the kernel is broken off, and the only thing they still do is to leave (the call every thread ends with), so they can't touch
// what is put back. Returns how many are left after that: none, or something is wrong and the caller must not go on with this process.
__attribute__((naked, noinline, noreturn)) static void leave(void) { __asm__("mov x0,#0\n mov x1,#0\n mov x3,#0\n mov x16,#361\n svc #0x80\n brk #1"); } // bsdthread_terminate(no stack to free, 0, x2 = its port, nobody waits for it)
int quiet(void) {
  thread_act_array_t th; mach_msg_type_number_t n = 0; if (task_threads(TASK, &th, &n)) return -1; mach_port_t me = mach_thread_self();
  for (unsigned i = 0; i < n; i++) { if (th[i] != me && !thread_suspend(th[i])) {
      thread_abort(th[i]); arm_thread_state64_t s; mach_msg_type_number_t c = ARM_THREAD_STATE64_COUNT; if (thread_get_state(th[i], ARM_THREAD_STATE64, (thread_state_t)&s, &c)) lost("stop");
      s.__x[2] = th[i]; arm_thread_state64_set_pc_fptr(s, leave); if (thread_set_state(th[i], ARM_THREAD_STATE64, (thread_state_t)&s, ARM_THREAD_STATE64_COUNT)) lost("send"); thread_resume(th[i]); }
    mach_port_deallocate(TASK, th[i]); }
  mach_port_deallocate(TASK, me); vm_deallocate(TASK, (vm_address_t)th, n * sizeof(*th)); int left; for (uint64_t t = NOW; (left = threads() - 1) && us(NOW - t) < 20000;) sched_yield(); return left; }
// The engine marks with several threads if it may, and starts them when a clean-up first has enough to do. The parent must not have any: a fork brings none along, and the
// copy would believe they are there. The engine does without a thread that the system refuses, and asks again the next time, so the parent is refused every one (GATE) and a copy none.
// This works through dyld's own table for replacing a function, which it reads when this library is there from the start (DYLD_INSERT_LIBRARIES).
static int shut = -1;
static int create(pthread_t *t, const pthread_attr_t *a, void *(*f)(void *), void *x) { if (shut < 0) shut = getenv("GATE") != 0; return shut ? EAGAIN : pthread_create(t, a, f, x); }
__attribute__((used, section("__DATA,__interpose"))) static const struct { const void *to, *from; } way = { create, pthread_create };
void gate(int closed) { shut = closed; }
// For testing: the names of the other threads.
void names(void) { thread_act_array_t th; mach_msg_type_number_t n = 0; if (task_threads(TASK, &th, &n)) return; for (unsigned i = 0; i < n; i++) { thread_extended_info_data_t e; mach_msg_type_number_t c = THREAD_EXTENDED_INFO_COUNT; if (!thread_info(th[i], THREAD_EXTENDED_INFO, (thread_info_t)&e, &c)) { char q[200]; write(2, q, snprintf(q, sizeof q, "THREAD %u '%s' state %d\n", i, e.pth_name, e.pth_run_state)); } mach_port_deallocate(TASK, th[i]); } }
uint64_t stat_(int i) { uint64_t v[] = { S->back, us(S->all), us(S->asking), us(S->copying), S->copied, S->zeroed, S->unmapped, S->remapped, S->asked, S->count, us(S->worst), S->full, us(S->snapped), S->again, us(S->parts[0]), us(S->parts[1]), us(S->parts[2]), S->idle, S->renewed, S->reopened, kept, S->dropped, S->need }; return S ? v[i] : 0; }
// Marks the pages of r that are there. The kernel's count says when all have been found; allocators fill an area from one end.
static void scan(Region *r, vm_region_top_info_data_t t, int depth) {
  uint8_t *m = S->mark + r->first; uint64_t all = r->n / PAGE; int64_t left = depth || r->file ? -1 : t.private_pages_resident + t.shared_pages_resident; memset(m, 0, all); r->total = t.private_pages_resident + t.shared_pages_resident;
  for (uint64_t p = 0; p < all && left; p += 1024) { uint64_t n = all - p < 1024 ? all - p : 1024; ask(r->a + p * PAGE, n); for (uint64_t j = 0; j < n; j++) { if (S->disp[j] & VM_PAGE_QUERY_PAGE_EXTERNAL) r->file = 1; if (S->disp[j] & THERE) { m[p + j] = WAS; if (left > 0) left--; } } } }
// Memory the program frees is kept until the rewind. It would tell the kernel which pages it can do without, and those leave the kernel's count, so that the count no longer says whether something new was written.
// No program can rely on what such a page holds afterwards, so doing nothing is one of the allowed answers.
static int keep(void *a, size_t n, int how) {
#ifdef DEBUGKEEP
  { char q[120]; write(2, q, snprintf(q, sizeof q, "KEEP %p %zu KB how %d\n", a, n >> 10, how)); }
#endif
  return how == MADV_FREE || how == MADV_FREE_REUSABLE || how == MADV_FREE_REUSE || how == MADV_DONTNEED || how == MADV_CAN_REUSE ? 0 : madvise(a, n, how); }
static void hold(void) {
  const struct mach_header_64 *h = (void *)_dyld_get_image_header(0); static const char *in[][2] = { { "__DATA_CONST", "__got" }, { "__DATA", "__got" }, { "__DATA", "__la_symbol_ptr" } };
  for (int i = 0; i < 3; i++) { unsigned long n = 0; void **p = (void **)getsectiondata(h, in[i][0], in[i][1], &n);
#ifdef DEBUGSURE
    { char q[200]; write(2, q, snprintf(q, sizeof q, "HOLD %s %s,%s at %p size %lu, madvise %p\n", _dyld_get_image_name(0), in[i][0], in[i][1], p, n, (void *)madvise)); }
#endif
    for (unsigned long j = 0; p && j < n / sizeof *p; j++) if (p[j] == (void *)madvise) {
        uint64_t page = (uint64_t)&p[j] & ~(PAGE - 1); int shut = i == 0; if (shut && mach_vm_protect(TASK, page, PAGE, 0, VM_PROT_READ | VM_PROT_WRITE | VM_PROT_COPY)) return;
        p[j] = (void *)keep; kept++; if (shut) mach_vm_protect(TASK, page, PAGE, 0, VM_PROT_READ); } }
#ifdef DEBUGSURE
  { char q[60]; write(2, q, snprintf(q, sizeof q, "HELD %d\n", kept)); }
#endif
}
// Lists the memory there is. A parent does it before it makes copies, so that each copy only has to add what it has written itself.
int list(void) {
  if (!S) { if (!getenv("NOHOLD")) hold(); mach_vm_address_t a = 0; if (mach_vm_allocate(TASK, &a, sizeof(State), VM_FLAGS_ANYWHERE)) return -1; S = (State *)a; S->own[S->owns][0] = a; S->own[S->owns++][1] = sizeof(State); us(1); }
  int olds = S->listed ? S->count : 0, o = 0; if (olds) memcpy(S->old, S->r, olds * sizeof(Region)); else S->pages = 0;
  S->count = 0; Now w = { 0 }; for (; look(&w); w.a += w.n) { if (own(w.a)) continue; if (S->count == MAXR) return -2;
    Region *r = &S->r[S->count++]; *r = (Region){ .a = w.a, .n = w.n, .prot = w.i.protection, .max = w.i.max_protection, .tag = w.i.user_tag, .share = w.i.share_mode, .before = w.i.object_id, .object = w.i.object_id, .file = w.i.external_pager };
    r->kind = LOCKED(r) && !w.nested && r->max & VM_PROT_WRITE && !(r->prot & VM_PROT_EXECUTE) ? SHUT : !(r->prot & VM_PROT_WRITE) || r->share == SM_TRUESHARED || r->share == SM_SHARED ? KEPT : r->share == SM_EMPTY ? EMPTY : USED;
    if (r->kind == KEPT || r->kind == SHUT) { if (LOCKED(r)) { vm_region_top_info_data_t t = top(r->a); r->total = t.private_pages_resident; } continue; }
    while (o < olds && S->old[o].a < r->a) o++;
    Region *q = o < olds && S->old[o].a == r->a && S->old[o].n == r->n && S->old[o].kind != KEPT && S->old[o].kind != SHUT ? &S->old[o] : 0; uint64_t all = r->n / PAGE;
    if (q) r->first = q->first; else { r->first = S->pages; if (all > sizeof S->mark - S->pages) return -4; S->pages += all; }
    if (r->kind == EMPTY) { memset(S->mark + r->first, 0, all); continue; }
    vm_region_top_info_data_t t = top(r->a); if (!q || q->kind != USED || q->total > t.shared_pages_resident) { scan(r, t, w.i.shadow_depth); continue; }
    r->total = q->total; r->file |= q->file; int64_t left = t.private_pages_resident, low = t.shared_pages_resident - q->total; uint8_t *m = S->mark + r->first; // the parent's pages are known: find the ones written since, here and there
    for (int turn = 0; turn < 2 && (left || low); turn++) for (uint64_t p = 0; p < all && (left || low); p += 256) { uint64_t n = all - p < 256 ? all - p : 256; int known = 0; for (uint64_t j = 0; j < n; j++) known |= m[p + j]; if (!known == !turn) continue; ask(r->a + p * PAGE, n); for (uint64_t j = 0; j < n; j++) if (S->disp[j] & VM_PAGE_QUERY_PAGE_COPIED) { m[p + j] = WAS; left--; } else if (S->disp[j] & THERE && !m[p + j]) { m[p + j] = WAS; low--; } }
    if (left > 0) scan(r, t, 1); }
  S->listed = 1; return S->count; }
// The kernel counts written pages per area. Large areas are cut into pieces, so that only the pieces that changed have to be looked through, and pieces nobody uses any more can be dropped.
// Neighbours get different advice on how they are read (it has no effect on memory of this kind), or the kernel would join them again.
static void turn(Region *r) { if (r->odd == 2 && mach_vm_behavior_set(TASK, r->a, r->n, VM_BEHAVIOR_RANDOM)) lost("advice"); }
// Pieces are of one size where memory was in use, and twice as large each time behind that, where nothing was yet. Of the areas nobody has touched only the one right behind a used one is cut: the engine reserves gigabytes.
static int cut(void) {
  int n = S->count, more = 0; memcpy(S->old, S->r, n * sizeof(Region)); S->count = 0;
  for (int i = 0; i < n; i++) { Region r = S->old[i]; uint64_t all = r.n / PAGE, last = 0; if (S->count + 64 > MAXR || n + more + 64 > MAXR) return 0;
    if (!(r.kind == USED || (r.kind == EMPTY && i && S->old[i - 1].kind == USED && S->old[i - 1].tag == r.tag && S->old[i - 1].a + S->old[i - 1].n == r.a)) || r.file || all < 2 * PIECE) { S->r[S->count++] = r; continue; }
    if (r.kind == USED) for (uint64_t p = all; p-- && !last;) if (S->mark[r.first + p]) last = p + 1;
    int k = 0; for (uint64_t p = 0, step = PIECE; p < all; k++) { uint64_t to = p + step; if (all - to < PIECE || to > all) to = all; if (S->count + (n - i) >= MAXR) to = all;
      Region *q = &S->r[S->count++]; *q = r; q->a = r.a + p * PAGE; q->n = (to - p) * PAGE; q->first = r.first + p; q->odd = 1 + (k & 1); if (to != all || k) turn(q); p = to; if (p >= last) step *= 2; }
    more += k - 1; }
  return more; }
// Notes the state. 0: noted; more than 0: came back; less: could not.
int snap(void) {
  uint64_t t0 = NOW; if (threads() != 1) return -7; int n = list(); if (n < 0) return n; cut(); S->parts[0] = NOW - t0;
  // The views are made after the list, so that they are not on it; they lie in one place of their own.
  uint64_t sum = 0; for (int i = 0; i < S->count; i++) if (S->r[i].kind == USED || S->r[i].kind == SHUT) sum += S->r[i].n + PAGE;
  mach_vm_address_t place = 0; if (mach_vm_map(TASK, &place, sum + PAGE, 0, VM_FLAGS_ANYWHERE, 0, 0, 0, VM_PROT_NONE, VM_PROT_ALL, VM_INHERIT_NONE)) return -3;
  S->own[S->owns][0] = place; S->own[S->owns++][1] = sum + PAGE;
  for (int i = 0; i < S->count; i++) { Region *r = &S->r[i]; if (r->kind == KEPT) continue; if (r->kind != SHUT) r->total = 0; if (r->kind == EMPTY) continue; r->view = place; place += r->n + PAGE; }
  // Everything this function still writes to the stack or its own data after a view is made is written after the snapshot; it holds nothing the caller needs.
  int k = save(S->ctx); if (k) return k;
  for (int i = 0; i < S->count; i++) { Region *r = &S->r[i]; if (r->kind != USED && r->kind != SHUT) continue; mach_vm_address_t v = r->view; vm_prot_t c, m; if (mach_vm_remap(TASK, &v, r->n, 0, VM_FLAGS_FIXED | VM_FLAGS_OVERWRITE, TASK, r->a, TRUE, &c, &m, VM_INHERIT_NONE)) return -6; }
#ifdef DEBUGAREAS
  for (int i = 0; i < S->count; i++) { Region *r = &S->r[i]; char q[200]; write(2, q, snprintf(q, sizeof q, "AREA %llx pages %llu tag %d kind %d prot %d max %d share %d file %d odd %d locked %d\n", r->a, r->n / PAGE, r->tag, r->kind, r->prot, r->max, r->share, r->file, r->odd, LOCKED(r))); }
#endif
  S->images = _dyld_image_count(); vm(&S->reusable, &S->compressed); S->snapped = NOW - t0; return 0; }
// Puts the marked pages from..to of r back, and finds the ones not marked yet: all of them (some = -1), or as many as the kernel counted.
static void find(Region *r, uint64_t from, uint64_t to, int64_t some, int all) { if (!some) return; uint64_t t = NOW; S->full++;
#ifdef DEBUGFIND
  uint64_t asked0 = S->asked; int64_t some0 = some; uint32_t seen0 = r->seen;
#endif
 uint8_t *m = S->mark + r->first;
  // Pages that are marked already need no question. Allocators fill an area from one end, so the pieces that are partly marked come first, then the ones right behind marked ones, then the rest.
  // A piece is asked about in runs: pages known already are left out, but for gaps of up to GAP, which cost less than another call.
  int behind = 0; for (uint64_t p = from, i = 0; p < to; p += STEP, i++) { uint64_t n = to - p < STEP ? to - p : STEP; int mine = 0, known = 0; for (uint64_t j = 0; j < n; j++) { mine += (m[p + j] & MINE) != 0; known += m[p + j] != 0; } S->piece[i] = mine == (int)n ? 3 : known ? 0 : behind ? 1 : 2; behind = known != 0; }
  for (int turn = some < 0 ? 0 : -1; turn < 3 && some; turn++) for (uint64_t p = from, i = 0; p < to && some; p += STEP, i++) { if (turn >= 0 && S->piece[i] != turn) continue; uint64_t n = to - p < STEP ? to - p : STEP; // turn -1: the pages written before, wherever they are
      #define WANTED(q) (!(m[q] & MINE) && (some < 0 || (turn < 0) == !!(m[q] & ONCE)))
      for (uint64_t k = 0; k < n && some;) { if (!WANTED(p + k)) { k++; continue; } uint64_t e = k + 1; for (uint64_t j = e; j < n && j - e <= GAP; j++) if (WANTED(p + j)) e = j + 1;
      ask(r->a + (p + k) * PAGE, e - k); for (uint64_t j = 0; j < e - k; j++) { int d = S->disp[j]; uint64_t q = p + k + j; if (m[q] & MINE) continue;
        // A page is the process's own if it lies in the area's own memory: without other memory behind it that is any page, otherwise the kernel says that it was copied. One that was there and is gone, or was put aside, is looked at too.
        int is = d & VM_PAGE_QUERY_PAGE_PRESENT && (d & VM_PAGE_QUERY_PAGE_COPIED || (all && !(d & VM_PAGE_QUERY_PAGE_EXTERNAL)));
        if (is || d & VM_PAGE_QUERY_PAGE_PAGED_OUT || (m[q] & WAS && (all || !(d & VM_PAGE_QUERY_PAGE_PRESENT)))) { m[q] = WARMER(m[q]) | MINE | NEW | ONCE; r->seen++; if (is && some > 0) some--; } }
      k = e; } }
  if (some > 0) S->unsure = 1;
#ifdef DEBUGFIND
  { char q[200]; write(2, q, snprintf(q, sizeof q, "FIND %llu: tag %d kind %d file %d %llu pages at %llx, seen %u -> %u, some %lld all %d asked %llu us %llu\n", S->back, r->tag, r->kind, r->file, r->n / PAGE, r->a, seen0, r->seen, some0, all, S->asked - asked0, us(NOW - t))); }
#endif
  S->asking += NOW - t; }
// Equal? Stops at the first difference; to = 0 asks for zeros.
static int same(const uint8_t *a, const uint8_t *b) { for (int i = 0; i < PAGE; i += 128) { uint8x16x4_t x = vld1q_u8_x4(a + i), y = vld1q_u8_x4(a + i + 64); if (b) { uint8x16x4_t u = vld1q_u8_x4(b + i), v = vld1q_u8_x4(b + i + 64); for (int k = 0; k < 4; k++) { x.val[k] = veorq_u8(x.val[k], u.val[k]); y.val[k] = veorq_u8(y.val[k], v.val[k]); } }
    uint8x16_t o = vorrq_u8(vorrq_u8(vorrq_u8(x.val[0], x.val[1]), vorrq_u8(x.val[2], x.val[3])), vorrq_u8(vorrq_u8(y.val[0], y.val[1]), vorrq_u8(y.val[2], y.val[3]))); if (vmaxvq_u32(vreinterpretq_u32_u8(o))) return 0; } return 1; }
static void copy(uint8_t *to, const uint8_t *from) { memcpy(to, from, PAGE); }
static void renew(Region *r);
// Pages most files use stay this process's own and are put back, which saves the kernel a copy each time. An area with more pages that only the last file used is dropped instead, and starts anew:
// that gives its memory back at once, and costs less than putting back what nobody will use again.
static int fill(Region *r, uint64_t from, uint64_t to) { uint64_t t = NOW, used = 0, idle = 0, hot = 0, cold = 0; uint8_t *m = S->mark + r->first; if (!r->seen) return 0;
  for (uint64_t p = from; p < to; p++) { if (m[p] & MINE) { if (HOT(m[p])) hot++; else cold++; } else m[p] = COOLER(m[p]); }
  if (from == 0 && to == r->n / PAGE && cold > (S->press ? PRESSED : KEEPMORE + hot)) { S->need += hot + cold; for (uint64_t p = 0; p < to; p++) m[p] &= ~NEW; renew(r); S->dropped += hot + cold; S->copying += NOW - t; return 1; }
  for (uint64_t p = from; p < to; p++) if (m[p] & MINE) { uint8_t *at = (uint8_t *)(r->a + p * PAGE), *old = m[p] & WAS || r->file ? (uint8_t *)(r->view + p * PAGE) : 0;
      if ((!HOTSKIP || !HOT(m[p]) || m[p] & NEW || !((S->back + p) & HOTSKIP)) && same(at, old)) { idle++; m[p] = m[p] & NEW ? m[p] & ~NEW : COOLER(m[p]); continue; }
      m[p] = m[p] & NEW ? m[p] & ~NEW : WARMER(m[p]); used++; if (old) { copy(at, old); S->copied++; } else { memset(at, 0, PAGE); S->zeroed++; }
      if (r->prot & VM_PROT_EXECUTE) sys_icache_invalidate(at, PAGE); }
  S->need += used; S->idle += idle; S->copying += NOW - t; return 0; }
// For testing: is every page as it was? Says which are not, and mends them.
static void check(int k) { int bad = 0; for (int i = 0; i < S->count; i++) { Region *r = &S->r[i]; if (r->kind == KEPT) continue; uint64_t wrong = 0, extra = 0, first = 0;
    if (r->kind == SHUT) { for (uint64_t p = 0; p < r->n; p += PAGE) if (ask(r->a + p, 1), S->disp[0] & VM_PAGE_QUERY_PAGE_PRESENT && memcmp((void *)(r->a + p), (void *)(r->view + p), PAGE)) { char q[200]; write(2, q, snprintf(q, sizeof q, "NOT BACK in rewind %d: shut area %llx page %llu\n", k, r->a, p / PAGE)); break; } continue; }
    for (uint64_t p = 0, all = r->n / PAGE; p < all; p += 4096) { uint64_t n = all - p < 4096 ? all - p : 4096; ask(r->a + p * PAGE, n); for (uint64_t j = 0; j < n; j++) { uint8_t *to = (uint8_t *)(r->a + (p + j) * PAGE);
      if (S->mark[r->first + p + j] & WAS || (r->file && S->disp[j] & THERE)) { if (memcmp(to, (void *)(r->view + (p + j) * PAGE), PAGE)) { if (!wrong++) first = (uint64_t)to;
        if (wrong < 3) { char q[900]; const uint32_t *is = (void *)to, *was = (void *)(r->view + (p + j) * PAGE); int l = snprintf(q, sizeof q, "NOT BACK words pid %d page %llu mark %d flags %x sure %d whole %d had %u seen %u:", getpid(), p + j, S->mark[r->first + p + j], S->disp[j], S->sure, S->whole, r->had, r->seen), all = 0; for (int c = 0; c < PAGE / 4; c++) if (is[c] != was[c]) { all++; if (l < 780) l += snprintf(q + l, sizeof q - l, " +%x %x was %x", c * 4, is[c], was[c]); } l += snprintf(q + l, sizeof q - l, " | %d words\n", all); write(2, q, l); }
        memcpy(to, (void *)(r->view + (p + j) * PAGE), PAGE); } }
      else if (S->disp[j] & THERE && (to[0] || memcmp(to, to + 1, PAGE - 1))) { if (!extra++ && !wrong) first = (uint64_t)to; memset(to, 0, PAGE); } } }
#ifdef DEBUGGHOST
    if (r->kind == USED && r->seen) { uint64_t ghost = 0, missed = 0, gp = 0, mp = 0; int gd = 0, md = 0, gm = 0, mm = 0; for (uint64_t p = 0, all = r->n / PAGE; p < all; p += 4096) { uint64_t n = all - p < 4096 ? all - p : 4096; ask(r->a + p * PAGE, n); for (uint64_t j = 0; j < n; j++) { int d = S->disp[j], m = S->mark[r->first + p + j]; if (m & MINE && !(d & VM_PAGE_QUERY_PAGE_COPIED)) { if (!ghost++) { gp = p + j; gd = d; gm = m; } } if (!(m & MINE) && d & VM_PAGE_QUERY_PAGE_COPIED) { if (!missed++) { mp = p + j; md = d; mm = m; } } } }
      if (ghost || missed) { vm_region_top_info_data_t t = top(r->a); char q[300]; write(2, q, snprintf(q, sizeof q, "GHOST rewind %d sure %d region %llx tag %d: seen %u private %u | marked but not copied %llu (first %llu flags %x mark %d) | copied but not marked %llu (first %llu flags %x mark %d)\n", k, S->sure, r->a, r->tag, r->seen, t.private_pages_resident, ghost, gp, gd, gm, missed, mp, md, mm)); } }
#endif
    if ((wrong || extra) && bad++ < 6) { char q[260]; Now w = { .a = r->a }; look(&w); vm_region_top_info_data_t t = top(r->a); write(2, q, snprintf(q, sizeof q, "NOT BACK in rewind %d: region %llx %llu KB tag %d kind %d: %llu pages, %llu not zero, first %llx; now %llx %llu KB share %d depth %d object %x was %x, private %u seen %u\n", k, r->a, r->n >> 10, r->tag, r->kind, wrong, extra, first, w.a, w.n >> 10, w.i.share_mode, w.i.shadow_depth, w.i.object_id, r->object, t.private_pages_resident, r->seen)); } } }
static int VERIFY;
void verify(int on) { VERIFY = on; }
// The part a..to of an area that is shut: only if the kernel's name or count for it is another than at the snapshot was it written.
static void reopen(Region *r, uint64_t a, uint64_t to, Now *w) {
  if (w->i.object_id == r->before && w->a == r->a && w->n == r->n && top(a).private_pages_resident == r->total) return;
  int open = 0; for (uint64_t p = a; p < to; p += 1024 * PAGE) { uint64_t n = (to - p) / PAGE < 1024 ? (to - p) / PAGE : 1024; ask(p, n);
    for (uint64_t j = 0; j < n; j++) { if (!(S->disp[j] & (VM_PAGE_QUERY_PAGE_COPIED | VM_PAGE_QUERY_PAGE_PAGED_OUT))) continue; uint64_t at = p + j * PAGE, old = r->view + (at - r->a); if (same((void *)at, (void *)old)) continue;
      if (!open++ && mach_vm_protect(TASK, a, to - a, 0, r->prot | VM_PROT_WRITE)) end("a locked area was written", a, r->tag);
      if (mach_vm_write(TASK, at, old, PAGE)) end("a locked area was written", at, r->tag); S->copied++; S->reopened++; } } // the kernel writes: some areas only the system's loader can write to, and there it says no
  if (open && mach_vm_protect(TASK, a, to - a, 0, r->prot)) lost("shut"); }
// The part a..to of r, which now lies in the area w.
static void mend(Region *r, uint64_t a, uint64_t to, Now *w) {
  if (w->i.is_submap) return; // the shared part of the system libraries: a write takes the written piece out of it
  if (w->i.protection != r->prot && mach_vm_protect(TASK, a, to - a, 0, r->prot)) lost("protect");
  if (r->kind == KEPT) { if (LOCKED(r) && (w->i.object_id != r->before || ((r->share != SM_COW || r->total) && w->a == r->a && w->n == r->n && top(a).private_pages_resident != r->total))) end("a locked area was written", a, r->tag); return; }
  if (r->kind == SHUT) { reopen(r, a, to, w); return; }
  if (r->kind == EMPTY && w->i.share_mode == SM_EMPTY) return;
  if (w->i.object_id == r->before && w->i.share_mode == SM_COW && w->a == r->a && w->n == r->n && !r->seen) return; // not one write: the first would have made it memory of its own
  uint64_t from = (a - r->a) / PAGE, till = (to - r->a) / PAGE; vm_region_top_info_data_t t = top(a);
  if (w->a == r->a && w->n == r->n) { // in one piece
    if (w->i.object_id != r->object) { if (r->object != r->before) { for (uint64_t p = 0; p < till; p++) S->mark[r->first + p] &= ~MINE; r->seen = 0; } r->object = w->i.object_id; r->total = r->had = 0; } // other memory than last time
    int sure = S->sure || (S->whole && ENGINE(r)), mine = t.share_mode == SM_PRIVATE || (t.share_mode == SM_COW && t.private_pages_resident); // the pages counted are this process's own
    if ((w->i.object_id != r->before || t.share_mode != SM_COW) && !(sure && !mine && r->total == t.shared_pages_resident + 1)) find(r, 0, till, sure && mine ? (int64_t)t.private_pages_resident - r->had : -1, !w->i.shadow_depth);
    r->total = mine ? 0 : t.shared_pages_resident + 1; }
  else { find(r, from, till, -1, !w->i.shadow_depth); r->total = 0; }
  if (fill(r, from, till)) return; // it has started anew
  if (w->a == r->a && w->n == r->n) r->had = (t = top(a)).share_mode == SM_PRIVATE || (t.share_mode == SM_COW && t.private_pages_resident) ? t.private_pages_resident : 0; }
// The part a..to of r is not there any more: it comes back from its view.
static void bring(Region *r, uint64_t a, uint64_t to) {
  mach_vm_address_t at = a; S->remapped++; vm_prot_t c, m;
  if (r->kind == USED || r->kind == SHUT ? mach_vm_remap(TASK, &at, to - a, 0, VM_FLAGS_FIXED | VM_FLAGS_OVERWRITE, TASK, r->view + (a - r->a), TRUE, &c, &m, VM_INHERIT_COPY) : mach_vm_map(TASK, &at, to - a, 0, VM_FLAGS_FIXED | VM_FLAGS_OVERWRITE | VM_MAKE_TAG(r->tag), 0, 0, 0, r->prot, r->max, VM_INHERIT_COPY)) lost("map");
  if (a == r->a && to == r->a + r->n) turn(r);
  if (r->kind == USED) for (uint64_t p = (a - r->a) / PAGE; p < (to - r->a) / PAGE; p++) if (S->mark[r->first + p] & MINE) { S->mark[r->first + p] &= ~MINE; r->seen--; } }
static void renew(Region *r) {
  bring(r, r->a, r->a + r->n); S->remapped--; S->renewed++; r->seen = r->total = r->had = 0; uint8_t *m = S->mark + r->first; for (uint64_t p = 0; p < r->n / PAGE; p++) m[p] &= ~MINE;
  Now w = { .a = r->a }; if (!step(&w) || w.a != r->a || w.n != r->n) lost("renew"); r->object = r->before = w.i.object_id; }
static void pass(void) {
  // Two lists in the order of their addresses: what there was, and what there is.
  Now w = { 0 }; int more = step(&w); uint64_t done = 0; // done: of w, up to here
#define NEXT (w.a += w.n, more = step(&w))
  for (int i = 0; i <= S->count; i++) { Region *r = &S->r[i]; uint64_t a = i < S->count ? r->a : ~0ull, e = i < S->count ? a + r->n : ~0ull;
    while (more && (done > w.a ? done : w.a) < a) { uint64_t x = done > w.a ? done : w.a, y = w.a + w.n; // new since: goes
      if (!w.i.is_submap && !own(w.a)) { if (mach_vm_deallocate(TASK, x, (y < a ? y : a) - x)) lost("unmap"); S->unmapped++; }
      if (y <= a) NEXT; else done = a; }
    while (a < e && i < S->count) { if (!more || w.a >= e) { bring(r, a, e); break; }
      if (w.a > a) { bring(r, a, w.a); a = w.a; }
      uint64_t y = w.a + w.n, to = y < e ? y : e; mend(r, a, to, &w); a = done = to; if (y <= e) NEXT; } } }
static void put(int k) {
  if (_dyld_image_count() != S->images) { // the loader's own list lies in memory only it can write. Which libraries: so that the next run can load them before it makes copies.
    char q[1200]; const char *out = getenv("OUT"); int f = -1; if (out) { snprintf(q, sizeof q, "%s/libs", out); f = open(q, O_WRONLY | O_APPEND | O_CREAT, 0644); }
    for (uint32_t i = S->images; f >= 0 && i < _dyld_image_count(); i++) write(f, q, snprintf(q, sizeof q, "%s\n", _dyld_get_image_name(i)));
    end("a library was loaded", 0, 0); }
  uint64_t t0 = NOW, reusable, compressed; vm(&reusable, &compressed); S->whole = compressed == S->compressed && kept; S->sure = reusable == S->reusable && compressed == S->compressed; S->unsure = 0; S->need = 0;
#ifdef DEBUGSURE
  { char q[200]; write(2, q, snprintf(q, sizeof q, "SURE %llu: %d reusable %+lld KB compressed %+lld KB\n", S->back, S->sure, ((long long)reusable - (long long)S->reusable) / 1024, ((long long)compressed - (long long)S->compressed) / 1024)); }
#endif
  // Machine code the engine wrote lies in memory a thread may only write after saying so (MAP_JIT); putting it back writes there.
  pthread_jit_write_protect_np(0);
  pass();
  if (S->unsure) { S->sure = S->whole = 0; S->again++; pass(); }
  vm(&S->reusable, &S->compressed);
  if (VERIFY) check(k);
  pthread_jit_write_protect_np(1);
  uint64_t t = NOW - t0; S->back++; S->all += t; if (t > S->worst) S->worst = t;
#ifdef DEBUGTIME
  { char q[200]; write(2, q, snprintf(q, sizeof q, "TIME %llu: all %llu asking %llu filling %llu count %llu areas %d sure %d again %d copied %llu zeroed %llu idle %llu dropped %llu need %llu\n", S->back, us(t), us(S->asking), us(S->copying), us(S->parts[1]), S->count, S->sure, S->unsure, S->copied, S->zeroed, S->idle, S->dropped, S->need)); }
#endif
  load(S->ctx, k); }
void press(int on) { S->press = on; } // the copies together hold more than they should (board_mem)
void back(int k) { on(S->stack + sizeof S->stack - 64, put, k); }

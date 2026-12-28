// A copy's last sign of life, in memory the launcher reads (guard.ts): per copy [pid, count, seconds it may be silent, has a file].
// A few writes per test; no call, no clock.
module.exports = (file) => {
	const m = Bun.mmap(file),
		a = new Int32Array(m.buffer, m.byteOffset, m.byteLength >> 2),
		set = +process.env.TESTOISE_QUIET_S || 0;
	let at = -1;
	const times = +process.env.TESTOISE_QUIET_TIMES || 1; // more on a file's second try: what is slow is not what hangs
	// twice what the running test or hook is allowed, and 15 s
	const seconds = (ms) =>
		set || Math.min(1e9, times * (Math.ceil((2 * (ms || 5000)) / 1000) + 15));
	return {
		file(pid, ms) {
			at = (pid & 4095) * 4;
			a[at] = pid;
			a[at + 1]++;
			a[at + 2] = seconds(ms);
			a[at + 3] = 1;
		},
		step(ms) {
			if (at >= 0) {
				a[at + 2] = seconds(ms);
				a[at + 1]++;
			}
		},
		rest() {
			if (at >= 0) a[at + 3] = 0;
		},
	};
};

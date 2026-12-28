// Imported for what it does. A launcher that was killed (SIGKILL) can ask nothing of us any more: what is left to write is
// not written (core/called-off.ts).
const caller = +(process.env.TESTOISE_CALLER || 0);
if (caller)
	setInterval(() => {
		try {
			process.kill(caller, 0);
		} catch {
			process.exit(1);
		}
	}, 200).unref();

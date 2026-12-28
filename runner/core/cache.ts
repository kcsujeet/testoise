// A cache folder of testoise's: marked, so that nothing else is ever cleared; a folder for each run's own files; one build at a time.
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname } from "node:path";

const MARK = ".testoise-cache";
/** Makes `dir` and marks it. false: somebody named a folder that holds other files, and it is left as it is. */
export const claim = (dir: string, named: boolean) => {
	mkdirSync(dir, { recursive: true });
	// (inside a marked folder everything is ours)
	const ours = [dir, dirname(dir)].some((d) => existsSync(`${d}/${MARK}`));
	if (named && !ours && readdirSync(dir).length) return false;
	writeFileSync(`${dir}/${MARK}`, "");
	return true;
};

const alive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch (e: any) {
		return e.code === "EPERM";
	}
};

/** A folder for this run's own files. It goes when the run ends, or, after a kill, when the next one starts. */
export const runDir = (cache: string) => {
	const gone = (d: string) => {
		try {
			rmSync(d, { recursive: true, force: true });
		} catch {}
	};
	for (const f of readdirSync(cache)) {
		const pid = Number(f.match(/^run-(\d+)$/)?.[1]);
		if (pid && !alive(pid)) gone(`${cache}/${f}`);
	}
	const mine = `${cache}/run-${process.pid}`;
	gone(mine);
	mkdirSync(mine);
	process.on("exit", () => gone(mine));
	return mine;
};

/** Takes the cache's lock, waiting for a run that holds it. Returns what gives it back, and whether there was a wait. */
export const lock = async (cache: string) => {
	const file = `${cache}/lock`,
		me = String(process.pid),
		from = performance.now();
	const holder = (f: string) => {
		try {
			return Number(readFileSync(f, "utf8"));
		} catch {
			return 0;
		}
	};
	let waited = false,
		said = false;
	for (;;) {
		try {
			writeFileSync(file, me, { flag: "wx" });
			break;
		} catch (e: any) {
			if (e.code !== "EEXIST") throw e;
		}
		waited = true;
		const pid = holder(file),
			long = performance.now() - from > 1000;
		if (pid ? !alive(pid) : long) {
			// Its process is gone. Moved aside first: of several who see this, one gets it.
			const old = `${file}.${me}`;
			try {
				renameSync(file, old);
				const taken = holder(old); // (another may have taken the lock just before)
				if (taken && alive(taken))
					writeFileSync(file, String(taken), { flag: "wx" });
				rmSync(old, { force: true });
			} catch {}
			continue;
		}
		if (long && !said) {
			said = true;
			process.stderr.write(
				"testoise: waiting for another run to build the program\n",
			);
		}
		await Bun.sleep(50);
	}
	const free = () => {
		if (holder(file) === process.pid) rmSync(file, { force: true });
	};
	process.on("exit", free);
	return {
		waited,
		free: () => {
			process.off("exit", free);
			free();
		},
	};
};

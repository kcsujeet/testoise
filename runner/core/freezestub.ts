// Object.freeze of a record and Object.preventExtensions of one, answered inside the compiled program. Both write only the header of the
// object, exactly as the engine's own functions do (Object::tryFreezeFields, Object::setIntegrity for a record without added names); everything
// else goes the old way. The stubs are written into the built program, in the unused zeros before the regular expressions' code. Nothing is done
// when the helpers or Bun are not the ones known here. TESTOISE_FREEZE_STUB=0 turns it off, TESTOISE_FREEZE_STUB=say tells what was done.
import {
	chmodSync,
	closeSync,
	openSync,
	readFileSync,
	readSync,
	renameSync,
	writeFileSync,
} from "node:fs";

type Pattern = [number, number][]; // word, mask
const FREEZE_HELPER: Pattern = [
	[0xea1c001f, 0xffffffff],
	[0x54000001, 0xff00001f],
	[0x38405011, 0xffffffff],
	[0x7101863f, 0xffffffff],
	[0x54000001, 0xff00001f],
	[0xb8408011, 0xffffffff],
	[0x72040e3f, 0xffffffff],
	[0x54000001, 0xff00001f],
	[0xb8400009, 0xffffffff],
	[0xf85f0350, 0xffffffff],
	[0x8b100129, 0xffffffff],
	[0xb8414131, 0xffffffff],
	[0x36980011, 0xfff8001f],
	[0x14000000, 0xfc000000],
	[0xf8478129, 0xffffffff],
	[0xb8400131, 0xffffffff],
	[0x52802010, 0xffffffff],
	[0x72a00430, 0xffffffff],
	[0x6a10023f, 0xffffffff],
	[0x54000001, 0xff00001f],
	[0xb8408011, 0xffffffff],
	[0x32030a30, 0xffffffff],
	[0xb8008010, 0xffffffff],
	[0xd65f03c0, 0xffffffff],
];
const OBJECT_CALL_HELPER: Pattern = [
	[0xf841814d, 0xffffffff],
	[0x3700000d, 0xfff8001f],
	[0xa9bf7bfd, 0xffffffff],
	[0x910003fd, 0xffffffff],
	[0xd10103ff, 0xffffffff],
	[0xf80003fd, 0xffffffff],
	[0x1000000b, 0xffffffff],
	[0xf80083eb, 0xffffffff],
	[0xf80103ff, 0xffffffff],
	[0xf80183ea, 0xffffffff],
	[0xb27f03f0, 0xffffffff],
	[0xf80203f0, 0xffffffff],
	[0xf80283e8, 0xffffffff],
	[0xf80303e0, 0xffffffff],
	[0x910003e1, 0xffffffff],
	[0xf841034b, 0xffffffff],
	[0xf8020161, 0xffffffff],
	[0xf8410140, 0xffffffff],
	[0xf84281b0, 0xffffffff],
	[0xd63f0200, 0xffffffff],
	[0xf841034b, 0xffffffff],
	[0xf8408171, 0xffffffff],
	[0xb5000191, 0xffffffff],
	[0xea1c001f, 0xffffffff],
	[0x54000001, 0xff00001f],
	[0x38405011, 0xffffffff],
	[0x71008a3f, 0xffffffff],
	[0x54000003, 0xff00001f],
	[0x910003bf, 0xffffffff],
	[0xa8c17bfd, 0xffffffff],
	[0xf8428351, 0xffffffff],
	[0xeb3163ff, 0xffffffff],
	[0x54000003, 0xff00001f],
	[0xd65f03c0, 0xffffffff],
];
// The second stub tells that the function called is Object.preventExtensions by its distance from a function in the runtime's table:
// both are in Bun's file, at the addresses below with these first instructions.
const BUN: [number, number[]][] = [
	[0x1068d7e90, [0xd10103ff, 0xa90157f6, 0xa9024ff4, 0xa9037bfd]],
	[0x106df7a80, [0xa9bf7bfd, 0x910003fd, 0xf9400808, 0x394e6909]],
];
const FREEZE_STUB = [
	0x540000a1, 0xb8408011, 0x32030a30, 0xb8008010, 0xd65f03c0, 0x78401130,
	0x5284002b, 0x6a0b021f, 0x540003a1, 0x36800391, 0x12000e2b, 0x7100057f,
	0x54000320, 0x7841012b, 0x3400014b, 0x5280018c, 0x9100412d, 0x9bac356d,
	0x384031ae, 0x720005df, 0x540000e1, 0xd10031ad, 0x7100056b, 0x54ffff61,
	0xb840c010, 0x32090210, 0x14000003, 0xb840c010, 0x12087a10, 0xb800c010,
	0x38406010, 0x32190210, 0x38006010, 0xb8408010, 0x32030a10, 0xb8008010,
	0xd65f03c0, 0x14000000,
]; // the last word: branch to the helper's old way
const PREVENT_STUB = [
	0xf841814d, 0x3700038d, 0xf8400350, 0xf940e610, 0xf94015b1, 0xcb110210,
	0xd29f7e11, 0xf2a00a31, 0xeb11021f, 0x54000281, 0xea1c001f, 0x54000241,
	0x38405011, 0x7101863f, 0x540001e1, 0xb8408011, 0x37e001b1, 0xb8400009,
	0xf85f0350, 0x8b100129, 0xb8414131, 0x37980111, 0xf8478129, 0x78401131,
	0x370000b1, 0xb8408011, 0x32010231, 0xb8008011, 0xd65f03c0, 0x14000000,
]; // the last word: branch back into the helper

function bunIsKnown() {
	if (process.platform !== "darwin" || process.arch !== "arm64") return false;
	const fd = openSync(process.execPath, "r"),
		b = Buffer.alloc(16);
	try {
		return BUN.every(
			([at, words]) =>
				readSync(fd, b, 0, 16, at - 0x100000000) === 16 &&
				words.every((w, i) => b.readUInt32LE(4 * i) === w),
		);
	} finally {
		closeSync(fd);
	}
}

export function freezeStub(file: string) {
	const how = process.env.TESTOISE_FREEZE_STUB;
	if (how === "0" || !bunIsKnown()) return;
	const data = readFileSync(file),
		say = (s: string) =>
			how === "say" && process.stderr.write(`freeze stub: ${s}\n`);
	const header = (at: number) => data.readUInt32LE(0x4000 + at);
	const code = 0x4000 + header(40),
		executable = header(64),
		functionsEnd = header(0x158),
		helpersEnd = header(0x160),
		regExps = header(0x174);
	if (
		!(
			functionsEnd < regExps &&
			regExps <= executable &&
			code + executable <= data.length &&
			helpersEnd < functionsEnd
		)
	)
		return say("the file is not laid out as known");
	const word = (at: number) => data.readUInt32LE(code + at);
	const find = (p: Pattern) => {
		const found: number[] = [];
		for (let at = 0; at + 4 * p.length <= helpersEnd; at += 4)
			if (p.every(([w, m], i) => (word(at + 4 * i) & m) >>> 0 === w))
				found.push(at);
		return found;
	};
	// where a conditional branch or a branch goes
	const conditional = (at: number) => at + ((word(at) << 8) >> 13) * 4,
		plain = (at: number) => at + ((word(at) << 6) >> 6) * 4;
	const freezes = find(FREEZE_HELPER).filter((h) => {
		const slow = plain(h + 4 * 13);
		return [1, 4, 7, 19].every((i) => conditional(h + 4 * i) === slow);
	});
	const objects = find(OBJECT_CALL_HELPER);
	const size =
		4 *
		(freezes.length * FREEZE_STUB.length +
			objects.length * PREVENT_STUB.length);
	if (!size) return say("no helper as known");
	// the end of the last long enough run of zeros between the functions and the regular expressions' code
	let start = 0,
		run = 0;
	for (let at = (regExps & ~15) - 4; at >= functionsEnd + 16; at -= 4) {
		run = word(at) ? 0 : run + 4;
		if (run >= size + 48) {
			start = (at + 16 + 15) & ~15;
			break;
		}
	}
	if (!start) return say("no room");
	let at = start;
	const put = (w: number) => {
		data.writeUInt32LE(w >>> 0, code + at);
		at += 4;
	};
	const branch = (from: number, to: number) =>
		(0x14000000 | (((to - from) >> 2) & 0x3ffffff)) >>> 0;
	for (const h of freezes) {
		const slow = plain(h + 4 * 13),
			hook = h + 4 * 19,
			stub = at;
		for (const w of FREEZE_STUB.slice(0, -1)) put(w);
		put(branch(at, slow));
		data.writeUInt32LE(branch(hook, stub), code + hook);
	}
	for (const h of objects) {
		const stub = at;
		for (const w of PREVENT_STUB.slice(0, -1)) put(w);
		put(branch(at, h + 4));
		data.writeUInt32LE(branch(h, stub), code + h);
	}
	writeFileSync(file + ".stub", data);
	chmodSync(file + ".stub", 0o755);
	renameSync(file + ".stub", file);
	say(
		`${freezes.length} freeze helpers, ${objects.length} Object call helpers, ${size} bytes at ${start.toString(16)}`,
	);
}

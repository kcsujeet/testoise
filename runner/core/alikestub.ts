// R.alike(a, b) of runner.cjs, written by hand into the built program: do two records or two dense arrays hold the same values? The stub reads
// only, allocates nothing and calls nothing. Its JavaScript body answers 0 ("don't know") and stays the answer for everything else and on an
// unknown build. TESTOISE_ALIKE_STUB=0 turns it off, TESTOISE_ALIKE_STUB=say tells what was done.
import { chmodSync, readFileSync, renameSync, writeFileSync } from "node:fs";

const STUB = [
	0xea1c001f, 0x54000da1, 0xea1c003f, 0x54000d61, 0x38405002, 0x7101845f,
	0x54000581, 0xeb01001f, 0x540004e0, 0xb8400002, 0xb8400023, 0x6b03005f,
	0x54000c41, 0xf8408004, 0xf8408025, 0xca050086, 0xb2406be7, 0xf2ffefe7,
	0xf2dfffe7, 0xea0700df, 0x54000b41, 0x2a050086, 0x720504df, 0x54000ae1,
	0x32114086, 0x310004df, 0x54000a80, 0xf85f0350, 0x8b020210, 0xf9403e10,
	0xb9400206, 0x36f809e6, 0x37e809c6, 0x37c809a6, 0x79401a06, 0x8b060005,
	0x91004003, 0x91004024, 0xeb05007f, 0x54000102, 0xa8c1306b, 0xa8c1388d,
	0xeb0d017f, 0xfa4e0180, 0x54ffff40, 0x52800022, 0x14000002, 0x52800042,
	0x8b224360, 0xd65f03c0, 0x7100c05f, 0x54000761, 0x38405023, 0x7100c07f,
	0x54000701, 0xeb01001f, 0x54fffee0, 0x38404004, 0x38404025, 0x12000c84,
	0x12000ca5, 0x6b05009f, 0x54000601, 0x51001485, 0x710010bf, 0x540005a8,
	0x37000585, 0xb8400002, 0xb8400023, 0xf85f0350, 0x8b020202, 0x8b030203,
	0xb841a046, 0xb841a067, 0x529fffc9, 0x72bfffc9, 0x6b0900df, 0x7a4900e0,
	0x54000401, 0xd2800009, 0x71001c9f, 0x54000041, 0xd2efff09, 0xf8408004,
	0xf8408025, 0xb85f8086, 0xb85f80a7, 0x6b0700df, 0x540002c1, 0xd37df0c6,
	0x927d00c7, 0xcb0700c6, 0x8b060086, 0xeb06009f, 0x54000142, 0xa8c1308b,
	0xa8c138ad, 0xeb09017f, 0xfa491184, 0x54000160, 0xeb0d017f, 0xfa4e0180,
	0x54fffee0, 0x14000007, 0xb4fff8e7, 0xf940008b, 0xf94000ad, 0xeb09017f,
	0xfa4d1160, 0x54fff840, 0xa9bf7bfd, 0x14000000,
]; // the last two: the body's first instruction, and a branch to its second
const MARK = 0x5a11ce1; // the number in the body, by which it is found
const ENTER = 0xa9bf7bfd,
	FRAME = 0x910003fd; // stp x29, x30, [sp, #-0x10]! and mov x29, sp

export function alikeStub(file: string) {
	const how = process.env.TESTOISE_ALIKE_STUB;
	if (how === "0" || process.platform !== "darwin" || process.arch !== "arm64")
		return;
	const data = readFileSync(file),
		say = (s: string) =>
			how === "say" && process.stderr.write(`alike stub: ${s}\n`);
	const header = (at: number) => data.readUInt32LE(0x4000 + at);
	const code = 0x4000 + header(40),
		executable = header(64),
		functionsEnd = header(0x158),
		regExps = header(0x174);
	if (
		!(
			functionsEnd < regExps &&
			regExps <= executable &&
			code + executable <= data.length
		)
	)
		return say("the file is not laid out as known");
	const word = (at: number) => data.readUInt32LE(code + at);
	// movz w|x<r>, #low  followed within three instructions by movk of the same register, #high, lsl #16
	const found = new Set<number>(),
		text = data.subarray(code, code + functionsEnd),
		one = Buffer.alloc(4);
	for (const sf of [0, 0x80000000])
		for (let r = 0; r < 29; r++) {
			one.writeUInt32LE((sf | 0x52800000 | ((MARK & 0xffff) << 5) | r) >>> 0);
			for (
				let at = text.indexOf(one);
				at >= 0;
				at = text.indexOf(one, at + 4)
			) {
				const high = (sf | 0x72a00000 | ((MARK >>> 16) << 5) | r) >>> 0;
				if (!(at % 4) && [4, 8, 12].some((d) => word(at + d) === high))
					found.add(at);
			}
		}
	if (found.size !== 1)
		return say(`the number of the body is at ${found.size} places`);
	let entry = [...found][0]!;
	for (
		let i = 0;
		i < 24 && !(word(entry) === ENTER && word(entry + 4) === FRAME);
		i++
	)
		entry -= 4;
	// the body hands both arguments on as they came: then they are any values. A body that was compiled for some types looks at them first.
	if (
		!(
			word(entry) === ENTER &&
			word(entry + 4) === FRAME &&
			word(entry + 8) === 0xaa0003e2
		)
	)
		return say(
			`the body does not start as known (${[0, 4, 8, 12].map((d) => word(entry + d).toString(16)).join(" ")})`,
		);
	const size = 4 * STUB.length;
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
	const branch = (from: number, to: number) =>
		(0x14000000 | (((to - from) >> 2) & 0x3ffffff)) >>> 0;
	let at = start;
	for (const w of STUB.slice(0, -1)) {
		data.writeUInt32LE(w >>> 0, code + at);
		at += 4;
	}
	data.writeUInt32LE(branch(at, entry + 4), code + at);
	data.writeUInt32LE(branch(entry, start), code + entry);
	writeFileSync(file + ".stub", data);
	chmodSync(file + ".stub", 0o755);
	renameSync(file + ".stub", file);
	say(`body at ${entry.toString(16)}, ${size} bytes at ${start.toString(16)}`);
}

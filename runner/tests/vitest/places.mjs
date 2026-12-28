// places.mjs <vitest.json> <ours.json>: for every test that failed in both (--reporter=json), is the first place of the
// project's own source in the stack the same file and line?
import fs from "node:fs";

const read = (f) =>
	new Map(
		JSON.parse(fs.readFileSync(f, "utf8")).testResults.flatMap((r) =>
			r.assertionResults
				.filter((a) => a.status === "failed")
				.map((a) => [
					`${r.name} > ${a.fullName}`,
					a.failureMessages.join("\n"),
				]),
		),
	);
const first = (message) =>
	message
		.split("\n")
		.map((l) => /^\s+at .*?(\/[^():]+):(\d+):(\d+)\)?$/.exec(l))
		.find((m) => m && !m[1].includes("/node_modules/"));
const [theirs, ours] = process.argv.slice(2).map(read);
let line = 0,
	column = 0,
	both = 0;
const differ = [];
for (const [name, message] of theirs) {
	if (!ours.has(name)) continue;
	const a = first(message),
		b = first(ours.get(name));
	both++;
	if (a?.[1] === b?.[1] && a?.[2] === b?.[2]) {
		line++;
		if (a?.[3] === b?.[3]) column++;
	} else
		differ.push(
			`${name.split("/").pop()}: ${a ? `${a[1].split("/").pop()}:${a[2]}` : "no place"} | ours ${b ? `${b[1].split("/").pop()}:${b[2]}` : "no place"}`,
		);
}
console.log(
	`failed: vitest ${theirs.size}, ours ${ours.size}, both ${both}; same file and line ${line}, same column too ${column}`,
);
for (const d of differ.slice(0, +(process.env.SHOW ?? 15)))
	console.log("  " + d);

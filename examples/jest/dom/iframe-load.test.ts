import { expect, it } from "@jest/globals";

const wait = () => new Promise((done) => setTimeout(done, 5));

it("fires load on an iframe with no address of its own, after the code that added it", async () => {
	const seen: string[] = [];
	const frame = (name: string, src?: string) => {
		const f = document.createElement("iframe");
		f.onload = () => seen.push(name);
		if (src) f.src = src;
		return f;
	};
	const box = document.createElement("div");
	box.append(frame("nested"));
	const blank = frame("blank");
	document.body.append(box, blank, frame("about", "about:blank"));
	frame("never added");
	document.body.append(frame("elsewhere", "https://example.invalid/"));
	expect(seen).toEqual([]);
	await wait();
	expect(seen).toEqual(["nested", "blank", "about"]);
	document.head.append(blank);
	await wait();
	expect(seen).toEqual(["nested", "blank", "about", "blank"]);
	document.body.innerHTML = "";
	blank.remove();
});

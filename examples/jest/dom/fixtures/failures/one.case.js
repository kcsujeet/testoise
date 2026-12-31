test("fails on two nodes", () => {
	const div = document.createElement("div");
	div.appendChild(document.createElement("p"));
	expect(div.firstChild).toBe(document.createElement("p"));
});

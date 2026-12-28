// When a file is done, the jobs it left are let finish; what they throw then is nobody's to hear.
it("lets the last jobs finish without failing anything", async () => {
	const drain = (globalThis as any).__drain;
	if (!drain) return;
	setTimeout(() => {
		throw new Error("nobody is waiting for this");
	}, 0);
	await drain();
});

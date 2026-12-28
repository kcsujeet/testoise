// A file of Jest's --json report as a result of ours.
const asOurs = (a: any) => ({
	name: a.fullName,
	titles: [...(a.ancestorTitles ?? []), a.title],
	status: a.status,
	errors: a.failureMessages,
	error: a.failureMessages?.[0],
	ms: a.duration,
});

export const fromJest = (f: any) => {
	let error: string | null = null;
	if (!f.assertionResults.length) error = f.message;
	// (Jest also fails a file whose tests all pass: an error in afterAll, for one.)
	else if (
		f.status === "failed" &&
		!f.assertionResults.some((a: any) => a.status === "failed")
	)
		error = f.message || "the project's Jest failed this file";
	return {
		name: f.name as string,
		error,
		formatted: error,
		tests: f.assertionResults.map(asOurs),
	};
};

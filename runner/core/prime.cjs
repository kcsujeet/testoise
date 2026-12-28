// Some of the engine's tables are read from disk or built the first time a process asks for them: the rules that cut text into letters, words and sentences
// (13 M instructions), sorting order, plurals. Asked once in the parent, every copy is born with them. None of it can be read back from JavaScript: each call
// makes an object, uses it and drops it. The first local time or localised date of a process reads the time zone and locale data: 24 and 18 M instructions, in
// every copy that asks. A test that sets process.env.TZ afterwards is heard: Bun drops what it kept, except
// the formatter behind toLocaleString() with no arguments, so that one is not asked here.
module.exports = () => {
	try {
		String(new Date(0));
		new Date(0).toLocaleDateString("en-US");
		Date.parse("2000-01-01T00:00:00");
		for (const granularity of ["grapheme", "word", "sentence"])
			for (const x of new Intl.Segmenter(undefined, { granularity }).segment(
				"A b. C",
			))
				x.segment;
		new Intl.Collator().compare("a", "b");
		new Intl.PluralRules().select(2);
		new Intl.NumberFormat().format(1.5);
		new Intl.RelativeTimeFormat().format(2, "day");
		new Intl.ListFormat().format(["a", "b"]);
		for (const style of [
			{ style: "currency", currency: "USD" },
			{ style: "unit", unit: "byte" },
		])
			new Intl.NumberFormat("en-US", style).format(1);
		Intl.DurationFormat &&
			new Intl.DurationFormat("en-US").format({ hours: 1 });
		new Intl.DisplayNames(["en"], { type: "region" }).of("US");
		new Intl.DateTimeFormat("en-US", {
			timeZone: "UTC",
			dateStyle: "full",
			timeStyle: "full",
		}).format(0);
	} catch {} // an engine built without one of them: nothing to get ready
};

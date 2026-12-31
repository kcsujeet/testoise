// jsdom's File keeps its time out of sight, so two files made a moment apart are equal.
import { expect, it } from "@jest/globals";

it("finds two files with the same name and content equal", () => {
	const at = (lastModified: number) =>
		new File(["a"], "name", { lastModified });
	expect(at(2)).toEqual(at(1));
	expect(at(1).lastModified).toBe(1);
	expect(at(1)).toBeInstanceOf(Blob);
});

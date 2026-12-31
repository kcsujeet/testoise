// Installed packages stay loaded between files. A file that mocks one must still get its mock.
import { expect, it, jest } from "@jest/globals";

jest.mock("vue", () => ({ version: "mocked" }));

it("gets the mock", () => {
	expect(jest.requireMock<{ version: string }>("vue").version).toBe("mocked");
	expect(require("vue").version).toBe("mocked");
});

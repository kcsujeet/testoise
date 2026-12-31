// Both files leave the package's element behind. The second one's copy must not think it is still on the page.
import { expect, it } from "@jest/globals";

const { announce, destroy } = require("announcer");

it("can take its element away again", () => {
	announce("a");
	expect(document.body.textContent).toBe("a");
	destroy();
	expect(document.body.textContent).toBe("");
	announce("left behind");
});

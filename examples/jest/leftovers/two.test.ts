import { expect, it, jest } from "@jest/globals";
import "./message-channel";
import { unstable_scheduleCallback as schedule } from "scheduler";

// Both files run in one worker, and React's scheduler stays loaded from one to the other.
it("runs what is scheduled, whatever an earlier file left waiting", async () => {
	const ran = jest.fn();
	schedule(3, ran);
	await new Promise((done) => setTimeout(done, 20));
	expect(ran).toHaveBeenCalledTimes(1);
	jest.useFakeTimers();
	schedule(3, () => {});
	// Its message is lost here.
	jest.useRealTimers();
});

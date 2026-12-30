// What some test setups do in CI, to go faster: React is told to stop noting where tags are written.
import React from "react";

const off = process.env.STACKS_OFF;
if (off) {
	const react = React as unknown as Record<string, object>;
	Object.defineProperty(
		react.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE as object,
		"recentlyCreatedOwnerStacks",
		{
			// "for good": nothing can turn it on again.
			configurable: off !== "for good",
			get: () => Number.POSITIVE_INFINITY,
			set: () => {},
		},
	);
}

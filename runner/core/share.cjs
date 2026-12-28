// Which collector takes which test files: by path, so that every one of them comes to the same answer. A project's own sequencer may not
// (React's sorts by size, and files of the same size then fall as they come: one was taken twice and another not at all).
module.exports = class {
	shard(tests, { shardIndex, shardCount }) {
		return [...tests]
			.sort((a, b) => (a.path < b.path ? -1 : 1))
			.filter((_, i) => i % shardCount === shardIndex - 1);
	}
	sort(tests) {
		return tests;
	}
	allFailedTests(tests) {
		return tests;
	}
	cacheResults() {}
};

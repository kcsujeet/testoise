// Run by failure-report.test.ts.
const { default: preset } = require("../../../../../dist/jest/preset.cjs");

module.exports = {
	projects: ["<rootDir>/borrowing.cjs", preset.testEnvironment].map(
		(testEnvironment) => ({
			rootDir: __dirname,
			...preset,
			testEnvironment,
			// Jest 30 empties what a Node environment can reach when it closes, the page the worker keeps included, and a
			// later file in that worker then overflows. A fault of its own, kept out of this check.
			testEnvironmentOptions: { globalsCleanup: "off" },
			testMatch: ["<rootDir>/*.case.js"],
		}),
	),
};

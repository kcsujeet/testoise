import path from "node:path";

/** A Jest preset with testoise's DOM: `preset: "@ilamy/testoise/jest/dom"`. */
export default {
	testEnvironment: path.join(__dirname, "environment.cjs"),
	runtime: path.join(__dirname, "early.cjs"),
};

export default {
	testEnvironment: "jest-environment-jsdom",
	testEnvironmentOptions: {
		customExportConditions: ["node", "node-addons"],
	},
	testPathIgnorePatterns: [
		"/node_modules/",
		"own-environment",
		"short-waits",
		"fake-timers",
	],
	transform: {
		"^.+\\.(t|j)sx?$": "@swc/jest",
	},
	moduleNameMapper: {
		"^(\\.{1,2}/.*)\\.js$": "$1",
	},
};

export default {
	test: {
		environment: "happy-dom",
		globals: true,
		include: ["**/*.screen.tsx"],
		setupFiles: ["@ilamy/testoise/overdraw", "./stacks.setup.tsx"],
	},
};

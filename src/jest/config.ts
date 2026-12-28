import { fileURLToPath } from "node:url";

const built = (name: string) =>
	fileURLToPath(new URL(`./${name}.cjs`, import.meta.url));

// Jest's own names for an environment, and the ones that only bring a page.
const REPLACED =
	/^(node|jsdom|jest-environment-(node|jsdom)|@happy-dom\/jest-environment)$/;

type JestConfig = {
	testEnvironment?: string;
	testEnvironmentOptions?: Record<string, unknown>;
};

type Wrapped<Config> = Omit<Config, keyof JestConfig> & {
	testEnvironment: string;
	testEnvironmentOptions: Record<string, unknown>;
	runtime: string;
};

/**
 * Runs a project's Jest tests on testoise's page instead of jsdom.
 *
 * Give it your Jest config as it is. An environment of your own stays in use if it builds on Jest's jsdom one.
 *
 * Switches, in `testEnvironmentOptions`:
 * - `speedEdits: false`: React and Emotion run exactly as published
 * - `keepPackages: false`: every test file loads its packages again
 * - `realTime: true`: timers take their full time
 */
export const withTestoiseDom = <Config extends JestConfig>(
	config: Config,
): Wrapped<Config> => {
	const { testEnvironment: own, testEnvironmentOptions } = config;
	// Wrapped twice (a shared config and the project's own): once is enough.
	if (own === built("environment")) return config as unknown as Wrapped<Config>;
	return {
		...config,
		testEnvironment: built("environment"),
		testEnvironmentOptions: {
			...testEnvironmentOptions,
			...(own && !REPLACED.test(own) && { projectEnvironment: own }),
		},
		runtime: built("runtime"),
	};
};

// The page copies what the project's jsdom does (`jsdomVersion` in src/host.ts). These tests are of a project that has
// none, and this repository has one, for overdraw's Jest tests: so none is found here.
Object.defineProperty(globalThis, "__jsdom", {
	configurable: true,
	get: () => undefined,
	set: () => {},
});

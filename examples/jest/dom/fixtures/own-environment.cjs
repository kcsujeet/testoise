// A project's own environment, built on Jest's jsdom one, as Sentry has.
const { TestEnvironment } = require("jest-environment-jsdom");

module.exports = class extends TestEnvironment {
	constructor(...args) {
		super(...args);
		// As jest-fixed-jsdom does: packages give their Node build, not the one for browsers.
		this.customExportConditions = [""];
	}
	async setup() {
		await super.setup();
		this.global.fromOwnEnvironment = { events: [] };
	}
	// Does not pass events on.
	handleTestEvent(event) {
		this.global.fromOwnEnvironment.events.push(event.name);
	}
};

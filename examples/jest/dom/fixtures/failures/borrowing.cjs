// React's way for its server tests: a Node environment that borrows the window of a page environment.
const { TestEnvironment: NodeEnvironment } = require("jest-environment-node");
const {
	TestEnvironment: PageEnvironment,
} = require("../../../../../dist/jest/environment.cjs");

module.exports = class extends NodeEnvironment {
	constructor(config, context) {
		super(config, context);
		this.page = new PageEnvironment(config, context);
		this.global.document = this.page.dom.window.document;
	}
	async teardown() {
		await this.page.teardown();
		await super.teardown();
	}
};

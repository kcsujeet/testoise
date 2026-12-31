const { TestEnvironment } = require("jest-environment-jsdom");

module.exports = require("./own-environment-class.cjs")(TestEnvironment);

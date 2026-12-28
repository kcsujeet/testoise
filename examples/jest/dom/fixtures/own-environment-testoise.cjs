const { TestEnvironment } = require("../../../../dist/jest/environment.cjs");

module.exports = require("./own-environment-class.cjs")(TestEnvironment);

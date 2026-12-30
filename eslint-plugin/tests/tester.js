import { describe, it } from "node:test";
import parser from "@typescript-eslint/parser";
import { RuleTester } from "eslint";

RuleTester.describe = describe;
RuleTester.it = it;

export const tester = new RuleTester({
	languageOptions: {
		parser,
		parserOptions: { ecmaFeatures: { jsx: true } },
	},
});

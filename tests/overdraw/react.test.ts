import { describe, expect, it } from "bun:test";
import { filesInStack } from "../../src/overdraw/react.js";

// pnpm and Bun put the packages that a package goes with into its folder's name.
const modules = "/app/node_modules/.pnpm";
const STACK = `Error: react-stack-top-frame
    at jsxDEV (${modules}/react@19.3.0/node_modules/react/cjs/react-jsx-dev-runtime.development.js:333:29)
    at cell (/app/src/Table.tsx:4:10)
    at Toaster (${modules}/sonner@2.0.8_react-dom@19.3.0_react@19.3.0/node_modules/sonner/dist/index.js:1148:42)
    at Object.react_stack_bottom_frame (${modules}/react-dom@19.3.0_react@19.3.0/node_modules/react-dom/cjs/react-dom-client.development.js:28038:20)
    at renderWithHooks (${modules}/react-dom@19.3.0_react@19.3.0/node_modules/react-dom/cjs/react-dom-client.development.js:7984:22)`;

describe("filesInStack", () => {
	it("goes out as far as the component that was drawing, whatever its package goes with", () => {
		expect(filesInStack(STACK)).toEqual([
			"/app/src/Table.tsx",
			`${modules}/sonner@2.0.8_react-dom@19.3.0_react@19.3.0/node_modules/sonner/dist/index.js`,
		]);
	});
});

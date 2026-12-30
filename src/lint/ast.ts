import type { Scope, SourceCode } from "eslint";
import type * as ESTree from "estree";

export type Node = ESTree.Node;
export type FunctionNode =
	| ESTree.ArrowFunctionExpression
	| ESTree.FunctionExpression
	| ESTree.FunctionDeclaration;

type Block = "describe" | "test" | "setup" | "teardown";
type Maybe<T> = T | null | undefined;

const QUERY =
	/^(get|query|find)(All)?By(Role|LabelText|PlaceholderText|Text|DisplayValue|AltText|Title|TestId)$/;

const BLOCKS = new Map<string, Block>(
	Object.entries({
		describe: "describe",
		context: "describe",
		suite: "describe",
		fdescribe: "describe",
		it: "test",
		test: "test",
		specify: "test",
		fit: "test",
		beforeEach: "setup",
		beforeAll: "setup",
		afterEach: "teardown",
		afterAll: "teardown",
	}),
);

/** ESLint adds the parent to every node; the shared node types leave it out. */
export const parentOf = (node: Node) => (node as { parent?: Node }).parent;

const rangeOf = (node: Node): [number, number] => node.range ?? [0, 0];

export const nameOf = (node: Maybe<Node>) =>
	node?.type === "Identifier" ? node.name : undefined;

export const isFunction = (node: Maybe<Node>): node is FunctionNode =>
	node?.type === "ArrowFunctionExpression" ||
	node?.type === "FunctionExpression" ||
	node?.type === "FunctionDeclaration";

/** `screen.findByText(...)` gives ["screen", "findByText"]; a call in the middle gives "()". */
export function calleePath(node: Node): string[] {
	if (node.type === "Identifier") {
		return [node.name];
	}
	if (node.type === "MemberExpression" && !node.computed) {
		return [...calleePath(node.object), nameOf(node.property) ?? "?"];
	}
	if (node.type === "CallExpression") {
		return [...calleePath(node.callee), "()"];
	}
	if (node.type === "TaggedTemplateExpression") {
		return [...calleePath(node.tag), "()"];
	}
	return ["?"];
}

/** What kind of block a call opens, if it opens one. */
export function blockKind(call: Maybe<Node>): Block | undefined {
	if (call?.type !== "CallExpression" || !call.arguments.some(isFunction)) {
		return undefined;
	}
	const [root = "", member = ""] = calleePath(call.callee);
	const playwrightBlock = root === "test" ? BLOCKS.get(member) : undefined;
	return playwrightBlock ?? BLOCKS.get(root);
}

/** True inside `it.skip` or `describe.skip`, which never run. */
export function isSkipped(node: Node) {
	for (let at = parentOf(node); at; at = parentOf(at)) {
		if (
			blockKind(at) &&
			calleePath((at as ESTree.CallExpression).callee).includes("skip")
		) {
			return true;
		}
	}
	return false;
}

/** The call a function is passed to, such as `it("works", fn)`. */
function callTaking(node: Node) {
	const parent = parentOf(node);
	return parent?.type === "CallExpression" &&
		(parent.arguments as Node[]).includes(node)
		? parent
		: undefined;
}

export const isBlockCallback = (node: Node) =>
	isFunction(node) && blockKind(callTaking(node)) !== undefined;

export function findVariable(
	sourceCode: SourceCode,
	identifier: ESTree.Identifier,
): Scope.Variable | undefined {
	let scope: Scope.Scope | null = sourceCode.getScope(identifier);
	while (scope) {
		const variable = scope.set.get(identifier.name);
		if (variable) {
			return variable;
		}
		scope = scope.upper;
	}
	return undefined;
}

/** The function a name stands for, when this file defines it once. */
export function localFunction(
	sourceCode: SourceCode,
	identifier: ESTree.Identifier,
): FunctionNode | undefined {
	const definitions = findVariable(sourceCode, identifier)?.defs ?? [];
	const [definition] = definitions;
	if (!definition || definitions.length > 1) {
		return undefined;
	}
	if (definition.type === "FunctionName") {
		return isFunction(definition.node) ? definition.node : undefined;
	}
	return definition.type === "Variable" && isFunction(definition.node.init)
		? definition.node.init
		: undefined;
}

/** The value of a number, a constant that holds one, or simple arithmetic on them. */
export function numberValue(
	sourceCode: SourceCode,
	node: Maybe<Node>,
): number | undefined {
	if (node?.type === "Literal" && typeof node.value === "number") {
		return node.value;
	}
	// (Type casts are not in the shared node types.)
	if (/^TS(As|Satisfies|NonNull)Expression$/.test(node?.type ?? "")) {
		return numberValue(
			sourceCode,
			(node as unknown as { expression: Node }).expression,
		);
	}
	if (node?.type === "BinaryExpression") {
		const left = numberValue(sourceCode, node.left);
		const right = numberValue(sourceCode, node.right);
		if (left === undefined || right === undefined) {
			return undefined;
		}
		const results: Record<string, number> = {
			"+": left + right,
			"-": left - right,
			"*": left * right,
			"/": left / right,
		};
		return results[node.operator];
	}
	if (node?.type === "Identifier") {
		const definition = findVariable(sourceCode, node)?.defs[0];
		return definition?.type === "Variable" && definition.parent.kind === "const"
			? numberValue(sourceCode, definition.node.init)
			: undefined;
	}
	return undefined;
}

export function* walk(sourceCode: SourceCode, node: Node): Generator<Node> {
	yield node;
	for (const key of sourceCode.visitorKeys[node.type] ?? []) {
		const value = (node as unknown as Record<string, Maybe<Node | Node[]>>)[
			key
		];
		for (const child of [value].flat()) {
			if (child) {
				yield* walk(sourceCode, child);
			}
		}
	}
}

export const isQuery = (name: string) => QUERY.test(name);

/**
 * How long a `findBy*` or `waitFor` call keeps trying, in milliseconds.
 * `undefined` when the call is something else, or its timeout cannot be read.
 */
export function waitTimeout(
	sourceCode: SourceCode,
	call: Maybe<Node>,
): number | undefined {
	if (call?.type !== "CallExpression") {
		return undefined;
	}
	const path = calleePath(call.callee);
	const name = path.at(-1) ?? "";
	const isFind = isQuery(name) && name.startsWith("find") && path[0] !== "cy";
	if (isFind && path.length === 2 && call.callee.type === "MemberExpression") {
		// `bookRepository.findByTitle()` is not about a screen.
		const { object } = call.callee;
		const [definition] =
			(object.type === "Identifier" &&
				findVariable(sourceCode, object)?.defs) ||
			[];
		if (
			(definition?.type === "ImportBinding" && path[0] !== "screen") ||
			(definition?.type === "Variable" &&
				definition.node.init?.type === "NewExpression")
		) {
			return undefined;
		}
	}
	const isWaitFor =
		(name === "waitFor" || name === "waitForElementToBeRemoved") &&
		(path.length === 1 || path[0] === "vi" || path[0] === "vitest");
	if (!isFind && !isWaitFor) {
		return undefined;
	}
	const options = call.arguments.slice(isFind ? 2 : 1).at(-1);
	if (!options) {
		return 1000;
	}
	if (options.type !== "ObjectExpression") {
		return numberValue(sourceCode, options);
	}
	let timeout = 1000;
	for (const property of options.properties) {
		if (property.type !== "Property") {
			return undefined;
		}
		if (nameOf(property.key) === "timeout") {
			const value = numberValue(sourceCode, property.value);
			if (value === undefined) {
				return undefined;
			}
			timeout = value;
		}
	}
	return timeout;
}

type ClockSwitch = {
	real: boolean;
	at: number;
	inTest: boolean;
	reach: [number, number];
};

const EVERYWHERE: [number, number] = [0, Number.POSITIVE_INFINITY];

const FAKES_CLOCK = /(fake_?(timers?|clock)|timers\.enable|clock\.install)$/i;

/** `useFakeTimers({ toFake: ["Date"] })` and `{ doNotFake: ["setTimeout"] }` leave setTimeout real. */
function leavesTimeoutReal(call: ESTree.CallExpression) {
	const [options] = call.arguments;
	return (
		options?.type === "ObjectExpression" &&
		options.properties.some((property) => {
			if (
				property.type !== "Property" ||
				property.value.type !== "ArrayExpression"
			) {
				return false;
			}
			const named = property.value.elements.some(
				(each) => each?.type === "Literal" && each.value === "setTimeout",
			);
			const key = nameOf(property.key);
			return (key === "toFake" && !named) || (key === "doNotFake" && named);
		})
	);
}

/** `jest.spyOn(window, "setTimeout").mockImplementation(...)` */
function replacesTimeout({ callee }: ESTree.CallExpression) {
	return (
		callee.type === "MemberExpression" &&
		/^mockImplementation(Once)?$/.test(nameOf(callee.property) ?? "") &&
		callee.object.type === "CallExpression" &&
		calleePath(callee.object.callee).at(-1) === "spyOn" &&
		callee.object.arguments.some(
			(each) => each.type === "Literal" && each.value === "setTimeout",
		)
	);
}

/** The callback of the closest describe, test or hook around a node. */
function closestBlock(node: Node): Node | undefined {
	let current = parentOf(node);
	while (current && !isBlockCallback(current)) {
		current = parentOf(current);
	}
	return current;
}

/** Collects calls that swap the clock, then says whether it is fake at a given node. */
export function clockTracker() {
	const switches: ClockSwitch[] = [];

	return {
		visit(call: ESTree.CallExpression) {
			const path = calleePath(call.callee).join(".");
			const real = /useRealTimers$/i.test(path);
			const fake = FAKES_CLOCK.test(path)
				? !leavesTimeoutReal(call)
				: replacesTimeout(call);
			if (!real && !fake) {
				return;
			}
			const block = closestBlock(call);
			const kind = block && blockKind(callTaking(block));
			if (kind === "teardown") {
				return;
			}
			// A hook sets the clock for the whole describe it is in.
			const reached = block && kind === "setup" ? closestBlock(block) : block;
			switches.push({
				real,
				at: rangeOf(call)[0],
				inTest: kind === "test",
				reach: reached ? rangeOf(reached) : EVERYWHERE,
			});
		},
		isFakeAt(node: Node) {
			const [at] = rangeOf(node);
			const [closest] = switches
				.filter(
					({ reach, inTest, at: from }) =>
						reach[0] <= at && at < reach[1] && (!inTest || from < at),
				)
				.sort((a, b) => b.reach[0] - a.reach[0] || b.at - a.at);
			return closest !== undefined && !closest.real;
		},
	};
}

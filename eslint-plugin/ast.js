const QUERY =
	/^(get|query|find)(All)?By(Role|LabelText|PlaceholderText|Text|DisplayValue|AltText|Title|TestId)$/;

const BLOCKS = {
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
};

export const isFunction = (node) =>
	node?.type === "ArrowFunctionExpression" ||
	node?.type === "FunctionExpression" ||
	node?.type === "FunctionDeclaration";

/** `screen.findByText(...)` gives ["screen", "findByText"]; a call in the middle gives "()". */
export function calleePath(node) {
	if (node.type === "Identifier") {
		return [node.name];
	}
	if (node.type === "MemberExpression" && !node.computed) {
		return [...calleePath(node.object), node.property.name];
	}
	if (node.type === "CallExpression") {
		return [...calleePath(node.callee), "()"];
	}
	if (node.type === "TaggedTemplateExpression") {
		return [...calleePath(node.tag), "()"];
	}
	return ["?"];
}

/** "describe", "test", "setup" or "teardown" for a call that opens a block, else undefined. */
export function blockKind(call) {
	if (call?.type !== "CallExpression" || !call.arguments.some(isFunction)) {
		return undefined;
	}
	const [root, ...rest] = calleePath(call.callee);
	const playwrightBlock = root === "test" ? BLOCKS[rest[0]] : undefined;
	return (
		playwrightBlock ?? (Object.hasOwn(BLOCKS, root) ? BLOCKS[root] : undefined)
	);
}

export const isBlockCallback = (node) =>
	isFunction(node) &&
	node.parent.type === "CallExpression" &&
	node.parent.arguments.includes(node) &&
	blockKind(node.parent) !== undefined;

export function findVariable(sourceCode, identifier) {
	let scope = sourceCode.getScope(identifier);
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
export function localFunction(sourceCode, identifier) {
	const definitions = findVariable(sourceCode, identifier)?.defs ?? [];
	if (definitions.length !== 1) {
		return undefined;
	}
	const { node, type } = definitions[0];
	if (type === "FunctionName") {
		return node;
	}
	return type === "Variable" && isFunction(node.init) ? node.init : undefined;
}

/** The value of a number, a constant that holds one, or simple arithmetic on them. */
export function numberValue(sourceCode, node) {
	if (node?.type === "Literal" && typeof node.value === "number") {
		return node.value;
	}
	if (node?.type === "BinaryExpression") {
		const left = numberValue(sourceCode, node.left);
		const right = numberValue(sourceCode, node.right);
		if (left === undefined || right === undefined) {
			return undefined;
		}
		return { "+": left + right, "-": left - right, "*": left * right }[
			node.operator
		];
	}
	if (node?.type === "Identifier") {
		const definition = findVariable(sourceCode, node)?.defs[0];
		return definition?.parent?.kind === "const"
			? numberValue(sourceCode, definition.node.init)
			: undefined;
	}
	return undefined;
}

export function* walk(sourceCode, node) {
	yield node;
	for (const key of sourceCode.visitorKeys[node.type] ?? []) {
		for (const child of [node[key]].flat()) {
			if (child) {
				yield* walk(sourceCode, child);
			}
		}
	}
}

export const isQuery = (name) => QUERY.test(name);

/**
 * How long a `findBy*` or `waitFor` call keeps trying, in milliseconds.
 * `undefined` when the call is something else, or its timeout cannot be read.
 */
export function waitTimeout(sourceCode, call) {
	if (call?.type !== "CallExpression") {
		return undefined;
	}
	const path = calleePath(call.callee);
	const name = path.at(-1);
	const isFind = isQuery(name) && name.startsWith("find") && path[0] !== "cy";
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
	if (options.properties.some((property) => property.type !== "Property")) {
		return undefined;
	}
	const timeout = options.properties.find(
		(property) => property.key.name === "timeout",
	);
	return timeout ? numberValue(sourceCode, timeout.value) : 1000;
}

/** Collects calls that swap the clock, then says whether it is fake at a given node. */
export function clockTracker() {
	const switches = [];

	return {
		visit(call) {
			const path = calleePath(call.callee).join(".");
			const real = /useRealTimers$/i.test(path);
			if (
				!real &&
				!/(fake_?(timers?|clock)|timers\.enable|clock\.install)$/i.test(path)
			) {
				return;
			}
			let block = call.parent;
			while (block && !isBlockCallback(block)) {
				block = block.parent;
			}
			const kind = block && blockKind(block.parent);
			if (kind === "teardown") {
				return;
			}
			let reach = block;
			if (kind === "setup") {
				reach = block.parent.parent;
				while (reach.parent && !isBlockCallback(reach)) {
					reach = reach.parent;
				}
			}
			switches.push({
				real,
				at: call.range[0],
				inTest: kind === "test",
				range: reach?.range ?? [0, Number.POSITIVE_INFINITY],
			});
		},
		isFakeAt(node) {
			const [at] = node.range;
			const [closest] = switches
				.filter(
					({ range, inTest, at: from }) =>
						range[0] <= at && at < range[1] && (!inTest || from < at),
				)
				.sort((a, b) => b.range[0] - a.range[0] || b.at - a.at);
			return closest !== undefined && !closest.real;
		},
	};
}

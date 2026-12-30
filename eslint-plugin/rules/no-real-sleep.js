import {
	blockKind,
	calleePath,
	clockTracker,
	findVariable,
	isBlockCallback,
	isFunction,
	localFunction,
	numberValue,
	walk,
} from "../ast.js";

const HELPERS = ["sleep", "delay", "wait"];

/** The only statement of a function, or the expression an arrow returns. */
function onlyExpression(fn) {
	if (fn.body.type !== "BlockStatement") {
		return fn.body;
	}
	const [statement] = fn.body.body;
	if (fn.body.body.length !== 1) {
		return undefined;
	}
	return statement.type === "ReturnStatement"
		? statement.argument
		: statement.expression;
}

/** The delay in `new Promise((resolve) => setTimeout(resolve, delay))`. */
function sleepDelay(sourceCode, node) {
	if (node?.type !== "NewExpression" || node.callee.name !== "Promise") {
		return undefined;
	}
	const [executor] = node.arguments;
	const resolve = isFunction(executor) ? executor.params[0] : undefined;
	const timer =
		resolve?.type === "Identifier" ? onlyExpression(executor) : undefined;
	if (timer?.type !== "CallExpression") {
		return undefined;
	}
	const path = calleePath(timer.callee);
	const isGlobal =
		path.length === 1
			? !findVariable(sourceCode, timer.callee)?.defs.length
			: path.length === 2 && /^(window|global|globalThis)$/.test(path[0]);
	const [callback, delay] = timer.arguments;
	if (path.at(-1) !== "setTimeout" || !isGlobal || !callback) {
		return undefined;
	}
	const resolves = [...walk(sourceCode, callback)].some(
		(child) => child.type === "Identifier" && child.name === resolve.name,
	);
	return resolves ? delay : undefined;
}

/** `while (!ready()) await sleep(50)` stops as soon as it can, like `waitFor`. */
function polls(sourceCode, node) {
	let loop = node.parent;
	while (
		loop &&
		!isFunction(loop) &&
		!/^(For|While|DoWhile)Statement$/.test(loop.type)
	) {
		loop = loop.parent;
	}
	if (!loop || isFunction(loop)) {
		return false;
	}
	const asks = (part, types) =>
		part &&
		[...walk(sourceCode, part)].some((child) => types.includes(child.type));
	return (
		asks(loop.test, ["CallExpression"]) ||
		asks(loop.body, ["BreakStatement", "ReturnStatement"])
	);
}

/** True when the test cannot go on until this promise settles. */
function holdsUpTest(node) {
	let current = node;
	let awaited = false;
	while (current.parent) {
		const { parent } = current;
		if (
			parent.type === "AwaitExpression" ||
			parent.type === "ReturnStatement"
		) {
			awaited = true;
		} else if (isFunction(parent)) {
			awaited ||= parent.body === current;
			if (!awaited || isBlockCallback(parent)) {
				return awaited && blockKind(parent.parent) !== "describe";
			}
			const call = parent.parent;
			if (
				call.type !== "CallExpression" ||
				calleePath(call.callee).at(-1) !== "act"
			) {
				return false;
			}
			awaited = false;
			current = call;
			continue;
		} else if (!awaited && !isThen(current, parent)) {
			return false;
		}
		current = parent;
	}
	return false;
}

const isThen = (node, parent) =>
	(parent.type === "MemberExpression" &&
		parent.object === node &&
		/^(then|catch|finally)$/.test(parent.property.name)) ||
	(parent.type === "CallExpression" && parent.callee === node);

export default {
	meta: {
		type: "suggestion",
		docs: { description: "Disallow tests that sleep in real time" },
		messages: {
			sleep:
				"This test does nothing for {{ms}} ms. Wait for the thing itself (findBy*, waitFor), run the timer on a fake clock, or release a mocked request by hand.",
		},
		schema: [
			{
				type: "object",
				properties: {
					minimum: { type: "number", minimum: 0 },
					helpers: { type: "array", items: { type: "string" } },
				},
				additionalProperties: false,
			},
		],
		defaultOptions: [{ minimum: 50, helpers: HELPERS }],
	},
	create(context) {
		const { minimum = 50, helpers = HELPERS } = context.options[0] ?? {};
		const { sourceCode } = context;
		const clock = clockTracker();
		const sleeps = [];

		function helperDelay(call) {
			const [argument] = call.arguments;
			if (calleePath(call.callee).join(".") === "Bun.sleep") {
				return numberValue(sourceCode, argument);
			}
			if (call.callee.type !== "Identifier") {
				return undefined;
			}
			const fn = localFunction(sourceCode, call.callee);
			if (fn) {
				const delay = sleepDelay(sourceCode, unwrapAwait(onlyExpression(fn)));
				const [parameter] = fn.params;
				const name = parameter?.left?.name ?? parameter?.name;
				if (delay?.type === "Identifier" && delay.name === name) {
					return numberValue(sourceCode, argument ?? parameter.right);
				}
				return numberValue(sourceCode, delay);
			}
			const definition = findVariable(sourceCode, call.callee)?.defs[0];
			const isTimersPromise =
				/^(node:)?timers\/promises$/.test(definition?.parent?.source?.value) &&
				definition.node.imported?.name === "setTimeout";
			const isHelper =
				helpers.includes(call.callee.name) &&
				(!definition || definition.type === "ImportBinding");
			return isTimersPromise || isHelper
				? numberValue(sourceCode, argument)
				: undefined;
		}

		function check(node, ms) {
			if (
				ms >= minimum &&
				ms > 0 &&
				holdsUpTest(node) &&
				!polls(sourceCode, node)
			) {
				sleeps.push({ node, ms });
			}
		}

		return {
			NewExpression(node) {
				check(node, numberValue(sourceCode, sleepDelay(sourceCode, node)));
			},
			CallExpression(node) {
				clock.visit(node);
				check(node, helperDelay(node));
			},
			"Program:exit"() {
				for (const { node, ms } of sleeps) {
					if (!clock.isFakeAt(node)) {
						context.report({
							node,
							messageId: "sleep",
							data: { ms: String(ms) },
						});
					}
				}
			},
		};
	},
};

const unwrapAwait = (node) =>
	node?.type === "AwaitExpression" ? node.argument : node;

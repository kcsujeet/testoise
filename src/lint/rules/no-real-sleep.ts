import type { Rule, SourceCode } from "eslint";
import type * as ESTree from "estree";
import {
	blockKind,
	calleePath,
	clockTracker,
	type FunctionNode,
	findVariable,
	isBlockCallback,
	isFunction,
	localFunction,
	type Node,
	nameOf,
	numberValue,
	parentOf,
	walk,
} from "../ast.js";

type Options = { minimum?: number; helpers?: string[] };

const HELPERS = ["sleep", "delay", "wait"];

/** The only statement of a function, or the expression an arrow returns. */
function onlyExpression(fn: FunctionNode): Node | undefined {
	if (fn.body.type !== "BlockStatement") {
		return fn.body;
	}
	const [statement] = fn.body.body;
	if (fn.body.body.length !== 1) {
		return undefined;
	}
	if (statement?.type === "ReturnStatement") {
		return statement.argument ?? undefined;
	}
	return statement?.type === "ExpressionStatement"
		? statement.expression
		: undefined;
}

/** The delay in `new Promise((resolve) => setTimeout(resolve, delay))`. */
function sleepDelay(
	sourceCode: SourceCode,
	node: Node | undefined,
): Node | undefined {
	if (node?.type !== "NewExpression" || nameOf(node.callee) !== "Promise") {
		return undefined;
	}
	const [executor] = node.arguments;
	if (!isFunction(executor)) {
		return undefined;
	}
	const resolve = nameOf(executor.params[0]);
	const timer = onlyExpression(executor);
	if (!resolve || timer?.type !== "CallExpression") {
		return undefined;
	}
	const path = calleePath(timer.callee);
	const isGlobal =
		timer.callee.type === "Identifier"
			? !findVariable(sourceCode, timer.callee)?.defs.length
			: path.length === 2 &&
				/^(window|global|globalThis)\./.test(path.join("."));
	const [callback, delay] = timer.arguments;
	if (path.at(-1) !== "setTimeout" || !isGlobal || !callback) {
		return undefined;
	}
	const resolves = [...walk(sourceCode, callback)].some(
		(child) => nameOf(child) === resolve,
	);
	return resolves ? delay : undefined;
}

/** `while (!ready()) await sleep(50)` stops as soon as it can, like `waitFor`. */
function polls(sourceCode: SourceCode, node: Node) {
	let loop = parentOf(node);
	while (
		loop &&
		!isFunction(loop) &&
		loop.type !== "ForStatement" &&
		loop.type !== "WhileStatement" &&
		loop.type !== "DoWhileStatement"
	) {
		loop = parentOf(loop);
	}
	if (!loop || isFunction(loop)) {
		return false;
	}
	const asks = (part: Node | null | undefined, types: Node["type"][]) =>
		part
			? [...walk(sourceCode, part)].some((child) => types.includes(child.type))
			: false;
	return (
		asks(loop.test, ["CallExpression"]) ||
		asks(loop.body, ["BreakStatement", "ReturnStatement"])
	);
}

/** True when the test cannot go on until this promise settles. */
function holdsUpTest(node: Node) {
	let current = node;
	let awaited = false;
	let parent = parentOf(current);
	while (parent) {
		if (
			parent.type === "AwaitExpression" ||
			parent.type === "ReturnStatement"
		) {
			awaited = true;
		} else if (isFunction(parent)) {
			awaited ||= parent.body === current;
			const call = parentOf(parent);
			if (!awaited || isBlockCallback(parent)) {
				return awaited && blockKind(call) !== "describe";
			}
			if (
				call?.type !== "CallExpression" ||
				calleePath(call.callee).at(-1) !== "act"
			) {
				return false;
			}
			awaited = false;
			parent = call;
		} else if (!awaited && !isThen(current, parent)) {
			return false;
		}
		current = parent;
		parent = parentOf(current);
	}
	return false;
}

const isThen = (node: Node, parent: Node) =>
	(parent.type === "MemberExpression" &&
		parent.object === node &&
		/^(then|catch|finally)$/.test(nameOf(parent.property) ?? "")) ||
	(parent.type === "CallExpression" && parent.callee === node);

const unwrapAwait = (node: Node | undefined) =>
	node?.type === "AwaitExpression" ? node.argument : node;

const rule: Rule.RuleModule = {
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
		const { minimum = 50, helpers = HELPERS } =
			(context.options[0] as Options | undefined) ?? {};
		const { sourceCode } = context;
		const clock = clockTracker();
		const sleeps: { node: Node; ms: number }[] = [];

		function helperDelay(call: ESTree.CallExpression) {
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
				const hasDefault = parameter?.type === "AssignmentPattern";
				const name = nameOf(hasDefault ? parameter.left : parameter);
				if (name && nameOf(delay) === name) {
					const fallback = hasDefault ? parameter.right : undefined;
					return numberValue(sourceCode, argument ?? fallback);
				}
				return numberValue(sourceCode, delay);
			}
			const definition = findVariable(sourceCode, call.callee)?.defs[0];
			const isTimersPromise =
				definition?.type === "ImportBinding" &&
				/^(node:)?timers\/promises$/.test(
					String(definition.parent.source.value),
				) &&
				definition.node.type === "ImportSpecifier" &&
				nameOf(definition.node.imported) === "setTimeout";
			const isHelper =
				helpers.includes(call.callee.name) &&
				(!definition || definition.type === "ImportBinding");
			return isTimersPromise || isHelper
				? numberValue(sourceCode, argument)
				: undefined;
		}

		function check(node: Node, ms: number | undefined) {
			if (
				ms !== undefined &&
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

export default rule;

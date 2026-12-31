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
	isSkipped,
	localFunction,
	type Node,
	nameOf,
	numberValue,
	parentOf,
	walk,
} from "../ast.js";

type Options = { minimum?: number; helpers?: string[] };

const HELPERS = ["sleep", "delay", "wait"];

/** What a function returns, runs or waits for, one step after the other. Not what is in its loops and conditions. */
function stepsOf(fn: FunctionNode): Node[] {
	const steps =
		fn.body.type === "BlockStatement"
			? fn.body.body.map((statement) => {
					if (statement.type === "ReturnStatement") {
						return statement.argument;
					}
					return statement.type === "ExpressionStatement"
						? statement.expression
						: statement;
				})
			: [fn.body];
	return steps.filter((step) => step !== null && step !== undefined);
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
	const [timer, ...more] = stepsOf(executor);
	if (more.length > 0 || !resolve || timer?.type !== "CallExpression") {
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
	/** `while (!ready)`: something outside the loop ends it. `while (i < 3)` with an `i++` only counts. */
	const waitsForChange = () => {
		const names =
			loop.type === "ForStatement" || !loop.test ? [] : namesIn(loop.test);
		const changed = [...walk(sourceCode, loop)].flatMap((child) => {
			if (child.type === "UpdateExpression") {
				return namesIn(child.argument);
			}
			return child.type === "AssignmentExpression" ? namesIn(child.left) : [];
		});
		return names.length > 0 && !names.some((name) => changed.includes(name));
	};
	const namesIn = (part: Node) =>
		[...walk(sourceCode, part)].flatMap((child) => nameOf(child) ?? []);
	return (
		waitsForChange() ||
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
		} else if (
			!awaited &&
			!isThen(current, parent) &&
			!isPartOfAll(current, parent)
		) {
			return false;
		}
		current = parent;
		parent = parentOf(current);
	}
	return false;
}

/** `Promise.all([load(), sleep(500)])` takes as long as its slowest part. */
const isPartOfAll = (node: Node, parent: Node) =>
	(parent.type === "ArrayExpression" &&
		(parent.elements as Node[]).includes(node)) ||
	(parent.type === "CallExpression" &&
		node.type === "ArrayExpression" &&
		/^Promise\.all(Settled)?$/.test(calleePath(parent.callee).join(".")));

const isThen = (node: Node, parent: Node) =>
	(parent.type === "MemberExpression" &&
		parent.object === node &&
		/^(then|catch|finally)$/.test(nameOf(parent.property) ?? "")) ||
	(parent.type === "CallExpression" && parent.callee === node);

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

		const mocked = new Set<unknown>();
		const inside = new Set<FunctionNode>();

		/** How long a step of a helper sleeps. `known` holds what the helper was called with. */
		function delayOf(
			step: Node,
			known: Map<string, number>,
		): number | undefined {
			const node = step.type === "AwaitExpression" ? step.argument : step;
			const readNumber = (value: Node | undefined) =>
				known.get(nameOf(value) ?? "") ?? numberValue(sourceCode, value);
			if (node.type !== "CallExpression") {
				return readNumber(sleepDelay(sourceCode, node));
			}
			const [callback] = node.arguments;
			return calleePath(node.callee).at(-1) === "act" && isFunction(callback)
				? firstDelay(callback, known)
				: helperDelay(node, readNumber);
		}

		const firstDelay = (fn: FunctionNode, known: Map<string, number>) =>
			stepsOf(fn)
				.map((step) => delayOf(step, known))
				.find((ms) => ms !== undefined);

		function helperDelay(
			call: ESTree.CallExpression,
			readNumber = (value: Node | undefined) => numberValue(sourceCode, value),
		): number | undefined {
			const [argument] = call.arguments;
			const path = calleePath(call.callee);
			const name = path.at(-1) ?? "";
			if (path.join(".") === "Bun.sleep") {
				return readNumber(argument);
			}
			const root =
				call.callee.type === "MemberExpression" && path.length === 2
					? call.callee.object
					: call.callee;
			if (root.type !== "Identifier") {
				return undefined;
			}
			const isMember = root !== call.callee;
			const fn = isMember ? undefined : localFunction(sourceCode, root);
			if (fn) {
				if (inside.has(fn)) {
					return undefined;
				}
				const known = new Map<string, number>();
				for (const [i, parameter] of fn.params.entries()) {
					const hasDefault = parameter.type === "AssignmentPattern";
					const value = readNumber(
						call.arguments[i] ?? (hasDefault ? parameter.right : undefined),
					);
					const key = nameOf(hasDefault ? parameter.left : parameter);
					if (key && value !== undefined) {
						known.set(key, value);
					}
				}
				inside.add(fn);
				const ms = firstDelay(fn, known);
				inside.delete(fn);
				return ms;
			}
			const definition = findVariable(sourceCode, root)?.defs[0];
			const imported =
				definition?.type === "ImportBinding" ? definition : undefined;
			const source = imported?.parent.source.value;
			if (mocked.has(source) || (isMember && !imported)) {
				return undefined;
			}
			const original =
				imported?.node.type === "ImportSpecifier"
					? nameOf(imported.node.imported)
					: undefined;
			const isTimersPromise =
				/^(node:)?timers\/promises$/.test(String(source)) &&
				(isMember ? name : original) === "setTimeout";
			const isHelper = helpers.includes(name) && (!definition || imported);
			return isTimersPromise || isHelper ? readNumber(argument) : undefined;
		}

		function check(node: Node, ms: number | undefined) {
			if (
				ms !== undefined &&
				ms >= minimum &&
				ms > 0 &&
				holdsUpTest(node) &&
				!isSkipped(node) &&
				!polls(sourceCode, node)
			) {
				sleeps.push({ node, ms });
			}
		}

		return {
			Program(program) {
				for (const node of walk(sourceCode, program)) {
					if (
						node.type === "CallExpression" &&
						/^((jest|vi|vitest)\.(do)?mock|mock\.module)$/i.test(
							calleePath(node.callee).join("."),
						) &&
						node.arguments[0]?.type === "Literal"
					) {
						mocked.add(node.arguments[0].value);
					}
				}
			},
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

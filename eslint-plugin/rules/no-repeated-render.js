import {
	blockKind,
	calleePath,
	findVariable,
	isFunction,
	isQuery,
	localFunction,
	walk,
} from "../ast.js";

/** Calls that only look at the screen or at a value. */
const LOOKS =
	/^(within|waitFor|querySelector(All)?|closest|matches|contains|getAttribute|hasAttribute|getComputedStyle|getPropertyValue|getElementById|getElementsBy\w+|toString|trim|toLowerCase|toUpperCase|includes|startsWith|endsWith|split|join|slice|at|map|filter|find|some|every|forEach|keys|values|entries|from|String|Number|Boolean)$/;

const WRITES = new Set([
	"AssignmentExpression",
	"UpdateExpression",
	"NewExpression",
]);

export default {
	meta: {
		type: "suggestion",
		docs: {
			description: "Disallow drawing the same screen again for each check",
		},
		messages: {
			repeated:
				"{{count}} tests here draw the same screen and only look at it (lines {{lines}}). One test can draw it once and make every check.",
		},
		schema: [
			{
				type: "object",
				properties: { minimum: { type: "integer", minimum: 2 } },
				additionalProperties: false,
			},
		],
		defaultOptions: [{ minimum: 3 }],
	},
	create(context) {
		const { minimum = 3 } = context.options[0] ?? {};
		const { sourceCode } = context;
		const drawn = new Set();

		const nodes = (node) => [...walk(sourceCode, node)];
		const words = (node) =>
			sourceCode
				.getTokens(node)
				.map((token) => token.value)
				.join(" ");

		function draws(node) {
			if (node.type !== "CallExpression" || node.callee.type !== "Identifier") {
				return false;
			}
			if (/^render(?!Hook|To)([A-Z]|$)/.test(node.callee.name)) {
				return true;
			}
			const fn = localFunction(sourceCode, node.callee);
			if (!fn || drawn.has(fn)) {
				return false;
			}
			drawn.add(fn);
			const result = nodes(fn.body).some(draws);
			drawn.delete(fn);
			return result;
		}

		const onlyLooks = (statement) =>
			nodes(statement).every((node) => {
				if (
					WRITES.has(node.type) ||
					(node.type === "UnaryExpression" && node.operator === "delete")
				) {
					return false;
				}
				if (node.type !== "CallExpression") {
					return true;
				}
				const path = calleePath(node.callee);
				return (
					path[0] === "expect" ||
					isQuery(path.at(-1)) ||
					LOOKS.test(path.at(-1))
				);
			});

		/** A counter, say, gives each test a different value under the same name. */
		const isSteady = (node) =>
			nodes(node)
				.filter((child) => child.type === "Identifier")
				.flatMap((child) => findVariable(sourceCode, child)?.references ?? [])
				.filter((reference) => reference.isWrite())
				.every(({ identifier: { parent } }) =>
					parent.type === "AssignmentExpression"
						? parent.operator === "="
						: parent.type !== "UpdateExpression",
				);

		/** What a test does up to its render, as text. Undefined when it does more than look. */
		function setUp(fn, drawnInHook) {
			const statements = fn.body.type === "BlockStatement" ? fn.body.body : [];
			const at = statements.findIndex((statement) =>
				nodes(statement).some(draws),
			);
			if (at === -1) {
				return drawnInHook &&
					statements.length > 0 &&
					statements.every(onlyLooks)
					? "in a hook"
					: undefined;
			}
			const statement = statements[at];
			const value =
				statement.type === "VariableDeclaration"
					? statement.declarations[0].init
					: statement.expression;
			const call = value?.type === "AwaitExpression" ? value.argument : value;
			const before = statements.slice(0, at);
			if (
				!call ||
				!draws(call) ||
				!statements.slice(at + 1).every(onlyLooks) ||
				![...before, call].every(isSteady)
			) {
				return undefined;
			}
			return [...before, call].map(words).join("\n");
		}

		function checkBlock(body, drawnOutside) {
			const calls = body
				.map((statement) => statement.expression)
				.filter((expression) => blockKind(expression));
			const callback = (call) => call.arguments.find(isFunction);
			const drawnInHook =
				drawnOutside ||
				calls.some(
					(call) =>
						calleePath(call.callee).at(-1) === "beforeEach" &&
						nodes(callback(call).body).some(draws),
				);

			const groups = new Map();
			for (const call of calls) {
				const fn = callback(call);
				if (
					blockKind(call) === "describe" &&
					fn.body.type === "BlockStatement"
				) {
					checkBlock(fn.body.body, drawnInHook);
				}
				if (
					blockKind(call) !== "test" ||
					call.callee.type !== "Identifier" ||
					fn.params.length > 0
				) {
					continue;
				}
				const key = setUp(fn, drawnInHook);
				if (key !== undefined) {
					groups.set(key, [...(groups.get(key) ?? []), call]);
				}
			}
			for (const group of groups.values()) {
				if (group.length >= minimum) {
					context.report({
						node: group[0].callee,
						messageId: "repeated",
						data: {
							count: String(group.length),
							lines: group.map((call) => call.loc.start.line).join(", "),
						},
					});
				}
			}
		}

		return {
			"Program:exit"(program) {
				checkBlock(program.body, false);
			},
		};
	},
};

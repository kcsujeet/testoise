import type { Rule } from "eslint";
import type * as ESTree from "estree";
import {
	blockKind,
	calleePath,
	type FunctionNode,
	findVariable,
	isFunction,
	isQuery,
	localFunction,
	type Node,
	parentOf,
	walk,
} from "../ast.js";

type Options = { minimum?: number };

/** Calls that only look at the screen or at a value. */
const LOOKS =
	/^(within|waitFor|querySelector(All)?|closest|matches|contains|getAttribute|hasAttribute|getComputedStyle|getPropertyValue|getElementById|getElementsBy\w+|toString|trim|toLowerCase|toUpperCase|includes|startsWith|endsWith|split|join|slice|at|map|filter|find|some|every|forEach|keys|values|entries|from|String|Number|Boolean)$/;

const WRITES = new Set<Node["type"]>([
	"AssignmentExpression",
	"UpdateExpression",
	"NewExpression",
]);

const rule: Rule.RuleModule = {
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
		const { minimum = 3 } = (context.options[0] as Options | undefined) ?? {};
		const { sourceCode } = context;
		const visiting = new Set<FunctionNode>();

		const nodes = (node: Node) => [...walk(sourceCode, node)];
		const words = (node: Node) =>
			sourceCode
				.getTokens(node)
				.map((token) => token.value)
				.join(" ");

		function draws(node: Node): boolean {
			if (node.type !== "CallExpression" || node.callee.type !== "Identifier") {
				return false;
			}
			if (/^render(?!Hook|To)([A-Z]|$)/.test(node.callee.name)) {
				return true;
			}
			const fn = localFunction(sourceCode, node.callee);
			if (!fn || visiting.has(fn)) {
				return false;
			}
			visiting.add(fn);
			const result = nodes(fn.body).some(draws);
			visiting.delete(fn);
			return result;
		}

		const onlyLooks = (statement: Node) =>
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
				const name = path.at(-1) ?? "";
				return path[0] === "expect" || isQuery(name) || LOOKS.test(name);
			});

		/** A counter, say, gives each test a different value under the same name. */
		const isSteady = (node: Node) =>
			nodes(node)
				.filter((child) => child.type === "Identifier")
				.flatMap((child) => findVariable(sourceCode, child)?.references ?? [])
				.filter((reference) => reference.isWrite())
				.every(({ identifier }) => {
					const write = parentOf(identifier as Node);
					return write?.type === "AssignmentExpression"
						? write.operator === "="
						: write?.type !== "UpdateExpression";
				});

		/** What a test does up to its render, as text. Undefined when it does more than look. */
		function setUp(fn: FunctionNode, drawnInHook: boolean) {
			const statements = fn.body.type === "BlockStatement" ? fn.body.body : [];
			const at = statements.findIndex((each: Node) => nodes(each).some(draws));
			const statement = statements[at];
			if (!statement) {
				return drawnInHook &&
					statements.length > 0 &&
					statements.every(onlyLooks)
					? "in a hook"
					: undefined;
			}
			let call: Node | null | undefined;
			if (statement.type === "VariableDeclaration") {
				call = statement.declarations[0]?.init;
			} else if (statement.type === "ExpressionStatement") {
				call = statement.expression;
			}
			if (call?.type === "AwaitExpression") {
				call = call.argument;
			}
			if (!call || !draws(call)) {
				return undefined;
			}
			const steps = [...statements.slice(0, at), call];
			return statements.slice(at + 1).every(onlyLooks) && steps.every(isSteady)
				? steps.map(words).join("\n")
				: undefined;
		}

		function checkBlock(body: Node[], drawnOutside: boolean) {
			const blocks = body.flatMap((statement) => {
				const call =
					statement.type === "ExpressionStatement"
						? statement.expression
						: undefined;
				const kind = blockKind(call);
				const fn =
					call?.type === "CallExpression"
						? (call.arguments as Node[]).find(isFunction)
						: undefined;
				return kind && fn && call?.type === "CallExpression"
					? [{ kind, fn, callee: call.callee, line: call.loc?.start.line }]
					: [];
			});
			const drawnInHook =
				drawnOutside ||
				blocks.some(
					({ callee, fn }) =>
						calleePath(callee).at(-1) === "beforeEach" &&
						nodes(fn.body).some(draws),
				);

			const groups = new Map<string, typeof blocks>();
			for (const block of blocks) {
				const { kind, fn, callee } = block;
				if (kind === "describe" && fn.body.type === "BlockStatement") {
					checkBlock(fn.body.body, drawnInHook);
				}
				// `it.skip` and `it.each` are left alone.
				if (
					kind !== "test" ||
					callee.type !== "Identifier" ||
					fn.params.length > 0
				) {
					continue;
				}
				const key = setUp(fn, drawnInHook);
				if (key !== undefined) {
					groups.set(key, [...(groups.get(key) ?? []), block]);
				}
			}
			for (const group of groups.values()) {
				const [first] = group;
				if (first && group.length >= minimum) {
					context.report({
						node: first.callee,
						messageId: "repeated",
						data: {
							count: String(group.length),
							lines: group.map(({ line }) => line).join(", "),
						},
					});
				}
			}
		}

		return {
			"Program:exit"(program: ESTree.Program) {
				checkBlock(program.body, false);
			},
		};
	},
};

export default rule;

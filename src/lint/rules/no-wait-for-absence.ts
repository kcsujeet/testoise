import type { Rule } from "eslint";
import type * as ESTree from "estree";
import {
	calleePath,
	clockTracker,
	isFunction,
	isSkipped,
	type Node,
	waitTimeout,
} from "../ast.js";

type Options = { minimum?: number };

/** The awaited call in `x()`, `() => x()` and `async () => { await x(); }`. */
function unwrap(node: Node | null | undefined): Node | undefined {
	if (isFunction(node)) {
		const statements =
			node.body.type === "BlockStatement" ? node.body.body : [node.body];
		return statements.length === 1 ? unwrap(statements[0]) : undefined;
	}
	if (node?.type === "ExpressionStatement") {
		return unwrap(node.expression);
	}
	if (node?.type === "ReturnStatement" || node?.type === "AwaitExpression") {
		return unwrap(node.argument);
	}
	return node ?? undefined;
}

const rule: Rule.RuleModule = {
	meta: {
		type: "suggestion",
		docs: { description: "Disallow waiting for something that never appears" },
		messages: {
			absence:
				"This passes only after the whole wait has run out. Wait for something that does happen, then check with queryBy* or not.toHaveBeenCalled().",
		},
		schema: [
			{
				type: "object",
				properties: { minimum: { type: "number", minimum: 0 } },
				additionalProperties: false,
			},
		],
		defaultOptions: [{ minimum: 50 }],
	},
	create(context) {
		const { minimum = 50 } = (context.options[0] as Options | undefined) ?? {};
		const clock = clockTracker();
		const waits: Node[] = [];

		return {
			CallExpression(node) {
				clock.visit(node);
			},
			"MemberExpression[property.name='rejects']"({
				object,
			}: ESTree.MemberExpression) {
				if (
					object.type !== "CallExpression" ||
					calleePath(object.callee)[0] !== "expect"
				) {
					return;
				}
				const timeout = waitTimeout(
					context.sourceCode,
					unwrap(object.arguments[0]),
				);
				if (timeout !== undefined && timeout >= minimum && !isSkipped(object)) {
					waits.push(object);
				}
			},
			"Program:exit"() {
				for (const node of waits) {
					if (!clock.isFakeAt(node)) {
						context.report({ node, messageId: "absence" });
					}
				}
			},
		};
	},
};

export default rule;

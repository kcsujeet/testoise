// The page's own DOMException, which is an Error here too. Node's comes from another world: `instanceof Error` says no to it.
const g = globalThis as any,
	Node = g.DOMException;
class DOMException extends Error {
	#name: string;
	constructor(message = "", o: any = "Error") {
		super(message === undefined ? "" : String(message));
		this.#name =
			typeof o === "object" && o ? String(o.name ?? "Error") : String(o);
		if (typeof o === "object" && o && "cause" in o)
			(this as any).cause = o.cause;
	}
	get name() {
		return this.#name;
	}
	set name(_v) {}
	get code() {
		return (
			Node[
				this.#name
					.replace(/Error$/, "")
					.replace(/([a-z])([A-Z])/g, "$1_$2")
					.toUpperCase() + "_ERR"
			] ?? 0
		);
	}
	static [Symbol.hasInstance](v: any) {
		return (
			Function.prototype[Symbol.hasInstance].call(DOMException, v) ||
			v instanceof Node
		);
	}
}
for (const k of Object.getOwnPropertyNames(Node))
	if (/_ERR$/.test(k)) {
		Object.defineProperty(DOMException, k, {
			value: Node[k],
			enumerable: true,
		});
		Object.defineProperty(DOMException.prototype, k, {
			value: Node[k],
			enumerable: true,
		});
	}
Object.defineProperty(DOMException.prototype, Symbol.toStringTag, {
	value: "DOMException",
	configurable: true,
});
g.DOMException = DOMException;

export {};

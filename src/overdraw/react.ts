import type { Framework, Listener, Part, Tree } from "./framework.js";

/** The parts of React's internal tree that are read here. The same in React 18 and 19, unless noted. */
interface Fiber {
	tag: number;
	type: unknown;
	child: Fiber | null;
	sibling: Fiber | null;
	return: Fiber | null;
	alternate: Fiber | null;
	stateNode: unknown;
	_debugOwner?: Fiber | null;
	/** React 19: an error made where the tag is written. */
	_debugStack?: { stack?: string } | null;
	/** React 18: where the tag is written, if the JSX compiler passed it on. */
	_debugSource?: { fileName?: string } | null;
}
interface Root {
	current: Fiber;
}
interface Named {
	displayName?: string;
	name?: string;
	render?: Named;
	type?: Named;
}

// Function, class, forwardRef and the two kinds of memo.
const COMPONENT = new Set([0, 1, 11, 14, 15]);
const ROOT = 3;
const ELEMENT = 5;
const isComponent = (fiber: Fiber) => COMPONENT.has(fiber.tag);

const nameOf = (type: Named | null | undefined): string =>
	type?.displayName ||
	type?.name ||
	type?.render?.displayName ||
	type?.render?.name ||
	(type?.type ? nameOf(type.type) : "Anonymous");

const FRAME = /\(?((?:file:\/\/)?(?:[A-Za-z]:)?[\\/][^)]*?):\d+:\d+\)?$/;
const REACT_ITSELF = /node_modules[\\/]react[\\/]/;
const REACT_BELOW = /react-dom|react[-_]stack[-_]bottom/;

/** The file of the outermost call before React's own: the component that wrote the tag. */
export const fileInStack = (stack: string): string | undefined => {
	const lines = stack.split("\n").slice(1);
	const end = lines.findIndex((line) => REACT_BELOW.test(line));
	return lines
		.slice(0, end === -1 ? undefined : end)
		.filter((line) => !REACT_ITSELF.test(line))
		.map((line) => line.trim().match(FRAME)?.[1])
		.filter((file) => file !== undefined)
		.at(-1)
		?.replace(/^file:\/\//, "")
		.replace(/\?.*$/, "");
};

/** Listens to React. Has to be called before react-dom loads: that is when React looks for a listener. */
export const listenToReact = (listener: Listener): Framework => {
	const roots = new Set<Root>();
	const ids = new WeakMap<Fiber, number>();
	const files = new WeakMap<object, string>();
	let nextId = 0;
	let draws = 0;
	let sizes = new Map<Fiber, number>();
	let walked = -1;
	let checked = -1;

	const idOf = (fiber: Fiber) => {
		// React keeps two copies of each component and swaps them when it draws again.
		const id =
			ids.get(fiber) ??
			(fiber.alternate ? ids.get(fiber.alternate) : undefined) ??
			nextId++;
		ids.set(fiber, id);
		return id;
	};

	/**
	 * One walk over the page each time it changed, for every component's size and file. (React notes where each tag is
	 * written, so a component's own tags name the file it is in.)
	 */
	const walk = () => {
		if (walked === draws) return;
		walked = draws;
		sizes = new Map();
		const visit = (first: Fiber | null): number => {
			let total = 0;
			for (let fiber = first; fiber; fiber = fiber.sibling) {
				const type = fiber._debugOwner?.type as object | undefined;
				if (type && !files.has(type)) {
					const stack = fiber._debugStack?.stack;
					const file =
						fiber._debugSource?.fileName ?? (stack && fileInStack(stack));
					if (file) files.set(type, file);
				}
				const size = (fiber.tag === ELEMENT ? 1 : 0) + visit(fiber.child);
				if (isComponent(fiber)) sizes.set(fiber, size);
				total += size;
			}
			return total;
		};
		for (const root of roots) visit(root.current.child);
	};

	const sizeOf = (fiber: Fiber) => {
		const other = fiber.alternate;
		return sizes.get(fiber) ?? (other ? sizes.get(other) : undefined) ?? 0;
	};

	const partOf = (fiber: Fiber, size: number): Part => ({
		id: idOf(fiber),
		name: nameOf(fiber.type as Named),
		file: files.get(fiber.type as object),
		size,
	});

	/** The components below a fiber, and how many elements are on the page there. */
	const read = (first: Fiber | null): { parts: Tree[]; size: number } => {
		const parts: Tree[] = [];
		let total = 0;
		for (let fiber = first; fiber; fiber = fiber.sibling) {
			const below = read(fiber.child);
			const shown =
				fiber.tag === ELEMENT && (fiber.stateNode as Element).isConnected;
			const size = below.size + (shown ? 1 : 0);
			total += size;
			if (isComponent(fiber))
				parts.push({ ...partOf(fiber, size), children: below.parts });
			else parts.push(...below.parts);
		}
		return { parts, size: total };
	};

	const global = globalThis as Record<string, unknown>;
	const HOOK = "__REACT_DEVTOOLS_GLOBAL_HOOK__";
	type Call = (...args: unknown[]) => unknown;
	const before = (global[HOOK] ?? {}) as Record<string, Call | undefined>;
	global[HOOK] = {
		renderers: new Map(),
		supportsFiber: true,
		inject: () => 1,
		checkDCE() {},
		onPostCommitFiberRoot() {},
		...before,
		onCommitFiberRoot(...args: [unknown, Root]) {
			const [, root] = args;
			if (root.current.child) roots.add(root);
			else roots.delete(root);
			draws++;
			listener.drawn();
			before.onCommitFiberRoot?.(...args);
		},
		onCommitFiberUnmount(...args: [unknown, Fiber]) {
			// (React tells of each component that goes. The first is enough: the page is still whole then.)
			if (checked !== draws) {
				checked = draws;
				let top = args[1];
				while (top.return) top = top.return;
				// (The next state of the root is empty: everything goes.)
				if (top.tag === ROOT && !top.alternate?.child) listener.leaving();
			}
			before.onCommitFiberUnmount?.(...args);
		},
	};

	return {
		holders(element) {
			walk();
			let fiber: Fiber | null | undefined;
			for (let el: Element | null = element; el; el = el.parentElement) {
				const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
				if (key) {
					fiber = (el as unknown as Record<string, Fiber>)[key];
					break;
				}
			}
			const parts: Part[] = [];
			for (; fiber; fiber = fiber.return)
				if (isComponent(fiber)) parts.unshift(partOf(fiber, sizeOf(fiber)));
			return parts;
		},
		tree() {
			walk();
			return [...roots].flatMap((root) => read(root.current.child).parts);
		},
	};
};

/**
 * React stops noting where tags are written after 10,000 of them in a second. The report would then depend on how fast
 * the machine is, so the limit is taken off.
 */
export const noteEveryTag = (react: Record<string, unknown> | undefined) => {
	const internals =
		react?.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
	if (internals)
		Object.defineProperty(internals, "recentlyCreatedOwnerStacks", {
			get: () => 0,
			set() {},
		});
};

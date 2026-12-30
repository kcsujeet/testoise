import { join, relative, sep } from "node:path";
import { type Framework, PACKAGE, type Part, type Tree } from "./framework.js";

/** What one test drew and looked at. One line of the log. */
export interface Entry {
	/** The folder the tests ran in. */
	root: string;
	file: string;
	test: string;
	/** The most elements that were on the page at once. */
	drew: number;
	/** How many of them are in components that the test never looked into. */
	unseen: number;
	/** The biggest component, at most half of the page, that holds and wrote everything the test looked at. */
	inside?: { name: string; file: string; size: number };
	/** Every assertion was about elements on the page, so there is nothing the smaller component could miss. */
	sure: boolean;
	/** How many of the elements on the page were drawn by a component that could not be told. */
	blind: number;
}

/** Below this, a smaller screen saves nothing worth the change. */
export const WORTH_IT = 100;
const SHARE = 0.5;

const HELPER =
	/(^|[\\/])(__tests__|__mocks__|tests?)[\\/]|\.(test|spec)\.|test[-_.]?utils/i;
/** Neither from a package nor from a test helper. (Only the path inside the project says which: it can be in a `test` folder itself.) */
const isApp = (file: string, root: string) =>
	!PACKAGE.test(file) && !HELPER.test(relative(root, file));
const isElement = (value: unknown): value is Element =>
	value instanceof Element;

const listOf = (value: unknown): unknown[] | undefined =>
	Array.isArray(value) ||
	value instanceof NodeList ||
	value instanceof HTMLCollection
		? [...value]
		: undefined;

const unseenIn = (trees: Tree[], seen: Set<number>, root: string): number =>
	trees.reduce(
		(sum, part) =>
			sum +
			(!seen.has(part.id) && part.file && isApp(part.file, root)
				? part.size
				: unseenIn(part.children, seen, root)),
		0,
	);

/** `src/PriceField.test.tsx` is about `PriceField`: telling it to render that says nothing. */
const subjectOf = (file: string) =>
	(file.split(/[\\/]/).at(-1) ?? "").split(".")[0];

export class Recording {
	private drew = 0;
	private unseen = 0;
	private onlyElements = true;
	private seen = new Set<number>();
	private sizes = new Map<number, number>();
	private common: Part[] | undefined;
	/** The components that wrote everything the test looked at. */
	private writers: number[] | undefined;
	private blind = 0;

	constructor(
		private framework: Framework,
		private root: string,
	) {}

	drawn() {
		this.drew = Math.max(
			this.drew,
			document.body.getElementsByTagName("*").length,
		);
	}

	/** An element, or a list of them, that the test found or used. Anything else is passed over. */
	look(value: unknown) {
		if (!isElement(value)) {
			for (const item of listOf(value) ?? [])
				if (isElement(item)) this.look(item);
			return;
		}
		if (value === document.body || !document.body.contains(value)) return;
		this.drawn();
		const holders = this.framework.holders(value);
		if (!holders.length) return;
		for (const { id, size } of holders) {
			this.seen.add(id);
			this.sizes.set(id, Math.max(size, this.sizes.get(id) ?? 0));
		}
		const common = this.common ?? holders;
		const split = common.findIndex((part, i) => part.id !== holders[i]?.id);
		this.common = split === -1 ? common : common.slice(0, split);
		const wrote = holders.filter((part) => part.wrote).map((part) => part.id);
		this.writers = this.writers?.filter((id) => wrote.includes(id)) ?? wrote;
	}

	/** The value of an assertion, and what it is compared to. */
	assert(value: unknown, others: unknown[]) {
		const list = listOf(value);
		if (!(list?.length ? list.every(isElement) : isElement(value)))
			this.onlyElements = false;
		this.look(value);
		for (const other of others) this.look(other);
	}

	/** Reads what is on the page. Called before it goes, and when the test ends. */
	read() {
		this.drawn();
		const { parts, blind } = this.framework.tree();
		this.unseen = Math.max(this.unseen, unseenIn(parts, this.seen, this.root));
		this.blind = Math.max(this.blind, blind);
	}

	entry(file: string, test: string): Entry {
		const { root } = this;
		const inside = (this.common ?? [])
			.map((part) => ({ ...part, size: this.sizes.get(part.id) ?? part.size }))
			.find(
				(part) =>
					this.writers?.includes(part.id) &&
					part.size <= this.drew * SHARE &&
					part.file?.startsWith(join(root, sep)) &&
					isApp(part.file, root) &&
					part.file !== file &&
					part.name !== subjectOf(file),
			);
		return {
			root,
			file,
			test,
			drew: this.drew,
			unseen: Math.min(this.unseen, this.drew),
			sure: this.onlyElements,
			blind: Math.min(this.blind, this.drew),
			...(inside?.file && {
				inside: { name: inside.name, file: inside.file, size: inside.size },
			}),
		};
	}
}

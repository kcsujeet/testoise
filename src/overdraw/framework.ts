/** A file that comes from a package. */
export const PACKAGE = /[\\/]node_modules[\\/]/;

/** One component on the page. */
export interface Part {
	/** The same for a component each time it is seen, however often it draws again. */
	id: number;
	name: string;
	/** The file it is written in, when the framework can tell. */
	file: string | undefined;
	/** How many elements it drew, its children's included. */
	size: number;
}

/** A component that holds an element. */
export interface Holder extends Part {
	/**
	 * Whether it wrote what is in the element, itself or through what it wrote. If not, that was handed to it, and it would
	 * not draw it when rendered alone.
	 */
	wrote: boolean;
}

export interface Tree extends Part {
	children: Tree[];
}

export interface Page {
	parts: Tree[];
	/** How many elements were drawn by a component that cannot be told, so their file is not known. */
	blind: number;
}

/** What overdraw needs to know from a framework. A new framework is a new file that gives these. */
export interface Framework {
	/** The components that hold an element, outermost first. */
	holders(element: Element): Holder[];
	/** Everything that is on the page now. */
	tree(): Page;
}

export interface Listener {
	/** The page changed. */
	drawn(): void;
	/** A whole screen is about to be taken off the page, and can still be read. */
	leaving(): void;
}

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

export interface Tree extends Part {
	children: Tree[];
}

/** What overdraw needs to know from a framework. A new framework is a new file that gives these. */
export interface Framework {
	/** The components that hold an element, outermost first. */
	holders(element: Element): Part[];
	/** Everything that is on the page now. */
	tree(): Tree[];
}

export interface Listener {
	/** The page changed. */
	drawn(): void;
	/** A whole screen is about to be taken off the page, and can still be read. */
	leaving(): void;
}

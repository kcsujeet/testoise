type Was = PropertyDescriptor | undefined;
export type Holds = WeakMap<object, Map<string, { by: symbol; was: Was }>>;

// A file's setup files run beside the clean-up of the last file, so the next one may give a name before the last one's
// is taken back. Each name remembers who gave it last and what was there before any of them: only the last giving takes
// it back, to that. Called before the names are given.
export const giving =
	(holds: Holds, undo: (() => void)[]) => (o: any, keys: string[]) => {
		const held = holds.get(o) ?? new Map<string, { by: symbol; was: Was }>(),
			by = Symbol();
		holds.set(o, held);
		for (const k of keys) {
			const now = held.get(k);
			held.set(k, {
				by,
				was: now ? now.was : Object.getOwnPropertyDescriptor(o, k),
			});
		}
		undo.push(() => {
			for (const k of keys) {
				const { by: last, was } = held.get(k) ?? {};
				if (last !== by) continue;
				held.delete(k);
				if (was) Object.defineProperty(o, k, was);
				else delete o[k];
			}
		});
	};

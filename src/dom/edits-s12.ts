// s12: React DOM, the second half. Each edit is bound to the sha1 of the text of the function it changes.
import { createHash } from "node:crypto";

const whole = (s: string, head: string) => {
	const i = s.indexOf(head);
	if (i < 0) return null;
	const j = s.indexOf("\n    }\n", i);
	return j < 0 ? null : s.slice(i, j + 7);
};
const sha = (s: string) =>
	createHash("sha1").update(s).digest("hex").slice(0, 16);
type At = [string, string];
const all = (s: string, list: At[]) =>
	list.every(([head, hashes]) => {
		const b = whole(s, head);
		return b !== null && hashes.split(" ").includes(sha(b));
	});
const change = (s: string, head: string, make: (old: string) => string) => {
	const old = whole(s, head)!;
	return s.replace(old, () => make(old));
};
const once = (s: string, from: string, to: string) => {
	const i = s.indexOf(from);
	if (i < 0 || s.indexOf(from, i + 1) >= 0)
		throw new Error("testoise s12: not once: " + from);
	return s.slice(0, i) + to + s.slice(i + from.length);
};

// An update of an element on the page. React checks the new props' names (two walks over them, for warnings), walks the old ones
// to find the removed ones, and walks the new ones to set what changed. The old props went through the same checks when the
// element was made or last updated, and every warning of theirs is given once and then kept quiet by name. So when the new props
// have the same names, each with a value of the same kind (and no string "true"/"false" or NaN that was not there, which some
// names warn about), the checks can only say nothing and nothing was removed: one walk finds that out and notes what changed,
// which is then set, in the order it would have been.
// Not for tags whose element on the page may be shared by several React elements, or that have their own checks.
const CHECK: At = [
	"    function validatePropertiesInDevelopment(type, props) {",
	"cb622243c0f67347",
];
const UPDATE: At = [
	"    function updateProperties(domElement, tag, lastProps, nextProps) {",
	"35864084509b802b",
];
const KINDS = `    var nothingChanged = [];
    // [name, value, old value, ...] of the props that changed, or null where the checks and the removals have to be done.
    function changedProps(tag, lastProps, nextProps) {
      switch (tag) {
        case "input": case "select": case "textarea": case "link": case "style": case "script": case "meta": case "title":
          return null;
      }
      var changed = nothingChanged, count = 0, key, last, next;
      for (key in nextProps) {
        count++;
        next = nextProps[key];
        last = lastProps[key];
        // "__proto__" warns every time, and reads an inherited object where it is not an own prop. A prop "hasOwnProperty"
        // is what React would call to ask which props are there.
        if ("__proto__" === key || "hasOwnProperty" === key) return null;
        var kind = typeof next;
        if (kind !== typeof last) return null;
        // An inherited function is not a prop. No name on Object.prototype begins with "on".
        if ("function" === kind) {
          if ((111 !== key.charCodeAt(0) || 110 !== key.charCodeAt(1)) && !hasOwnProperty.call(lastProps, key)) return null;
        } else if ("undefined" === kind && !hasOwnProperty.call(lastProps, key)) return null;
        if (next !== last) {
          // "is" warns by its value.
          if ("is" === key) return null;
          if ("string" === kind) {
            if ("true" === next || "false" === next) return null;
          } else if ("number" === kind && next !== next) return null;
          changed === nothingChanged ? (changed = [key, next, last]) : changed.push(key, next, last);
        }
      }
      // Every new name is an own one of the old props by now: as many of both means the same names.
      return count === Object.keys(lastProps).length ? changed : null;
    }
`;
// A new element's props go through two walks for warnings. Both can only say nothing where every name, with a value of its
// kind, has passed before (the set the second walk keeps: the first one, for ARIA names, has seen each of its names then, and
// speaks of a name once): one walk asks that, and only where it cannot tell are the two made.
const FINE = `    function allFine(props) {
      var key, value, kind;
      for (key in props) {
        value = props[key];
        kind = typeof value;
        if ("string" === kind) {
          if ("true" === value || "false" === value || !fineProps.string.has(key)) return !1;
        } else if (!fineProps[kind].has(key) || ("number" === kind && value !== value)) return !1;
      }
      return !0;
    }
`;
const update = (s: string) => {
	if (!all(s, [CHECK, UPDATE])) return s;
	s = change(s, CHECK[0], (old) => {
		old = once(
			old,
			"(type, props) {",
			"(type, props, checked) {\n      checked || (checked = allFine(props));",
		);
		old = once(
			old,
			"      validateProperties$2(type, props);\n",
			"      checked || validateProperties$2(type, props);\n",
		);
		return (
			FINE +
			once(
				old,
				"      isCustomElement(type) ||\n",
				"      checked || isCustomElement(type) ||\n",
			)
		);
	});
	return change(s, UPDATE[0], (old) => {
		// The listed tags have no case of their own below: what changed is set, and that is all.
		old = once(
			old,
			"      validatePropertiesInDevelopment(tag, nextProps);\n",
			`      var changed = changedProps(tag, lastProps, nextProps), checked = null !== changed;
      validatePropertiesInDevelopment(tag, nextProps, checked);
      if (checked)
        switch (tag) {
          case "div": case "span": case "button": case "a": case "p": case "li": case "ul": case "ol": case "svg": case "path": case "g": case "circle": case "rect": case "label": case "form": case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": case "table": case "thead": case "tbody": case "tr": case "td": case "th": case "section": case "header": case "footer": case "nav": case "main": case "article": case "aside": case "strong": case "em": case "small": case "code": case "pre": case "dl": case "dt": case "dd":
            for (var at = 0; at < changed.length; at += 3) setProp(domElement, tag, changed[at], changed[at + 1], nextProps, changed[at + 2]);
            return;
        }
`,
		);
		old = once(
			old,
			"      for (var _propKey19 in lastProps)\n",
			"      if (!checked) for (var _propKey19 in lastProps)\n",
		);
		return KINDS + old;
	});
};

// The object an effect keeps its clean-up in is born as `{ destroy: void 0 }`. A compiler that packs objects by what they are born
// with takes the field for one that is always undefined and keeps it outside the object: each write of the clean-up then costs ten
// times as much. Born with a value it cannot foresee, the field has a place inside. The object is the same to everyone.
const EFFECTS: At[] = [
	[
		"    function mountSyncExternalStore(subscribe, getSnapshot, getServerSnapshot) {",
		"04ccd690daf214cc",
	],
	["    function updateSyncExternalStore(", "3dac4c8464f54cff"],
	[
		"    function updateActionStateImpl(stateHook, currentStateHook, action) {",
		"a7b0e6c48e2fcb24",
	],
	[
		"    function mountEffectImpl(fiberFlags, hookFlags, create, deps) {",
		"6ebc6ba8275f61ab",
	],
];
const effects = (s: string) => {
	if (!all(s, EFFECTS)) return s;
	for (const [head] of EFFECTS)
		s = change(s, head, (old) =>
			old.split("{ destroy: void 0 }").join("{ destroy: unforeseen[0] }"),
		);
	return change(
		s,
		EFFECTS[0]![0],
		(old) => "    var unforeseen = [void 0];\n" + old,
	);
};
// \`props.hasOwnProperty(key)\` finds the method on the prototype anew for every key, on objects that almost never have one of their
// own: it is read once for the object, and while it is the usual one, the usual one is called straight.
const OWN: [At, string[]][] = [
	[
		[
			"    function setInitialProperties(domElement, tag, props) {",
			"005877470e6856d2",
		],
		["props"],
	],
	[
		[
			"    function setValueForStyles(node, styles, prevStyles) {",
			"53bd57e43573269f",
		],
		["styles", "prevStyles"],
	],
];
const own = (s: string) => {
	if (
		!all(
			s,
			OWN.map((o) => o[0]),
		)
	)
		return s;
	for (const [[head], names] of OWN)
		s = change(s, head, (old) => {
			const made = old.replace(
				/\b(props|styles|prevStyles)\.hasOwnProperty\(([\w$]+)\)/g,
				(all, o, k) =>
					names.includes(o)
						? `((has_${o} || (has_${o} = ${o}.hasOwnProperty)) === hasOwnProperty ? hasOwnProperty.call(${o}, ${k}) : ${o}.hasOwnProperty(${k}))`
						: all,
			);
			return made.replace(
				"{\n",
				`{\n      var ${names.map((o) => "has_" + o).join(", ")};\n`,
			);
		});
	return s;
};
// (j2's: a commit goes round the effects that have to run. And the kinds among those are noted, so that a walk for a kind none of
// them is (most walks for insertion and layout effects) does not start.)
type Change = [head: string, hash: string, make: (old: string) => string];
// All of a group's functions or none: they lean on each other.
const together = (changes: Change[]) => (s: string) => {
	const old = changes.map(([head]) => whole(s, head));
	if (!old.every((b, i) => b !== null && sha(b) === changes[i]![1])) return s;
	return changes.reduce(
		(text, [, , make], i) => text.replace(old[i]!, () => make(old[i]!)),
		s,
	);
};
// Each piece must be there exactly once; a change that does not fit is a mistake in this file.
const swap = (body: string, ...pairs: [string, string][]) =>
	pairs.reduce((text, [from, to]) => {
		if (text.split(from).length !== 2)
			throw new Error("edits-s12: not once in the function: " + from);
		return text.replace(from, () => to);
	}, body);

// A commit asks a component's effects which have to run by going round all of them (some 23, of which 5 run). They are also
// kept in a second list, of those marked "has to run" when they are pushed: the same effects in the same order. Calls that do
// not ask for that mark (a deleted or hidden component, StrictMode) go round the ring as before.
const walk = (body: string) =>
	swap(
		body,
		[
			"          var firstEffect = lastEffect.next;\n          updateQueue = firstEffect;\n          do {\n",
			`          var onlyRun = 0 !== (flags & 1) && void 0 !== updateQueue.firstRun;
          var firstEffect = onlyRun ? null : lastEffect.next;
          updateQueue = onlyRun ? ((updateQueue.runTags & flags) === flags ? updateQueue.firstRun : null) : firstEffect;
          if (null !== updateQueue) do {
`,
		],
		[
			"updateQueue = updateQueue.next;\n          } while",
			"updateQueue = onlyRun ? updateQueue.nextRun : updateQueue.next;\n          } while",
		],
	);
const walks: Change[] = [
	[
		"    function createFunctionComponentUpdateQueue() {",
		"6d9683a404c1186f",
		(b) =>
			swap(b, [
				"memoCache: null };",
				"memoCache: null, firstRun: null, lastRun: null, runTags: 0 };",
			]),
	],
	[
		"    function pushSimpleEffect(tag, inst, create, deps) {",
		"0cbd2680310ca959",
		(b) =>
			swap(
				b,
				[
					"inst: inst, next: null };",
					"inst: inst, next: null, nextRun: null };",
				],
				[
					"      create = inst.lastEffect;\n",
					`      0 !== (1 & tag.tag) &&
        ((inst.runTags |= tag.tag),
        null === inst.lastRun
          ? (inst.firstRun = inst.lastRun = tag)
          : (inst.lastRun = inst.lastRun.nextRun = tag));
      create = inst.lastEffect;
`,
				],
			),
	],
	// The only other place that empties a ring: the second pass of a component that set its own state while drawing.
	[
		"    function renderWithHooksAgain(",
		"73e063279644b3e1",
		(b) =>
			swap(b, [
				"children.lastEffect = null;\n",
				"children.lastEffect = null;\n          children.firstRun = children.lastRun = null;\n",
			]),
	],
	["    function commitHookEffectListMount(", "71b026dbcfa4e091", walk],
	["    function commitHookEffectListUnmount(", "756384a6c446e0fc", walk],
];

// Small things of a commit. A removed element's object loses four properties of React's, of which two are nearly never there:
// taking away one that is not there is dear and changes nothing, so it is asked first whether it is there. And after every commit React goes
// through the whole tree looking for <StrictMode> elements to run effects twice under: with none ever made, and a root that is
// not strict, there is nothing to find.
const DETACH: At = [
	"    function detachDeletedInstance(node) {",
	"0d333fc33a81233c",
];
const TWICE: At[] = [
	["    function commitDoubleInvokeEffectsInDEV(root) {", "253000b8bd2590e2"],
	["    function createFiberFromTypeAndProps(", "86331444ab2ad60d"],
];
const detach = (s: string) => {
	if (!all(s, [DETACH])) return s;
	return change(s, DETACH[0], (old) =>
		old.replace(
			/delete node\[(\w+)\];/g,
			"hasOwnProperty.call(node, $1) && delete node[$1];",
		),
	);
};
const twice = (s: string) => {
	if (!all(s, TWICE)) return s;
	s = change(s, TWICE[0]![0], (old) =>
		once(
			old,
			"      recursivelyTraverseAndDoubleInvokeEffectsInDEV(\n",
			"      if (doubleInvokeEffects || madeStrictElement) recursivelyTraverseAndDoubleInvokeEffectsInDEV(\n",
		),
	);
	return change(
		s,
		TWICE[1]![0],
		(old) =>
			"    var madeStrictElement = !1;\n" +
			once(
				old,
				"case REACT_STRICT_MODE_TYPE:\n",
				"case REACT_STRICT_MODE_TYPE:\n            madeStrictElement = !0;\n",
			),
	);
};
// Walks to the root that repeat the one before. A walk notes its answer at every fourth fiber it passes, and the next one stops at
// the first such note that still holds. getRootForUpdatedFiber only reads `return` pointers and tags, and a fiber
// never moves: its answers hold until a pointer is cut (a removal, or a hot swap), counted by s12Epoch. A walk that would warn
// (a fiber not yet mounted on the way) is never noted. markUpdateLaneFromFiberToRoot writes lanes: its notes hold only within the
// one loop of finishQueueingConcurrentUpdates, where nothing clears lanes, and not above a hidden tree (which must be noted again).
const upward = (s: string) => {
	if (
		!all(s, [
			["    function finishQueueingConcurrentUpdates() {", "cd9592e79c59452f"],
			["    function markUpdateLaneFromFiberToRoot(", "bfe16e6c5d98aac5"],
			["    function getRootForUpdatedFiber(", "daeb12c173d65c3e"],
			["    function FiberNode(", "b1df42e5a006aa49"],
			["    function detachFiberAfterEffects(", "985078f04fce5bf4"],
		])
	)
		return s;
	// these are the only places that cut a pointer; with any other, leave the file alone
	if (
		(s.match(/\.return = null\b/g) ?? []).length !== 3 ||
		(s.match(/\.alternate = null\b/g) ?? []).length !== 4
	)
		return s;
	s = change(s, "    function FiberNode(", (f) =>
		once(
			f,
			"this.actualDuration = -0;",
			"this._s12g = this._s12l = null;\n      this._s12n = 0;\n      this.actualDuration = -0;",
		),
	);
	s = change(s, "    function detachFiberAfterEffects(", (f) =>
		once(
			f,
			"var alternate = fiber.alternate;",
			"s12Epoch++;\n      fiber._s12g = null; // (what still holds a removed fiber must not hold its old root)\n      var alternate = fiber.alternate;",
		),
	);
	s = once(
		s,
		"null !== returnFiber && (returnFiber.return = null);",
		"s12Epoch++;\n          null !== returnFiber && (returnFiber.return = null);",
	);
	s = once(
		s,
		"current.alternate = null;\n        workInProgress.alternate = null;",
		"s12Epoch++;\n        current.alternate = null;\n        workInProgress.alternate = null;",
	);
	s = change(s, "    function finishQueueingConcurrentUpdates() {", (f) =>
		once(
			once(f, "      for (\n", "      s12Loop = ++s12Loops;\n      for (\n"),
			"markUpdateLaneFromFiberToRoot(fiber, update, lane);\n      }\n",
			"markUpdateLaneFromFiberToRoot(fiber, update, lane);\n      }\n      s12Loop = 0;\n",
		),
	);
	s = change(s, "    function markUpdateLaneFromFiberToRoot(", (f) => {
		f = once(
			f,
			"for (var isHidden = !1, parent = sourceFiber.return; null !== parent; )\n        (parent.childLanes |= lane),",
			`for (var isHidden = !1, steps = 0, parent = sourceFiber.return; null !== parent; ) {
        if (0 !== s12Loop && !isHidden && parent._s12l === s12Loop && parent._s12n === lane) return null;
        (parent.childLanes |= lane),`,
		);
		f = once(
			f,
			"(sourceFiber = parent),\n          (parent = parent.return);\n",
			`(sourceFiber = parent),
          (parent = parent.return);
        0 === (++steps & 3) && 0 !== s12Loop && ((sourceFiber._s12l = s12Loop), (sourceFiber._s12n = lane));
      }
      isHidden && 0 !== s12Loop && (s12Loop = ++s12Loops);
`,
		);
		return (
			"    var s12Epoch = 1,\n      s12Loop = 0,\n      s12Loops = 0;\n" + f
		);
	});
	s = change(s, "    function getRootForUpdatedFiber(", (f) => {
		const i = f.indexOf(
				"      for (var node = sourceFiber, parent = node.return;",
			),
			j = f.indexOf("\n    }\n", i);
		if (i < 0) throw new Error("testoise s12: getRootForUpdatedFiber");
		return (
			f.slice(0, i) +
			`      var node = sourceFiber,
        parent = node.return,
        note = null,
        warned = !1,
        steps = 0,
        seen;
      for (; null !== parent; ) {
        seen = node._s12g;
        if (null !== seen && seen.e === s12Epoch) {
          null !== note && !warned && ((note.r = seen.r), (note.e = s12Epoch));
          return seen.r;
        }
        null === node.alternate &&
          0 !== (node.flags & 4098) &&
          ((warned = !0), warnAboutUpdateOnNotYetMountedFiberInDEV(sourceFiber));
        0 === (++steps & 3) && (null === note && (note = { e: 0, r: null }), (node._s12g = note));
        node = parent;
        parent = node.return;
      }
      parent = 3 === node.tag ? node.stateNode : null;
      null !== note && !warned && null !== parent && ((note.r = parent), (note.e = s12Epoch));
      return parent;` +
			f.slice(j)
		);
	});
	return s;
};

export const EDITS_S12: [string, RegExp, ((source: string) => string)[]][] = [
	[
		"s12",
		/\/react-dom\/cjs\/react-dom-client\.development\.js$/,
		[update, effects, own, together(walks), detach, twice, upward],
	],
];

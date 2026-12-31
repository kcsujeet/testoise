// The page itself. The same tests run on jsdom, so both pages have to give the same answers.
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
// biome-ignore lint/correctness/noUnusedImports: this setup turns JSX into React.createElement
import React, { useState } from "react";

afterEach(cleanup);

type Saved = { name: string; on: boolean; kind: string };

function Form({ onSave }: { onSave: (saved: Saved) => void }) {
	const [name, setName] = useState("");
	const [on, setOn] = useState(false);
	const [kind, setKind] = useState("a");
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				onSave({ name, on, kind });
			}}
		>
			<label htmlFor="name">Name</label>
			<input
				id="name"
				value={name}
				onChange={(event) => setName(event.target.value)}
			/>
			<label>
				<input
					type="checkbox"
					checked={on}
					onChange={(event) => setOn(event.target.checked)}
				/>
				Active
			</label>
			<select
				aria-label="Kind"
				value={kind}
				onChange={(event) => setKind(event.target.value)}
			>
				<option value="a">A</option>
				<option value="b">B</option>
			</select>
			{on && <p role="status">On for {name}</p>}
			<button type="submit" disabled={!name}>
				Save
			</button>
		</form>
	);
}

describe("a React form", () => {
	it("types, ticks, picks and saves", () => {
		const onSave = jest.fn();
		render(<Form onSave={onSave} />);
		const save = screen.getByRole<HTMLButtonElement>("button", {
			name: "Save",
		});
		expect(save.disabled).toBe(true);

		fireEvent.change(screen.getByLabelText("Name"), {
			target: { value: "Ann" },
		});
		fireEvent.click(screen.getByRole("checkbox", { name: "Active" }));
		fireEvent.change(screen.getByRole("combobox", { name: "Kind" }), {
			target: { value: "b" },
		});
		expect(screen.getByRole("status").textContent).toBe("On for Ann");

		fireEvent.click(save);
		expect(onSave).toHaveBeenCalledWith({ name: "Ann", on: true, kind: "b" });
	});

	it("does not find by role what is hidden", () => {
		render(
			<div>
				<div style={{ display: "none" }}>
					<button type="button">Gone</button>
				</div>
				<div style={{ visibility: "hidden" }}>
					<button type="button">Also gone</button>
				</div>
			</div>,
		);
		expect(screen.queryAllByRole("button")).toHaveLength(0);
	});
});

describe("reading HTML", () => {
	it.each([
		["unclosed items", "<ul><li>a<li>b</ul>", "<ul><li>a</li><li>b</li></ul>"],
		["a p closed by a div", "<p>a<div>b</div>", "<p>a</p><div>b</div>"],
		[
			"a table without tbody",
			"<table><tr><td>1<td>2</table>",
			"<table><tbody><tr><td>1</td><td>2</td></tr></tbody></table>",
		],
		["void tags", "<br/><input disabled>", '<br><input disabled="">'],
		["entities", "&lt;b&gt; &copy; &#39;&#x41;", "&lt;b&gt; © 'A"],
		["a comment", "<!-- a --><i>x</i>", "<!-- a --><i>x</i>"],
		["misnested tags", "<b>1<i>2</b>3</i>", "<b>1<i>2</i></b><i>3</i>"],
		["a stray end tag", "a</span>b", "ab"],
		[
			"SVG names",
			'<svg viewBox="0 0 1 1"><clipPath id="c"/></svg>',
			'<svg viewBox="0 0 1 1"><clipPath id="c"></clipPath></svg>',
		],
	])("%s", (_, input, output) => {
		const div = document.createElement("div");
		div.innerHTML = input;
		expect(div.innerHTML).toBe(output);
	});
});

describe("the window", () => {
	it("stores", () => {
		localStorage.setItem("a", "1");
		expect(localStorage.length).toBe(1);
		expect(localStorage.getItem("a")).toBe("1");
		localStorage.clear();
		expect(localStorage.getItem("a")).toBeNull();
	});

	it("keeps cookies", () => {
		document.cookie = "x=1; path=/";
		document.cookie = "y=2";
		expect(document.cookie).toBe("x=1; y=2");
		document.cookie = "x=; max-age=0";
		expect(document.cookie).toBe("y=2");
	});

	it("goes back and forth", async () => {
		const start = location.href;
		history.pushState({ page: 1 }, "", "/a?b=1#c");
		expect(location.pathname + location.search + location.hash).toBe(
			"/a?b=1#c",
		);
		const back = new Promise((done) =>
			addEventListener("popstate", done, { once: true }),
		);
		history.back();
		await back;
		expect(location.href).toBe(start);
	});

	it("bubbles an event and lets it be stopped", () => {
		document.body.innerHTML = "<div><button>x</button></div>";
		const button = document.querySelector("button") as HTMLButtonElement;
		const outer = jest.fn();
		document.body.addEventListener("click", outer, { once: true });
		button.click();
		expect(outer).toHaveBeenCalledTimes(1);
		button.addEventListener("click", (event) => event.stopPropagation());
		document.body.addEventListener("click", outer, { once: true });
		button.click();
		expect(outer).toHaveBeenCalledTimes(1);
	});
});

describe("time", () => {
	it("runs timers in the order they are due, with the clock along", async () => {
		const order: string[] = [];
		const start = Date.now();
		await new Promise<void>((done) => {
			setTimeout(() => {
				order.push("late");
				done();
			}, 300);
			setTimeout(() => order.push("early"), 100);
			setTimeout(() => order.push("now"), 0);
		});
		expect(order).toEqual(["now", "early", "late"]);
		expect(Date.now() - start).toBeGreaterThanOrEqual(299);
	});

	it("obeys Jest's fake timers", () => {
		jest.useFakeTimers();
		const ring = jest.fn();
		setTimeout(ring, 60_000);
		jest.advanceTimersByTime(59_999);
		expect(ring).not.toHaveBeenCalled();
		jest.advanceTimersByTime(1);
		expect(ring).toHaveBeenCalledTimes(1);
		jest.useRealTimers();
	});
});

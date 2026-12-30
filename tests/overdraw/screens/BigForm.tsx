import { Price } from "./Price.js";

const ROWS = Array.from({ length: 200 }, (_, i) => `row ${i}`);

function Rows() {
	return (
		<ul>
			{ROWS.map((row) => (
				<li key={row}>{row}</li>
			))}
		</ul>
	);
}

export function BigForm() {
	return (
		<form>
			<Rows />
			<Price />
			<button type="button">save</button>
		</form>
	);
}

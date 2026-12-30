import { Box } from "./Box.js";
import { Drawn } from "./Drawn.js";
import { Panel } from "./Panel.js";
import { Press } from "./Press.js";
import { Price } from "./Price.js";

const ORDERS = Array.from({ length: 200 }, (_, i) => `order ${i}`);

/** A screen whose parts sit in general wrappers. */
export function Account() {
	return (
		<main>
			<ul>
				{ORDERS.map((order) => (
					<li key={order}>{order}</li>
				))}
			</ul>
			<Panel title="Address">
				<input aria-label="street" />
				<input aria-label="city" />
			</Panel>
			<Box>remember to save</Box>
			<Press>send</Press>
			<Drawn>{() => <input aria-label="nickname" />}</Drawn>
			<Panel title="Payment">
				<Price />
			</Panel>
		</main>
	);
}

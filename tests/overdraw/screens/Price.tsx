import { useState } from "react";

export function Price() {
	const [price, setPrice] = useState("1");
	return (
		<div>
			<input
				aria-label="price"
				value={price}
				onChange={(event) => setPrice(event.target.value)}
			/>
			<b>total {price}</b>
		</div>
	);
}

// A stand-in as some projects put in their set-up: messages go through `setTimeout`, which a test may have made fake.
class Port {
	onmessage: ((e: { data: unknown }) => void) | null = null;
	other!: Port;
	postMessage(data: unknown) {
		setTimeout(() => this.other.onmessage?.({ data }), 0);
	}
}
(globalThis as any).MessageChannel ??= class {
	port1 = new Port();
	port2 = new Port();
	constructor() {
		this.port1.other = this.port2;
		this.port2.other = this.port1;
	}
};

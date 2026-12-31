// The browser's description of itself, as getters on a class like the real one.
const g = globalThis as any;
const about: any = {
	userAgent:
		g.__userAgent ??
		`Mozilla/5.0 (${process.platform}) AppleWebKit/537.36 (KHTML, like Gecko) jsdom/30.1.1`,
	appCodeName: "Mozilla",
	appVersion: "4.0",
	appName: "Netscape",
	platform: "",
	vendor: "Apple Computer, Inc.",
	vendorSub: "",
	product: "Gecko",
	productSub: "20030107",
	language: "en-US",
	languages: Object.freeze(["en-US", "en"]),
	onLine: true,
	cookieEnabled: true,
	hardwareConcurrency: 8,
	webdriver: false,
};
class Navigator {}
for (const k in about)
	Object.defineProperty(Navigator.prototype, k, {
		get: () => about[k],
		configurable: true,
		enumerable: true,
	});
Object.defineProperty(Navigator.prototype, "javaEnabled", {
	value: () => false,
	configurable: true,
	writable: true,
	enumerable: true,
});
let n = new Navigator();
g.__freshNavigator = () => {
	n = new Navigator();
};
g.Navigator = Navigator;
Object.defineProperty(g, "navigator", {
	get: () => n,
	configurable: true,
	enumerable: true,
});

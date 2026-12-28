/**
 * @jest-environment-options {"url": "https://example.org/a?b=1", "userAgent": "Agent/007", "referrer": "https://from.example/", "html": "<html lang=\"zh\"><head><title>Mine</title></head><body class=\"mine\"><p>hi</p></body></html>"}
 */
// This file asks for a page of its own; options-two asks for nothing. In either order, neither notices the other.
import { expect, it } from "@jest/globals";
import { screen } from "@testing-library/react";

it("has its own address and referrer", () => {
	expect(location.href).toBe("https://example.org/a?b=1");
	expect(document.referrer).toBe("https://from.example/");
});

it("has its own user agent", () => {
	expect(navigator.userAgent).toBe("Agent/007");
});

it("starts from its own document", () => {
	expect(document.documentElement.lang).toBe("zh");
	expect(document.title).toBe("Mine");
	expect(document.body.className).toBe("mine");
	expect(document.body.innerHTML).toBe("<p>hi</p>");
	// Testing Library took <body> when it loaded, perhaps in an earlier file.
	expect(screen.getByText("hi").parentElement).toBe(document.body);
	// It has no doctype.
	expect(document.doctype).toBe(null);
	expect(document.compatMode).toBe("BackCompat");
});

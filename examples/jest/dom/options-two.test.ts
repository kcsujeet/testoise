import { expect, it } from "@jest/globals";
import { screen } from "@testing-library/react";

it("has the usual page", () => {
	expect(location.pathname + location.search).toBe("/");
	expect(document.referrer).toBe("");
	expect(navigator.userAgent).toMatch(/jsdom/);
	expect(document.documentElement.outerHTML).toBe(
		"<html><head></head><body></body></html>",
	);
	expect(document.doctype?.name).toBe("html");
	expect(document.compatMode).toBe("CSS1Compat");
});

it("is the page that packages see", () => {
	document.body.innerHTML = "<p>hello</p>";
	expect(screen.getByText("hello").parentElement).toBe(document.body);
});

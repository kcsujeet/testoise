// Stands in for Prettier, which Jest loads to write an inline snapshot. Prettier 3 can't be loaded inside the page's world.
if (typeof window !== "undefined") throw new Error("loaded inside the page");
exports.version = "2.0.0";
exports.format = (code) => code;
exports.resolveConfig = { sync: () => ({}) };
exports.getFileInfo = { sync: () => ({ inferredParser: "babel" }) };

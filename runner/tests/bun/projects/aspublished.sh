# A package runs as published: nothing in it is edited unless a bunfig.toml asks (here a line a speed edit of React would change).
mkdir -p node_modules/react/cjs
echo '{}' > package.json
echo '{"name":"react","main":"cjs/react.development.js"}' > node_modules/react/package.json
cat > node_modules/react/cjs/react.development.js <<'T'
var ReactSharedInternals = { recentlyCreatedOwnerStacks: 0 };
exports.records = function () { return 1e4 > ReactSharedInternals.recentlyCreatedOwnerStacks++; };
T
cat > a.test.ts <<'T'
import { expect, test } from "bun:test";
import { records } from "react";
test("as published", () => expect(records()).toBe(true));
T

# A source file that does not parse fails the test files that load it, mocked or not, and no others.
mkdir -p src
echo '{}' > package.json
echo 'export const add = (a: number) => a +;' > src/broken.ts
cat > a.test.ts <<'T'
import { expect, test } from "bun:test";
test("fine", () => expect(1).toBe(1));
T
cat > b.test.ts <<'T'
import { expect, mock, test } from "bun:test";
mock.module("./src/broken", () => ({ add: () => 1 }));
const { add } = await import("./src/broken");
test("mocked", () => expect(add(1)).toBe(1));
T
cat > c.test.ts <<'T'
import { expect, test } from "bun:test";
import { add } from "./src/broken";
test("adds", () => expect(add(1)).toBe(1));
T

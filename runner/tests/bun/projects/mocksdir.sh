# `__mocks__` for packages: used only where `jest.mock` names the package without a factory, and only the project's own.
for p in one two three; do mkdir -p node_modules/$p; echo "{\"name\":\"$p\",\"main\":\"i.js\"}" > node_modules/$p/package.json; echo "exports.name = 'real'" > node_modules/$p/i.js; done
mkdir __mocks__ src src/__mocks__
for p in one two; do echo "export const name = 'mock'" > __mocks__/$p.ts; done
echo "export const name = 'nested'" > src/__mocks__/three.ts
cat > src/a.test.ts <<'E'
import {test, expect} from 'bun:test'
import {name} from 'one'
test('no mock asked for', () => expect([name, require('one').name]).toEqual(['real', 'real']))
E
cat > src/b.test.ts <<'E'
import {test, expect, jest} from 'bun:test'
import {name} from 'two'
import {name as other} from 'three'
jest.mock('two')
jest.mock('three')
test('asked for', () => expect([name, other === 'nested']).toEqual(['mock', false]))
E

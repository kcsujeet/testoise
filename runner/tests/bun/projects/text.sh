cat > a.test.ts <<'E'
import {test,expect} from 'bun:test'
test('source of a function', () => { const f = () => { return 'x' }; expect(f.toString()).toBe('() => {\n    return "x";\n  }') })
E
cat > b.test.ts <<'E'
import {test,expect} from 'bun:test'
test('other', () => expect(1).toBe(1))
test('really fails', () => expect(1).toBe(2))
E

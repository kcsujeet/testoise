# A module mocked with no factory: a class keeps what its prototype chain holds that is no function (a React class is
# known by one such), and its methods are mocks.
cat > m.ts <<'E'
class Base {}
;(Base.prototype as any).marker = {}
export class Kid extends Base { static stat = 3; kid() { return 2 } }
export const inst = new Kid()
E
cat > a.test.ts <<'E'
import {test, expect, jest} from 'bun:test'
import {Kid, inst} from './m'
jest.mock('./m')
test('class', () => {
  const p: any = Kid.prototype
  expect([typeof p.marker, p.kid(), (Kid as any).stat, new Kid().kid(), (inst as any).kid(), typeof (inst as any).marker]).toEqual(['object', undefined, 3, undefined, undefined, 'object'])
})
E

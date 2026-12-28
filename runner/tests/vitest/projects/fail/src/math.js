export function divide(a, b) {
  if (b === 0) {
    throw new RangeError('cannot divide by zero')
  }
  return a / b
}

export const total = (items) => items.reduce((sum, item) => sum + item.price, 0)

export async function load(id) {
  await new Promise((done) => setTimeout(done, 1))
  throw new Error(`no record ${id}`)
}

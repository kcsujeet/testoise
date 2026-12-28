import { expect, test } from 'vitest'
test('a page', () => {
  document.body.innerHTML = '<button>Save</button>'
  expect(document.querySelector('button').textContent).toBe('Save')
})
test('a page that fails', () => {
  document.body.innerHTML = '<p>old</p>'
  expect(document.body.innerHTML).toBe('<p>new</p>')
})

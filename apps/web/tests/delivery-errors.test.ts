import assert from 'node:assert/strict'
import { test } from 'vitest'
import { deliveryErrorText, httpErrorText } from '../shared/utils/delivery-errors.ts'

test('delivery errors keep no addresses, numbers, URLs or tokens', () => {
  const text = deliveryErrorText(
    new Error(
      '550 5.1.1 <jane@example.com> unknown; posted to https://hooks.example.com/incoming/example-path for +254 700 000 000, token example_token_value_not_real_0123456789',
    ),
  )
  for (const leak of ['jane@example.com', 'hooks.example.com', 'example-path', '254 700', 'example_token_value'])
    assert.equal(text.includes(leak), false, leak)
  assert.match(text, /\[email\]/)
  assert.match(text, /\[address\]/)
  assert.match(text, /\[number\]/)
})

test('delivery errors are short', () => {
  assert.ok(deliveryErrorText('x'.repeat(1000).replace(/x/g, 'ab ')).length <= 160)
  assert.equal(deliveryErrorText(''), 'Unknown error')
})

test('an HTTP failure keeps its status and a short, cleaned snippet of the answer', () => {
  const text = httpErrorText(
    400,
    'Bad Request',
    '{"ok":false,"description":"Bad Request: chat not found","chat_id":"-1001234567890"}',
  )
  assert.match(text, /^HTTP 400 Bad Request/)
  assert.equal(text.includes('1001234567890'), false)
  assert.ok(text.length <= 160)
})

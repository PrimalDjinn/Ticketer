import assert from 'node:assert/strict'
import test from 'node:test'
import { checkTemplate } from './vue-templates.mjs'

test('flags v-html and innerHTML bindings', () => {
  assert.equal(checkTemplate('<template>\n  <div v-html="body" />\n</template>')[0]?.line, 2)
  assert.equal(checkTemplate('<p :innerHTML="body"></p>').length, 1)
  assert.equal(checkTemplate('<p\n  v-html = "x"\n/>').length, 1)
})

test('leaves MDC, text and look-alikes alone', () => {
  assert.deepEqual(checkTemplate('<MDC :value="body" :parser-options="userMarkdown" />'), [])
  assert.deepEqual(checkTemplate('<p>Never use v-html for comments</p>'), [])
  assert.deepEqual(checkTemplate('<p :data-v-html-note="x" />'), [])
})

test('a reasoned allow comment on the line above permits one use', () => {
  assert.deepEqual(checkTemplate('<!-- lint-allow v-html: static SVG we ship -->\n<span v-html="icon" />'), [])
  assert.equal(checkTemplate('<!-- lint-allow v-html: -->\n<span v-html="icon" />').length, 1, 'a reason is required')
})

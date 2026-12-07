import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeNoteLink, noteLinkHref } from '../src/workspace/noteLinks.ts'

test('saving accepts non-empty input including localhost and custom addresses', () => {
  for (const value of ['http://localhost:8081/', 'localhost:8081/path', 'https://intranet', 'example.com', 'обычный текст', 'custom-app://resource', 'https://example.com/a b']) {
    assert.equal(normalizeNoteLink(` ${value} `), value)
  }
  assert.equal(normalizeNoteLink(''), undefined)
  assert.equal(normalizeNoteLink('   '), undefined)
})

test('opening supports localhost without executing script URLs', () => {
  assert.equal(noteLinkHref('http://localhost:8081/'), 'http://localhost:8081/')
  assert.equal(noteLinkHref('localhost:8081/path'), 'https://localhost:8081/path')
  assert.equal(noteLinkHref('example.com'), 'https://example.com/')
  assert.equal(noteLinkHref('https://intranet'), 'https://intranet/')
  assert.equal(noteLinkHref('mailto:test@example.com'), 'mailto:test@example.com')
  assert.equal(noteLinkHref('javascript:alert(1)'), undefined)
  assert.equal(noteLinkHref('data:text/html,test'), undefined)
})

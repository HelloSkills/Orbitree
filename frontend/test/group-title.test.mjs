import assert from 'node:assert/strict'
import test from 'node:test'
import { nextGroupTitle } from '../src/workspace/groupTitle.ts'

test('new group names advance beyond existing suffixes, including gaps and trimmed names', () => {
  const groups = titles => titles.map(title => ({ title }))
  assert.equal(nextGroupTitle([]), 'Новая группа')
  assert.equal(nextGroupTitle(groups(['Другая группа'])), 'Новая группа')
  assert.equal(nextGroupTitle(groups(['Новая группа'])), 'Новая группа 2')
  assert.equal(nextGroupTitle(groups(['Новая группа', 'Новая группа 2'])), 'Новая группа 3')
  assert.equal(nextGroupTitle(groups(['Новая группа 4', ' новая группа 2 '])), 'Новая группа 5')
  assert.equal(nextGroupTitle(groups(['Новая группа заметок'])), 'Новая группа')
})

function object(properties, required = Object.keys(properties)) {
  return { type: 'object', additionalProperties: false, properties, required }
}

function array(items, maxItems) {
  return { type: 'array', items, maxItems }
}

const id = {
  type: 'string', minLength: 1, maxLength: 160,
  not: { enum: Object.getOwnPropertyNames(Object.prototype) },
}
const note = object({
  id,
  title: { type: 'string' },
  text: { type: 'string' },
  image: { type: 'string' },
}, ['id', 'title', 'text'])
const topic = object({ id, title: { type: 'string' }, notes: array(note, 20000) })
const number = { type: 'number', minimum: -Number.MAX_VALUE, maximum: Number.MAX_VALUE }
const position = object({ x: number, y: number })
const ids = array(id, 21000)
const snapshot = object({
  version: { type: 'integer', const: 1 },
  topics: array(topic, 1000),
  standaloneNotes: array(note, 20000),
  completed: ids,
  positions: { type: 'object', maxProperties: 21000, additionalProperties: position },
  treePreferences: object({
    pinned: ids,
    order: { type: 'object', maxProperties: 1002, additionalProperties: ids },
  }),
  archived: ids,
  savedAt: { type: 'number', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
}, ['version', 'topics', 'completed', 'archived', 'savedAt'])

const requestId = { type: 'string', pattern: '^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$' }

export const requestEmailBody = object({ email: { type: 'string', maxLength: 350 }, requestId }, ['email'])
export const verifyEmailBody = object({ requestId, code: { type: 'string', pattern: '^[0-9]{6}$' } })
export const saveBoardBody = object({
  data: snapshot,
  revision: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER - 1 },
})

export function hasUniqueBoardIds(snapshot) {
  const ids = new Set()
  function remember({ id }) {
    const alreadyPresent = ids.has(id)
    ids.add(id)
    return !alreadyPresent
  }
  return snapshot.topics.every(topic => remember(topic) && topic.notes.every(remember))
    && (snapshot.standaloneNotes ?? []).every(remember)
}

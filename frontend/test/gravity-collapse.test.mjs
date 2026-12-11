import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareGravityCollapse } from '../src/workspace/gravityCollapse.ts'

function fixture(t) {
  function style() {
    const values = new Map(), priorities = new Map()
    return { setProperty(k, v, p = '') { values.set(k, v); priorities.set(k, p) },
      getPropertyValue: k => values.get(k) ?? '', getPropertyPriority: k => priorities.get(k) ?? '',
      removeProperty(k) { values.delete(k); priorities.delete(k) } }
  }
  function element(children = []) {
    const classes = new Set()
    return { style: style(), children, offsetWidth: 116, offsetHeight: 116,
      classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
      getBoundingClientRect: () => ({ left: 100, top: 100, width: 174, height: 174 }),
      querySelectorAll(selector) { return selector === '*' ? children : [] },
      cloneNode() { return element(children.map(() => element())) },
      animate(keyframes, options) {
        const animation = { keyframes, options, cancel() { this.cancelled = true } }
        this.animation = animation
        return animation
      },
      removeAttribute() {}, setAttribute() {}, append(...nodes) { children.push(...nodes) },
      remove() { this.removed = true } }
  }
  const frames = new Map(); let serial = 0
  for (const [key, value] of Object.entries({
    getComputedStyle: () => ({ transform: 'matrix(1, 0, 0, 1, 8, -12)', opacity: '1', getPropertyValue: () => '#b8a5fc' }),
    devicePixelRatio: 1,
    requestAnimationFrame: callback => { frames.set(++serial, callback); return serial },
    cancelAnimationFrame: id => frames.delete(id),
    document: { createElement: tag => {
      const el = element()
      if (tag === 'canvas') el.getContext = () => ({ scale() {}, clearRect() {}, beginPath() {}, arc() {}, ellipse() {}, stroke() {}, fill() {} })
      return el
    } },
  })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
    t.after(() => before ? Object.defineProperty(globalThis, key, before) : delete globalThis[key])
  }
  t.mock.method(performance, 'now', () => 100)
  const action = element(), source = element([action]), host = element()
  const tick = time => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback(time)) }
  return { source, host, frames, tick }
}

test('collapses the original subtree without cloning or changing its text layout', async t => {
  const { source, host, tick } = fixture(t)
  const effect = prepareGravityCollapse([{ id: 'group', element: source }], host)
  assert.deepEqual([...effect.ids], ['group'])
  assert.equal(source.style.getPropertyValue('visibility'), '')
  const playback = effect.play()
  assert.equal(source.style.getPropertyValue('visibility'), '')
  assert.equal(source.classList.contains('gravity-collapsing'), true)
  assert.equal(host.children.length, 1, 'only a particle canvas is added, no cloned text or SVG')
  const [canvas] = host.children
  assert.equal(source.children.length, 1, 'hover action remains in its original subtree')
  assert.equal(source.animation.keyframes[0].transform, 'matrix(1, 0, 0, 1, 8, -12) scale(1)')
  assert.equal(source.animation.keyframes[1].transform, 'matrix(1, 0, 0, 1, 8, -12) scale(.001)')
  assert.equal(source.animation.options.fill, 'forwards')
  tick(475)
  tick(850)
  await playback
  assert.equal(source.animation.cancelled, undefined, 'hold the final frame until data removes the source')
  effect.dispose()
  assert.equal(source.animation.cancelled, true)
  assert.equal(canvas.removed, true)
  assert.equal(source.classList.contains('gravity-collapsing'), false)
  assert.equal(source.style.getPropertyValue('visibility'), '')
})

test('interruption cancels frames, resolves playback and restores original visibility', async t => {
  const { source, host, frames } = fixture(t)
  source.style.setProperty('visibility', 'visible', 'important')
  const effect = prepareGravityCollapse([{ id: 'note', element: source }], host)
  const playback = effect.play()
  effect.dispose()
  await playback
  assert.equal(frames.size, 0)
  assert.equal(source.style.getPropertyValue('visibility'), 'visible')
  assert.equal(source.style.getPropertyPriority('visibility'), 'important')
  assert.ok(host.children.every(child => child.removed))
})

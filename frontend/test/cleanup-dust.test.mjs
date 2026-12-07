import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanupTextBaseline, prepareCleanupDecorations, prepareCleanupDust } from '../src/workspace/cleanupDust.ts'

function fixture(t, { reducedMotion = false, missingContext = false, badge = false, text = false } = {}) {
  const mockGlobal = (key, value) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, writable: true, configurable: true })
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key])
  }
  const frames = new Map()
  const canvases = []
  let nextFrame = 0
  let now = 100
  const rect = { left: 0, top: 0, right: 100, bottom: 60, width: 100, height: 60 }
  const style = () => ({ setProperty(key, value) { this[key] = value }, removeProperty(key) { delete this[key] } })
  t.mock.method(performance, 'now', () => now)
  mockGlobal('window', { devicePixelRatio: 1, matchMedia: () => ({ matches: reducedMotion }) })
  mockGlobal('getComputedStyle', () => ({ opacity: '1', backgroundColor: '#222', borderTopWidth: '1', borderTopColor: '#aaa', borderTopLeftRadius: '20px', fontStyle: 'normal', fontWeight: '400', fontSize: '16px', fontFamily: 'Arial' }))
  mockGlobal('Node', { TEXT_NODE: 3 })
  mockGlobal('requestAnimationFrame', callback => { frames.set(++nextFrame, callback); return nextFrame })
  mockGlobal('cancelAnimationFrame', id => frames.delete(id))
  mockGlobal('document', { createRange() {
    let start = 0, end = 0
    const box = () => ({ left: 15 + start * 8, top: 16, width: (end - start) * 8, height: 18 })
    return { setStart(_node, value) { start = value }, setEnd(_node, value) { end = value }, getBoundingClientRect: box, getClientRects: () => [box()] }
  }, createElement() {
    const canvas = { width: 0, height: 0, style: style(), setAttribute() {}, remove() { this.removed = true } }
    const ctx = {
      scale() {}, translate() {}, save() {}, restore() {}, clip() {}, ellipse() {}, moveTo() {}, lineTo() {}, beginPath() {}, rect() {}, roundRect() {}, fill() {}, stroke() {}, clearRect() {}, fillRect() {},
      drawImage(image, ...args) { canvas.painted = true; canvas.sourceImage = image; (canvas.draws ??= []).push(args) },
      measureText: () => ({ fontBoundingBoxAscent: 14, fontBoundingBoxDescent: 4 }),
      fillText(...args) { (canvas.text ??= []).push(args) },
      getImageData: () => ({ data: new Uint8ClampedArray(canvas.width * canvas.height * 4).fill(255) }),
    }
    canvas.getContext = () => missingContext && canvases.length > 1 ? null : ctx
    canvases.push(canvas)
    return canvas
  } })
  const label = { firstChild: { nodeType: 3, textContent: 'Hello' }, getBoundingClientRect: () => ({ left: 15, top: 16, width: 40, height: 18, bottom: 34 }) }
  const card = { getBoundingClientRect: () => rect, offsetWidth: 100, querySelectorAll: () => text ? [label] : [] }
  const circle = { querySelector: () => ({}), getBoundingClientRect: () => ({ left: 90, top: 50, right: 118, bottom: 78, width: 28, height: 28 }) }
  const source = { style: style(), querySelector: () => card, querySelectorAll: () => badge ? [circle] : [] }
  const graph = {
    clientWidth: 400, clientHeight: 300, getBoundingClientRect: () => ({ ...rect, right: 400, bottom: 300 }),
    append(canvas) {
      assert.equal(canvas.painted, true, 'the canvas must already contain a frame when attached')
      this.canvas = canvas
    },
  }
  return {
    source, graph, canvases,
    animation: prepareCleanupDust([{ id: 'note', element: source }], graph),
    tick(time) {
      now = time
      const callbacks = [...frames.values()]
      frames.clear()
      callbacks.forEach(callback => callback(time))
    },
  }
}

test('canvas text retains the DOM font baseline without squeezing the line', t => {
  const { canvases } = fixture(t, { text: true })
  assert.deepEqual(canvases[0].text, [['Hello', 15, 30]])
  assert.equal(cleanupTextBaseline(16, 18, 14, 4), 30)
})

test('particles do not shrink while live text is being handed to the canvas', async t => {
  t.mock.method(Math, 'random', () => 0)
  const { graph, animation, tick } = fixture(t)
  const played = animation.play()
  tick(240)
  for (const draw of graph.canvas.draws) {
    const [, , sourceWidth, sourceHeight, , , width, height] = draw
    assert.equal(width, sourceWidth)
    assert.equal(height, sourceHeight)
  }
  tick(10000)
  await played
  animation.dispose()
})

for (const reducedMotion of [false, true]) {
  test(`dust replaces live nodes continuously and keeps them hidden until removal (reduced=${reducedMotion})`, async t => {
    const { source, graph, animation, tick } = fixture(t, { reducedMotion })
    assert.deepEqual([...animation.ids], ['note'])
    const played = animation.play()
    assert.equal(source.style['--cleanup-source-opacity'], '1', 'live content stays visible on the first frame')
    assert.equal(graph.canvas.style.opacity, '0')
    for (let elapsed = 0; elapsed <= 140; elapsed += 10) {
      tick(100 + elapsed)
      const sourceOpacity = Number(source.style['--cleanup-source-opacity'])
      const dustOpacity = Number(graph.canvas.style.opacity)
      assert.equal(Math.max(sourceOpacity, dustOpacity), 1, 'one layer must remain opaque to avoid a dip in brightness')
    }
    tick(240)
    assert.equal(source.style['--cleanup-source-opacity'], '0')
    assert.equal(graph.canvas.style.opacity, '1')
    tick(10000)
    await played
    assert.equal(source.style['--cleanup-source-opacity'], '0', 'completed particles must not reveal stale Vue Flow nodes')
    animation.dispose()
    assert.equal(graph.canvas.removed, true)
    assert.equal(source.style['--cleanup-source-opacity'], undefined)
  })
}

test('a missing canvas context leaves the live source visible', async t => {
  const { source, graph, animation } = fixture(t, { missingContext: true })
  await animation.play()
  assert.equal(graph.canvas, undefined)
  assert.equal(source.style['--cleanup-source-opacity'], undefined)
  animation.dispose()
})

test('action buttons and glow fade, while completion badges remain for the dust', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'getComputedStyle')
  Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true, value: element => element.computed })
  t.after(() => previous ? Object.defineProperty(globalThis, 'getComputedStyle', previous) : delete globalThis.getComputedStyle)
  const animations = []
  const element = computed => ({ computed, animate(keyframes, options) {
    let complete
    const finished = new Promise(resolve => { complete = resolve })
    const animation = { keyframes, options, complete, finished, cancelled: false, cancel() { this.cancelled = true } }
    animations.push(animation)
    return animation
  } })
  const trash = element({ opacity: '1' })
  const check = element({ opacity: '1' })
  const badge = element({ opacity: '0.8' })
  const alreadyHidden = element({ opacity: '0' })
  const card = element({ boxShadow: '0px 0px 18px rgb(150, 100, 200)' })
  const result = prepareCleanupDecorations([{ id: 'note', element: {
    querySelectorAll: selector => [trash, alreadyHidden, ...(selector.includes('.note-completion-action') ? [check, badge] : [])], querySelector: () => card,
  } }])
  assert.equal(animations.length, 2, 'checks and badges must not fade before the dust')
  for (const animation of animations) assert.equal(animation.options.fill, 'forwards')
  assert.deepEqual(animations[0].keyframes, [{ opacity: '1' }, { opacity: '0' }])
  assert.deepEqual(animations[1].keyframes.at(-1), { boxShadow: 'none' })
  let ready = false
  result.finished.then(() => { ready = true })
  animations.slice(0, -1).forEach(animation => animation.complete())
  await Promise.resolve()
  assert.equal(ready, false, 'dust must wait for the remaining glow animation too')
  animations.at(-1).complete()
  await result.finished
  assert.equal(ready, true)
  assert.equal(animations.some(animation => animation.cancelled), false, 'faded controls stay hidden during the dust')
  result.dispose()
  assert.equal(animations.every(animation => animation.cancelled), true)
})

test('the dust sprite includes the entire completion circle outside the card', async t => {
  const { graph, animation, tick } = fixture(t, { badge: true })
  const played = animation.play()
  assert.equal(graph.canvas.sourceImage.width, 118)
  assert.equal(graph.canvas.sourceImage.height, 78)
  tick(10000)
  await played
  animation.dispose()
})

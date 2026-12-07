import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { createRenderer, nextTick } from 'vue'
import { linkAnimations, linkAnimationRate, linkCurve, linkPaintBounds, paintLinkAnimation } from '../src/workspace/linkAnimation.ts'

test('link curves keep their endpoints and animation work stays bounded for all supported styles', () => {
  assert.equal(linkAnimations.length, 6)
  assert.deepEqual(linkAnimations.map(item => item.id), ['dash', 'comet', 'wave', 'arrows', 'scan', 'helix'])
  const from = { x: 15, y: 120 }, to = { x: 10000, y: -300 }
  assert.deepEqual(linkCurve(from, to).point(0), from)
  assert.deepEqual(linkCurve(from, to).point(1), to)
  for (const { id } of linkAnimations) for (const end of [from, to]) {
    let commands = 0
    const ctx = {}
    ctx.createLinearGradient = (...args) => { args.forEach(value => assert.ok(Number.isFinite(value))); return { addColorStop() {} } }
    for (const name of ['save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'stroke', 'setLineDash', 'translate', 'rotate', 'ellipse', 'arc', 'fill']) {
      ctx[name] = (...args) => { commands++; args.flat().filter(value => typeof value === 'number').forEach(value => assert.ok(Number.isFinite(value))) }
    }
    paintLinkAnimation(ctx, from, end, id, 23.75, '#b8a5fc')
    assert.ok(commands < 200, `${id} has a bounded number of drawing commands`)
    assert.equal(ctx.filter, undefined)
    assert.equal(ctx.shadowBlur, undefined)
  }
  assert.ok(linkAnimationRate(1) < linkAnimationRate(100))
  assert.equal(linkAnimationRate(NaN), linkAnimationRate(30))
})

test('breathing bends the shared curve smoothly while both endpoints stay fixed', () => {
  const from = { x: 10, y: 30 }, to = { x: 500, y: 200 }
  const motion = { time: 4, seed: 1.7 }
  const a = linkCurve(from, to, motion)
  const b = linkCurve(from, to, { ...motion, time: motion.time + 1 / 120 })
  assert.deepEqual(a.point(0), from)
  assert.deepEqual(a.point(1), to)
  assert.notDeepEqual(a.control, b.control)
  assert.ok(Math.hypot(a.control.x - b.control.x, a.control.y - b.control.y) < 1)
  assert.deepEqual(a.control, linkCurve(from, to, motion).control, 'a given phase is deterministic')
  assert.notDeepEqual(a.control, linkCurve(from, to, { ...motion, seed: 3 }).control)
  const bounds = linkPaintBounds(from, to, motion)
  for (let i = 0; i <= 100; i++) {
    const p = a.point(i / 100)
    assert.ok(p.x - 8 >= bounds.x && p.x + 8 <= bounds.x + bounds.width)
    assert.ok(p.y - 8 >= bounds.y && p.y + 8 <= bounds.y + bounds.height)
  }
  assert.deepEqual(linkCurve(from, from, motion).point(.5), from)
})

test('scanner uses a continuously moving gradient with only two strokes per frame', () => {
  const centers = []
  const ctx = { createLinearGradient: (...args) => { centers.push(args); return { addColorStop() {} } } }
  let strokes = 0
  for (const name of ['save', 'restore', 'beginPath', 'moveTo', 'quadraticCurveTo', 'arc', 'fill']) ctx[name] = () => {}
  ctx.stroke = () => { strokes++ }
  const from = { x: 10, y: 30 }, to = { x: 500, y: 200 }
  for (const time of [1, 1 + 1 / 120, 1 + 1 / 60]) paintLinkAnimation(ctx, from, to, 'scan', time, '#b8a5fc')
  assert.equal(strokes, 6)
  assert.equal(centers.length, 3)
  assert.notDeepEqual(centers[0], centers[1], 'even a 120 Hz step moves the gradient instead of waiting for a segment boundary')
})

test('dirty bounds contain the whole curve and its animated marks without clearing the whole graph', () => {
  const from = { x: 120, y: 180 }, to = { x: 320, y: 240 }
  const bounds = linkPaintBounds(from, to)
  assert.ok(bounds.width * bounds.height < 1920 * 1080 * .05)
  const curve = linkCurve(from, to)
  for (let i = 0; i <= 100; i++) {
    const point = curve.point(i / 100)
    assert.ok(point.x - 8 >= bounds.x && point.x + 8 <= bounds.x + bounds.width)
    assert.ok(point.y - 8 >= bounds.y && point.y + 8 <= bounds.y + bounds.height)
  }
  const stationary = linkPaintBounds(from, from)
  assert.equal(stationary.width, 24)
  assert.equal(stationary.height, 24)
})

test('link animation and speed persist separately from existing graph chain preferences', async t => {
  const globals = ['window', 'localStorage'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  let saved = JSON.stringify({ chainAnimation: 'pulse', edgeSpeed: 17, linkAnimation: 'arrows', linkSpeed: 58 })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { search: '' } } })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => saved, setItem: (_key, value) => { saved = value } } })
  const hooks = registerHooks({ resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('.ts') && /^\.\/[^.]+$/.test(specifier)) return next(specifier + '.ts', context)
    return next(specifier, context)
  } })
  t.after(() => {
    hooks.deregister()
    for (const [key, descriptor] of globals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] }
  })
  const { useAppearance } = await import('../src/workspace/useAppearance.ts')
  const renderer = createRenderer({ createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null })
  let appearance
  const app = renderer.createApp({ setup() { appearance = useAppearance(); return () => null } })
  app.mount({}); t.after(() => app.unmount()); await nextTick()
  assert.equal(appearance.linkAnimation.value, 'arrows')
  assert.equal(appearance.linkSpeed.value, 58)
  appearance.setLinkAnimation('helix'); appearance.setLinkSpeed(72)
  const result = JSON.parse(saved)
  assert.equal(result.linkAnimation, 'helix'); assert.equal(result.linkSpeed, 72)
  assert.equal(result.chainAnimation, 'pulse'); assert.equal(result.edgeSpeed, 17)
  saved = '{}'
  let defaults
  const defaultApp = renderer.createApp({ setup() { defaults = useAppearance(); return () => null } })
  defaultApp.mount({}); t.after(() => defaultApp.unmount()); await nextTick()
  assert.equal(defaults.linkAnimation.value, 'helix')
  assert.equal(defaults.linkSpeed.value, 30)
  saved = JSON.stringify({ linkAnimation: 'chain', linkSpeed: 45 })
  let migrated
  const migratedApp = renderer.createApp({ setup() { migrated = useAppearance(); return () => null } })
  migratedApp.mount({}); t.after(() => migratedApp.unmount()); await nextTick()
  assert.equal(migrated.linkAnimation.value, 'helix', 'removed chain choice falls back to the default')
  assert.equal(migrated.linkSpeed.value, 45)
})

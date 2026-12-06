import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

const hooks = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('.ts') && /^\.\/[^.]+$/.test(specifier)) return next(specifier + '.ts', context)
  return next(specifier, context)
} })
const { frameGather } = await import('../src/workspace/graphGather.ts')
hooks.deregister()

// Representative usable canvases after device/Telegram insets and toolbars.
// The same wide graph must fit even when rotation removes most of the height.
for (const [width, height] of [[384, 620], [730, 210], [342, 480], [680, 160]]) {
  test(`gather keeps every node inside a ${width}x${height} canvas`, () => {
    const nodes = Array.from({ length: 12 }, (_, i) => ({
      id: String(i), width: 140, height: 100,
      start: { x: (i % 4) * 200 - 400, y: Math.floor(i / 4) * 250 - 300 },
      end: { x: (i % 4) * 200 - 400, y: Math.floor(i / 4) * 250 - 300 },
    }))
    const camera = frameGather(nodes, 'end', width, height, 1.1)
    for (const node of nodes) {
      const x = node.end.x * camera.zoom + camera.x
      const y = node.end.y * camera.zoom + camera.y
      assert.ok(x >= 0 && y >= 0)
      assert.ok(x + node.width * camera.zoom <= width)
      assert.ok(y + node.height * camera.zoom <= height)
    }
  })
}

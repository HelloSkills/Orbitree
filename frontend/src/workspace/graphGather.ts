import type { ViewportTransform, XYPosition } from '@vue-flow/core'
import { graphZoomMin } from './graphZoom'

export interface GatherNode {
  id: string
  start: XYPosition
  end: XYPosition
  width: number
  height: number
}

export function frameGather(nodes: GatherNode[], at: 'start' | 'end', width: number, height: number, maxZoom: number) {
  const left = Math.min(...nodes.map(node => node[at].x))
  const top = Math.min(...nodes.map(node => node[at].y))
  const right = Math.max(...nodes.map(node => node[at].x + node.width))
  const bottom = Math.max(...nodes.map(node => node[at].y + node.height))
  const zoom = Math.max(graphZoomMin, Math.min(maxZoom, width * 0.75 / Math.max(1, right - left), height * 0.72 / Math.max(1, bottom - top)))
  return { x: width / 2 - ((left + right) / 2) * zoom, y: height / 2 - ((top + bottom) / 2) * zoom, zoom }
}

export const gatherEase = (t: number) => t * t * (3 - 2 * t)
export const gatherMix = (a: number, b: number, t: number) => a + (b - a) * t

export function mixGatherCamera(a: ViewportTransform, b: ViewportTransform, t: number, width: number, height: number) {
  const zoom = 1 / gatherMix(1 / a.zoom, 1 / b.zoom, t)
  const x = gatherMix((width / 2 - a.x) / a.zoom, (width / 2 - b.x) / b.zoom, t)
  const y = gatherMix((height / 2 - a.y) / a.zoom, (height / 2 - b.y) / b.zoom, t)
  return { x: width / 2 - x * zoom, y: height / 2 - y * zoom, zoom }
}

import type { Directive } from 'vue'

const tooltipTitles = new Map<HTMLElement, string>()
let tooltipsEnabled = true

function updateTitle(element: HTMLElement, title: string) {
  if (tooltipsEnabled && title) element.setAttribute('title', title)
  else element.removeAttribute('title')
}

export function setAppTooltipsEnabled(enabled: boolean) {
  tooltipsEnabled = enabled
  for (const [element, title] of tooltipTitles) {
    if (!element.isConnected) tooltipTitles.delete(element)
    else updateTitle(element, title)
  }
}

export const appTooltipDirective: Directive<HTMLElement, string> = {
  mounted(element, binding) {
    tooltipTitles.set(element, binding.value ?? '')
    updateTitle(element, binding.value ?? '')
  },
  updated(element, binding) {
    tooltipTitles.set(element, binding.value ?? '')
    updateTitle(element, binding.value ?? '')
  },
  unmounted(element) {
    tooltipTitles.delete(element)
  },
}

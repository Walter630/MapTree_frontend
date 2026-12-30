import { beforeEach, describe, expect, it, vi } from 'vitest'

const leaflet = vi.hoisted(() => ({
  canvas: vi.fn(() => ({})),
  circleMarker: vi.fn(() => ({ bindTooltip: vi.fn() })),
}))

vi.mock('leaflet', () => leaflet)

import { renderSoilDots } from './soilRenderers'

describe('renderSoilDots', () => {
  beforeEach(() => {
    leaflet.canvas.mockClear()
    leaflet.circleMarker.mockClear()
  })

  it.each([
    ['light', '#17231b'],
    ['dark', '#f8fafc'],
  ])('uses a contrasting marker outline in the %s theme', (theme, outline) => {
    document.documentElement.dataset.theme = theme
    const container = { clearLayers: vi.fn(), addLayer: vi.fn() }

    renderSoilDots({} as never, container as never, [{ lat: -4.8, lng: -38, soilQuality: 'GOOD' }])

    expect(leaflet.circleMarker).toHaveBeenCalledWith(
      [-4.8, -38],
      expect.objectContaining({ color: outline, weight: 2 }),
    )
  })
})

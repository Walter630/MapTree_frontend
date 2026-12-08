import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getTreesInBounds } = vi.hoisted(() => ({ getTreesInBounds: vi.fn() }))
vi.mock('@/plugins/apiConnect', () => ({
  apiConnect: { getTreesInBounds },
}))

import { loadTileData } from './regionPipeline'

describe('loadTileData', () => {
  beforeEach(() => {
    getTreesInBounds.mockReset()
  })

  it('não trata uma falha de rede como tile vazio em cache e tenta novamente', async () => {
    const coord = { x: 121, y: 207, zoom: 9 }
    getTreesInBounds
      .mockRejectedValueOnce(new Error('falha de rede'))
      .mockResolvedValueOnce({ data: [{ id: 'tree-after-retry' }] })

    await expect(loadTileData(coord)).resolves.toBeNull()

    const tile = await loadTileData(coord)
    expect(getTreesInBounds).toHaveBeenCalledTimes(2)
    expect(tile).toMatchObject({ loaded: true, loading: false, trees: [{ id: 'tree-after-retry' }] })
  })
})

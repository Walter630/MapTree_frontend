import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getTreesInBounds } = vi.hoisted(() => ({ getTreesInBounds: vi.fn() }))
vi.mock('@/plugins/apiConnect', () => ({
  apiConnect: { getTreesInBounds },
}))

import { clearCache, loadTileData } from './regionPipeline'

describe('loadTileData', () => {
  beforeEach(() => {
    getTreesInBounds.mockReset()
    clearCache()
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

  it('separa cache e consulta de tiles pela origem selecionada', async () => {
    getTreesInBounds.mockResolvedValue({ data: [{ id: 'base-tree', source: 'MAPTREE' }] })
    const coord = { x: 122, y: 208, zoom: 9 }

    const tile = await loadTileData(coord, 'MAPTREE')

    expect(tile?.trees).toEqual([{ id: 'base-tree', source: 'MAPTREE' }])
    expect(getTreesInBounds).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      5000,
      undefined,
      'MAPTREE',
    )
  })
})

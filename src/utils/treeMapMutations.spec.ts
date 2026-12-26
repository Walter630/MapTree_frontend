import { beforeEach, describe, expect, it } from 'vitest'
import {
  applyTreeMapMutationsToIds,
  consumeTreeMapMutations,
  filterArchivedMapTrees,
  queueTreeMapMutation,
} from './treeMapMutations'

describe('treeMapMutations', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
  })

  it('consome a mudança uma vez e mantém a última ação por árvore', () => {
    queueTreeMapMutation('tree-1', 'ARCHIVED')
    queueTreeMapMutation('tree-2', 'ARCHIVED')
    queueTreeMapMutation('tree-1', 'RESTORED')

    expect(consumeTreeMapMutations()).toEqual([
      { treeId: 'tree-2', action: 'ARCHIVED' },
      { treeId: 'tree-1', action: 'RESTORED' },
    ])
    expect(consumeTreeMapMutations()).toEqual([])
  })

  it('recarrega sem presumir arquivamento nem sobrescrever uma alteração confirmada', () => {
    queueTreeMapMutation('tree-1', 'ARCHIVED')
    queueTreeMapMutation('tree-1', 'REFRESH')
    queueTreeMapMutation('tree-2', 'REFRESH')
    const mutations = consumeTreeMapMutations()
    expect(mutations).toEqual([
      { treeId: 'tree-1', action: 'ARCHIVED' },
      { treeId: 'tree-2', action: 'REFRESH' },
    ])
    const archivedIds = new Set(['tree-2'])
    applyTreeMapMutationsToIds(mutations, archivedIds)
    expect([...archivedIds].sort()).toEqual(['tree-1', 'tree-2'])
  })

  it('remove árvores arquivadas do cache local e permite reaparecer ao restaurar', () => {
    const archivedIds = new Set<string>()
    const trees = [{ id: 'tree-1' }, { id: 'tree-2' }]
    applyTreeMapMutationsToIds([{ treeId: 'tree-1', action: 'ARCHIVED' }], archivedIds)
    expect(filterArchivedMapTrees(trees, archivedIds)).toEqual([{ id: 'tree-2' }])

    applyTreeMapMutationsToIds([{ treeId: 'tree-1', action: 'RESTORED' }], archivedIds)
    expect(filterArchivedMapTrees(trees, archivedIds)).toEqual(trees)
  })
})

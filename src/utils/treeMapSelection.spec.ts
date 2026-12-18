import { describe, expect, it } from 'vitest'
import { selectTreeMapTrees } from './treeMapSelection'

const inventory = [
  { id: 'critical', latitude: -3.7, longitude: -38.5, status: 'CRITICAL', speciesName: 'Ipê', source: 'MAPTREE' },
  { id: 'prune', latitude: -3.71, longitude: -38.51, status: 'TO_PRUNE', speciesName: 'Ipê', source: 'USER', createdById: 'user-1' },
  {
    id: 'observe',
    latitude: -3.72,
    longitude: -38.52,
    status: 'UNDER_OBSERVATION',
    speciesName: 'Mangueira',
  },
  { id: 'normal', latitude: -3.73, longitude: -38.53, status: 'NORMAL', speciesName: 'Mangueira' },
]

describe('seleção compartilhada do mapa', () => {
  it('separa a base global dos cadastros do próprio usuário', () => {
    expect(selectTreeMapTrees(inventory, 'ALL', 'species', 'all', 'MAPTREE').map(({ id }) => id)).toEqual([
      'critical',
    ])
    expect(selectTreeMapTrees(inventory, 'ALL', 'species', 'all', 'MINE', 'user-1').map(({ id }) => id)).toEqual([
      'prune',
    ])
  })

  it('filtra status efetivo por correspondência exata', () => {
    expect(selectTreeMapTrees(inventory, 'CRITICAL', 'species').map(({ id }) => id)).toEqual([
      'critical',
    ])
    expect(selectTreeMapTrees(inventory, 'TO_PRUNE', 'species').map(({ id }) => id)).toEqual([
      'prune',
    ])
  })

  it('prefere effectiveStatus ao status salvo quando os valores divergem', () => {
    const tree = {
      id: 'saved-critical-measured-normal',
      latitude: -3.7,
      longitude: -38.5,
      status: 'NORMAL',
      effectiveStatus: 'CRITICAL',
      speciesName: 'Ipê',
    }
    expect(selectTreeMapTrees([tree], 'CRITICAL', 'species')).toEqual([tree])
    expect(selectTreeMapTrees([tree], 'ALL', 'status')[0]?.effectiveStatus).toBe('CRITICAL')
  })

  it('mantém árvores em observação no inventário completo', () => {
    expect(selectTreeMapTrees(inventory, 'ALL', 'species').map(({ id }) => id)).toEqual([
      'critical',
      'prune',
      'observe',
      'normal',
    ])
  })

  it('remove árvores repetidas por ID antes de alimentar a lista do mapa', () => {
    const staleTree = { ...inventory[0]!, name: 'Nome antigo' }
    const updatedTree = { ...inventory[0]!, name: 'Nome atualizado' }

    expect(selectTreeMapTrees(
      [staleTree, inventory[1]!, updatedTree],
      'ALL',
      'species',
    )).toEqual([updatedTree, inventory[1]])
  })

  it('combina status e categoria adicional na mesma seleção', () => {
    expect(selectTreeMapTrees(inventory, 'ALL', 'species', 'Ipê').map(({ id }) => id)).toEqual([
      'critical',
      'prune',
    ])
    expect(selectTreeMapTrees(inventory, 'CRITICAL', 'species', 'Mangueira')).toEqual([])
  })
})

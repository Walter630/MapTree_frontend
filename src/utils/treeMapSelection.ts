import {
  getTreeDensityCategory,
  type TreeDensityDimension,
  type TreeDensityInput,
} from './treeDensity'

export type TreeMapQuickFilter = 'CRITICAL' | 'TO_PRUNE' | 'ALL'
export type TreeOriginQuickFilter = 'ALL' | 'MAPTREE' | 'MINE'

interface TreeOriginInput extends TreeDensityInput {
  id: string
  source?: string
  isMine?: boolean
  createdById?: string | null
}

export function selectTreeMapTrees<T extends TreeOriginInput>(
  trees: readonly T[],
  statusFilter: TreeMapQuickFilter,
  dimension: TreeDensityDimension,
  category = 'all',
  originFilter: TreeOriginQuickFilter = 'ALL',
  actorId?: string,
): T[] {
  // Bounds and tile requests can overlap. Collapse those responses by stable
  // tree ID before rendering keyed list items and calculating map counts.
  const latestById = new Map<string, T>()
  trees.forEach((tree) => latestById.set(tree.id, tree))

  return [...latestById.values()].filter((tree) => {
    const status = tree.effectiveStatus || tree.status
    const statusMatches = statusFilter === 'ALL' || status === statusFilter
    const categoryMatches =
      category === 'all' || getTreeDensityCategory(tree, dimension) === category
    const originMatches = originFilter === 'ALL' || (
      originFilter === 'MAPTREE'
        ? tree.source === 'MAPTREE'
        : tree.isMine ?? Boolean(actorId && tree.createdById === actorId)
    )
    return statusMatches && categoryMatches && originMatches
  })
}

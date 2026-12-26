export type TreeMapMutation = {
  treeId: string
  action: 'ARCHIVED' | 'RESTORED' | 'REFRESH'
}

const STORAGE_KEY = 'maptree:tree-map-mutations'

function getStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.sessionStorage
  } catch {
    return undefined
  }
}

function readMutations(storage: Storage): TreeMapMutation[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(STORAGE_KEY) || '[]')
    if (!Array.isArray(value)) return []
    return value.filter(
      (mutation): mutation is TreeMapMutation =>
        mutation !== null &&
        typeof mutation === 'object' &&
        typeof mutation.treeId === 'string' &&
        (mutation.action === 'ARCHIVED' || mutation.action === 'RESTORED' || mutation.action === 'REFRESH'),
    )
  } catch {
    return []
  }
}

export function queueTreeMapMutation(treeId: string, action: TreeMapMutation['action']): void {
  const storage = getStorage()
  if (!storage || !treeId) return
  try {
    const current = readMutations(storage)
    if (action === 'REFRESH' && current.some((mutation) => mutation.treeId === treeId)) return
    const mutations = current.filter((mutation) => mutation.treeId !== treeId)
    mutations.push({ treeId, action })
    storage.setItem(STORAGE_KEY, JSON.stringify(mutations))
  } catch {
    // The next server refresh still corrects the map when session storage is unavailable.
  }
}

export function consumeTreeMapMutations(): TreeMapMutation[] {
  const storage = getStorage()
  if (!storage) return []
  const mutations = readMutations(storage)
  try {
    storage.removeItem(STORAGE_KEY)
  } catch {
    // Returning the mutations is still useful if storage cleanup fails.
  }
  return mutations
}

export function applyTreeMapMutationsToIds(
  mutations: TreeMapMutation[],
  archivedIds: Set<string>,
): void {
  mutations.forEach(({ treeId, action }) => {
    if (action === 'ARCHIVED') archivedIds.add(treeId)
    else if (action === 'RESTORED') archivedIds.delete(treeId)
  })
}

export function filterArchivedMapTrees<T extends { id: string }>(
  trees: T[],
  archivedIds: Set<string>,
): T[] {
  return trees.filter(({ id }) => !archivedIds.has(id))
}

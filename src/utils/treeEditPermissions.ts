interface TreeEditActor {
  id?: string | null
  role?: string | null
}

interface EditableTreeIdentity {
  createdById?: string | null
  isMine?: boolean
  source?: string | null
}

export function canEditTreeIdentity(
  actor: TreeEditActor | null | undefined,
  tree: EditableTreeIdentity,
): boolean {
  if (!actor?.id) return false

  const isMine = tree.isMine ?? tree.createdById === actor.id
  if (!isMine) return false
  if (actor.role === 'USER') return true

  return actor.role === 'MANAGER' && tree.source !== 'MAPTREE'
}

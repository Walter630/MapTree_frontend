export type TreeRegistrationFormat = 'quick' | 'complete'

const STORAGE_PREFIX = 'maptree:tree-registration-format:v1'

export function treeRegistrationFormatKey(userId: string, organizationId: string): string {
  return `${STORAGE_PREFIX}:${encodeURIComponent(userId || 'guest')}:${encodeURIComponent(organizationId || 'personal')}`
}

export function readTreeRegistrationFormat(
  userId: string,
  organizationId: string,
  storage?: Pick<Storage, 'getItem'> | null,
): TreeRegistrationFormat {
  try {
    const target = storage === undefined
      ? typeof window === 'undefined' ? null : window.localStorage
      : storage
    const value = target?.getItem(treeRegistrationFormatKey(userId, organizationId))
    return value === 'complete' ? 'complete' : 'quick'
  } catch {
    return 'quick'
  }
}

export function writeTreeRegistrationFormat(
  userId: string,
  organizationId: string,
  format: TreeRegistrationFormat,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const target = storage === undefined
      ? typeof window === 'undefined' ? null : window.localStorage
      : storage
    target?.setItem(treeRegistrationFormatKey(userId, organizationId), format)
  } catch {
    // A sessão sem armazenamento disponível continua podendo cadastrar árvores.
  }
}

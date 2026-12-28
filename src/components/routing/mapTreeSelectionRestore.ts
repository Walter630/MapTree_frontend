import type { InjectionKey } from 'vue'
import type { User } from '@/plugins/apiConnect'

export interface MapTreeSelectionRestoreIntent {
  id: number
  sessionVersion: number
  userId: string
  treeId: string
  targetProfileKey: string
}

export interface MapTreeSelectionRestoreController {
  capture(input: {
    userId: string
    treeId: string
    targetProfileKey: string
  }): MapTreeSelectionRestoreIntent | null
  getPending(): MapTreeSelectionRestoreIntent | null
  isCurrent(intent: MapTreeSelectionRestoreIntent): boolean
  complete(intent: MapTreeSelectionRestoreIntent): void
  cancel(intent?: MapTreeSelectionRestoreIntent): void
}

export const mapTreeSelectionRestoreKey: InjectionKey<MapTreeSelectionRestoreController> = Symbol(
  'map-tree-selection-restore',
)

export const mapProfileRestoreKey = (user: User | null | undefined) => {
  const organizationId = user?.organization?.id || user?.organizationId || 'no-organization'
  const organizationState = user?.organization?.isActive === false ? 'inactive' : 'active'
  const userState = user?.isActive === false ? 'inactive' : 'active'
  return `${user?.role || 'no-profile'}:${organizationId}:${organizationState}:${userState}`
}

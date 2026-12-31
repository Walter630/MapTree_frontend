import type { AiPrediction, MaintenanceSchedule, Measurement, Soil } from '@/plugins/apiConnect'

export interface TreeApiRecord {
  id: string
  organizationId?: string | null
  name?: string | null
  createdById?: string | null
  source?: 'MAPTREE' | 'USER' | string
  isMine?: boolean
  canReviewMunicipality?: boolean
  canConfirmMunicipality?: boolean
  municipalityCode?: string | null
  verificationStatus?: 'PENDING' | 'CONFIRMED' | string
  reviewState?: string | null
  isMunicipallyArchived?: boolean | null
  reviewedAt?: string | Date | null
  reviewedById?: string | null
  updatedAt?: string | Date | null
  age?: string | Date
  latitude?: number | string | null
  longitude?: number | string | null
  lat?: number | string | null
  lng?: number | string | null
  address?: string | null
  status?: string
  effectiveStatus?: string
  measuredStatus?: string
  lastPruneDate?: string | null
  vigor?: string
  speciesId?: string
  idSpecies?: string
  species?: { id?: string; commonName?: string; scientificName?: string; family?: string }
  currentHeight?: number
  estimatedHeight?: number
  estimated_height_m?: number
  wireHeight?: number
  wire_height_m?: number
  soilQuality?: string
  soilStatus?: string
  soil?: Soil & { vigor?: string }
  solo?: Soil[]
  aiPrediction?: (AiPrediction & { soil?: Soil }) | null
  measurements?: Measurement[]
  maintenanceSchedule?: MaintenanceSchedule[]
  nestObservations?: { quantity: number; estimatedAgeYears?: number; averageSizeCm?: number }[]
}

export type ManagedTreeStatus = 'ACTIVE' | 'ARCHIVED' | 'INSPECTION_PENDING' | 'REMOVED_LOCALLY'
export type TreeMapOriginFilter = 'ALL' | 'MAPTREE' | 'MINE'

export interface ManagedTreeRecord extends TreeApiRecord {
  updatedAt: string | Date
  archivedAt?: string | Date | null
  isMunicipallyArchived?: boolean | null
  inspectionPending?: boolean
  isMine?: boolean
  source?: 'MAPTREE' | 'USER' | string
  verificationStatus?: string
  reviewedAt?: string | Date | null
  reviewedById?: string | null
  localRemovalReason?: string | null
  localRemovedAt?: string | Date | null
  municipalityReview?: { status: string; reviewedAt?: string | Date | null; reviewedByUserId?: string | null } | null
  municipalArchives?: Array<{ id: string; visibility: string; createdAt: string | Date }>
}

export interface ManagedTreeListResponse {
  items: ManagedTreeRecord[]
  total: number
  page: number
  limit: number
}

export interface TreeArchivePreview {
  tree: ManagedTreeRecord
  pendingServicesCount: number
  updatedAt: string | Date
}

export interface ScheduleApiRecord {
  id: string
  idTree?: string
  status: string
  plannedDate: string
  tree?: TreeApiRecord
}

export interface PruningApiRecord {
  id: string
  idTree: string
  idUser?: string
  tree?: TreeApiRecord
  user?: { id?: string; name?: string }
  date: string
  observations?: string
  type: string
}

export interface TreeNotification {
  id?: string
  type: string
  titulo: string
  descricao: string
  tempo: string
  prioridade: string
  prioridadeCor: string
  icon: string
  iconColor: string
  status?: string
  botaoCor?: string
  link?: string
  isNew?: boolean
}

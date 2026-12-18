interface MunicipalityReviewActor {
  role?: string | null
}

interface MunicipalityReviewTree {
  source?: string | null
  canConfirmMunicipality?: boolean
  reviewState?: string | null
  verificationStatus?: string | null
}

export function canReviewTreeMunicipality(
  actor: MunicipalityReviewActor | null | undefined,
  tree: MunicipalityReviewTree,
): boolean {
  const isPending = tree.reviewState === 'PENDING' || tree.verificationStatus === 'PENDING'
  if (tree.source !== 'MAPTREE' || !isPending) return false
  if (actor?.role === 'ADMIN') return true
  return actor?.role === 'MANAGER' && tree.canConfirmMunicipality === true
}

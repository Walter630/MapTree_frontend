interface MunicipalityReviewActor {
  role?: string | null
}

interface MunicipalityReviewTree {
  source?: string | null
  canConfirmMunicipality?: boolean | null
  reviewState?: string | null
  verificationStatus?: string | null
  isMunicipallyArchived?: boolean | null
}

const OPEN_REVIEW_STATES = new Set(['PENDING', 'SUGGESTED', 'NEEDS_MANUAL_REVIEW'])

export function canReviewTreeMunicipality(
  actor: MunicipalityReviewActor | null | undefined,
  tree: MunicipalityReviewTree,
): boolean {
  const reviewState = tree.reviewState ?? tree.verificationStatus
  if (
    tree.source !== 'MAPTREE' ||
    !reviewState ||
    !OPEN_REVIEW_STATES.has(reviewState) ||
    tree.isMunicipallyArchived === true ||
    tree.canConfirmMunicipality !== true
  ) return false
  return actor?.role === 'ADMIN' || actor?.role === 'MANAGER'
}

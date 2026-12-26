import { describe, expect, it } from 'vitest'
import { canReviewTreeMunicipality } from './treeMunicipalityReviewAccess'

const pendingBaseTree = {
  source: 'MAPTREE',
  verificationStatus: 'PENDING',
  canConfirmMunicipality: true,
}

describe('canReviewTreeMunicipality', () => {
  it('allows an admin to confirm a pending Base MapTree record', () => {
    expect(canReviewTreeMunicipality({ role: 'ADMIN' }, pendingBaseTree)).toBe(true)
    expect(canReviewTreeMunicipality({ role: 'ADMIN' }, {
      source: 'MAPTREE',
      reviewState: 'PENDING',
    })).toBe(false)
  })

  it('requires explicit API permission for managers and admins', () => {
    expect(canReviewTreeMunicipality(
      { role: 'MANAGER' },
      { ...pendingBaseTree, canConfirmMunicipality: true },
    )).toBe(true)
    expect(canReviewTreeMunicipality({ role: 'MANAGER' }, {
      ...pendingBaseTree,
      canConfirmMunicipality: false,
    })).toBe(false)
    expect(canReviewTreeMunicipality({ role: 'USER' }, pendingBaseTree)).toBe(false)
  })

  it('handles all open review states and prefers reviewState when values conflict', () => {
    for (const reviewState of ['PENDING', 'SUGGESTED', 'NEEDS_MANUAL_REVIEW']) {
      expect(canReviewTreeMunicipality({ role: 'MANAGER' }, {
        ...pendingBaseTree,
        reviewState,
        verificationStatus: 'CONFIRMED',
      })).toBe(true)
    }
    expect(canReviewTreeMunicipality({ role: 'MANAGER' }, {
      ...pendingBaseTree,
      reviewState: 'REJECTED',
      verificationStatus: 'PENDING',
    })).toBe(false)
  })

  it('hides confirmation for other origins, archived trees, and closed reviews', () => {
    expect(canReviewTreeMunicipality({ role: 'ADMIN' }, { ...pendingBaseTree, source: 'USER' })).toBe(false)
    expect(canReviewTreeMunicipality(
      { role: 'ADMIN' },
      { source: 'MAPTREE', verificationStatus: 'CONFIRMED' },
    )).toBe(false)
    expect(canReviewTreeMunicipality({ role: 'ADMIN' }, {
      ...pendingBaseTree,
      isMunicipallyArchived: true,
    })).toBe(false)
  })
})

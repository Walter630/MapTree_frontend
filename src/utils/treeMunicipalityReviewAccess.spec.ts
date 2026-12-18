import { describe, expect, it } from 'vitest'
import { canReviewTreeMunicipality } from './treeMunicipalityReviewAccess'

const pendingBaseTree = {
  source: 'MAPTREE',
  verificationStatus: 'PENDING',
}

describe('canReviewTreeMunicipality', () => {
  it('allows an admin to confirm a pending Base MapTree record', () => {
    expect(canReviewTreeMunicipality({ role: 'ADMIN' }, pendingBaseTree)).toBe(true)
  })

  it('allows any manager when the API exposes confirmation permission', () => {
    expect(canReviewTreeMunicipality(
      { role: 'MANAGER' },
      { ...pendingBaseTree, canConfirmMunicipality: true },
    )).toBe(true)
    expect(canReviewTreeMunicipality({ role: 'MANAGER' }, pendingBaseTree)).toBe(false)
  })

  it('hides confirmation for other origins and already reviewed trees', () => {
    expect(canReviewTreeMunicipality({ role: 'ADMIN' }, { ...pendingBaseTree, source: 'USER' })).toBe(false)
    expect(canReviewTreeMunicipality(
      { role: 'ADMIN' },
      { source: 'MAPTREE', verificationStatus: 'CONFIRMED' },
    )).toBe(false)
  })
})

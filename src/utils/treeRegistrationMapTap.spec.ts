import { describe, expect, it } from 'vitest'
import { canChooseTreeRegistrationPoint } from './treeRegistrationMapTap'

describe('canChooseTreeRegistrationPoint', () => {
  it('lets admin place a draft point before selecting the municipality', () => {
    expect(canChooseTreeRegistrationPoint({
      isAdmin: true,
      requiresMunicipalityBoundary: true,
      boundaryLoading: false,
      boundaryError: '',
      hasMunicipalityGeometry: false,
    })).toBe(true)
  })

  it('keeps saving gated by municipality selection elsewhere while allowing an admin point tap during lookup failure', () => {
    expect(canChooseTreeRegistrationPoint({
      isAdmin: true,
      requiresMunicipalityBoundary: true,
      boundaryLoading: false,
      boundaryError: 'Limite IBGE indisponível',
      hasMunicipalityGeometry: false,
    })).toBe(true)
  })

  it('requires a ready official boundary before non-admin users can place a point', () => {
    const managerState = {
      isAdmin: false,
      requiresMunicipalityBoundary: true,
      boundaryLoading: false,
      boundaryError: '',
      hasMunicipalityGeometry: false,
    }
    expect(canChooseTreeRegistrationPoint(managerState)).toBe(false)
    expect(canChooseTreeRegistrationPoint({ ...managerState, hasMunicipalityGeometry: true })).toBe(true)
    expect(canChooseTreeRegistrationPoint({ ...managerState, boundaryLoading: true, hasMunicipalityGeometry: true })).toBe(false)
  })
})

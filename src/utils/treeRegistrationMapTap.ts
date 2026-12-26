export interface TreeRegistrationMapTapState {
  isAdmin: boolean
  requiresMunicipalityBoundary: boolean
  boundaryLoading: boolean
  boundaryError: string
  hasMunicipalityGeometry: boolean
}

export function canChooseTreeRegistrationPoint(state: TreeRegistrationMapTapState): boolean {
  if (!state.requiresMunicipalityBoundary || state.isAdmin) return true
  return !state.boundaryLoading && !state.boundaryError && state.hasMunicipalityGeometry
}

import { beforeEach, describe, expect, it, vi } from 'vitest'

const patch = vi.hoisted(() => vi.fn())

vi.mock('@/plugins/apiConnect', () => ({ apiConnect: { patch } }))

import {
  assignLegacyTreeMunicipality,
  confirmExistingTreeMunicipality,
} from './treeMunicipalityReviewApi'

describe('tree municipality review API calls', () => {
  beforeEach(() => patch.mockReset())

  it('confirms only an existing association through the normal route', async () => {
    await confirmExistingTreeMunicipality('tree/a', '2304400')
    expect(patch).toHaveBeenCalledTimes(1)
    expect(patch).toHaveBeenCalledWith(
      '/tree-governance/municipality-review/tree%2Fa/confirm',
      { municipalityCode: '2304400' },
    )
  })

  it('assigns a legacy municipality only through the ADMIN route', async () => {
    await assignLegacyTreeMunicipality('tree/a', '2307304')
    expect(patch).toHaveBeenCalledTimes(1)
    expect(patch).toHaveBeenCalledWith(
      '/tree-governance/admin/municipality-review/tree%2Fa/assign',
      { municipalityCode: '2307304' },
    )
  })
})

import { apiConnect } from '@/plugins/apiConnect'

export function confirmExistingTreeMunicipality(treeId: string, municipalityCode: string) {
  return apiConnect.patch(
    `/tree-governance/municipality-review/${encodeURIComponent(treeId)}/confirm`,
    { municipalityCode },
  )
}

export function assignLegacyTreeMunicipality(treeId: string, municipalityCode: string) {
  return apiConnect.patch(
    `/tree-governance/admin/municipality-review/${encodeURIComponent(treeId)}/assign`,
    { municipalityCode },
  )
}

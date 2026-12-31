<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { apiConnect } from '@/plugins/apiConnect'
import type {
  ManagedTreeListResponse,
  ManagedTreeRecord,
  ManagedTreeStatus,
  TreeArchivePreview,
} from '@/types/treeApi'
import { assignLegacyTreeMunicipality, confirmExistingTreeMunicipality } from '@/utils/treeMunicipalityReviewApi'
import { canReviewTreeMunicipality } from '@/utils/treeMunicipalityReviewAccess'
import { queueTreeMapMutation } from '@/utils/treeMapMutations'

const PAGE_SIZE = 50
const filters: Array<{ value: ManagedTreeStatus; label: string }> = [
  { value: 'ACTIVE', label: 'Ativas' },
  { value: 'ARCHIVED', label: 'Arquivadas' },
  { value: 'INSPECTION_PENDING', label: 'Vistoria pendente' },
]

const route = useRoute()
const router = useRouter()
const isAdmin = computed(() => (route.path || '').startsWith('/admin'))
const scope = ref<'MAPTREE' | 'COMPANY'>((route.path || '').startsWith('/admin') ? 'MAPTREE' : 'COMPANY')
const status = ref<ManagedTreeStatus>('ACTIVE')
const search = ref('')
const page = ref(1)
const items = ref<ManagedTreeRecord[]>([])
const total = ref(0)
const loading = ref(true)
const errorMessage = ref('')
const successMessage = ref('')
const municipalityActionTreeId = ref<string | null>(null)
const municipalityRefreshNeeded = ref(false)
const municipalityRefreshLoading = ref(false)
let searchTimer: ReturnType<typeof setTimeout> | undefined

const archiveDialog = ref<HTMLDialogElement | null>(null)
const archiveReasonInput = ref<HTMLTextAreaElement | null>(null)
let archivePreviewRequest = 0
const archivePreview = ref<TreeArchivePreview | null>(null)
const archiveReason = ref('')
const archiveLoading = ref(false)
const archiveSaving = ref(false)
const archiveError = ref('')

const restoreDialog = ref<HTMLDialogElement | null>(null)
const restoreTree = ref<ManagedTreeRecord | null>(null)
const restoreLatitude = ref('')
const restoreLongitude = ref('')
const restoreSaving = ref(false)
const restoreError = ref('')

const locationDialog = ref<HTMLDialogElement | null>(null)
const locationTree = ref<ManagedTreeRecord | null>(null)
const locationLatitude = ref('')
const locationLongitude = ref('')
const locationAddress = ref('')
const locationSaving = ref(false)
const locationError = ref('')
const historyOpen = ref(false)
const historyLoading = ref(false)
const historyError = ref('')
const historyRestoringId = ref<string | null>(null)
const historyEntries = ref<Array<{ id: string; reason: string; createdAt: string | Date; restoredAt?: string | Date | null; tree?: ManagedTreeRecord; snapshot?: { treeId?: string; species?: { commonName?: string }; latitude?: number; longitude?: number } }>>([])
type LegacyReviewEntry = { treeId: string; status: string; suggestedCode?: string | null; matchedCodes: string[]; tree: ManagedTreeRecord & { createdBy?: { id: string; name?: string; email?: string; role: string } | null; organization?: { id: string; name: string } | null } }
const legacyReviewEntries = ref<LegacyReviewEntry[]>([])
const legacyReviewLoading = ref(false)

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))
const canArchive = computed(() => Boolean(archiveReason.value.trim()) && !archiveSaving.value)
const canRestore = computed(() => {
  const latitudeValue = locationValue(restoreLatitude.value)
  const longitudeValue = locationValue(restoreLongitude.value)
  const latitude = Number(latitudeValue)
  const longitude = Number(longitudeValue)
  return Boolean(
    restoreTree.value &&
      latitudeValue &&
      Number.isFinite(latitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      longitudeValue &&
      Number.isFinite(longitude) &&
      longitude >= -180 &&
      longitude <= 180 &&
      !restoreSaving.value,
  )
})
const canSaveLocation = computed(() => {
  const latitudeValue = locationValue(locationLatitude.value)
  const longitudeValue = locationValue(locationLongitude.value)
  const latitude = Number(latitudeValue)
  const longitude = Number(longitudeValue)
  return Boolean(
    locationTree.value?.updatedAt &&
      latitudeValue &&
      Number.isFinite(latitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      longitudeValue &&
      Number.isFinite(longitude) &&
      longitude >= -180 &&
      longitude <= 180 &&
      !locationSaving.value,
  )
})

function locationValue(value: string) {
  return value.trim().replace(',', '.')
}

function apiMessage(error: unknown, fallback: string) {
  const response = (error as { response?: { data?: { message?: string | string[] } } })?.response
  const message = response?.data?.message
  return Array.isArray(message) ? message.join(' ') : message || fallback
}

function apiStatus(error: unknown) {
  return (error as { response?: { status?: number } })?.response?.status
}

function versionOf(tree: ManagedTreeRecord) {
  return tree.updatedAt instanceof Date ? tree.updatedAt.toISOString() : tree.updatedAt
}

async function load(): Promise<boolean> {
  loading.value = true
  errorMessage.value = ''
  try {
    const { data } = await apiConnect.get<ManagedTreeListResponse>('/trees/inventory/manage', {
      params: { scope: scope.value, status: status.value, query: search.value.trim(), page: page.value, limit: PAGE_SIZE },
    })
    items.value = data.items
    total.value = data.total
    page.value = data.page
    return true
  } catch (error) {
    errorMessage.value = apiMessage(error, 'Não foi possível carregar o inventário. Tente novamente.')
    return false
  } finally {
    loading.value = false
  }
}

function canConfirmBaseTree(tree: ManagedTreeRecord) {
  return canReviewTreeMunicipality(
    { role: isAdmin.value ? 'ADMIN' : 'MANAGER' },
    tree,
  )
}

function confirmationPermissionNeedsRefresh(tree: ManagedTreeRecord) {
  const reviewState = tree.reviewState ?? tree.verificationStatus
  return tree.source === 'MAPTREE' &&
    (tree.canConfirmMunicipality === undefined || tree.canConfirmMunicipality === null) &&
    ['PENDING', 'SUGGESTED', 'NEEDS_MANUAL_REVIEW'].includes(reviewState || '')
}

async function refreshMunicipalityState() {
  municipalityRefreshLoading.value = true
  const inventoryLoaded = await load()
  const queueLoaded = !isAdmin.value || await loadLegacyReviewQueue()
  municipalityRefreshNeeded.value = !(inventoryLoaded && queueLoaded)
  municipalityRefreshLoading.value = false
  return inventoryLoaded && queueLoaded
}

async function retryMunicipalityRefresh() {
  if (await refreshMunicipalityState()) {
    successMessage.value = 'Estado da revisão atualizado. Nenhuma nova confirmação foi enviada.'
  }
}

async function refreshManagedTree(tree: ManagedTreeRecord) {
  try {
    const { data } = await apiConnect.get<ManagedTreeRecord>(`/trees/${encodeURIComponent(tree.id)}`)
    items.value = items.value.map((item) => item.id === tree.id ? data : item)
  } catch (error) {
    errorMessage.value = apiMessage(error, 'Não foi possível atualizar a permissão desta árvore.')
  }
}

function changeScope(nextScope: 'MAPTREE' | 'COMPANY') {
  if (scope.value === nextScope) return
  scope.value = nextScope
  status.value = 'ACTIVE'
  page.value = 1
  historyOpen.value = false
  void load()
}

async function confirmBaseTree(tree: ManagedTreeRecord) {
  if (municipalityActionTreeId.value) return
  const municipalityCode = tree.municipalityCode?.trim()
  if (!municipalityCode || !/^\d{7}$/.test(municipalityCode)) {
    await refreshManagedTree(tree)
    return
  }
  municipalityActionTreeId.value = tree.id
  errorMessage.value = ''
  successMessage.value = ''
  try {
    await confirmExistingTreeMunicipality(tree.id, municipalityCode)
    if (await refreshMunicipalityState()) {
      successMessage.value = 'Confirmação municipal atualizada a partir do estado persistido.'
    } else {
      successMessage.value = 'Confirmação enviada. Não foi possível reler o estado; atualize a consulta antes de continuar.'
    }
  } catch (error) {
    const message = apiMessage(error, 'Não foi possível confirmar esta árvore.')
    await refreshMunicipalityState()
    errorMessage.value = message
  } finally {
    municipalityActionTreeId.value = null
  }
}

async function confirmLegacyTree(entry: LegacyReviewEntry) {
  if (municipalityActionTreeId.value || entry.tree.organizationId || entry.tree.organization) return
  const municipalityCode = entry.suggestedCode || window.prompt(
    `Código IBGE do município para #${entry.treeId} (${entry.matchedCodes.join(', ') || 'sem correspondência'}):`,
  )?.trim()
  if (!municipalityCode || !/^\d{7}$/.test(municipalityCode)) return
  municipalityActionTreeId.value = entry.treeId
  errorMessage.value = ''
  successMessage.value = ''
  try {
    await assignLegacyTreeMunicipality(entry.treeId, municipalityCode)
    if (await refreshMunicipalityState()) {
      successMessage.value = 'Cadastro legado atribuído e revisão recarregada do estado persistido.'
    } else {
      successMessage.value = 'Atribuição enviada. Não foi possível reler o estado; atualize a consulta antes de continuar.'
    }
  } catch (error) {
    const message = apiMessage(error, 'Não foi possível revisar este cadastro legado.')
    await refreshMunicipalityState()
    errorMessage.value = message
  } finally {
    municipalityActionTreeId.value = null
  }
}

async function loadLegacyReviewQueue(): Promise<boolean> {
  if (!isAdmin.value) return true
  legacyReviewLoading.value = true
  try {
    const { data } = await apiConnect.get<LegacyReviewEntry[]>('/tree-governance/admin/municipality-review')
    legacyReviewEntries.value = data.map((entry) => ({ ...entry, treeId: entry.treeId || entry.tree.id }))
    return true
  } catch (error) {
    errorMessage.value = apiMessage(error, 'Não foi possível carregar a fila de revisão administrativa.')
    return false
  } finally {
    legacyReviewLoading.value = false
  }
}

async function scanLegacyReviewQueue() {
  legacyReviewLoading.value = true
  errorMessage.value = ''
  try {
    await apiConnect.post('/tree-governance/admin/municipality-review/scan', {})
    await loadLegacyReviewQueue()
    successMessage.value = 'A fila administrativa de cadastros legados foi atualizada.'
  } catch (error) {
    errorMessage.value = apiMessage(error, 'Não foi possível verificar os cadastros legados.')
  } finally {
    legacyReviewLoading.value = false
  }
}

async function removeBaseTreeLocally(tree: ManagedTreeRecord) {
  const reason = window.prompt('Informe o motivo para ocultar esta árvore da sua empresa:')?.trim()
  if (!reason) return
  errorMessage.value = ''
  try {
    await apiConnect.post(`/tree-governance/trees/${encodeURIComponent(tree.id)}/removals`, { reason })
    successMessage.value = 'Árvore removida da visibilidade da empresa. Ela continua na Base MapTree.'
    await load()
  } catch (error) {
    errorMessage.value = apiMessage(error, 'Não foi possível remover esta árvore da empresa.')
  }
}

async function archiveBaseTree(tree: ManagedTreeRecord) {
  const reason = window.prompt('Motivo do arquivamento (opcional):')?.trim() || undefined
  if (reason === undefined && !window.confirm('Arquivar sem registrar motivo?')) return
  const showInMunicipalHistory = window.confirm('Exibir este arquivamento no histórico municipal?')
  errorMessage.value = ''
  try {
    await apiConnect.post(`/tree-governance/admin/trees/${encodeURIComponent(tree.id)}/archive`, {
      visibility: showInMunicipalHistory ? 'MUNICIPAL' : 'ADMIN_AND_ORIGIN_ORGANIZATION',
      reason,
    })
    successMessage.value = 'Árvore arquivada e removida do mapa de todos os usuários.'
    await load()
  } catch (error) {
    errorMessage.value = apiMessage(error, 'Não foi possível arquivar esta árvore.')
  }
}

async function restoreBaseTree(tree: ManagedTreeRecord) {
  const archiveId = tree.municipalArchives?.[0]?.id
  if (!archiveId) return
  errorMessage.value = ''
  try {
    await apiConnect.post(`/tree-governance/admin/archives/${encodeURIComponent(archiveId)}/restore`)
    successMessage.value = 'Árvore restaurada com o mesmo cadastro e histórico.'
    await load()
  } catch (error) {
    errorMessage.value = apiMessage(error, 'Não foi possível restaurar esta árvore.')
  }
}

async function toggleLocalHistory() {
  if (historyOpen.value) {
    historyOpen.value = false
    return
  }
  if (scope.value !== 'MAPTREE') return
  historyOpen.value = true
  await loadLocalHistory()
}

async function loadLocalHistory() {
  if (scope.value !== 'MAPTREE' || isAdmin.value) return
  historyLoading.value = true
  historyError.value = ''
  try {
    const { data } = await apiConnect.get<{ localRemovals: typeof historyEntries.value }>('/tree-governance/removed')
    historyEntries.value = Array.isArray(data.localRemovals) ? data.localRemovals : []
  } catch (error) {
    historyError.value = apiMessage(error, 'Não foi possível carregar o histórico municipal.')
  } finally {
    historyLoading.value = false
  }
}

async function restoreLocalRemoval(removalId: string) {
  if (historyRestoringId.value) return
  historyError.value = ''
  historyRestoringId.value = removalId
  try {
    await apiConnect.post(`/tree-governance/removals/${encodeURIComponent(removalId)}/restore`)
    successMessage.value = 'Árvore restaurada para a visibilidade da empresa.'
    await load()
    await loadLocalHistory()
  } catch (error) {
    historyError.value = apiMessage(error, 'Não foi possível restaurar esta árvore.')
  } finally {
    historyRestoringId.value = null
  }
}

function changeFilter(nextStatus: ManagedTreeStatus) {
  if (status.value === nextStatus) return
  status.value = nextStatus
  page.value = 1
  void load()
}

function editTreeIdentification(tree: ManagedTreeRecord) {
  void router.push({ name: 'ManagerTreeEdit', params: { treeId: tree.id } })
}

function scheduleSearch() {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    page.value = 1
    void load()
  }, 250)
}

function closeDialog(dialog: HTMLDialogElement | null) {
  if (!dialog?.open) return
  if (typeof dialog.close === 'function') dialog.close()
  else dialog.removeAttribute('open')
}

function showDialog(dialog: HTMLDialogElement | null) {
  if (!dialog || dialog.open) return
  if (typeof dialog.showModal === 'function') dialog.showModal()
  else dialog.setAttribute('open', '')
}

function refreshUnavailableTree(treeId: string) {
  queueTreeMapMutation(treeId, 'REFRESH')
  archivePreview.value = null
  archiveError.value = 'Esta árvore não está mais disponível para arquivamento. Volte ao mapa para ver os dados atualizados.'
}

async function loadArchivePreview(treeId: string) {
  const request = ++archivePreviewRequest
  archivePreview.value = null
  archiveLoading.value = true
  archiveError.value = ''
  try {
    const { data } = await apiConnect.get<TreeArchivePreview>(
      `/trees/${encodeURIComponent(treeId)}/archive-preview`,
    )
    if (request !== archivePreviewRequest) return false
    if (data.tree?.id !== treeId) {
      archiveError.value = 'A prévia não corresponde à árvore selecionada. Reabra a revisão.'
      return false
    }
    archivePreview.value = data
    archiveLoading.value = false
    await nextTick()
    if (request === archivePreviewRequest) archiveReasonInput.value?.focus()
    return true
  } catch (error) {
    if (request !== archivePreviewRequest) return false
    if (apiStatus(error) === 404 || apiStatus(error) === 409) {
      refreshUnavailableTree(treeId)
    } else {
      archiveError.value = apiMessage(error, 'Não foi possível revisar esta árvore.')
    }
    return false
  } finally {
    if (request === archivePreviewRequest) archiveLoading.value = false
  }
}

async function openArchive(treeId: string) {
  archiveReason.value = ''
  showDialog(archiveDialog.value)
  await loadArchivePreview(treeId)
}

async function confirmArchive() {
  const preview = archivePreview.value
  const tree = preview?.tree
  const reason = archiveReason.value.trim()
  if (!preview || !tree || !reason || archiveSaving.value) return

  archiveSaving.value = true
  archiveError.value = ''
  try {
    await apiConnect.post(`/trees/${encodeURIComponent(tree.id)}/archive`, {
      expectedUpdatedAt: versionOf(preview.tree),
      expectedPendingServicesCount: preview.pendingServicesCount,
      reason,
    })
    queueTreeMapMutation(tree.id, 'ARCHIVED')
    closeDialog(archiveDialog.value)
    successMessage.value = `Árvore ${tree.id} arquivada. Você pode restaurá-la pela lista de arquivadas.`
    await load()
  } catch (error) {
    if (apiStatus(error) === 409) {
      if (await loadArchivePreview(tree.id)) {
        archiveError.value = 'A árvore ou os serviços mudaram desde a revisão. Confira a prévia atualizada antes de confirmar.'
      }
    } else if (apiStatus(error) === 404) {
      refreshUnavailableTree(tree.id)
    } else {
      archiveError.value = apiMessage(error, 'Não foi possível arquivar a árvore. Seus dados foram mantidos.')
    }
  } finally {
    archiveSaving.value = false
  }
}

function openRestore(tree: ManagedTreeRecord) {
  restoreTree.value = tree
  restoreLatitude.value = String(tree.latitude ?? '')
  restoreLongitude.value = String(tree.longitude ?? '')
  restoreError.value = ''
  showDialog(restoreDialog.value)
}

async function confirmRestore() {
  const tree = restoreTree.value
  if (!tree || !canRestore.value) return
  restoreSaving.value = true
  restoreError.value = ''
  try {
    await apiConnect.post(`/trees/${encodeURIComponent(tree.id)}/restore`, {
      expectedUpdatedAt: versionOf(tree),
      latitude: Number(locationValue(restoreLatitude.value)),
      longitude: Number(locationValue(restoreLongitude.value)),
    })
    queueTreeMapMutation(tree.id, 'RESTORED')
    closeDialog(restoreDialog.value)
    successMessage.value = `Árvore ${tree.id} restaurada com o mesmo histórico.`
    status.value = 'ACTIVE'
    page.value = 1
    await load()
  } catch (error) {
    restoreError.value = apiStatus(error) === 409
      ? 'A árvore mudou desde que a lista foi carregada. Atualize a lista e revise a restauração.'
      : apiMessage(error, 'Não foi possível restaurar. Se o ponto estiver fora do município, ajuste as coordenadas e tente novamente.')
  } finally {
    restoreSaving.value = false
  }
}

function openLocation(tree: ManagedTreeRecord) {
  locationTree.value = tree
  locationLatitude.value = String(tree.latitude ?? '')
  locationLongitude.value = String(tree.longitude ?? '')
  locationAddress.value = tree.address ?? ''
  locationError.value = ''
  showDialog(locationDialog.value)
}

async function saveLocation() {
  const tree = locationTree.value
  if (!tree?.updatedAt || !canSaveLocation.value) return
  locationSaving.value = true
  locationError.value = ''
  try {
    const { data } = await apiConnect.patch<ManagedTreeRecord>(
      `/trees/${encodeURIComponent(tree.id)}/location`,
      {
        latitude: Number(locationValue(locationLatitude.value)),
        longitude: Number(locationValue(locationLongitude.value)),
        address: locationAddress.value.trim(),
        expectedUpdatedAt: versionOf(tree),
      },
    )
    items.value = items.value.map((item) => item.id === data.id ? data : item)
    closeDialog(locationDialog.value)
    successMessage.value = `Localização da árvore ${tree.id} atualizada e registrada no histórico.`
  } catch (error) {
    locationError.value = apiStatus(error) === 409
      ? 'Outra pessoa atualizou esta árvore. Atualize a lista antes de tentar novamente.'
      : apiMessage(error, 'Não foi possível salvar a localização. Os dados continuam no formulário.')
  } finally {
    locationSaving.value = false
  }
}

function formatPoint(tree: ManagedTreeRecord) {
  const latitude = Number(tree.latitude)
  const longitude = Number(tree.longitude)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return 'Coordenadas ausentes'
  return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
}

function onDialogClose(dialogName: 'archive' | 'restore' | 'location') {
  if (dialogName === 'archive') {
    archivePreviewRequest += 1
    archiveLoading.value = false
    archivePreview.value = null
    archiveReason.value = ''
    archiveError.value = ''
  } else if (dialogName === 'restore') {
    restoreTree.value = null
    restoreError.value = ''
  } else {
    locationTree.value = null
    locationError.value = ''
  }
}

onMounted(async () => {
  if (isAdmin.value) {
    try {
      await apiConnect.post('/tree-governance/admin/municipality-review/scan', {})
    } catch (error) {
      errorMessage.value = apiMessage(error, 'Não foi possível verificar os cadastros legados.')
    }
  }
  await load()
  await loadLegacyReviewQueue()
  const archiveTreeId = route.query.archiveTreeId
  if (typeof archiveTreeId !== 'string' || !archiveTreeId) return
  try {
    await openArchive(archiveTreeId)
  } finally {
    await router.replace({ name: String(route.name || (isAdmin.value ? 'AdminTrees' : 'ManagerTrees')) })
  }
})

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
  closeDialog(archiveDialog.value)
  closeDialog(restoreDialog.value)
  closeDialog(locationDialog.value)
})
</script>

<template>
  <main class="manager-trees-page tw:min-h-full tw:bg-mt-canvas tw:px-4 tw:py-6 tw:text-mt-ink sm:tw:px-6 lg:tw:px-8">
    <section class="tw:mx-auto tw:max-w-7xl" aria-labelledby="manager-trees-title">
      <header class="tw:flex tw:flex-wrap tw:items-end tw:justify-between tw:gap-4">
        <div>
          <p class="tw:text-sm tw:font-semibold tw:uppercase tw:tracking-wide tw:text-mt-forest">Inventário MapTree</p>
          <h1 id="manager-trees-title" class="tw:mt-1 tw:text-3xl tw:font-bold tw:tracking-tight tw:text-mt-forest">Gerenciar árvores</h1>
          <p class="tw:mt-2 tw:max-w-2xl tw:text-sm tw:leading-6 tw:text-mt-text-muted">
            Encontre registros, corrija posições e arquive cadastros indevidos. Árvores arquivadas podem ser restauradas com o mesmo histórico.
          </p>
        </div>
        <button type="button" class="tw:inline-flex tw:min-h-11 tw:items-center tw:justify-center tw:gap-2 tw:rounded-lg tw:border tw:border-mt-text-muted tw:bg-mt-surface tw:px-4 tw:text-sm tw:font-semibold tw:text-mt-ink tw:hover:bg-mt-surface-soft tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :disabled="loading" @click="load">
          <span aria-hidden="true">↻</span> Atualizar lista
        </button>
      </header>

      <p v-if="successMessage" class="manager-message manager-message--success tw:mt-5 tw:rounded-lg tw:border tw:p-4 tw:text-sm" role="status" aria-live="polite">{{ successMessage }}</p>
      <p v-if="errorMessage" class="manager-message manager-message--error tw:mt-5 tw:rounded-lg tw:border tw:p-4 tw:text-sm" role="alert">{{ errorMessage }}</p>
      <button
        v-if="municipalityRefreshNeeded"
        type="button"
        class="inventory-action tw:mt-3 tw:min-h-10 tw:rounded-lg tw:px-3 tw:text-sm tw:font-semibold"
        :disabled="municipalityRefreshLoading"
        @click="retryMunicipalityRefresh"
      >{{ municipalityRefreshLoading ? 'Atualizando estado…' : 'Atualizar estado da revisão' }}</button>

      <div class="tw:mt-7 tw:rounded-2xl tw:border tw:border-mt-border tw:bg-mt-surface tw:p-4 tw:shadow-sm sm:tw:p-6">
        <div class="tw:mb-5 tw:flex tw:flex-wrap tw:gap-2" role="tablist" aria-label="Origem do inventário">
          <button type="button" role="tab" :aria-selected="scope === 'MAPTREE'" class="tw:min-h-11 tw:rounded-lg tw:border tw:px-4 tw:text-sm tw:font-semibold tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :class="scope === 'MAPTREE' ? 'tw:border-mt-forest tw:bg-mt-forest tw:text-mt-canvas' : 'tw:border-mt-text-muted tw:bg-mt-surface tw:text-mt-text-muted'" @click="changeScope('MAPTREE')">Base MapTree</button>
          <button type="button" role="tab" :aria-selected="scope === 'COMPANY'" class="tw:min-h-11 tw:rounded-lg tw:border tw:px-4 tw:text-sm tw:font-semibold tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :class="scope === 'COMPANY' ? 'tw:border-mt-forest tw:bg-mt-forest tw:text-mt-canvas' : 'tw:border-mt-text-muted tw:bg-mt-surface tw:text-mt-text-muted'" @click="changeScope('COMPANY')">Cadastros da empresa</button>
          <button v-if="scope === 'MAPTREE' && !isAdmin" type="button" class="inventory-action tw:min-h-11 tw:rounded-lg tw:border tw:border-mt-text-muted tw:px-4 tw:text-sm tw:font-semibold tw:text-mt-ink" :aria-pressed="historyOpen" @click="toggleLocalHistory">{{ historyOpen ? 'Fechar histórico' : 'Histórico de remoções locais' }}</button>
        </div>
        <section v-if="isAdmin && scope === 'MAPTREE'" class="tw:mb-6 tw:rounded-xl tw:border tw:border-mt-border tw:bg-mt-surface-soft tw:p-4" aria-label="Fila de revisão de cadastros legados">
          <div class="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3">
            <div><h2 class="tw:font-semibold tw:text-mt-forest">Revisão de cadastros legados</h2><p class="tw:mt-1 tw:text-sm tw:text-mt-text-muted">Confirme a autoria e o município antes de publicar registros antigos.</p></div>
            <button type="button" class="inventory-action tw:min-h-10 tw:rounded-lg tw:border tw:border-mt-text-muted tw:px-3 tw:text-sm tw:font-semibold tw:text-mt-ink" :disabled="legacyReviewLoading" @click="scanLegacyReviewQueue">{{ legacyReviewLoading ? 'Verificando…' : 'Verificar cadastros antigos' }}</button>
          </div>
          <p v-if="legacyReviewLoading && !legacyReviewEntries.length" class="tw:mt-3 tw:text-sm tw:text-mt-text-muted" role="status">Carregando fila…</p>
          <p v-else-if="!legacyReviewEntries.length" class="tw:mt-3 tw:text-sm tw:text-mt-text-muted">Nenhum cadastro legado aguardando revisão.</p>
          <ul v-else class="tw:mt-3 tw:divide-y tw:divide-mt-border">
            <li v-for="entry in legacyReviewEntries" :key="entry.treeId" class="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3 tw:py-3">
              <div><p class="tw:text-sm tw:font-semibold tw:text-mt-ink">{{ entry.tree.species?.commonName || 'Espécie não identificada' }} · #{{ entry.treeId }}</p><p class="tw:mt-1 tw:text-xs tw:text-mt-text-muted">Autor: {{ entry.tree.createdBy?.name || entry.tree.createdBy?.email || 'não identificado' }} · {{ entry.tree.createdBy?.role || 'sem perfil' }} <span v-if="entry.tree.organization"> · {{ entry.tree.organization.name }}</span></p><p class="tw:mt-1 tw:text-xs tw:text-mt-text-muted">{{ entry.status === 'NEEDS_MANUAL_REVIEW' ? 'Origem ou município incerto' : `Sugestão IBGE ${entry.suggestedCode || 'indisponível'}` }} · {{ Number(entry.tree.latitude).toFixed(5) }}, {{ Number(entry.tree.longitude).toFixed(5) }}</p></div>
              <button type="button" class="restore-action tw:min-h-10 tw:rounded-lg tw:px-3 tw:text-sm tw:font-semibold" :disabled="Boolean(municipalityActionTreeId || entry.tree.organizationId || entry.tree.organization)" :aria-busy="municipalityActionTreeId === entry.treeId" @click="confirmLegacyTree(entry)">{{ municipalityActionTreeId === entry.treeId ? 'Atribuindo…' : 'Atribuir município' }}</button>
            </li>
          </ul>
        </section>
        <div class="tw:flex tw:flex-col tw:gap-4 lg:tw:flex-row lg:tw:items-end lg:tw:justify-between">
          <label class="tw:block tw:w-full lg:tw:max-w-xl">
            <span class="tw:text-sm tw:font-semibold tw:text-mt-ink">Buscar no inventário</span>
            <span class="tw:sr-only">por código, nome, espécie ou endereço</span>
            <input v-model="search" type="search" autocomplete="off" placeholder="Código, nome, espécie ou endereço" class="tw:mt-1.5 tw:min-h-12 tw:w-full tw:rounded-lg tw:border tw:border-mt-text-muted tw:bg-mt-surface tw:px-3 tw:text-sm tw:text-mt-ink tw:placeholder:text-mt-text-muted tw:outline-none tw:focus:border-mt-forest tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" @input="scheduleSearch" />
          </label>
          <div class="tw:flex tw:flex-wrap tw:gap-2" role="group" aria-label="Filtrar árvores">
            <button v-for="filter in filters" :key="filter.value" type="button" class="tw:min-h-10 tw:rounded-full tw:border tw:px-4 tw:text-sm tw:font-semibold tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :class="status === filter.value ? 'tw:border-mt-forest tw:bg-mt-forest tw:text-mt-canvas' : 'tw:border-mt-text-muted tw:bg-mt-surface tw:text-mt-text-muted tw:hover:bg-mt-surface-soft'" :aria-pressed="status === filter.value" @click="changeFilter(filter.value)">{{ filter.label }}</button>
          </div>
        </div>

        <section v-if="historyOpen && scope === 'MAPTREE' && !isAdmin" class="tw:mt-6 tw:rounded-xl tw:border tw:border-mt-border tw:bg-mt-surface-soft tw:p-4" aria-label="Histórico de remoções locais">
          <h2 class="tw:font-semibold tw:text-mt-forest">Árvores removidas da visibilidade da empresa</h2>
          <p v-if="historyLoading" class="tw:mt-3 tw:text-sm tw:text-mt-text-muted" role="status">Carregando histórico…</p>
          <div v-else-if="historyError" class="history-error tw:mt-3 tw:flex tw:flex-wrap tw:items-center tw:gap-3 tw:text-sm" role="alert">
            <span>{{ historyError }}</span>
            <button type="button" class="inventory-action tw:min-h-10 tw:rounded-lg tw:px-3 tw:font-semibold" :disabled="historyLoading" @click="loadLocalHistory">Tentar novamente</button>
          </div>
          <p v-else-if="!historyEntries.length" class="tw:mt-3 tw:text-sm tw:text-mt-text-muted">Nenhuma remoção local registrada.</p>
          <ul v-else class="tw:mt-3 tw:divide-y tw:divide-mt-border">
            <li v-for="entry in historyEntries" :key="entry.id" class="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3 tw:py-3">
              <div><p class="tw:text-sm tw:font-semibold tw:text-mt-ink">{{ entry.tree?.species?.commonName || entry.snapshot?.species?.commonName || 'Árvore' }} · #{{ entry.tree?.id || entry.snapshot?.treeId || '—' }}</p><p class="tw:mt-1 tw:text-xs tw:text-mt-text-muted">{{ entry.reason }} · {{ new Date(entry.createdAt).toLocaleDateString('pt-BR') }}<span v-if="entry.restoredAt"> · restaurada em {{ new Date(entry.restoredAt).toLocaleDateString('pt-BR') }}</span></p></div>
              <button v-if="!entry.restoredAt" type="button" class="restore-action tw:min-h-10 tw:rounded-lg tw:px-3 tw:text-sm tw:font-semibold" :disabled="historyRestoringId !== null" @click="restoreLocalRemoval(entry.id)">{{ historyRestoringId === entry.id ? 'Restaurando…' : 'Restaurar para a empresa' }}</button>
            </li>
          </ul>
        </section>

        <div v-if="loading" class="tw:mt-6 tw:space-y-3" role="status" aria-label="Carregando inventário">
          <div v-for="row in 3" :key="row" class="tw:h-24 tw:animate-pulse tw:rounded-xl tw:bg-mt-surface-soft"></div>
        </div>
        <div v-else-if="!items.length && !errorMessage" class="tw:mt-6 tw:rounded-xl tw:border tw:border-dashed tw:border-mt-border tw:bg-mt-surface-soft tw:px-5 tw:py-12 tw:text-center">
          <p class="tw:font-semibold tw:text-mt-forest">Nenhuma árvore encontrada</p>
          <p class="tw:mt-1 tw:text-sm tw:text-mt-text-muted">Tente outro termo ou filtro. Registros fora do limite municipal também aparecem nesta lista.</p>
        </div>
        <ul v-else class="tw:mt-6 tw:divide-y tw:divide-mt-border">
          <li v-for="tree in items" :key="tree.id" class="tw:flex tw:flex-col tw:gap-4 tw:py-5 first:tw:pt-0 last:tw:pb-0 lg:tw:flex-row lg:tw:items-center lg:tw:justify-between">
            <div class="tw:min-w-0">
              <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
                <h2 class="tw:font-semibold tw:text-mt-forest">{{ tree.name || tree.species?.commonName || 'Espécie não identificada' }}</h2>
                <span class="inventory-tag tw:rounded-full tw:px-2.5 tw:py-1 tw:text-xs tw:font-medium">#{{ tree.id }}</span>
                <span v-if="tree.source === 'MAPTREE'" class="inventory-tag inventory-tag--info tw:rounded-full tw:px-2.5 tw:py-1 tw:text-xs tw:font-semibold">Base MapTree</span>
                <span v-if="tree.source === 'MAPTREE' && tree.verificationStatus !== 'CONFIRMED'" class="inventory-tag inventory-tag--warning tw:rounded-full tw:px-2.5 tw:py-1 tw:text-xs tw:font-semibold">Pendente de conferência</span>
                <span v-else-if="tree.source === 'MAPTREE'" class="inventory-tag inventory-tag--success tw:rounded-full tw:px-2.5 tw:py-1 tw:text-xs tw:font-semibold">Confirmada</span>
                <span v-if="tree.archivedAt || tree.isMunicipallyArchived" class="inventory-tag inventory-tag--warning tw:rounded-full tw:px-2.5 tw:py-1 tw:text-xs tw:font-semibold">Arquivada</span>
                <span v-else-if="tree.inspectionPending" class="inventory-tag inventory-tag--info tw:rounded-full tw:px-2.5 tw:py-1 tw:text-xs tw:font-semibold">Vistoria pendente</span>
                <span v-else class="inventory-tag inventory-tag--success tw:rounded-full tw:px-2.5 tw:py-1 tw:text-xs tw:font-semibold">Ativa</span>
              </div>
              <p v-if="tree.name && tree.species?.commonName" class="tw:mt-1 tw:text-sm tw:text-mt-text-muted">Espécie: {{ tree.species.commonName }}</p>
              <p v-if="tree.species?.scientificName" class="tw:mt-1 tw:text-sm tw:italic tw:text-mt-text-muted">{{ tree.species.scientificName }}</p>
              <p class="tw:mt-2 tw:text-sm tw:text-mt-ink">{{ tree.address || 'Endereço não informado' }}</p>
              <p class="tw:mt-1 tw:text-xs tw:text-mt-text-muted">{{ formatPoint(tree) }} <span v-if="tree.archivedAt"> · arquivada em {{ new Date(tree.archivedAt).toLocaleDateString('pt-BR') }}</span></p>
            </div>
            <div v-if="scope === 'MAPTREE'" class="tw:flex tw:flex-wrap tw:gap-2 lg:tw:shrink-0">
              <button v-if="confirmationPermissionNeedsRefresh(tree) && !tree.isMunicipallyArchived" type="button" class="inventory-action tw:min-h-10 tw:rounded-lg tw:px-3 tw:text-sm tw:font-semibold" @click="refreshManagedTree(tree)">Atualizar permissão</button>
              <button v-else-if="canConfirmBaseTree(tree) && !tree.isMunicipallyArchived" type="button" class="restore-action tw:min-h-10 tw:rounded-lg tw:px-3 tw:text-sm tw:font-semibold" :disabled="Boolean(municipalityActionTreeId)" :aria-busy="municipalityActionTreeId === tree.id" @click="confirmBaseTree(tree)">{{ municipalityActionTreeId === tree.id ? 'Confirmando…' : 'Confirmar árvore neste ponto' }}</button>
              <button v-if="!isAdmin && tree.canReviewMunicipality && !tree.isMunicipallyArchived" type="button" class="inventory-action tw:min-h-10 tw:rounded-lg tw:border tw:border-mt-text-muted tw:px-3 tw:text-sm tw:font-semibold tw:text-mt-ink" @click="removeBaseTreeLocally(tree)">Árvore não encontrada no local</button>
              <button v-if="isAdmin && !tree.isMunicipallyArchived" type="button" class="archive-action tw:min-h-10 tw:rounded-lg tw:border tw:px-3 tw:text-sm tw:font-semibold" @click="archiveBaseTree(tree)">Arquivar para todos</button>
              <button v-if="isAdmin && tree.isMunicipallyArchived" type="button" class="restore-action tw:min-h-10 tw:rounded-lg tw:px-4 tw:text-sm tw:font-semibold" @click="restoreBaseTree(tree)">Restaurar</button>
            </div>
            <div v-else-if="scope === 'COMPANY' && !isAdmin" class="tw:flex tw:flex-wrap tw:gap-2 lg:tw:shrink-0">
              <button v-if="tree.isMine && !tree.archivedAt" type="button" class="inventory-action tw:min-h-10 tw:rounded-lg tw:border tw:border-mt-text-muted tw:bg-mt-surface tw:px-3 tw:text-sm tw:font-semibold tw:text-mt-ink tw:hover:bg-mt-surface-soft tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" @click="editTreeIdentification(tree)">Editar nome e espécie</button>
              <button v-if="!tree.archivedAt" type="button" class="inventory-action tw:min-h-10 tw:rounded-lg tw:border tw:border-mt-text-muted tw:bg-mt-surface tw:px-3 tw:text-sm tw:font-semibold tw:text-mt-ink tw:hover:bg-mt-surface-soft tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" @click="openLocation(tree)">Editar localização</button>
              <button v-if="!tree.archivedAt" type="button" class="archive-action tw:min-h-10 tw:rounded-lg tw:border tw:px-3 tw:text-sm tw:font-semibold tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" @click="openArchive(tree.id)">Excluir do inventário</button>
              <button v-else type="button" class="restore-action tw:min-h-10 tw:rounded-lg tw:px-4 tw:text-sm tw:font-semibold tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" @click="openRestore(tree)">Restaurar</button>
            </div>
          </li>
        </ul>

        <nav v-if="!loading && total > PAGE_SIZE" class="tw:mt-6 tw:flex tw:items-center tw:justify-between tw:border-t tw:border-mt-border tw:pt-4" aria-label="Paginação do inventário">
          <p class="tw:text-sm tw:text-mt-text-muted">{{ total }} árvores · página {{ page }} de {{ pageCount }}</p>
          <div class="tw:flex tw:gap-2">
            <button type="button" class="inventory-action tw:min-h-10 tw:rounded-lg tw:border tw:border-mt-text-muted tw:px-3 tw:text-sm tw:font-semibold tw:text-mt-ink tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :disabled="page <= 1" @click="page--; load()">Anterior</button>
            <button type="button" class="inventory-action tw:min-h-10 tw:rounded-lg tw:border tw:border-mt-text-muted tw:px-3 tw:text-sm tw:font-semibold tw:text-mt-ink tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :disabled="page >= pageCount" @click="page++; load()">Próxima</button>
          </div>
        </nav>
      </div>
    </section>

    <dialog ref="archiveDialog" class="archive-dialog tw:border tw:border-mt-border tw:bg-mt-surface tw:p-0 tw:text-mt-ink tw:shadow-2xl" aria-labelledby="archive-dialog-title" @close="onDialogClose('archive')" @cancel="archiveSaving && $event.preventDefault()">
      <form class="tw:p-5 sm:tw:p-7" @submit.prevent="confirmArchive">
        <header class="tw:flex tw:items-start tw:justify-between tw:gap-4">
          <div class="tw:flex tw:items-center tw:gap-3">
            <span class="archive-icon tw:grid tw:size-11 tw:shrink-0 tw:place-items-center tw:rounded-2xl tw:text-lg tw:font-bold" aria-hidden="true">!</span>
            <div>
              <p class="archive-label tw:text-xs tw:font-bold tw:uppercase tw:tracking-[0.14em]">Revisão de arquivamento</p>
              <h2 id="archive-dialog-title" class="tw:mt-1 tw:text-xl tw:font-bold tw:text-mt-forest">Excluir do inventário</h2>
            </div>
          </div>
          <button type="button" class="dialog-close tw:grid tw:size-11 tw:shrink-0 tw:place-items-center tw:rounded-full tw:text-xl tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" aria-label="Fechar revisão" :disabled="archiveSaving" @click="closeDialog(archiveDialog)">×</button>
        </header>
        <p class="tw:mt-4 tw:text-sm tw:leading-6 tw:text-mt-text-muted">A árvore sai do mapa e das rotas ativas. O histórico concluído é mantido, e o registro pode ser restaurado depois.</p>
        <p v-if="archiveError" class="manager-message manager-message--warning tw:mt-4 tw:rounded-xl tw:border tw:p-3 tw:text-sm" role="alert">{{ archiveError }}</p>
        <div v-if="archiveLoading" class="tw:mt-5 tw:flex tw:items-center tw:gap-3 tw:rounded-xl tw:bg-mt-surface-soft tw:p-4 tw:text-sm tw:text-mt-text-muted" role="status">
          <span class="tw:size-4 tw:animate-spin tw:rounded-full tw:border-2 tw:border-mt-border tw:border-t-mt-forest" aria-hidden="true"></span>
          Revisando árvore e serviços pendentes…
        </div>
        <template v-else-if="archivePreview">
          <dl class="tw:mt-5 tw:divide-y tw:divide-mt-border tw:border-y tw:border-mt-border tw:text-sm">
            <div class="tw:grid tw:grid-cols-[6rem_minmax(0,1fr)] tw:gap-3 tw:py-3">
              <dt class="tw:text-mt-text-muted">Árvore</dt>
              <dd class="tw:break-all tw:text-right tw:font-semibold tw:text-mt-ink">{{ archivePreview.tree.species?.commonName || 'Espécie não identificada' }} · #{{ archivePreview.tree.id }}</dd>
            </div>
            <div class="tw:grid tw:grid-cols-[6rem_minmax(0,1fr)] tw:gap-3 tw:py-3">
              <dt class="tw:text-mt-text-muted">Ponto atual</dt>
              <dd class="tw:text-right tw:font-semibold tw:tabular-nums tw:text-mt-ink">{{ formatPoint(archivePreview.tree) }}</dd>
            </div>
            <div class="tw:grid tw:grid-cols-[minmax(0,1fr)_auto] tw:items-center tw:gap-3 tw:py-3">
              <dt class="tw:text-mt-text-muted">Serviços pendentes que serão cancelados</dt>
              <dd class="inventory-tag inventory-tag--warning tw:rounded-full tw:px-3 tw:py-1 tw:font-bold tw:tabular-nums">{{ archivePreview.pendingServicesCount }}</dd>
            </div>
          </dl>
          <label class="tw:mt-5 tw:block">
            <span class="tw:text-sm tw:font-semibold tw:text-mt-ink">Motivo do arquivamento <span class="archive-label" aria-hidden="true">*</span></span>
            <textarea ref="archiveReasonInput" v-model="archiveReason" required maxlength="500" rows="3" placeholder="Ex.: localização incorreta ou cadastro duplicado" class="tw:mt-2 tw:min-h-24 tw:w-full tw:resize-y tw:rounded-xl tw:border tw:border-mt-text-muted tw:bg-mt-surface tw:p-3 tw:text-sm tw:text-mt-ink tw:placeholder:text-mt-text-muted tw:focus:border-mt-forest tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest"></textarea>
            <span class="tw:mt-1 tw:block tw:text-xs tw:text-mt-text-muted">Obrigatório · até 500 caracteres</span>
          </label>
        </template>
        <footer class="dialog-footer tw:sticky tw:bottom-0 tw:mt-6 tw:flex tw:flex-col-reverse tw:justify-end tw:gap-2 tw:border-t tw:border-mt-border tw:bg-mt-surface tw:pt-4 sm:tw:flex-row">
          <button type="button" class="inventory-action tw:min-h-11 tw:rounded-lg tw:border tw:border-mt-text-muted tw:px-4 tw:text-sm tw:font-semibold tw:text-mt-ink tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :disabled="archiveSaving" @click="closeDialog(archiveDialog)">Cancelar</button>
          <button type="submit" class="archive-submit tw:min-h-11 tw:rounded-lg tw:px-4 tw:text-sm tw:font-semibold tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :disabled="!archivePreview || !canArchive">{{ archiveSaving ? 'Arquivando…' : archiveReason.trim() ? 'Arquivar árvore' : 'Informe o motivo' }}</button>
        </footer>
      </form>
    </dialog>

    <dialog ref="restoreDialog" class="tw:w-[calc(100%-2rem)] tw:max-w-lg tw:rounded-2xl tw:border tw:border-mt-border tw:bg-mt-surface tw:p-0 tw:text-mt-ink tw:shadow-2xl backdrop:tw:bg-slate-950/50" aria-labelledby="restore-dialog-title" @close="onDialogClose('restore')">
      <form class="tw:p-5 sm:tw:p-7" @submit.prevent="confirmRestore">
        <h2 id="restore-dialog-title" class="tw:text-xl tw:font-bold tw:text-mt-forest">Restaurar árvore</h2>
        <p class="tw:mt-2 tw:text-sm tw:text-mt-text-muted">O mesmo registro e seu histórico serão restaurados. Serviços cancelados não serão reativados.</p>
        <p v-if="restoreTree" class="tw:mt-4 tw:rounded-lg tw:bg-mt-surface-soft tw:p-3 tw:text-sm tw:font-semibold tw:text-mt-forest">{{ restoreTree.species?.commonName || 'Espécie não identificada' }} · #{{ restoreTree.id }}</p>
        <p v-if="restoreError" class="manager-message manager-message--warning tw:mt-4 tw:rounded-lg tw:border tw:p-3 tw:text-sm" role="alert">{{ restoreError }}</p>
        <div class="tw:mt-4 tw:grid tw:gap-3 sm:tw:grid-cols-2">
          <label class="tw:text-sm tw:font-semibold tw:text-mt-ink">Latitude<input v-model="restoreLatitude" type="text" inputmode="decimal" class="theme-input tw:mt-1.5 tw:min-h-11 tw:w-full tw:rounded-lg tw:border tw:border-mt-text-muted tw:bg-mt-surface tw:px-3 tw:font-normal tw:text-mt-ink tw:focus:border-mt-forest tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" /></label>
          <label class="tw:text-sm tw:font-semibold tw:text-mt-ink">Longitude<input v-model="restoreLongitude" type="text" inputmode="decimal" class="theme-input tw:mt-1.5 tw:min-h-11 tw:w-full tw:rounded-lg tw:border tw:border-mt-text-muted tw:bg-mt-surface tw:px-3 tw:font-normal tw:text-mt-ink tw:focus:border-mt-forest tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" /></label>
        </div>
        <p class="tw:mt-2 tw:text-xs tw:text-mt-text-muted">Se o ponto estiver fora do limite municipal, ajuste as coordenadas antes de confirmar.</p>
        <div class="tw:mt-6 tw:flex tw:flex-col-reverse tw:justify-end tw:gap-2 sm:tw:flex-row">
          <button type="button" class="inventory-action tw:min-h-11 tw:rounded-lg tw:border tw:border-mt-text-muted tw:px-4 tw:text-sm tw:font-semibold tw:text-mt-ink tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :disabled="restoreSaving" @click="closeDialog(restoreDialog)">Cancelar</button>
          <button type="submit" class="restore-action tw:min-h-11 tw:rounded-lg tw:px-4 tw:text-sm tw:font-semibold tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :disabled="!canRestore">{{ restoreSaving ? 'Restaurando…' : 'Restaurar árvore' }}</button>
        </div>
      </form>
    </dialog>

    <dialog ref="locationDialog" class="tw:w-[calc(100%-2rem)] tw:max-w-lg tw:rounded-2xl tw:border tw:border-mt-border tw:bg-mt-surface tw:p-0 tw:text-mt-ink tw:shadow-2xl backdrop:tw:bg-slate-950/50" aria-labelledby="location-dialog-title" @close="onDialogClose('location')">
      <form class="tw:p-5 sm:tw:p-7" @submit.prevent="saveLocation">
        <h2 id="location-dialog-title" class="tw:text-xl tw:font-bold tw:text-mt-forest">Editar localização</h2>
        <p v-if="locationTree" class="tw:mt-2 tw:text-sm tw:text-mt-text-muted">{{ locationTree.species?.commonName || 'Espécie não identificada' }} · #{{ locationTree.id }}</p>
        <p v-if="locationError" class="manager-message manager-message--error tw:mt-4 tw:rounded-lg tw:border tw:p-3 tw:text-sm" role="alert">{{ locationError }}</p>
        <div class="tw:mt-5 tw:grid tw:gap-3 sm:tw:grid-cols-2">
          <label class="tw:text-sm tw:font-semibold tw:text-mt-ink">Latitude<input v-model="locationLatitude" type="text" inputmode="decimal" class="theme-input tw:mt-1.5 tw:min-h-11 tw:w-full tw:rounded-lg tw:border tw:border-mt-text-muted tw:bg-mt-surface tw:px-3 tw:font-normal tw:text-mt-ink tw:focus:border-mt-forest tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" /></label>
          <label class="tw:text-sm tw:font-semibold tw:text-mt-ink">Longitude<input v-model="locationLongitude" type="text" inputmode="decimal" class="theme-input tw:mt-1.5 tw:min-h-11 tw:w-full tw:rounded-lg tw:border tw:border-mt-text-muted tw:bg-mt-surface tw:px-3 tw:font-normal tw:text-mt-ink tw:focus:border-mt-forest tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" /></label>
        </div>
        <label class="tw:mt-4 tw:block tw:text-sm tw:font-semibold tw:text-mt-ink">Endereço associado<input v-model="locationAddress" maxlength="300" class="theme-input tw:mt-1.5 tw:min-h-11 tw:w-full tw:rounded-lg tw:border tw:border-mt-text-muted tw:bg-mt-surface tw:px-3 tw:font-normal tw:text-mt-ink tw:focus:border-mt-forest tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" /></label>
        <p class="tw:mt-3 tw:text-xs tw:text-mt-text-muted">A nova posição será validada no município e registrada no histórico de localização.</p>
        <div class="tw:mt-6 tw:flex tw:flex-col-reverse tw:justify-end tw:gap-2 sm:tw:flex-row">
          <button type="button" class="inventory-action tw:min-h-11 tw:rounded-lg tw:border tw:border-mt-text-muted tw:px-4 tw:text-sm tw:font-semibold tw:text-mt-ink tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :disabled="locationSaving" @click="closeDialog(locationDialog)">Cancelar</button>
          <button type="submit" class="restore-action tw:min-h-11 tw:rounded-lg tw:px-4 tw:text-sm tw:font-semibold tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :disabled="!canSaveLocation">{{ locationSaving ? 'Salvando…' : 'Salvar localização' }}</button>
        </div>
      </form>
    </dialog>
  </main>
</template>

<style scoped>
.manager-message {
  border-color: color-mix(in srgb, currentColor 36%, var(--mt-border));
  background: color-mix(in srgb, currentColor 10%, var(--mt-surface));
}

.manager-message--success {
  color: var(--mt-forest);
}

.manager-message--warning {
  color: var(--mt-status-warning);
}

.manager-message--error,
.archive-label,
.archive-action {
  color: var(--mt-status-error);
}

.history-error {
  border: 1px solid color-mix(in srgb, var(--mt-status-error) 42%, var(--mt-border));
  border-radius: 10px;
  background: color-mix(in srgb, var(--mt-status-error) 10%, var(--mt-surface));
  color: var(--mt-status-error);
  padding: 10px 12px;
}

.inventory-tag {
  border: 1px solid var(--mt-border);
  background: var(--mt-surface-soft);
  color: var(--mt-text-muted);
}

.inventory-tag--warning {
  border-color: color-mix(in srgb, var(--mt-status-warning) 42%, var(--mt-border));
  background: color-mix(in srgb, var(--mt-status-warning) 14%, var(--mt-surface));
  color: var(--mt-status-warning);
}

.inventory-tag--info {
  border-color: color-mix(in srgb, var(--mt-status-info) 42%, var(--mt-border));
  background: color-mix(in srgb, var(--mt-status-info) 14%, var(--mt-surface));
  color: var(--mt-status-info);
}

.inventory-tag--success {
  border-color: color-mix(in srgb, var(--mt-status-success) 42%, var(--mt-border));
  background: color-mix(in srgb, var(--mt-status-success) 14%, var(--mt-surface));
  color: var(--mt-forest);
}

.inventory-action,
.dialog-close {
  color: var(--mt-ink);
}

.inventory-action:hover,
.dialog-close:hover {
  background: var(--mt-surface-soft);
}

.archive-action {
  border-color: var(--mt-status-error);
  background: var(--mt-surface);
}

.archive-action:hover {
  background: color-mix(in srgb, var(--mt-status-error) 10%, var(--mt-surface));
}

.archive-icon {
  background: color-mix(in srgb, var(--mt-status-error) 14%, var(--mt-surface));
  color: var(--mt-status-error);
}

.archive-submit {
  border: 1px solid var(--mt-status-error);
  background: var(--mt-status-error);
  color: var(--mt-canvas);
}

.archive-submit:hover:not(:disabled) {
  filter: brightness(0.92);
}

.restore-action {
  border: 1px solid var(--mt-forest);
  background: var(--mt-forest);
  color: var(--mt-canvas);
}

.restore-action:hover:not(:disabled) {
  filter: brightness(0.92);
}

.archive-submit:disabled,
.restore-action:disabled {
  border-color: var(--mt-border);
  background: var(--mt-surface-soft);
  color: var(--mt-text-muted);
  cursor: not-allowed;
}

.manager-trees-page :is(button, input, textarea):focus-visible {
  outline: 2px solid var(--mt-forest);
  outline-offset: 2px;
}

.archive-dialog {
  position: fixed;
  top: 1rem;
  right: 1rem;
  bottom: 1rem;
  left: auto;
  width: min(28rem, calc(100vw - 2rem));
  max-width: none;
  max-height: calc(100dvh - 2rem);
  margin: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  border-radius: 1.5rem;
  opacity: 0;
  transform: translateX(1rem);
  transition: opacity 180ms ease, transform 180ms ease;
}

.archive-dialog[open] {
  opacity: 1;
  transform: translateX(0);
}

.archive-dialog::backdrop {
  background: rgb(15 23 42 / 42%);
  backdrop-filter: blur(2px);
}

@media (max-width: 640px) {
  .archive-dialog {
    top: auto;
    right: 0;
    bottom: 0;
    left: 0;
    width: 100%;
    max-height: min(86dvh, 48rem);
    padding-bottom: env(safe-area-inset-bottom, 0px);
    border-radius: 1.5rem 1.5rem 0 0;
    transform: translateY(1rem);
  }
}

@media (prefers-reduced-motion: reduce) {
  .archive-dialog {
    transition: none;
  }
}
</style>

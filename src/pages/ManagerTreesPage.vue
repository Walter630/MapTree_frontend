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
import { queueTreeMapMutation } from '@/utils/treeMapMutations'

const PAGE_SIZE = 50
const filters: Array<{ value: ManagedTreeStatus; label: string }> = [
  { value: 'ACTIVE', label: 'Ativas' },
  { value: 'ARCHIVED', label: 'Arquivadas' },
  { value: 'INSPECTION_PENDING', label: 'Vistoria pendente' },
]

const route = useRoute()
const router = useRouter()
const status = ref<ManagedTreeStatus>('ACTIVE')
const search = ref('')
const page = ref(1)
const items = ref<ManagedTreeRecord[]>([])
const total = ref(0)
const loading = ref(true)
const errorMessage = ref('')
const successMessage = ref('')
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

async function load() {
  loading.value = true
  errorMessage.value = ''
  try {
    const { data } = await apiConnect.get<ManagedTreeListResponse>('/trees/inventory/manage', {
      params: { status: status.value, query: search.value.trim(), page: page.value, limit: PAGE_SIZE },
    })
    items.value = data.items
    total.value = data.total
    page.value = data.page
  } catch (error) {
    errorMessage.value = apiMessage(error, 'Não foi possível carregar o inventário. Tente novamente.')
  } finally {
    loading.value = false
  }
}

function changeFilter(nextStatus: ManagedTreeStatus) {
  if (status.value === nextStatus) return
  status.value = nextStatus
  page.value = 1
  void load()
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
  await load()
  const archiveTreeId = route.query.archiveTreeId
  if (typeof archiveTreeId !== 'string' || !archiveTreeId) return
  try {
    await openArchive(archiveTreeId)
  } finally {
    await router.replace({ name: 'ManagerTrees' })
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
          <p class="tw:text-sm tw:font-semibold tw:uppercase tw:tracking-wide tw:text-mt-forest">Inventário da empresa</p>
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

      <div class="tw:mt-7 tw:rounded-2xl tw:border tw:border-mt-border tw:bg-mt-surface tw:p-4 tw:shadow-sm sm:tw:p-6">
        <div class="tw:flex tw:flex-col tw:gap-4 lg:tw:flex-row lg:tw:items-end lg:tw:justify-between">
          <label class="tw:block tw:w-full lg:tw:max-w-xl">
            <span class="tw:text-sm tw:font-semibold tw:text-mt-ink">Buscar no inventário</span>
            <span class="tw:sr-only">por código, espécie ou endereço</span>
            <input v-model="search" type="search" autocomplete="off" placeholder="Código, espécie ou endereço" class="tw:mt-1.5 tw:min-h-12 tw:w-full tw:rounded-lg tw:border tw:border-mt-text-muted tw:bg-mt-surface tw:px-3 tw:text-sm tw:text-mt-ink tw:placeholder:text-mt-text-muted tw:outline-none tw:focus:border-mt-forest tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" @input="scheduleSearch" />
          </label>
          <div class="tw:flex tw:flex-wrap tw:gap-2" role="group" aria-label="Filtrar árvores">
            <button v-for="filter in filters" :key="filter.value" type="button" class="tw:min-h-10 tw:rounded-full tw:border tw:px-4 tw:text-sm tw:font-semibold tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-mt-forest" :class="status === filter.value ? 'tw:border-mt-forest tw:bg-mt-forest tw:text-mt-canvas' : 'tw:border-mt-text-muted tw:bg-mt-surface tw:text-mt-text-muted tw:hover:bg-mt-surface-soft'" :aria-pressed="status === filter.value" @click="changeFilter(filter.value)">{{ filter.label }}</button>
          </div>
        </div>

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
                <h2 class="tw:font-semibold tw:text-mt-forest">{{ tree.species?.commonName || 'Espécie não identificada' }}</h2>
                <span class="inventory-tag tw:rounded-full tw:px-2.5 tw:py-1 tw:text-xs tw:font-medium">#{{ tree.id }}</span>
                <span v-if="tree.archivedAt" class="inventory-tag inventory-tag--warning tw:rounded-full tw:px-2.5 tw:py-1 tw:text-xs tw:font-semibold">Arquivada</span>
                <span v-else-if="tree.inspectionPending" class="inventory-tag inventory-tag--info tw:rounded-full tw:px-2.5 tw:py-1 tw:text-xs tw:font-semibold">Vistoria pendente</span>
                <span v-else class="inventory-tag inventory-tag--success tw:rounded-full tw:px-2.5 tw:py-1 tw:text-xs tw:font-semibold">Ativa</span>
              </div>
              <p v-if="tree.species?.scientificName" class="tw:mt-1 tw:text-sm tw:italic tw:text-mt-text-muted">{{ tree.species.scientificName }}</p>
              <p class="tw:mt-2 tw:text-sm tw:text-mt-ink">{{ tree.address || 'Endereço não informado' }}</p>
              <p class="tw:mt-1 tw:text-xs tw:text-mt-text-muted">{{ formatPoint(tree) }} <span v-if="tree.archivedAt"> · arquivada em {{ new Date(tree.archivedAt).toLocaleDateString('pt-BR') }}</span></p>
            </div>
            <div class="tw:flex tw:flex-wrap tw:gap-2 lg:tw:shrink-0">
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

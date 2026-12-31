<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from 'vue'
import * as L from 'leaflet'
import TreeSpeciesPicker, { type TreeSpeciesOption } from '@/components/shared/TreeSpeciesPicker.vue'
import AdminMunicipalityPicker, { type AdminMunicipalitySelection } from '@/components/shared/AdminMunicipalityPicker.vue'
import type { TreeRegistrationFormat } from '@/utils/treeRegistrationFormat'

export interface TreeRegistrationDraft {
  speciesId: string
  status: string
  latitude: string
  longitude: string
  height: string
  canopyWidth: string
  age: string
  vigor: string
}

interface CardStatus {
  title: string
  detail?: string
  tone: 'info' | 'success' | 'warning' | 'error'
  icon: string
  action?: 'species' | 'boundary' | 'configure-municipality' | 'retry'
}

const props = defineProps<{
  map: L.Map | null
  point: { lat: number; lng: number } | null
  format: TreeRegistrationFormat
  draft: TreeRegistrationDraft
  species: TreeSpeciesOption[]
  speciesLoading: boolean
  speciesError: string
  speciesPrompt: boolean
  outsideBoundary: boolean
  canCreateSpecies: boolean
  status: CardStatus
  saving: boolean
  disabled: boolean
  canSave: boolean
  isMobile: boolean
  sessionCount: number
  municipalityName: string
  isAdmin: boolean
  tutorialPractice: boolean
  tutorialOpen: boolean
  tutorialSteps: Array<{ title: string; detail: string; icon: string }>
  tutorialStep: number
  tutorialHeaderHint: boolean
  saveError: string
  definitiveSaveError: string
}>()

const emit = defineEmits<{
  'update:format': [format: TreeRegistrationFormat]
  'update:draft': [draft: TreeRegistrationDraft]
  save: []
  retry: []
  cancel: []
  tutorial: []
  'finish-tutorial': []
  'reload-species': []
  'reload-boundary': []
  'configure-municipality': []
  'species-created': [species: TreeSpeciesOption]
  'update:municipality': [value: AdminMunicipalitySelection | null]
}>()

const card = ref<HTMLElement | { $el?: HTMLElement } | null>(null)
const speciesMenuOpen = ref(false)
const bottomSheet = ref(false)
const positionStyle = ref<Record<string, string>>({ left: '16px', top: '180px' })
let resizeObserver: ResizeObserver | null = null
let measureFrame = 0
let observedSpeciesMenu: Element | null = null
let lastPanSignature = ''
let lastProtectedPanSignature = ''
let observersActive = false

function cardElement(): HTMLElement | null {
  const value = card.value
  if (!value) return null
  if (value instanceof HTMLElement) return value
  return value.$el ?? null
}

function protectedMapControls(root: HTMLElement): HTMLElement[] {
  const controls = new Set([
    ...Array.from(
      root.querySelectorAll<HTMLElement>(
      '.top-search-bar, .map-area-banner, .main-filter-bar, .floating-actions-right',
      ),
    ),
    ...Array.from(document.querySelectorAll<HTMLElement>('.v-app-bar')),
  ])
  return Array.from(controls).filter((element) => {
    const style = window.getComputedStyle(element)
    const rect = element.getBoundingClientRect()
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
  })
}

function overlapsControl(
  position: { left: number; top: number; width: number; height: number },
  controls: Array<{ left: number; top: number; right: number; bottom: number }>,
) {
  return controls.some((control) =>
    position.left < control.right + 8 &&
    position.left + position.width > control.left - 8 &&
    position.top < control.bottom + 8 &&
    position.top + position.height > control.top - 8,
  )
}

const formatLabel = computed(() => props.format === 'quick' ? 'Rápido' : 'Completo')
const maxPlantingYear = new Date().getFullYear()

function updateDraft<K extends keyof TreeRegistrationDraft>(key: K, value: TreeRegistrationDraft[K]) {
  emit('update:draft', { ...props.draft, [key]: value })
}

function updateFormat(value: unknown) {
  if (value === 'quick' || value === 'complete') emit('update:format', value)
}

function measure() {
  const map = props.map
  const point = props.point
  const element = cardElement()
  if (!map || !element || !map.getContainer().isConnected) return

  const root = map.getContainer().closest<HTMLElement>('.map-root')
  if (!root) return
  const rootRect = root.getBoundingClientRect()
  const mapRect = map.getContainer().getBoundingClientRect()
  const viewportHeight = Math.max(320, window.visualViewport?.height ?? window.innerHeight)
  const viewportWidth = Math.max(280, window.visualViewport?.width ?? window.innerWidth)
  const isNarrow = props.isMobile || viewportWidth <= 700
  const mobileQuickRightReserve = isNarrow && props.format === 'quick' ? 84 : 16
  const width = Math.min(
    props.format === 'complete' ? 440 : 360,
    rootRect.width - (isNarrow ? mobileQuickRightReserve : 24),
  )
  const naturalHeight = Math.max(element.scrollHeight, element.getBoundingClientRect().height)
  const pointPosition = point
    ? map.latLngToContainerPoint([point.lat, point.lng])
    : null
  const pointX = pointPosition ? mapRect.left - rootRect.left + pointPosition.x : rootRect.width / 2
  const pointY = pointPosition ? mapRect.top - rootRect.top + pointPosition.y : Math.min(210, rootRect.height * 0.28)
  const availableAbove = pointY - 24
  const availableBelow = rootRect.height - pointY - 24
  const tallestSide = Math.max(availableAbove, availableBelow)
  const shouldUseSheet = Boolean(
    isNarrow && props.format === 'complete' && point && naturalHeight > tallestSide,
  )
  bottomSheet.value = shouldUseSheet

  if (shouldUseSheet) {
    const sheetHeight = Math.min(viewportHeight * 0.64, 560)
    positionStyle.value = {
      position: 'fixed',
      left: `${Math.max(0, rootRect.left)}px`,
      top: 'auto',
      bottom: '0px',
      width: `${Math.min(viewportWidth, rootRect.width)}px`,
      maxHeight: `${sheetHeight}px`,
    }
    const pointSafeY = rootRect.height - sheetHeight - 48
    if (point && pointY > pointSafeY + 2) {
      const signature = `${point.lat.toFixed(6)}:${point.lng.toFixed(6)}:${Math.round(sheetHeight)}:${Math.round(pointSafeY)}`
      if (signature !== lastPanSignature) {
        lastPanSignature = signature
        map.panBy([0, Math.round(pointY - pointSafeY)], { animate: false })
      }
    } else {
      lastPanSignature = ''
    }
    return
  }

  let maxHeight = Math.max(240, Math.min(viewportHeight - 24, viewportHeight * (isNarrow ? 0.62 : 0.7)))
  let height = Math.min(naturalHeight, maxHeight)
  const controls = protectedMapControls(root).map((element) => {
    const rect = element.getBoundingClientRect()
    return {
      left: rect.left - rootRect.left,
      top: rect.top - rootRect.top,
      right: rect.right - rootRect.left,
      bottom: rect.bottom - rootRect.top,
    }
  })
  const left = pointX + 22 + width <= rootRect.width - 8
    ? pointX + 22
    : Math.max(8, pointX - width - 22)
  let candidates = [
    { left, top: pointY - height - 20, side: 'above' as const },
    { left, top: pointY + 26, side: 'below' as const },
  ].map((candidate) => ({
    ...candidate,
    fits: candidate.top >= 8 && candidate.top + height <= rootRect.height - 8,
    overlaps: overlapsControl({ ...candidate, width, height }, controls),
  }))
  let chosen = candidates.find((candidate) => candidate.fits && !candidate.overlaps)
  const preferredSide = pointY > height + 28 ? 'above' : 'below'
  if (
    isNarrow &&
    props.format === 'quick' &&
    point &&
    (!candidates[0]?.fits || candidates[0]?.overlaps)
  ) {
    const belowTop = pointY + 26
    const availableBelow = rootRect.height - 8 - belowTop
    const compactHeight = Math.min(maxHeight, availableBelow)
    if (
      compactHeight >= 240 &&
      !overlapsControl({ left, top: belowTop, width, height: compactHeight }, controls)
    ) {
      maxHeight = compactHeight
      height = Math.min(naturalHeight, maxHeight)
      candidates = [
        { left, top: belowTop, side: 'below' as const, fits: true, overlaps: false },
        ...candidates.filter((candidate) => candidate.side !== 'below'),
      ]
      chosen = candidates[0]
    }
  }
  const collisionFreeCandidate = chosen
  if (!collisionFreeCandidate && isNarrow && props.format === 'quick' && point) {
    const topControlsBottom = controls
      .filter((control) => control.left < left + width && control.right > left && control.bottom <= pointY)
      .reduce((bottom, control) => Math.max(bottom, control.bottom), 0)
    const requiredPointY = topControlsBottom + height + 28
    const signature = `${point.lat.toFixed(6)}:${point.lng.toFixed(6)}:${Math.round(requiredPointY)}:${Math.round(height)}`
    if (
      requiredPointY <= rootRect.height - 24 &&
      pointY < requiredPointY - 2 &&
      signature !== lastProtectedPanSignature
    ) {
      lastProtectedPanSignature = signature
      map.panBy([0, Math.round(pointY - requiredPointY)], { animate: false })
      return
    }
  }
  if (collisionFreeCandidate) lastProtectedPanSignature = ''
  chosen ??= candidates.find((candidate) =>
    candidate.fits && !candidate.overlaps && candidate.side === preferredSide,
  ) ?? candidates.find((candidate) => candidate.fits && !candidate.overlaps)
    ?? candidates.find((candidate) => candidate.fits)
    ?? candidates.reduce((best, candidate) => candidate.overlaps ? best : candidate, candidates[0]!)
  const top = Math.max(8, Math.min(chosen.top, rootRect.height - height - 8))
  positionStyle.value = {
    position: 'absolute',
    left: `${chosen.left}px`,
    top: `${top}px`,
    bottom: 'auto',
    width: `${width}px`,
    maxHeight: `${maxHeight}px`,
  }
  lastPanSignature = ''
}

function scheduleMeasure() {
  if (measureFrame) cancelAnimationFrame(measureFrame)
  measureFrame = requestAnimationFrame(() => {
    measureFrame = 0
    measure()
  })
}

function observeSpeciesMenu() {
  const menu = document.querySelector('.quick-tree-species-menu')
  if (!resizeObserver || menu === observedSpeciesMenu) return
  if (observedSpeciesMenu) resizeObserver.unobserve(observedSpeciesMenu)
  observedSpeciesMenu = menu
  if (menu) resizeObserver.observe(menu)
}

function observeMapControls() {
  if (!resizeObserver) return
  const root = props.map?.getContainer().closest<HTMLElement>('.map-root')
  if (!root) return
  for (const element of protectedMapControls(root)) resizeObserver.observe(element)
}

function onMapLayoutChange() {
  scheduleMeasure()
}

watch(
  () => [props.point?.lat, props.point?.lng, props.format, props.isMobile],
  async () => {
    await nextTick()
    scheduleMeasure()
    if (props.format === 'complete') {
      speciesMenuOpen.value = false
    } else if (props.point && !props.draft.speciesId && !props.tutorialPractice) {
      speciesMenuOpen.value = true
    }
  },
)

watch(() => props.draft.speciesId, (value) => {
  if (value) speciesMenuOpen.value = false
  scheduleMeasure()
})

watch(() => props.tutorialStep, scheduleMeasure)
watch(speciesMenuOpen, async () => {
  await nextTick()
  observeSpeciesMenu()
  scheduleMeasure()
})

function startObservers() {
  if (observersActive) return
  observersActive = true
  resizeObserver = new ResizeObserver(scheduleMeasure)
  if (cardElement()) resizeObserver.observe(cardElement()!)
  observeMapControls()
  observeSpeciesMenu()
  window.addEventListener('resize', scheduleMeasure)
  window.visualViewport?.addEventListener('resize', scheduleMeasure)
  window.visualViewport?.addEventListener('scroll', scheduleMeasure)
  props.map?.on('moveend zoomend resize', onMapLayoutChange)
  scheduleMeasure()
  if (props.point && props.format === 'quick' && !props.draft.speciesId && !props.tutorialPractice) {
    void nextTick(() => { speciesMenuOpen.value = true })
  }
}

function stopObservers() {
  if (!observersActive) return
  observersActive = false
  resizeObserver?.disconnect()
  resizeObserver = null
  observedSpeciesMenu = null
  window.removeEventListener('resize', scheduleMeasure)
  window.visualViewport?.removeEventListener('resize', scheduleMeasure)
  window.visualViewport?.removeEventListener('scroll', scheduleMeasure)
  props.map?.off('moveend zoomend resize', onMapLayoutChange)
  if (measureFrame) cancelAnimationFrame(measureFrame)
  measureFrame = 0
}

onMounted(startObservers)
onActivated(startObservers)
onDeactivated(stopObservers)
onUnmounted(() => {
  stopObservers()
})
</script>

<template>
  <v-card
    ref="card"
    class="tree-registration-bar tw:flex tw:flex-col tw:overflow-y-auto tw:rounded-2xl tw:border tw:border-mt-border tw:bg-mt-surface tw:text-mt-forest tw:shadow-xl"
    :class="{
      'tree-registration-bar--mobile': isMobile,
      'tree-registration-bar--bottom-sheet': bottomSheet,
      'tree-registration-bar--complete': format === 'complete',
      'tree-registration-bar--tutorial': tutorialPractice,
    }"
    :style="positionStyle"
    elevation="8"
    role="region"
    aria-label="Cadastro de árvores pelo mapa"
    data-testid="tree-registration-bar"
  >
    <header class="tree-registration-bar__header" data-testid="quick-tree-panel-header">
      <v-avatar class="tree-registration-bar__avatar" rounded="lg" size="40">
        <v-icon icon="mdi-tree" />
      </v-avatar>
      <div class="tree-registration-bar__heading">
        <strong>Nova árvore</strong>
        <p class="tree-registration-bar__area" data-testid="quick-tree-boundary-status">
          {{ municipalityName ? `Área permitida: ${municipalityName}` : 'Localização pelo ponto marcado' }}
        </p>
      </div>
      <v-chip size="x-small" variant="tonal" color="green-darken-2" class="tree-registration-bar__format">
        {{ formatLabel }}
      </v-chip>
      <v-btn icon variant="text" size="small" aria-label="Como cadastrar" @click="emit('tutorial')">
        <v-icon icon="mdi-help-circle-outline" />
      </v-btn>
      <v-btn
        class="tree-registration-bar__close"
        icon
        variant="tonal"
        color="error"
        size="small"
        aria-label="Cancelar cadastro"
        data-testid="exit-tree-registration"
        :disabled="disabled"
        @click="emit('cancel')"
      >
        <v-icon icon="mdi-close" />
      </v-btn>
      <div
        v-if="tutorialOpen && tutorialHeaderHint"
        class="tree-registration-bar__tutorial-hint"
        data-testid="quick-tree-tutorial-header-hint"
        role="status"
      >
        <strong>{{ tutorialSteps[tutorialStep]?.title }}</strong>
        <span>{{ tutorialSteps[tutorialStep]?.detail }}</span>
      </div>
    </header>

    <form class="tree-registration-bar__body" @submit.prevent="emit('save')">
      <AdminMunicipalityPicker
        v-if="isAdmin && !tutorialPractice"
        compact
        @update:municipality="emit('update:municipality', $event)"
      />

      <div v-if="!tutorialPractice" class="tree-registration-format" data-testid="tree-registration-format-card">
        <span>Como deseja cadastrar?</span>
        <v-btn-toggle
          :model-value="format"
          mandatory
          divided
          color="green-darken-2"
          class="tree-registration-format__toggle"
          aria-label="Formato do cadastro de árvore"
          :disabled="disabled"
          @update:model-value="updateFormat"
        >
          <v-btn
            value="quick"
            data-testid="tree-format-quick"
            :aria-pressed="format === 'quick'"
            :disabled="disabled"
          >Rápido</v-btn>
          <v-btn
            value="complete"
            data-testid="tree-format-complete"
            :aria-pressed="format === 'complete'"
            :disabled="disabled"
          >Completo</v-btn>
        </v-btn-toggle>
      </div>

      <div v-if="point" class="tree-registration-point-summary" data-testid="quick-tree-point-summary">
        <v-icon size="18" icon="mdi-map-marker-check-outline" />
        <span>{{ format === 'quick' ? 'Ponto marcado. A árvore ainda não foi salva.' : 'Confira ou ajuste as coordenadas' }}</span>
      </div>

      <TreeSpeciesPicker
        :model-value="draft.speciesId"
        :menu="speciesMenuOpen"
        :items="species"
        :label="format === 'quick' ? 'Espécie da árvore' : 'Espécie da árvore *'"
        :loading="speciesLoading"
        :disabled="disabled"
        :can-create="canCreateSpecies"
        :required="true"
        :hint="format === 'quick' ? 'Pesquise pelo nome popular ou científico.' : 'Selecione uma espécie para continuar.'"
        :no-data-text="speciesLoading
          ? 'Carregando espécies…'
          : speciesError
            ? 'Não foi possível carregar as espécies.'
            : species.length === 0 && canCreateSpecies
              ? 'Nenhuma espécie cadastrada. Use Cadastrar espécie para incluir a primeira.'
              : species.length === 0
                ? 'Nenhuma espécie cadastrada. Peça ao gestor para incluir uma.'
                : 'Nenhuma espécie encontrada.'"
        :error-messages="speciesPrompt ? ['Escolha uma espécie para começar.'] : undefined"
        :menu-props="{ contentClass: 'quick-tree-species-menu', zIndex: 3300, maxHeight: 360 }"
        :test-id="format === 'quick' ? 'quick-tree-species' : 'complete-tree-species'"
        class="tree-registration-species-picker"
        @update:model-value="updateDraft('speciesId', $event)"
        @update:menu="speciesMenuOpen = $event; scheduleMeasure()"
        @species-created="emit('species-created', $event)"
      />

      <template v-if="format === 'complete'">
        <div class="tree-registration-grid">
          <v-select
            :model-value="draft.status"
            :items="[
              { title: 'Normal', value: 'NORMAL' },
              { title: 'Precisa de poda', value: 'TO_PRUNE' },
              { title: 'Em observação', value: 'UNDER_OBSERVATION' },
            ]"
            label="Status inicial"
            variant="outlined"
            density="compact"
            data-testid="complete-tree-status"
            @update:model-value="updateDraft('status', String($event))"
          />
          <v-select
            :model-value="draft.vigor"
            :items="[
              { title: 'Bom', value: 'GOOD' },
              { title: 'Excelente', value: 'EXCELLENT' },
              { title: 'Debilitado', value: 'POOR' },
            ]"
            label="Saúde da árvore"
            variant="outlined"
            density="compact"
            data-testid="complete-tree-health"
            @update:model-value="updateDraft('vigor', String($event))"
          />
        </div>

        <div class="tree-registration-grid">
          <v-text-field
            :model-value="draft.latitude"
            label="Latitude"
            type="number"
            step="any"
            variant="outlined"
            density="compact"
            data-testid="complete-tree-latitude"
            @update:model-value="updateDraft('latitude', String($event ?? ''))"
          />
          <v-text-field
            :model-value="draft.longitude"
            label="Longitude"
            type="number"
            step="any"
            variant="outlined"
            density="compact"
            data-testid="complete-tree-longitude"
            @update:model-value="updateDraft('longitude', String($event ?? ''))"
          />
        </div>

        <div class="tree-registration-grid">
          <v-text-field
            :model-value="draft.height"
            label="Altura medida"
            suffix="m"
            inputmode="decimal"
            variant="outlined"
            density="compact"
            hint="Ex.: 5,2"
            persistent-hint
            data-testid="initial-height"
            @update:model-value="updateDraft('height', String($event ?? ''))"
          />
          <v-text-field
            :model-value="draft.canopyWidth"
            label="Largura da copa"
            suffix="m"
            inputmode="decimal"
            variant="outlined"
            density="compact"
            hint="Ex.: 2,4"
            persistent-hint
            data-testid="initial-canopy-width"
            @update:model-value="updateDraft('canopyWidth', String($event ?? ''))"
          />
        </div>

        <v-text-field
          :model-value="draft.age"
          label="Ano aproximado de plantio"
          type="number"
          min="1900"
          :max="maxPlantingYear"
          variant="outlined"
          density="compact"
          data-testid="complete-tree-planting-year"
          @update:model-value="updateDraft('age', String($event ?? ''))"
        />
      </template>

      <div
        class="tree-registration-bar__status"
        :class="`tree-registration-bar__status--${status.tone}`"
        :data-testid="status.action === 'retry' ? 'quick-tree-save-error' : outsideBoundary ? 'quick-tree-outside-boundary' : 'quick-tree-notice'"
        :role="status.tone === 'error' ? 'alert' : 'status'"
        aria-live="polite"
      >
        <v-icon class="tree-registration-bar__status-icon" :icon="status.icon" />
        <div class="tree-registration-bar__status-copy">
          <strong>{{ status.title }}</strong>
          <span v-if="status.detail">{{ status.detail }}</span>
          <span v-if="saveError && status.action === 'retry'">{{ saveError }}</span>
          <span v-if="definitiveSaveError">{{ definitiveSaveError }}</span>
        </div>
        <v-btn v-if="status.action === 'retry'" size="small" variant="tonal" color="error" :loading="saving" @click="emit('retry')">
          Tentar novamente
        </v-btn>
        <v-btn v-else-if="status.action === 'species'" size="small" variant="text" :loading="speciesLoading" @click="emit('reload-species')">
          Recarregar espécies
        </v-btn>
        <v-btn v-else-if="status.action === 'boundary'" size="small" variant="text" @click="emit('reload-boundary')">
          Recarregar limite
        </v-btn>
        <v-btn v-else-if="status.action === 'configure-municipality'" size="small" variant="tonal" color="error" prepend-icon="mdi-map-marker-radius-outline" @click="emit('configure-municipality')">
          Configurar município
        </v-btn>
        <v-progress-linear v-if="saving" class="tree-registration-bar__progress" color="success" indeterminate />
      </div>

      <div class="tree-registration-bar__actions">
        <v-btn
          v-if="tutorialPractice && tutorialStep === 4"
          block
          type="button"
          color="success"
          variant="flat"
          prepend-icon="mdi-check-circle-outline"
          data-testid="quick-tree-complete"
          @click="emit('finish-tutorial')"
        >Concluir</v-btn>
        <v-btn
          v-else
          block
          type="submit"
          color="success"
          variant="flat"
          prepend-icon="mdi-content-save-check-outline"
          :disabled="!canSave || saving"
          :loading="saving"
          data-testid="quick-tree-save"
        >Salvar árvore</v-btn>
      </div>
    </form>
  </v-card>
</template>

<style scoped>
.tree-registration-bar {
  z-index: 1200;
  display: flex;
  flex-direction: column;
  overflow: auto;
  padding: 0 16px 14px;
  border: 1px solid var(--mt-border);
  border-radius: 18px;
  background: var(--mt-surface);
  color: var(--mt-forest);
  box-shadow: 0 10px 30px rgba(24, 38, 29, 0.2);
  overscroll-behavior: contain;
}

.tree-registration-bar__header {
  position: sticky;
  top: 0;
  z-index: 3;
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) auto 40px 44px;
  align-items: center;
  gap: 6px;
  min-height: 68px;
  padding: 8px 0;
  border-bottom: 1px solid var(--mt-border);
  background: var(--mt-surface);
}

.tree-registration-bar__avatar { background: var(--mt-green); color: var(--mt-surface); }
.tree-registration-bar__heading { min-width: 0; }
.tree-registration-bar__heading strong { display: block; color: var(--mt-forest); font-size: 1rem; line-height: 1.25; }
.tree-registration-bar__area { overflow: hidden; margin: 3px 0 0; color: var(--mt-text-muted); font-size: 0.75rem; text-overflow: ellipsis; white-space: nowrap; }
.tree-registration-bar__format { justify-self: end; }
.tree-registration-bar__close { width: 44px; height: 44px; border: 1px solid color-mix(in srgb, var(--mt-status-error) 38%, transparent); border-radius: 50%; }
.tree-registration-bar__tutorial-hint { display: grid; grid-column: 1 / -1; gap: 3px; padding: 9px 11px; border-inline-start: 4px solid var(--mt-focus); border-radius: 10px; background: var(--mt-surface-soft); }
.tree-registration-bar__tutorial-hint strong { font-size: 0.82rem; }
.tree-registration-bar__tutorial-hint span { color: var(--mt-text-muted); font-size: 0.75rem; line-height: 1.4; }
.tree-registration-bar__body { display: flex; flex-direction: column; gap: 10px; padding-top: 12px; }
.tree-registration-format { display: grid; gap: 5px; color: var(--mt-text-muted); font-size: 0.76rem; font-weight: 600; }
.tree-registration-format__toggle { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); width: 100%; }
.tree-registration-format__toggle :deep(.v-btn) { min-height: 42px; color: var(--mt-forest); font-size: 0.82rem; font-weight: 700; text-transform: none; }
.tree-registration-format__toggle :deep(.v-btn--active) { background: color-mix(in srgb, var(--mt-green) 14%, var(--mt-surface)); }
.tree-registration-point-summary { display: flex; align-items: center; gap: 8px; margin: 0; padding: 9px 10px; border-radius: 10px; background: var(--mt-surface-soft); color: var(--mt-forest); font-size: 0.8rem; }
.tree-registration-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.tree-registration-bar__status { position: relative; display: flex; align-items: flex-start; gap: 9px; padding: 10px; border: 1px solid var(--mt-border); border-inline-start: 4px solid var(--mt-status-info); border-radius: 11px; background: color-mix(in srgb, var(--mt-status-info) 8%, var(--mt-surface)); }
.tree-registration-bar__status-icon { flex: 0 0 auto; margin-top: 2px; color: var(--mt-status-info); }
.tree-registration-bar__status-copy { display: flex; flex: 1; flex-direction: column; gap: 3px; min-width: 0; }
.tree-registration-bar__status-copy strong { color: var(--mt-forest); font-size: 0.82rem; line-height: 1.35; }
.tree-registration-bar__status-copy span { color: var(--mt-text-muted); font-size: 0.74rem; line-height: 1.35; }
.tree-registration-bar__status--warning { border-inline-start-color: var(--mt-status-warning); background: color-mix(in srgb, var(--mt-status-warning) 9%, var(--mt-surface)); }
.tree-registration-bar__status--error { border-inline-start-color: var(--mt-status-error); background: color-mix(in srgb, var(--mt-status-error) 8%, var(--mt-surface)); }
.tree-registration-bar__status--success { border-inline-start-color: var(--mt-status-success); background: color-mix(in srgb, var(--mt-status-success) 8%, var(--mt-surface)); }
.tree-registration-bar__progress { position: absolute; right: 0; bottom: 0; left: 0; }
.tree-registration-bar__actions { position: sticky; bottom: -14px; display: grid; grid-template-columns: 1fr; margin: 0 -2px -14px; padding: 10px 2px 14px; background: var(--mt-surface); }
.tree-registration-bar__actions :deep(.v-btn) { min-height: 48px; border-radius: 10px; color: var(--mt-forest); font-weight: 700; letter-spacing: 0; text-transform: none; }
.tree-registration-bar__actions :deep(.v-btn--variant-flat) { background: var(--mt-green); color: var(--mt-surface); }
.tree-registration-bar__close:focus-visible, .tree-registration-bar__actions :deep(.v-btn:focus-visible) { outline: 3px solid var(--mt-focus); outline-offset: 2px; }

@media (max-width: 768px) {
  .tree-registration-bar { max-width: calc(100vw - 16px); border-radius: 16px; }
  .tree-registration-bar--bottom-sheet { left: 0 !important; right: 0; width: 100vw !important; max-width: 100vw; padding-bottom: calc(14px + env(safe-area-inset-bottom)); border-radius: 20px 20px 0 0; }
  .tree-registration-bar__header { grid-template-columns: 40px minmax(0, 1fr) 40px 44px; min-height: 64px; }
  .tree-registration-bar__format, .tree-registration-bar__area { display: none; }
  .tree-registration-bar__body { gap: 9px; }
  .tree-registration-grid { gap: 6px; }
  .tree-registration-bar__actions { bottom: calc(-14px - env(safe-area-inset-bottom)); padding-bottom: calc(14px + env(safe-area-inset-bottom)); }
}

@media (prefers-reduced-motion: reduce) {
  .tree-registration-bar { scroll-behavior: auto; }
}
</style>

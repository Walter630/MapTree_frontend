<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import * as L from 'leaflet'
import { HeatLayer } from 'leaflet.heat'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster'
import 'leaflet.markercluster/dist/MarkerCluster.css'
import 'leaflet.markercluster/dist/MarkerCluster.Default.css'
import { speciesIcon } from '@/utils/speciesDisplay'
import { useAppStore } from '@/stores/app'
import { buildTreeDensityCells, isValidGeoPoint } from '@/utils/treeDensity'
import { buildTreePopup, TREE_TONE_COLORS, type TreeTone } from '@/utils/treePopup'
import { createTreeClusterIcon, createTreeSpeciesMarkerIcon } from '@/utils/treeMarkerIcons'
import { useTreeMarkerPreference } from '@/utils/treeMarkerPreference'

interface DashboardTree {
  id: string
  latitude?: number
  longitude?: number
  lat?: number
  lng?: number
  status: string
  source?: string | null
  species?: { commonName?: string; scientificName?: string }
}
const props = withDefaults(
  defineProps<{
    trees?: DashboardTree[]
    priorityIds?: string[]
    loading?: boolean
    failed?: boolean
  }>(),
  { trees: () => [], priorityIds: () => [] },
)
const emit = defineEmits<{ 'select-trees': [ids: string[]] }>()
const appStore = useAppStore()
const markerSizePreference = useTreeMarkerPreference(
  computed(() => appStore.user?.id ?? null),
)
const markerSize = markerSizePreference.size
const container = ref<HTMLElement>()
const mode = ref<'priority' | 'density'>('priority')
const validTrees = computed(() => {
  const seenIds = new Set<string>()
  return props.trees.filter((tree) => {
    if (!isValidGeoPoint(tree.latitude ?? tree.lat, tree.longitude ?? tree.lng)) return false
    if (seenIds.has(tree.id)) return false
    seenIds.add(tree.id)
    return true
  })
})
const prioritySet = computed(() => new Set(props.priorityIds))
const priorities = computed(() => validTrees.value.filter((tree) => prioritySet.value.has(tree.id)))
const displayedTrees = computed(() =>
  mode.value === 'priority' ? priorities.value : validTrees.value,
)
const displayedIncludesBaseMapTree = computed(() =>
  displayedTrees.value.some((tree) => tree.source === 'MAPTREE'),
)
const sectors = computed(
  () =>
    buildTreeDensityCells(
      priorities.value.map((tree) => ({
        latitude: tree.latitude ?? tree.lat!,
        longitude: tree.longitude ?? tree.lng!,
      })),
      'status',
    ).length,
)
let map: L.Map | undefined
let cluster: L.MarkerClusterGroup | undefined
let heat: HeatLayer | undefined
let observer: ResizeObserver | undefined
const markers = new Map<string, L.Marker>()
const markerIds = new WeakMap<L.Marker, string>()
const markerBaseOrigins = new WeakMap<L.Marker, boolean>()
const statusLabels: Record<string, string> = {
  NORMAL: 'Normal',
  TO_PRUNE: 'Precisa de poda',
  CRITICAL: 'Crítico',
  UNDER_OBSERVATION: 'Em observação',
  PRUNED: 'Podada',
}

function markerTone(status: string, isPriority: boolean): TreeTone {
  return status === 'CRITICAL' || status === 'DANGER'
    ? 'critical'
    : isPriority
      ? 'priority'
      : 'normal'
}

function markerStatusColor(status: string, tone: TreeTone): string {
  switch (status.toUpperCase()) {
    case 'CRITICAL':
    case 'DANGER':
      return '#b71c1c'
    case 'TO_PRUNE':
      return '#e65100'
    case 'UNDER_OBSERVATION':
      return '#f57f17'
    case 'PRUNED':
      return '#388e3c'
    case 'NORMAL':
      return '#1b5e20'
    default:
      return TREE_TONE_COLORS[tone]
  }
}

function render() {
  if (!map || !cluster) return
  cluster.clearLayers()
  markers.clear()
  if (heat && map.hasLayer(heat as unknown as L.Layer)) map.removeLayer(heat as unknown as L.Layer)
  for (const tree of displayedTrees.value) {
    const name = tree.species?.commonName || 'Espécie não identificada'
    const latitude = tree.latitude ?? tree.lat!
    const longitude = tree.longitude ?? tree.lng!
    // O mesmo tom define a cor do marcador e a do cartão do popup.
    const tone = markerTone(tree.status, prioritySet.value.has(tree.id))
    const isBaseMapTree = tree.source === 'MAPTREE'
    const marker = L.marker([latitude, longitude], {
      title: name,
      alt: isBaseMapTree ? `${name}, Base MapTree` : name,
      icon: createTreeSpeciesMarkerIcon({
        commonName: name,
        scientificName: tree.species?.scientificName,
        source: tree.source,
        statusColor: markerStatusColor(tree.status, tone),
        size: markerSize.value,
      }),
    })
    marker.bindPopup(
      buildTreePopup({
        id: tree.id,
        name,
        scientificName: tree.species?.scientificName,
        icon: speciesIcon(name),
        statusLabel: statusLabels[tree.status] || tree.status,
        tone,
        latitude,
        longitude,
      }),
      { className: 'tree-info-popup', minWidth: 230, maxWidth: 270 },
    )
    // O Leaflet rotula o botão de fechar em inglês; ajusta para o idioma da interface.
    marker.on('popupopen', (event: L.PopupEvent) => {
      event.popup
        .getElement()
        ?.querySelector('.leaflet-popup-close-button')
        ?.setAttribute('aria-label', 'Fechar')
    })
    marker.on('click', () => emit('select-trees', [tree.id]))
    markerIds.set(marker, tree.id)
    markerBaseOrigins.set(marker, isBaseMapTree)
    markers.set(tree.id, marker)
    cluster.addLayer(marker)
  }
  if (mode.value === 'density' && validTrees.value.length) {
    if (!heat)
      heat = new HeatLayer([], {
        radius: 38,
        blur: 22,
        minOpacity: 0.42,
        max: 1,
        gradient: { 0.2: '#268650', 0.5: '#cfcc43', 0.75: '#f49c32', 1: '#b62c42' },
      })
    heat.setLatLngs(
      validTrees.value.map((tree) => [tree.latitude ?? tree.lat!, tree.longitude ?? tree.lng!, 1]),
    )
    map.addLayer(heat as unknown as L.Layer)
  }
  if (displayedTrees.value.length) {
    map.fitBounds(
      L.latLngBounds(
        displayedTrees.value.map((tree) => [
          tree.latitude ?? tree.lat!,
          tree.longitude ?? tree.lng!,
        ]),
      ),
      { padding: [30, 30], maxZoom: 16, animate: false },
    )
  }
}

function focusOn(latitude: number, longitude: number) {
  if (!map || !cluster || !isValidGeoPoint(latitude, longitude)) return
  map.setView([latitude, longitude], 18)
  for (const marker of markers.values()) {
    if (marker.getLatLng().distanceTo([latitude, longitude]) < 2) {
      cluster.zoomToShowLayer(marker, () => marker.openPopup())
      break
    }
  }
}
defineExpose({ focusOn })
// Os painéis passam `priorityIds` como um array novo a cada render (ex.: após o clique
// num marcador mudar a seleção). Comparar por referência redesenhava o mapa, fechava o
// popup recém-aberto e reenquadrava a visão. A assinatura muda apenas quando o conteúdo
// desenhado muda.
const renderSignature = computed(
  () =>
    `${mode.value}|` +
    displayedTrees.value
      .map(
        (tree) =>
          `${tree.id}:${tree.latitude ?? tree.lat}:${tree.longitude ?? tree.lng}:${tree.status}:` +
          `${prioritySet.value.has(tree.id) ? 1 : 0}:${tree.species?.commonName ?? ''}:` +
          `${tree.species?.scientificName ?? ''}:${tree.source ?? ''}`,
      )
      .join('|'),
)
watch(renderSignature, render)
watch(mode, () => emit('select-trees', []))
watch(markerSize, () => {
  if (!cluster) return
  for (const tree of displayedTrees.value) {
    const marker = markers.get(tree.id)
    if (!marker) continue
    const tone = markerTone(tree.status, prioritySet.value.has(tree.id))
    marker.setIcon(
      createTreeSpeciesMarkerIcon({
        commonName: tree.species?.commonName,
        scientificName: tree.species?.scientificName,
        source: tree.source,
        statusColor: markerStatusColor(tree.status, tone),
        size: markerSize.value,
      }),
    )
  }
  cluster.refreshClusters()
})
onMounted(() => {
  if (!container.value) return
  map = L.map(container.value, { scrollWheelZoom: false, maxZoom: 19 }).setView(
    [-3.7319, -38.5267],
    13,
  )
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap',
    maxZoom: 19,
  }).addTo(map)
  cluster = L.markerClusterGroup({
    maxClusterRadius: 35,
    showCoverageOnHover: false,
    disableClusteringAtZoom: 17,
    iconCreateFunction: (group: L.MarkerCluster) =>
      createTreeClusterIcon(
        group.getChildCount(),
        markerSize.value,
        group.getAllChildMarkers().some((marker) => markerBaseOrigins.get(marker)),
      ),
  })
  cluster.on('clusterclick', (event: L.LeafletEvent) => {
    const selectedCluster = (event as L.LeafletEvent & { layer: L.MarkerCluster }).layer
    emit(
      'select-trees',
      selectedCluster
        .getAllChildMarkers()
        .map((marker: L.Marker) => markerIds.get(marker)!)
        .filter(Boolean),
    )
  })
  map.addLayer(cluster)
  observer = new ResizeObserver(() => map?.invalidateSize({ pan: false }))
  observer.observe(container.value)
  render()
})
onUnmounted(() => {
  observer?.disconnect()
  map?.remove()
  map = undefined
})
</script>

<template>
  <div class="mini-map-wrapper">
    <div class="operation-summary">
      <strong v-if="failed">Não foi possível atualizar o inventário.</strong>
      <strong v-else-if="loading">Carregando visão operacional…</strong>
      <strong v-else-if="mode === 'priority'"
        >{{ priorities.length }} árvore(s) precisam de atenção em {{ sectors }} setor(es)</strong
      >
      <strong v-else>{{ validTrees.length }} árvore(s) com localização no inventário</strong>
      <small v-if="!failed">{{
        mode === 'priority'
          ? 'Setores de referência de 250 m · selecione um ponto ou grupo para filtrar a lista.'
          : 'A cor indica concentração. Selecione um ponto para consultar suas prioridades.'
      }}</small>
      <small v-if="!failed && !loading && priorityIds.length > priorities.length"
        >{{ priorityIds.length - priorities.length }} prioridade(s) sem localização válida
        permanecem na lista.</small
      >
      <div class="map-mode" role="group" aria-label="Visualização do mapa">
        <button type="button" :aria-pressed="mode === 'priority'" @click="mode = 'priority'">
          Prioridades
        </button>
        <button type="button" :aria-pressed="mode === 'density'" @click="mode = 'density'">
          Concentração de árvores
        </button>
      </div>
    </div>
    <div class="map-content">
      <div ref="container" class="mini-map-container" aria-label="Mapa do inventário de árvores" />
      <div v-if="!loading && !failed && !displayedTrees.length" class="map-empty" role="status">
        {{
          mode === 'priority'
            ? 'Nenhuma prioridade com localização para exibir.'
            : 'Nenhuma árvore com localização para exibir.'
        }}
      </div>
    </div>
    <div class="operation-legend">
      <template v-if="mode === 'priority'"
        ><span><i class="critical-dot" />Crítico</span
        ><span><i class="priority-dot" />Outras prioridades</span
        ><span>Grupos indicam quantidade</span></template
      >
      <template v-else
        ><span class="heat-scale" aria-hidden="true" />Menor → maior concentração</template
      >
      <span v-if="displayedIncludesBaseMapTree" class="tree-origin-legend" aria-label="M identifica árvores da Base MapTree">
        <i class="tree-origin-badge" aria-hidden="true">M</i>
        = Base MapTree
      </span>
    </div>
  </div>
</template>

<style scoped>
:global(.tree-species-marker),
:global(.tree-cluster-icon) {
  border: 0 !important;
  background: none !important;
}

.tree-origin-legend {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--mt-text-muted, #52645a);
  font-size: 0.7rem;
  font-weight: 600;
}
.tree-origin-badge {
  display: inline-flex;
  width: 14px;
  height: 14px;
  align-items: center;
  justify-content: center;
  border: 1px solid #fff;
  background: #6b217e;
  box-shadow: 0 1px 2px rgb(0 0 0 / 32%);
  color: #fff;
  font: 800 8px/1 system-ui, sans-serif;
  font-style: normal;
}
</style>

<style scoped>
.mini-map-wrapper {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 380px;
}
.operation-summary {
  padding: 12px 16px;
  background: var(--mt-surface-soft);
  color: var(--mt-ink);
}
.operation-summary strong {
  display: block;
  font-size: 0.85rem;
}
.operation-summary small {
  display: block;
  font-size: 0.72rem;
  margin-top: 4px;
  color: var(--mt-text-muted);
}
.map-mode {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 3px;
  margin-top: 10px;
  background: var(--mt-surface-soft);
  border-radius: 8px;
}
.map-mode button {
  padding: 7px 10px;
  font-size: 0.74rem;
  border-radius: 6px;
  color: var(--mt-ink);
}
.map-mode button[aria-pressed='true'] {
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}
.map-mode button:focus-visible {
  outline: 2px solid var(--mt-focus);
  outline-offset: 2px;
}
.map-content {
  position: relative;
  min-height: 220px;
  flex: 1;
}
.mini-map-container {
  width: 100%;
  height: 100%;
  position: absolute;
  inset: 0;
}
.map-empty {
  position: absolute;
  bottom: 12px;
  left: 12px;
  right: 12px;
  background: color-mix(in srgb, var(--mt-surface) 94%, transparent);
  color: var(--mt-ink);
  padding: 10px;
  font-size: 0.8rem;
  text-align: center;
  z-index: 500;
  border-radius: 8px;
}
.operation-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  padding: 8px 16px;
  background: var(--mt-surface-soft);
  font-size: 0.7rem;
  color: var(--mt-text-muted);
}
.operation-legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.operation-legend i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.critical-dot {
  background: #b93d43;
}
.priority-dot {
  background: #b66b20;
}
.heat-scale {
  width: 70px;
  height: 7px;
  border-radius: 5px;
  background: linear-gradient(90deg, #268650, #cfcc43, #f49c32, #b62c42);
}
:deep(.dashboard-tree-marker) {
  border: 0;
  background: transparent;
}

/* ===== Popup da árvore: cartão em 3 faixas (identificação, situação, ação) ===== */
:deep(.tree-info-popup .leaflet-popup-content-wrapper) {
  padding: 0;
  overflow: hidden;
  border-radius: 14px;
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.22);
  background: var(--mt-surface);
  color: var(--mt-ink);
}
:deep(.tree-info-popup .leaflet-popup-content) {
  margin: 0;
  line-height: 1.35;
}
:deep(.tree-info-popup .leaflet-popup-tip) {
  box-shadow: 0 6px 12px rgba(15, 23, 42, 0.16);
  background: var(--mt-surface);
}
:deep(.tree-info-popup a.leaflet-popup-close-button) {
  top: 10px;
  right: 10px;
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 8px;
  font: 22px/26px system-ui, sans-serif;
  color: var(--mt-text-muted);
}
:deep(.tree-info-popup a.leaflet-popup-close-button:hover) {
  background: rgba(15, 23, 42, 0.08);
  color: var(--mt-ink);
}
:deep(.tree-info-popup a.leaflet-popup-close-button:focus-visible) {
  outline: 2px solid var(--mt-focus);
  outline-offset: 1px;
}

:deep(.tip) {
  --tip-accent: var(--mt-green);
  --tip-tint: var(--mt-surface-soft);
  --tip-line: var(--mt-border);
  --tip-chip-bg: color-mix(in srgb, var(--mt-status-success) 14%, var(--mt-surface));
  --tip-chip-fg: var(--mt-status-success);
  color: var(--mt-ink);
}
:deep(.tip[data-tone='priority']) {
  --tip-accent: var(--mt-status-warning);
  --tip-tint: color-mix(in srgb, var(--mt-status-warning) 10%, var(--mt-surface));
  --tip-line: color-mix(in srgb, var(--mt-status-warning) 28%, var(--mt-border));
  --tip-chip-bg: color-mix(in srgb, var(--mt-status-warning) 16%, var(--mt-surface));
  --tip-chip-fg: var(--mt-status-warning);
}
:deep(.tip[data-tone='critical']) {
  --tip-accent: var(--mt-status-error);
  --tip-tint: color-mix(in srgb, var(--mt-status-error) 10%, var(--mt-surface));
  --tip-line: color-mix(in srgb, var(--mt-status-error) 28%, var(--mt-border));
  --tip-chip-bg: color-mix(in srgb, var(--mt-status-error) 16%, var(--mt-surface));
  --tip-chip-fg: var(--mt-status-error);
}

/* Faixa 1: identificação (o espaço à direita evita o botão de fechar) */
:deep(.tip-head) {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 44px 12px 14px;
  background: var(--tip-tint);
  border-bottom: 1px solid var(--tip-line);
  border-left: 4px solid var(--tip-accent);
}
:deep(.tip-avatar) {
  flex: none;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  font-size: 20px;
  background: var(--mt-surface);
  border: 2px solid var(--tip-accent);
  border-radius: 50%;
}
:deep(.tip-identity) {
  min-width: 0;
}
:deep(.tip-name) {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
:deep(.tip-sci) {
  margin: 1px 0 0;
  font-size: 12px;
  font-style: italic;
  color: var(--mt-text-muted);
}
:deep(.tip-code) {
  margin: 3px 0 0;
  font-size: 11px;
  letter-spacing: 0.02em;
  color: var(--mt-text-muted);
  font-variant-numeric: tabular-nums;
}

/* Faixa 2: situação e localização, uma linha rotulada para cada */
:deep(.tip-rows) {
  margin: 0;
  padding: 4px 14px 4px 18px;
}
:deep(.tip-row) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 0;
}
:deep(.tip-row + .tip-row) {
  border-top: 1px solid var(--mt-border);
}
:deep(.tip-row dt) {
  margin: 0;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--mt-text-muted);
}
:deep(.tip-row dd) {
  margin: 0;
  text-align: right;
  font-size: 13px;
}
:deep(.tip-chip) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  font-size: 12px;
  font-weight: 600;
  color: var(--tip-chip-fg);
  background: var(--tip-chip-bg);
  border-radius: 999px;
}
:deep(.tip-dot) {
  width: 8px;
  height: 8px;
  background: var(--tip-accent);
  border-radius: 50%;
}
:deep(.tip-coords) {
  color: var(--mt-ink);
  font-variant-numeric: tabular-nums;
}

/* Faixa 3: ação */
:deep(.tip-action) {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 44px;
  padding: 0 14px;
  font-size: 13px;
  font-weight: 600;
  color: var(--mt-status-success);
  text-decoration: none;
  background: var(--mt-surface-soft);
  border-top: 1px solid var(--mt-border);
}
:deep(.tip-action:hover) {
  background: color-mix(in srgb, var(--mt-status-success) 12%, var(--mt-surface));
  text-decoration: underline;
}
:deep(.tip-action:focus-visible) {
  outline: 2px solid var(--mt-focus);
  outline-offset: -3px;
}
</style>

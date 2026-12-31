<script lang="ts">
import type { TreeApiRecord } from '@/types/treeApi'
import { isAxiosError } from 'axios'
import { NEST_ICON, speciesMarkerAsset, TREE_MARKER_SIZE_OPTIONS } from '@/utils/speciesDisplay'
import {
  BASE_MAPTREE_LOGO_SRC,
  createTreeClusterIcon,
  createTreeSpeciesMarkerIcon,
} from '@/utils/treeMarkerIcons'
import { useTreeMarkerPreference } from '@/utils/treeMarkerPreference'
import {
  defineAsyncComponent,
  defineComponent,
  onActivated,
  onDeactivated,
  onMounted,
  onUnmounted,
  inject,
  ref,
  shallowRef,
  computed,
  nextTick,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAppStore } from '@/stores/app'
import {
  mapProfileRestoreKey,
  mapTreeSelectionRestoreKey,
  type MapTreeSelectionRestoreIntent,
} from '@/components/routing/mapTreeSelectionRestore'
import * as L from 'leaflet'
import { HeatLayer } from 'leaflet.heat'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster'
import 'leaflet.markercluster/dist/MarkerCluster.css'
import 'leaflet.markercluster/dist/MarkerCluster.Default.css'
import { apiConnect, type Measurement, type TreeMapOriginFilter, type TreeWithAi, type User } from '@/plugins/apiConnect'
import TreeFieldMeasurement from '@/components/functions/TreeFieldMeasurement.vue'
import TreeRegistrationCard, { type TreeRegistrationDraft } from '@/components/functions/MapsView/TreeRegistrationCard.vue'
import type { AdminMunicipalitySelection } from '@/components/shared/AdminMunicipalityPicker.vue'
import TreeSpeciesPicker, { type TreeSpeciesOption } from '@/components/shared/TreeSpeciesPicker.vue'
import type { DailyRouteStopSnapshot } from '@/utils/dailyRouteStorage'
import { getDailyRouteSchedules, getPendingMapStops } from '@/utils/dailyRouteSchedules'
import 'leaflet-routing-machine'
import {
  CEARA_REGIONS,
  clearCache as clearRegionPipelineCache,
  findRegionAtLocation,
  getVisibleTiles,
  loadTileData,
  getTileKey,
  type Region,
} from '@/utils/regionPipeline'
import { renderSoilLayer, type SoilRenderMode } from '@/utils/soilRenderers'
import {
  buildTreeDensityCells,
  countTreesBySpecies,
  estimateTotalCrownAreaM2,
  getTreeDensityCategories,
  getTreeDensityHeatPoints,
  isValidGeoPoint,
  type TreeDensityDimension,
} from '@/utils/treeDensity'
import { getDensestTreeMapCluster, uniqueTreeMapPoints } from '@/utils/treeMapViewport'
import { selectTreeMapTrees, type TreeMapQuickFilter } from '@/utils/treeMapSelection'
import { clearTreeCreateAttemptKey, getTreeCreateAttemptKey } from '@/utils/treeCreateAttempt'
import { getApiErrorMessage } from '@/utils/apiError'
import { treeStatusLabel } from '@/utils/treeStatusLabel'
import { themePreferenceInjectionKey } from '@/utils/themePreference'
import { canEditTreeIdentity } from '@/utils/treeEditPermissions'
import { canReviewTreeMunicipality } from '@/utils/treeMunicipalityReviewAccess'
import { confirmExistingTreeMunicipality } from '@/utils/treeMunicipalityReviewApi'
import { canChooseTreeRegistrationPoint } from '@/utils/treeRegistrationMapTap'
import {
  applyTreeMapMutationsToIds,
  consumeTreeMapMutations,
  filterArchivedMapTrees,
} from '@/utils/treeMapMutations'
import { parseMeasurementPair } from '@/utils/measurementInput'
import {
  readTreeRegistrationFormat,
  writeTreeRegistrationFormat,
  type TreeRegistrationFormat,
} from '@/utils/treeRegistrationFormat'
import { localDate } from '@/utils/pruningWorkflow'
import {
  isMunicipalityGeometry,
  isPointInsideMunicipality,
  type MunicipalityGeometry,
} from '@/utils/municipalityGeometry'
import 'leaflet-routing-machine/dist/leaflet-routing-machine.css'
import { getSoilInfo, SOIL_QUALITY_INFO } from '@/utils/soilData'

const TreeAiStats = defineAsyncComponent(() => import('@/components/functions/TreeAiStats.vue'))

/* =====================================================
   ESTRUTURA DO COMPONENTE PRUNINGMAP
   =====================================================

   Este componente gerencia o mapa de podas com as seguintes seções:

   1. TIPOS (Interfaces TypeScript)
      - TreeOnMap, ApiTree e tipos do mapa.

   2. SETUP / ESTADO REATIVO
      - Variáveis ref() e computed() para dados e UI
      - Estados: trees, selectedTree, loadingTrees, etc.

   3. CONFIGURAÇÕES
      - STATUS_CONFIG: Cores e ícones por status
      - SOIL_TYPES: Tipos de solo e cores
      - STATUS_EMOJI: Emojis para cada status

   4. FUNÇÕES DE DADOS
      - parseTreeData(): Converte API para formato interno
      - fetchTrees(): Carrega árvores da API
      - fetchTreesNearby(): Carrega por proximidade
      - fetchTreesByRegion(): Carrega por região/cidade
      - loadVisibleTiles(): Carrega área visível no mapa

   5. FUNÇÕES DO MAPA (Leaflet)
      - initMap(): Inicializa o mapa
      - renderTrees(): Renderiza marcadores no mapa
      - drawPowerLines(): Mantém a camada de rede elétrica desativada
      - toggleSoilLayer(): Ativa/desativa camada de solo

   6. GEOLOCALIZAÇÃO
      - goToUserLocation(): Centraliza no usuário
      - startWatchingPosition(): Acompanha movimento

   7. UI / SIDEBAR v2 (Novo - Abril/2025)
      - Dashboard flutuante: Sempre visível com mini mapa
      - Abas: Carregar / Árvores / Config
      - Lista de árvores com filtros
      - Legenda e configurações

   8. TEMPLATE (HTML)
      - Mapa Leaflet
      - Botões flutuantes (ações rápidas)
      - Sidebar com abas
      - Drawer de IA
      - Dialogs (importação CSV)

   9. ESTILOS (CSS)
      - Layout do mapa
      - Sidebar v2 (novo design)
      - Dashboard flutuante
      - Animações e responsivo

   BACKUP: Menu lateral anterior salvo em:
   /src/components/functions/MapsView/PruningMap_sidebar_backup.vue

   ===================================================== */

/* ===================================
   TIPOS
=================================== */

interface TreeOnMap {
  id: string
  name?: string
  speciesId?: string
  createdById?: string
  source?: string
  isMine?: boolean
  canReviewMunicipality?: boolean
  canConfirmMunicipality?: boolean
  reviewState?: string | null
  verificationStatus?: string
  municipalityCode?: string | null
  reviewedAt?: string | null
  reviewedById?: string | null
  updatedAt?: string
  latitude: number
  longitude: number
  address?: string
  status: string
  registeredStatus?: string
  lastPruneDate?: string | null
  pruningLabel?: string
  speciesName: string
  scientificName: string
  family: string
  nearPowerLine: boolean
  soilQuality?: string
  soilStatus?: string
  vigor: string
  currentHeight?: number
  wireHeight?: number
  nestCount?: number
  nestAgeYears?: number
  averageNestSizeCm?: number
  isDemoData?: boolean
  canopyWidthMeters?: number
}

interface MapPlaceSearchResult {
  key: string
  title: string
  address: string
  latitude: number
  longitude: number
  category?: string
  searchedAt: string
}

interface QuickTreeOrganizationBoundary {
  name?: string | null
  municipalityGeometry?: unknown
  municipalityName?: string | null
  municipalityUf?: string | null
}

interface QuickTreeSpecies {
  id: string
  commonName: string
  scientificName?: string
  family?: string
}

interface QuickTreeNotice {
  message: string
  tone: 'info' | 'success' | 'warning' | 'error'
  action?: 'species' | 'boundary' | 'configure-municipality' | 'retry'
}

interface QuickTreeCardStatus {
  title: string
  detail?: string
  tone: 'info' | 'success' | 'warning' | 'error'
  icon: string
  action?: QuickTreeNotice['action']
}

interface QuickTreeTutorialSnapshot {
  registrationMode: boolean
  minimized: boolean
  action: 'quick' | 'complete'
  flowState: 'selection' | 'draft' | 'saving' | 'failure' | 'success'
  point: { lat: number; lng: number } | null
  speciesId: string
  draft: TreeRegistrationDraft
  speciesPrompt: boolean
  saveError: string
  definitiveSaveError: string
  successMessage: string
  boundaryRejected: boolean
  mapCenter: { lat: number; lng: number } | null
  mapZoom: number | null
}

interface QuickTreeTutorialTargetRect {
  left: number
  top: number
  width: number
  height: number
}

// Tipos — adiciona junto com os outros interfaces no topo
interface SoilMapPoint {
  treeId: string
  lat: number
  lng: number
  status: string
  species: string
  soilType?: string
  soilQuality?: string // Legado para compatibilidade
  soilDepth: number | null
  clay: number | null
  sand: number | null
  ph: number | null
  hasSoilData: boolean
  markerColor?: string
}

// Estado reativo — adiciona junto com os outros refs
const soilPoints = ref<SoilMapPoint[]>([])
const showSoilLayer = ref(false)
const loadingSoil = ref(false)
let soilLayer: L.LayerGroup | null = null

/* ===================================
   CORREÇÃO ÍCONE PADRÃO LEAFLET
=================================== */

delete (L.Icon.Default.prototype as unknown as { _getIconUrl?: unknown })._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
})

/* ===================================
   CONSTANTES
=================================== */

const DEFAULT_LAT = -3.7319
const DEFAULT_LNG = -38.5267
const DEFAULT_ZOOM = 15
const TREE_MAP_BOUNDS_LIMIT = 5000
const QUICK_TREE_TUTORIAL_FOCUS_ZOOM = 15
const QUICK_TREE_TUTORIAL_MAX_ZOOM = 16
const QUICK_TREE_TUTORIAL_TREE_CLEARANCE_METERS = 250

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

interface StatusInfo {
  label: string
  icon: string
  color: string
  bg: string
  border: string
}

const STATUS_CONFIG: { [key: string]: StatusInfo } = {
  NORMAL: {
    label: 'Normal',
    icon: 'mdi-tree',
    color: '#2E7D32',
    bg: '#2E7D32',
    border: '#1B5E20',
  },
  TO_PRUNE: {
    label: 'Para Podar',
    icon: 'mdi-content-cut',
    color: '#EF6C00',
    bg: '#EF6C00',
    border: '#E65100',
  },
  UNDER_OBSERVATION: {
    label: 'Observação',
    icon: 'mdi-eye-outline',
    color: '#F9A825',
    bg: '#F9A825',
    border: '#F57F17',
  },
  PRUNED: {
    label: 'Podada',
    icon: 'mdi-leaf',
    color: '#4CAF50',
    bg: '#4CAF50',
    border: '#388E3C',
  },
  DANGER: {
    label: 'Risco',
    icon: 'mdi-alert-outline',
    color: '#D32F2F',
    bg: '#D32F2F',
    border: '#B71C1C',
  },
  CRITICAL: {
    label: 'CRÍTICO',
    icon: 'mdi-alert-octagon-outline',
    color: '#D32F2F',
    bg: '#D32F2F',
    border: '#B71C1C',
  },
}

const DEFAULT_STATUS: StatusInfo = {
  label: 'Normal',
  icon: 'mdi-tree',
  color: '#4CAF50',
  bg: '#4CAF50',
  border: '#2E7D32',
}

const pruningDateFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
})

function getStatusCfg(status: string): StatusInfo {
  const s = String(status).toUpperCase()

  if (s === 'CRITICAL' || s === 'DANGER') {
    return STATUS_CONFIG['CRITICAL'] || STATUS_CONFIG['DANGER'] || DEFAULT_STATUS
  }

  // SE FOR PARA PODAR, retorna o status laranja/amarelo correto (TO_PRUNE)
  if (s === 'TO_PRUNE') {
    return STATUS_CONFIG['TO_PRUNE'] || DEFAULT_STATUS
  }

  // Caso contrário, respeita o status (incluindo TO_PRUNE em amarelo/laranja)
  return STATUS_CONFIG[s] || DEFAULT_STATUS
}

/* ===================================
   COMPONENTE
=================================== */

export default defineComponent({
  name: 'PruningMap',
  components: { TreeAiStats, TreeFieldMeasurement, TreeRegistrationCard, TreeSpeciesPicker },

  setup() {
    const currentRoute = useRoute()
    const appStore = useAppStore()
    const themePreference = inject(themePreferenceInjectionKey, null)
    const selectionRestoreController = inject(mapTreeSelectionRestoreKey, null)
    let localSelectionRestoreIntent: MapTreeSelectionRestoreIntent | null = null
    let localSelectionRestoreId = 0
    const selectionRestoreError = ref('')
    let preserveSelectionRestoreOnDrawerClose = false
    const treeMarkerPreference = useTreeMarkerPreference(
      computed(() => appStore.user?.id ?? null),
    )
    const treeMarkerSize = treeMarkerPreference.size
    const setTreeMarkerSize = (value: unknown) => treeMarkerPreference.setSize(value)
    const isAdminProfile = computed(() => currentRoute.path.startsWith('/admin'))
    const isManagerProfile = computed(
      () => String(appStore.user?.role || '').toUpperCase() === 'MANAGER',
    )
    const hasActiveManagerOrganization = computed(() => {
      const user = appStore.user
      return Boolean(
        user &&
          String(user.role || '').toUpperCase() === 'MANAGER' &&
          user.isActive !== false &&
          user.organization?.id &&
          user.organization?.isActive !== false,
      )
    })
    const hasActiveOrganizationMembership = computed(() => {
      const user = appStore.user
      const role = String(user?.role || '').toUpperCase()
      return Boolean(
        user &&
          user.isActive !== false &&
          ['USER', 'MANAGER'].includes(role) &&
          user.organization?.id &&
          user.organization?.isActive !== false,
      )
    })
    const canCreateTreeInOrganization = computed(() =>
      String(appStore.user?.role || '').toUpperCase() === 'ADMIN' ||
        hasActiveOrganizationMembership.value,
    )
    const canImportTreeCsv = computed(() =>
      String(appStore.user?.role || '').toUpperCase() === 'ADMIN' ||
      hasActiveManagerOrganization.value,
    )
    const canAccessSoilLayer = computed(() =>
      ['ADMIN', 'MANAGER'].includes(String(appStore.user?.role || '').toUpperCase()),
    )
    const soilQualityLegend = Object.entries(SOIL_QUALITY_INFO).map(([value, info]) => ({
      value,
      label: info.name.replace('Qualidade ', ''),
      color: info.color,
    }))
    const soilPointsWithDataCount = computed(
      () => soilPoints.value.filter((point) => point.hasSoilData).length,
    )
    const getSoilQualityLabel = (quality: string) => getSoilInfo(quality).name

    /* ---------- Map refs ---------- */
    let map: L.Map | null = null
    const mapState = shallowRef<L.Map | null>(null)
    let mapKeyboardHandler: ((event: KeyboardEvent) => void) | null = null
    let mapKeyboardContainer: HTMLElement | null = null
    let treeClusterGroup: L.MarkerClusterGroup | null = null
    let searchPlaceMarker: L.Marker | null = null
    const treeMarkerCache = new Map<string, { marker: L.Marker; signature: string }>()
    const treeMarkerBaseOrigins = new WeakMap<L.Marker, boolean>()
    let userMarker: L.Marker | null = null
    let userAccuracyCircle: L.Circle | null = null
    let powerLinesLayer: L.LayerGroup | null = null
    let locationWatchId: number | null = null
    let refreshInterval: ReturnType<typeof setInterval> | null = null
    // Timer do debounce de carregamento ao mover o mapa. Precisa ser acessível
    // no onUnmounted para ser cancelado e não disparar após o componente morrer.
    let tileLoadTimeout: ReturnType<typeof setTimeout> | null = null
    // Flag que marca o componente como destruído. Callbacks assíncronos (timers,
    // geolocalização, promises de fetch) checam isso antes de mexer em estado
    // reativo/mapa, evitando o erro "vnode is null" ao sair da rota do mapa.
    let isDestroyed = false
    let isMapActive = true
    let profileRefreshPromise: Promise<boolean> | null = null
    let profileRefreshActivationId = -1
    let membershipRefreshPromise: Promise<void> | null = null
    let membershipRefreshInProgress = false
    let membershipDataRefreshPending = false
    const soilEnrichmentTimers = new Map<string, ReturnType<typeof setTimeout>>()
    const soilEnrichmentPollAttempts = new Map<string, number>()
    let isMapReactivating = false
    let hasMapActivatedBefore = false
    let mapActivationId = 0
    let lastMapDataRefreshAt = 0
    let municipalityBoundaryRequestId = 0
    let quickTreeSpeciesRequestId = 0
    let streetLayer: L.TileLayer | null = null
    let satelliteLayer: L.TileLayer | null = null
    let dailyRoadRoutingControl: L.Routing.Control | null = null
    let dailyRouteLayer: L.LayerGroup | null = null
    let treeDensityLayer: HeatLayer | null = null
    let quickTreeMunicipalityLayer: L.GeoJSON | null = null

    /* ---------- Estado Reativo ---------- */
    const trees = ref<TreeOnMap[]>([])
    const requestedDimension = currentRoute.query.treeMapDimension
    const validDimensions: TreeDensityDimension[] = [
      'species',
      'status',
      'vigor',
      'proximity',
      'nests',
      'canopy',
    ]
    const treeDensityDimension = ref<TreeDensityDimension>(
      typeof requestedDimension === 'string' &&
        validDimensions.includes(requestedDimension as TreeDensityDimension)
        ? (requestedDimension as TreeDensityDimension)
        : 'species',
    )
    const treeDensityCategory = ref(
      typeof currentRoute.query.treeMapCategory === 'string'
        ? currentRoute.query.treeMapCategory
        : 'all',
    )
    const selectedSpecies = ref(
      requestedDimension === 'species' && typeof currentRoute.query.treeMapCategory === 'string'
        ? currentRoute.query.treeMapCategory
        : 'all',
    )
    const showTreeDensityLayer = ref(
      currentRoute.query.treeMapHeat === 'true' || currentRoute.query.camada === 'calor',
    )
    watch(
      () => currentRoute.query,
      (query) => {
        if (query.camada !== 'calor') return
        treeDensityDimension.value = 'species'
        treeDensityCategory.value =
          (typeof query.especie === 'string' && query.especie.trim()) || 'all'
        selectedSpecies.value = treeDensityCategory.value
        showTreeDensityLayer.value = true
      },
      { immediate: true },
    )
    const densityTrees = computed(() => trees.value.filter((tree) => !tree.isDemoData))
    const isExpanded = ref(false)
    const loadingTrees = ref(false)
    const isInitialLoad = ref(true)
    const isInitialMapLoading = ref(true)
    const locating = ref(false)
    const locationError = ref('')
    const userLat = ref<number | null>(null)
    const userLng = ref<number | null>(null)
    const searchQuery = ref('')
    const searching = ref(false)
    const searchHistoryOpen = ref(false)
    const searchHistory = ref<MapPlaceSearchResult[]>([])
    const savedMapPlaces = ref<MapPlaceSearchResult[]>([])
    const savedMapTrees = ref<TreeOnMap[]>([])
    const selectedMapPlace = ref<MapPlaceSearchResult | null>(null)
    const searchShell = ref<HTMLElement | null>(null)
    const savedMapItems = ref<string[]>([])
    const showNearbyTrees = ref(false)
    const mapPreferenceScope = computed(() => {
      const userId = appStore.user?.id || 'guest'
      const organizationId = appStore.user?.organization?.id || appStore.user?.organizationId || 'personal'
      return `${userId}:${organizationId}`
    })
    const treeRegistrationUserId = computed(() => appStore.user?.id || 'guest')
    const treeRegistrationOrganizationId = computed(() =>
      appStore.user?.organization?.id || appStore.user?.organizationId || 'personal',
    )
    const treeRegistrationFormat = ref<TreeRegistrationFormat>(
      readTreeRegistrationFormat(treeRegistrationUserId.value, treeRegistrationOrganizationId.value),
    )
    watch(
      [treeRegistrationUserId, treeRegistrationOrganizationId],
      ([userId, organizationId]) => {
        treeRegistrationFormat.value = readTreeRegistrationFormat(userId, organizationId)
      },
    )
    const setTreeRegistrationFormat = (format: TreeRegistrationFormat) => {
      if (format !== 'quick' && format !== 'complete') return
      treeRegistrationFormat.value = format
      writeTreeRegistrationFormat(treeRegistrationUserId.value, treeRegistrationOrganizationId.value, format)
      if (treeRegistrationMode.value && !quickTreeTutorialPractice.value) {
        treeRegistrationAction.value = format
      }
    }
    const searchHistoryGroups = computed(() => {
      const cutoff = Date.now() - 3 * 24 * 60 * 60 * 1000
      return {
        recent: searchHistory.value.filter((item) => new Date(item.searchedAt).getTime() >= cutoff),
        older: searchHistory.value.filter((item) => new Date(item.searchedAt).getTime() < cutoff),
      }
    })
    const nearbyTrees = computed(() => {
      const place = selectedMapPlace.value
      if (!place) return []
      const center = L.latLng(place.latitude, place.longitude)
      return uniqueTreeMapPoints(trees.value)
        .filter((tree) => !tree.isDemoData && center.distanceTo([tree.latitude, tree.longitude]) <= 750)
        .sort((a, b) => center.distanceTo([a.latitude, a.longitude]) - center.distanceTo([b.latitude, b.longitude]))
        .slice(0, 5)
    })
    const isMobile = ref(window.innerWidth <= 768)
    const sidebarOpen = ref(false)
    const requestedFilter = currentRoute.query.treeMapFilter
    const requestedOrigin = currentRoute.query.treeMapOrigin
    const activeFilter = ref<TreeMapQuickFilter>(
      requestedFilter === 'CRITICAL' || requestedFilter === 'TO_PRUNE' ? requestedFilter : 'ALL',
    )
    const treeOriginFilter = ref<TreeMapOriginFilter>(
      requestedOrigin === 'MAPTREE' || requestedOrigin === 'MINE' ? requestedOrigin : 'ALL',
    )
    const mapStyle = ref<'street' | 'satellite'>('street')
    const snackbar = ref(false)
    const snackbarText = ref('')
    const snackbarColor = ref('success')
    const selectedTree = ref<TreeOnMap | null>(null)
    const confirmingMunicipalityTreeId = ref<string | null>(null)
    const municipalityReviewRefreshPendingTreeId = ref<string | null>(null)
    const treeIdentityEditOpen = ref(false)
    const treeIdentityEditingTreeId = ref<string | null>(null)
    const treeIdentityName = ref('')
    const treeIdentitySpeciesId = ref('')
    const treeIdentityUpdatedAt = ref('')
    const treeIdentitySpeciesOptions = ref<TreeSpeciesOption[]>([])
    const treeIdentitySpeciesLoading = ref(false)
    const treeIdentityLoading = ref(false)
    const treeIdentitySaving = ref(false)
    const treeIdentityError = ref('')
    const treeSpeciesCatalog = ref<TreeSpeciesOption[]>([])
    let treeIdentityEditRequest = 0
    let treeSpeciesCatalogRequest: Promise<TreeSpeciesOption[]> | null = null
    const locationEditTree = ref<TreeOnMap | null>(null)
    const locationDraft = ref<{ latitude: number; longitude: number } | null>(null)
    const locationOriginalPosition = ref<{ latitude: number; longitude: number } | null>(null)
    const locationLatitudeInput = ref('')
    const locationLongitudeInput = ref('')
    const locationAddressInput = ref('')
    const locationEditDialog = ref(false)
    const locationEditLoading = ref(false)
    const locationSaving = ref(false)
    const locationEditError = ref('')
    const locationEditConflict = ref(false)
    let locationEditMarker: L.Marker | null = null
    let locationOriginalIcon: L.Icon | L.DivIcon | undefined
    let locationOriginalZIndex = 0
    let locationDragListener: (() => void) | null = null
    let locationDragEndListener: (() => void) | null = null
    const locationInputsValid = computed(() => {
      if (!locationLatitudeInput.value.trim() || !locationLongitudeInput.value.trim()) return false
      return isValidGeoPoint(Number(locationLatitudeInput.value), Number(locationLongitudeInput.value))
    })
    const locationPositionChanged = computed(() => {
      const original = locationOriginalPosition.value
      const draft = locationDraft.value
      return Boolean(original && draft &&
        (original.latitude !== draft.latitude || original.longitude !== draft.longitude))
    })
    const canSaveLocation = computed(() =>
      Boolean(locationEditTree.value?.updatedAt && locationPositionChanged.value &&
        locationInputsValid.value && !locationSaving.value && !locationEditConflict.value),
    )
    watch([locationLatitudeInput, locationLongitudeInput], ([latitude, longitude]) => {
      if (!locationEditMarker || !latitude.trim() || !longitude.trim()) return
      const parsedLatitude = Number(latitude)
      const parsedLongitude = Number(longitude)
      if (!isValidGeoPoint(parsedLatitude, parsedLongitude)) return
      locationDraft.value = { latitude: parsedLatitude, longitude: parsedLongitude }
      locationEditMarker.setLatLng([parsedLatitude, parsedLongitude])
    })
    const treeRegistrationMode = ref(false)
    const treeRegistrationMinimized = ref(false)
    const quickTreeSessionCount = ref(0)
    const treeRegistrationPoint = ref<{ lat: number; lng: number } | null>(null)
    const treeRegistrationAction = ref<'quick' | 'complete'>('quick')
    const completeTreeDraft = ref<TreeRegistrationDraft>({
      speciesId: '',
      status: 'NORMAL',
      latitude: '',
      longitude: '',
      height: '',
      canopyWidth: '',
      age: '',
      vigor: 'GOOD',
    })
    const quickTreeLastSpeciesId = ref('')
    const treeRegistrationAnnouncement = ref('')
    const pendingMapMeasurement = ref<{
      treeId: string
      height: number
      canopyWidth: number
      location: string
      state: 'uncertain' | 'checking' | 'ready' | 'saving'
      message: string
    } | null>(null)
    const quickTreeFlowState = ref<'selection' | 'draft' | 'saving' | 'failure' | 'success'>('selection')
    let treeRegistrationMarker: L.Marker | null = null
    const quickTreeMunicipalityGeometry = ref<MunicipalityGeometry | null>(null)
    const quickTreeMunicipalityName = ref('')
    const quickTreeMunicipalityCode = ref('')
    const quickTreeMunicipalityUf = ref('')
    const quickTreeBoundaryLoading = ref(false)
    const quickTreeBoundaryError = ref('')
    const quickTreeBoundaryNeedsManager = ref(false)
    const quickTreeBoundaryRejected = ref(false)
    const quickTreeOrganizationId = ref('')
    const quickTreeOrganizationName = ref('')
    const quickTreeTutorialUserId = ref('')
    const quickTreeTutorialOpen = ref(false)
    const quickTreeTutorialStep = ref(0)
    const quickTreeTutorialCheckedKey = ref('')
    const quickTreeTutorialVersion = '2'
    const quickTreeTutorialPractice = ref(false)
    const quickTreeTutorialSnapshot = ref<QuickTreeTutorialSnapshot | null>(null)
    const quickTreeTutorialFocusPoint = ref<{ lat: number; lng: number } | null>(null)
    const quickTreeTutorialHasFocusedMap = ref(false)
    const quickTreeTutorialTargetRect = ref<QuickTreeTutorialTargetRect | null>(null)
    const quickTreeTutorialSecondaryRect = ref<QuickTreeTutorialTargetRect | null>(null)
    const quickTreeTutorialAvoidRect = ref<QuickTreeTutorialTargetRect | null>(null)
    const quickTreeTutorialHeaderRect = ref<QuickTreeTutorialTargetRect | null>(null)
    const quickTreeTutorialPopoverHeight = ref(292)
    const quickTreeTutorialLayoutRevision = ref(0)
    let quickTreeTutorialResizeObserver: ResizeObserver | null = null
    let quickTreeTutorialMutationObserver: MutationObserver | null = null
    let quickTreeTutorialMeasureFrame = 0
    let quickTreeTutorialViewportEventsActive = false
    let quickTreeTutorialTargetMarker: L.CircleMarker | null = null
    const quickTreeTutorialSteps = [
      {
        title: 'Vamos praticar: marque o local',
        detail: 'Toque no ponto destacado dentro do limite para abrir um rascunho de treino.',
        icon: 'mdi-map-marker-radius-outline',
      },
      {
        title: 'Confira a posição',
        detail: 'O painel Nova árvore corresponde ao ponto escolhido. Arraste o pino ou toque em outro lugar para ajustar.',
        icon: 'mdi-map-marker-move-outline',
      },
      {
        title: 'Escolha a espécie',
        detail: 'Abra a lista, pesquise e escolha a espécie para habilitar o próximo passo.',
        icon: 'mdi-tree-outline',
      },
      {
        title: 'Salve a árvore',
        detail: 'A confirmação é separada da marcação. Aqui, o botão demonstra o sucesso sem enviar um cadastro.',
        icon: 'mdi-content-save-check-outline',
      },
      {
        title: 'Feche o painel',
        detail: 'Concluir ou fechar retorna ao mapa. Você pode rever este guia em Como cadastrar.',
        icon: 'mdi-check-circle-outline',
      },
    ]
    const mapBaseUnavailable = ref(false)
    const treeDataError = ref('')
    const soilDataError = ref('')
    const quickTreeIsAdmin = computed(() => appStore.user?.role === 'ADMIN')
    const quickTreeReadOnly = computed(
      () => isManagerProfile.value && !hasActiveManagerOrganization.value,
    )
    const quickTreeCanManageSpecies = computed(() =>
      appStore.user?.role === 'ADMIN' || hasActiveManagerOrganization.value,
    )
    const quickTreeRequiresMunicipalityBoundary = computed(
      () => canCreateTreeInOrganization.value && !quickTreeIsAdmin.value && !quickTreeTutorialPractice.value,
    )
    const quickTreeCanConfigureMunicipality = computed(() => hasActiveManagerOrganization.value)
    const quickTreeSpecies = ref<QuickTreeSpecies[]>([])
    const quickTreeSpeciesId = ref('')
    const quickTreeSpeciesLoaded = ref(false)
    const quickTreeSpeciesPrompt = ref(false)
    const quickSpeciesLoading = ref(false)
    const quickSpeciesError = ref('')
    const quickTreeSaving = ref(false)
    const quickTreeSaveError = ref('')
    const quickTreeDefinitiveSaveError = ref('')
    const quickTreeSuccessMessage = ref('')
    const completeTreeValidationError = ref('')
    const quickTreeAttemptKey = ref('')
    const quickTreePendingPayload = ref<{
      idSpecies: string
      latitude: number
      longitude: number
      status: string
      vigor: string
      age?: string
      municipalityCode?: string
    } | null>(null)
    const quickTreePendingMeasurement = ref<{ height: number; canopyWidth: number } | null>(null)
    const selectedQuickTreeSpecies = computed(
      () => quickTreeSpecies.value.find(({ id }) => id === quickTreeSpeciesId.value) ?? null,
    )
    const quickTreePointOutsideMunicipality = computed(() => {
      const point = treeRegistrationPoint.value
      const geometry = quickTreeMunicipalityGeometry.value
      return Boolean(
        point &&
        quickTreeRequiresMunicipalityBoundary.value &&
        geometry &&
        !isPointInsideMunicipality(point.lng, point.lat, geometry),
      )
    })
    const quickTreeBoundaryReady = computed(() =>
      !quickTreeRequiresMunicipalityBoundary.value ||
      (!quickTreeBoundaryLoading.value &&
        !quickTreeBoundaryError.value &&
        Boolean(quickTreeMunicipalityGeometry.value) &&
        (!quickTreeIsAdmin.value || Boolean(quickTreeMunicipalityCode.value))),
    )
    const quickTreeTutorialCanAdvance = computed(() => {
      if (quickTreeTutorialStep.value === 0) {
        return Boolean(
          treeRegistrationPoint.value &&
            quickTreeBoundaryReady.value &&
            !quickTreePointOutsideMunicipality.value,
        )
      }
      if (quickTreeTutorialStep.value === 2) return Boolean(selectedQuickTreeSpecies.value)
      return quickTreeTutorialStep.value === 1 || quickTreeTutorialStep.value === 4
    })
    const quickTreeTutorialBlockedMessage = computed(() => {
      if (!quickTreeRequiresMunicipalityBoundary.value || quickTreeBoundaryReady.value) return ''
      if (quickTreeBoundaryLoading.value) return 'Carregando o limite oficial antes da prática…'
      if (quickTreeBoundaryNeedsManager.value) {
        return quickTreeCanConfigureMunicipality.value
          ? 'Configure o município oficial antes de marcar um ponto.'
          : 'Peça ao gestor para configurar o município antes de marcar um ponto.'
      }
      return quickTreeBoundaryError.value
        ? 'O limite está indisponível. Tente recarregar antes de praticar.'
        : 'A prática exige um limite municipal válido.'
    })
    const quickTreeTutorialPlacement = computed(() => {
      void quickTreeTutorialLayoutRevision.value
      const rect = quickTreeTutorialTargetRect.value
      if (!rect) {
        return {
          left: '16px',
          top: '16px',
          width: 'min(360px, calc(100vw - 24px))',
          maxHeight: 'calc(100dvh - 24px)',
          usePanelHeader: false,
          arrowSide: null,
          arrowPosition: {},
        }
      }

      const viewport = window.visualViewport
      const viewportLeft = viewport?.offsetLeft ?? 0
      const viewportTop = viewport?.offsetTop ?? 0
      const viewportWidth = viewport?.width ?? window.innerWidth
      const viewportHeight = viewport?.height ?? window.innerHeight
      const width = Math.min(360, viewportWidth - 24)
      const height = Math.min(quickTreeTutorialPopoverHeight.value, viewportHeight - 24)
      const gap = 14
      const margin = 12
      const target = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      const avoid = quickTreeTutorialAvoidRect.value
      const overlaps = (
        first: { left: number; top: number; width: number; height: number },
        second: { left: number; top: number; width: number; height: number },
      ) =>
        first.left < second.left + second.width &&
        first.left + first.width > second.left &&
        first.top < second.top + second.height &&
        first.top + first.height > second.top
      const clamp = (left: number, top: number) => ({
        left: Math.min(Math.max(viewportLeft + margin, left), viewportLeft + viewportWidth - width - margin),
        top: Math.min(Math.max(viewportTop + margin, top), viewportTop + viewportHeight - height - margin),
      })
      const centerX = target.left + target.width / 2
      const centerY = target.top + target.height / 2
      const candidates = [
        { side: 'top', left: centerX - width / 2, top: target.top - height - gap },
        { side: 'bottom', left: centerX - width / 2, top: target.top + target.height + gap },
        { side: 'left', left: target.left - width - gap, top: centerY - height / 2 },
        { side: 'right', left: target.left + target.width + gap, top: centerY - height / 2 },
      ]
      const preferTop = quickTreeTutorialStep.value >= 2 || target.top > viewportTop + viewportHeight * 0.58
      const ordered = preferTop
        ? [candidates[0]!, candidates[1]!, candidates[2]!, candidates[3]!]
        : [candidates[1]!, candidates[0]!, candidates[2]!, candidates[3]!]
      const chosen = ordered
        .map((candidate) => ({ ...candidate, ...clamp(candidate.left, candidate.top) }))
        .find((candidate) => {
          const box = { left: candidate.left, top: candidate.top, width, height }
          return !overlaps(box, target) && (!avoid || !overlaps(box, avoid))
        })

      if (chosen) {
        const arrowX = Math.min(Math.max(20, centerX - chosen.left), width - 20)
        const arrowY = Math.min(Math.max(20, centerY - chosen.top), height - 20)
        return {
          left: `${chosen.left}px`,
          top: `${chosen.top}px`,
          width: `${width}px`,
          maxHeight: `${height}px`,
          usePanelHeader: false,
          arrowSide: chosen.side,
          arrowPosition: chosen.side === 'top' || chosen.side === 'bottom'
            ? { left: `${arrowX}px` }
            : { top: `${arrowY}px` },
        }
      }

      const header = quickTreeTutorialHeaderRect.value
      const anchor = header || target
      const anchorCenterX = anchor.left + anchor.width / 2
      const anchorCenterY = anchor.top + anchor.height / 2
      const headerCandidates = [
        { side: 'top', left: anchorCenterX - width / 2, top: anchor.top - height - gap },
        { side: 'bottom', left: anchorCenterX - width / 2, top: anchor.top + anchor.height + gap },
        { side: 'left', left: anchor.left - width - gap, top: anchorCenterY - height / 2 },
        { side: 'right', left: anchor.left + anchor.width + gap, top: anchorCenterY - height / 2 },
      ]
      const fallback = headerCandidates
        .map((candidate) => ({ ...candidate, ...clamp(candidate.left, candidate.top) }))
        .find((candidate) => {
          const box = { ...candidate, width, height }
          return !avoid || !overlaps(box, avoid)
        })
      const fallbackPosition = fallback || clamp(anchorCenterX - width / 2, anchorCenterY - height / 2)
      const arrowX = Math.min(Math.max(20, anchorCenterX - fallbackPosition.left), width - 20)
      const arrowY = Math.min(Math.max(20, anchorCenterY - fallbackPosition.top), height - 20)
      return {
        left: `${fallbackPosition.left}px`,
        top: `${fallbackPosition.top}px`,
        width: `${width}px`,
        maxHeight: `${height}px`,
        usePanelHeader: true,
        arrowSide: fallback?.side ?? 'top',
        arrowPosition: fallback?.side === 'top' || fallback?.side === 'bottom'
          ? { left: `${arrowX}px` }
          : { top: `${arrowY}px` },
      }
    })
    const quickTreeTutorialPopoverStyle = computed(() => ({
      left: quickTreeTutorialPlacement.value.left,
      top: quickTreeTutorialPlacement.value.top,
      width: quickTreeTutorialPlacement.value.width,
      maxHeight: quickTreeTutorialPlacement.value.maxHeight,
    }))
    const quickTreeTutorialUsePanelHeader = computed(
      () => quickTreeTutorialPlacement.value.usePanelHeader,
    )
    const activeTreeRegistrationFormat = computed<TreeRegistrationFormat>(() =>
      quickTreeTutorialPractice.value ? 'quick' : treeRegistrationAction.value,
    )
    const completeTreeCoordinatesMatchPoint = computed(() => {
      const latitudeText = completeTreeDraft.value.latitude.trim()
      const longitudeText = completeTreeDraft.value.longitude.trim()
      if (!latitudeText || !longitudeText) return false
      const latitude = Number(latitudeText)
      const longitude = Number(longitudeText)
      const point = treeRegistrationPoint.value
      return Boolean(
        point &&
          isValidGeoPoint(latitude, longitude) &&
          Math.abs(latitude - point.lat) < 0.0000001 &&
          Math.abs(longitude - point.lng) < 0.0000001,
      )
    })
    const completeTreeMeasurementValid = computed(() => {
      const heightFilled = Boolean(completeTreeDraft.value.height.trim())
      const widthFilled = Boolean(completeTreeDraft.value.canopyWidth.trim())
      if (!heightFilled && !widthFilled) return true
      return parseMeasurementPair(completeTreeDraft.value.height, completeTreeDraft.value.canopyWidth).ok
    })
    const completeTreeAgeValid = computed(() => {
      const age = completeTreeDraft.value.age.trim()
      if (!age) return true
      const year = Number(age)
      return Number.isInteger(year) && year >= 1900 && year <= new Date().getFullYear()
    })
    const quickTreeCanSave = computed(() => {
      const isComplete = activeTreeRegistrationFormat.value === 'complete'
      return Boolean(
        canCreateTreeInOrganization.value &&
        treeRegistrationPoint.value &&
          selectedQuickTreeSpecies.value &&
          quickTreeBoundaryReady.value &&
          !quickTreePointOutsideMunicipality.value &&
          !quickTreeSaving.value &&
          !quickTreeSaveError.value &&
          quickTreeFlowState.value === 'draft' &&
          (!isComplete || (
            completeTreeCoordinatesMatchPoint.value &&
            completeTreeMeasurementValid.value &&
            completeTreeAgeValid.value &&
            ['NORMAL', 'TO_PRUNE', 'UNDER_OBSERVATION'].includes(completeTreeDraft.value.status) &&
            ['GOOD', 'EXCELLENT', 'POOR'].includes(completeTreeDraft.value.vigor)
          )),
      )
    })
    const quickTreeNotice = computed<QuickTreeNotice | null>(() => {
      if (quickTreeSaving.value) return { message: 'Salvando árvore…', tone: 'info' }
      if (quickTreeSaveError.value) {
        return {
          message: 'Não foi possível confirmar o cadastro. O ponto e a espécie foram mantidos.',
          tone: 'error',
          action: 'retry',
        }
      }
      if (quickTreeDefinitiveSaveError.value) {
        return { message: quickTreeDefinitiveSaveError.value, tone: 'error' }
      }
      if (quickSpeciesError.value) {
        return {
          message: 'Não foi possível carregar as espécies.',
          tone: 'error',
          action: 'species',
        }
      }
      if (quickTreeSpeciesLoaded.value && quickTreeSpecies.value.length === 0) {
        return {
          message: quickTreeCanManageSpecies.value
            ? 'Nenhuma espécie disponível. Abra o seletor e escolha Cadastrar espécie para incluir a primeira.'
            : 'Nenhuma espécie disponível. Peça ao gestor para cadastrar espécies.',
          tone: 'warning',
        }
      }
      if (quickTreeSpeciesPrompt.value && !selectedQuickTreeSpecies.value) return null
      if (quickTreeIsAdmin.value && !quickTreeMunicipalityCode.value) {
        return {
          message: 'Selecione a UF e o município IBGE antes de salvar na Base MapTree.',
          tone: 'info',
          icon: 'mdi-map-marker-radius-outline',
        }
      }
      if (
        quickTreeRequiresMunicipalityBoundary.value &&
        quickTreeBoundaryNeedsManager.value
      ) {
        return {
          message: quickTreeCanConfigureMunicipality.value
            ? 'A empresa está sem município configurado. Configure o limite oficial para liberar o cadastro.'
            : 'A empresa está sem município configurado. Procure o gestor.',
          tone: 'error',
          action: quickTreeCanConfigureMunicipality.value ? 'configure-municipality' : undefined,
        }
      }
      if (
        quickTreeRequiresMunicipalityBoundary.value &&
        quickTreeBoundaryError.value
      ) {
        return {
          message: 'Não foi possível carregar o limite municipal.',
          tone: 'error',
          action: 'boundary',
        }
      }
      if (quickTreeRequiresMunicipalityBoundary.value && quickTreeBoundaryLoading.value) {
        return { message: 'Carregando limite municipal…', tone: 'info' }
      }
      if (quickTreePointOutsideMunicipality.value || quickTreeBoundaryRejected.value) {
        return {
          message: `Este ponto está fora da área de cadastro de ${quickTreeMunicipalityName.value || 'Município/UF'}. Escolha outro local.`,
          tone: 'warning',
        }
      }
      if (treeRegistrationPoint.value && !selectedQuickTreeSpecies.value) {
        return { message: 'Escolha uma espécie para continuar.', tone: 'info' }
      }
      if (completeTreeValidationError.value) {
        return { message: completeTreeValidationError.value, tone: 'warning' }
      }
      if (activeTreeRegistrationFormat.value === 'complete' && treeRegistrationPoint.value) {
        if (!completeTreeCoordinatesMatchPoint.value) {
          return { message: 'Informe latitude e longitude válidas para atualizar o pino.', tone: 'warning' }
        }
        if (!completeTreeMeasurementValid.value) {
          const height = completeTreeDraft.value.height.trim()
          const width = completeTreeDraft.value.canopyWidth.trim()
          return {
            message: height && !width
              ? 'Informe também a largura da copa.'
              : width && !height
                ? 'Informe também a altura.'
                : 'Informe altura maior que zero e largura da copa válida.',
            tone: 'warning',
          }
        }
        if (!completeTreeAgeValid.value) {
          return { message: `Informe um ano entre 1900 e ${new Date().getFullYear()}.`, tone: 'warning' }
        }
      }
      return null
    })
    const quickTreeCardStatus = computed<QuickTreeCardStatus>(() => {
      if (quickTreeTutorialPractice.value && quickTreeFlowState.value === 'success') {
        return {
          title: 'Prática concluída',
          detail: 'Nenhuma árvore foi enviada para a API.',
          tone: 'success',
          icon: 'mdi-check-circle-outline',
        }
      }
      const notice = quickTreeNotice.value
      if (notice) {
        const title = notice.action === 'retry' ? 'Não foi possível salvar' : notice.message
        return {
          title,
          detail:
            notice.action === 'retry'
              ? `Não foi possível confirmar o cadastro. ${quickTreeSaveError.value}`
              : undefined,
          tone: notice.tone,
          icon:
            notice.action === 'retry' || notice.tone === 'error'
              ? 'mdi-alert-circle-outline'
              : notice.tone === 'success'
                ? 'mdi-check-circle-outline'
                : notice.tone === 'warning'
                  ? 'mdi-alert-outline'
                  : notice.message.startsWith('Salvando')
                    ? 'mdi-tree'
                    : 'mdi-map-marker-outline',
          action: notice.action,
        }
      }
      if (quickTreeFlowState.value === 'success' || quickTreeSuccessMessage.value) {
        return {
          title: 'Árvore cadastrada com sucesso',
          detail: `${selectedQuickTreeSpecies.value?.commonName || 'Espécie selecionada'} · ${quickTreeSessionCount.value} nesta sessão`,
          tone: 'success',
          icon: 'mdi-check-circle-outline',
        }
      }
      if (!treeRegistrationPoint.value) {
        return {
          title: 'Toque no mapa no local onde a árvore está',
          detail: 'Depois escolha a espécie e confirme o cadastro.',
          tone: 'info',
          icon: 'mdi-map-marker-outline',
        }
      }
      return {
        title: quickTreePointOutsideMunicipality.value
          ? 'Escolha um ponto dentro do limite municipal.'
          : 'Revise o ponto e salve a árvore.',
        detail: selectedQuickTreeSpecies.value
          ? `Espécie: ${selectedQuickTreeSpecies.value.commonName}. Arraste o pino ou toque em outro ponto para ajustar.`
          : 'O ponto está marcado. Agora escolha a espécie.',
        tone: 'info',
        icon: 'mdi-map-marker-outline',
      }
    })
    const registrationCardDraft = computed<TreeRegistrationDraft>(() => ({
      ...completeTreeDraft.value,
      speciesId: quickTreeSpeciesId.value,
    }))
    watch(quickTreeSpeciesId, () => {
      if (quickTreeSaving.value || quickTreeSaveError.value) return
      quickTreeDefinitiveSaveError.value = ''
      quickTreeSpeciesPrompt.value = false
      quickTreeSuccessMessage.value = ''
      if (
        quickTreeTutorialPractice.value &&
        quickTreeTutorialStep.value === 2 &&
        selectedQuickTreeSpecies.value
      ) {
        quickTreeTutorialStep.value = 3
        void updateQuickTreeTutorialTarget()
      } else if (quickTreeTutorialPractice.value && quickTreeTutorialStep.value === 2) {
        scheduleQuickTreeTutorialMeasurement()
      }
    })
    const nestObservationDialog = ref(false)
    const savingNestObservation = ref(false)
    const nestObservationForm = ref({
      quantity: '',
      estimatedAgeYears: '',
      averageSizeCm: '',
      notes: '',
    })
    const isSimulationMode = ref(false)
    const dailyRouteDate = computed(() => {
      const value = currentRoute.query.routeDate
      return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ''
    })
    const router = useRouter()
    const dailyRouteStops = ref<DailyRouteStopSnapshot[]>([])
    const dailyRouteState = ref<'loading' | 'ready' | 'empty' | 'completed' | 'error'>('loading')
    let dailyRouteRequest = 0
    const dailyRouteVisible = computed(() =>
      Boolean(dailyRouteDate.value && dailyRouteStops.value.length),
    )
    const nextDailyRouteStop = computed(() => dailyRouteStops.value[0] || null)

    /* ---------- Carregamento Progressivo ---------- */
    const loadRadius = ref(2) // Raio inicial em km
    const maxRadius = ref(50) // Raio máximo em km
    const totalTreesInArea = ref(0) // Total de árvores disponíveis na API
    const hasMoreTrees = ref(false) // Se há mais árvores para carregar
    const autoLoadOnZoom = ref(true) // Carregar automaticamente ao ampliar o mapa
    const followUserPosition = ref(false) // Se true, mapa segue o usuário automaticamente
    const userHasMovedMap = ref(false) // Detecta se usuário navegou manualmente no mapa
    const loadedTreeIds = new Set<string>() // Cache para evitar duplicatas
    const archivedTreeMapIds = new Set<string>()
    const partialBoundsView = ref(false)
    let boundsRequestId = 0
    let boundsRequestController: AbortController | null = null
    const blockingMapLoading = computed(() => isInitialMapLoading.value)

    /* ---------- Sistema de Regiões ---------- */
    const availableRegions = ref<Region[]>(CEARA_REGIONS)
    const selectedRegion = ref<Region | null>(null)
    const regionTrees = ref<Map<string, TreeOnMap[]>>(new Map()) // Cache por região
    const tileCache = ref<Map<string, TreeOnMap[]>>(new Map()) // Cache por tile
    const loadingRegion = ref(false)
    const cityStats = ref<{
      total: number
      withRisk: number
      byStatus: Record<string, number>
    } | null>(null)
    let lastLoadedBounds: L.LatLngBounds | null = null
    let lastLoadedZoom: number | null = null

    const clearTreeLoadCache = () => {
      loadedTreeIds.clear()
      tileCache.value = new Map()
      lastLoadedBounds = null
      lastLoadedZoom = null
    }

    const applyPendingTreeMapMutations = () => {
      const mutations = consumeTreeMapMutations()
      if (!mutations.length) return mutations

      applyTreeMapMutationsToIds(mutations, archivedTreeMapIds)
      clearTreeLoadCache()
      clearRegionPipelineCache()
      regionTrees.value = new Map()
      trees.value = filterArchivedMapTrees(trees.value, archivedTreeMapIds)
      const selectedId = selectedTree.value?.id
      if (selectedId && (archivedTreeMapIds.has(selectedId) ||
        mutations.some(({ treeId, action }) => treeId === selectedId && action === 'REFRESH'))) {
        selectedTree.value = null
      }
      return mutations
    }

    /* ---------- Carregar Regiões do Backend ---------- */
    const loadRegionsFromApi = async () => {
      if (!isMapActive) return
      const activationId = mapActivationId
      try {
        // Tenta buscar do endpoint /regions (novo)
        const res = await apiConnect.getRegions()
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
        if (res.data && res.data.length > 0) {
          // Converte do formato da API para o formato interno
          availableRegions.value = res.data.map((r) => ({
            id: r.slug,
            name: r.name,
            type: r.type as 'city' | 'district' | 'state' | 'quadrant',
            bounds: {
              north: r.north,
              south: r.south,
              east: r.east,
              west: r.west,
            },
            center: {
              lat: (r.north + r.south) / 2,
              lng: (r.east + r.west) / 2,
            },
            loaded: false,
          }))
          console.log(`${availableRegions.value.length} regiões carregadas do banco`)
        }
      } catch {
        // Silencioso - usa hardcoded como fallback
        console.log('Usando regiões hardcoded (endpoint /regions não disponível)')
      }
    }

    /* ---------- Configuração de Solo ---------- */
    const soilRenderMode = ref<SoilRenderMode>('circles')
    const showSoilControls = ref(false)

    /* ---------- Accordion Sidebar ---------- */
    const expandedPanels = ref(['carregamento', 'filtros'])

    /* ---------- Abas do Novo Sidebar v2 ---------- */
    const activeTab = ref<'inventario' | 'carregar' | 'arvores' | 'config'>('inventario')

    /* ---------- IA Drawer ---------- */
    const aiDrawerOpen = ref(false)
    const aiTreeData = ref<TreeWithAi | null>(null)
    const fieldMeasurement = ref<Measurement>()
    const fieldWireHeight = ref<number>()
    let treeDetailsRequest = 0
    const aiDetailsError = ref('')
    const aiPredictionState = ref<'loading' | 'available' | 'unavailable' | 'error'>('loading')

    watch(
      aiDrawerOpen,
      (isOpen) => {
        if (isOpen) return

        // Respostas iniciadas antes de fechar não podem repovoar o card oculto.
        treeDetailsRequest += 1
        if (!preserveSelectionRestoreOnDrawerClose) cancelMapTreeSelectionRestore()
      },
      { flush: 'sync' },
    )

    /* ---------- Computed ---------- */
    const categoryFilteredTrees = computed(() =>
      selectTreeMapTrees(
        densityTrees.value,
        'ALL',
        selectedSpecies.value === 'all' ? treeDensityDimension.value : 'species',
        selectedSpecies.value === 'all' ? treeDensityCategory.value : selectedSpecies.value,
        treeOriginFilter.value,
        appStore.user?.id,
      ),
    )
    const filteredTrees = computed(() =>
      selectTreeMapTrees(
        densityTrees.value,
        activeFilter.value,
        selectedSpecies.value === 'all' ? treeDensityDimension.value : 'species',
        selectedSpecies.value === 'all' ? treeDensityCategory.value : selectedSpecies.value,
        treeOriginFilter.value,
        appStore.user?.id,
      ),
    )
    const statusFilteredTrees = computed(() =>
      selectTreeMapTrees(
        densityTrees.value,
        activeFilter.value,
        treeDensityDimension.value,
        'all',
        treeOriginFilter.value,
        appStore.user?.id,
      ),
    )
    const treeDensityCategories = computed(() =>
      getTreeDensityCategories(statusFilteredTrees.value, treeDensityDimension.value),
    )
    const treeDensityHeatPoints = computed(() =>
      getTreeDensityHeatPoints(filteredTrees.value, treeDensityDimension.value, 'all'),
    )
    const treeDensityCells = computed(() =>
      buildTreeDensityCells(filteredTrees.value, treeDensityDimension.value, 250, 'all'),
    )
    const topDensityCell = computed(() => treeDensityCells.value[0] || null)
    const speciesDistribution = computed(() => countTreesBySpecies(statusFilteredTrees.value))
    const crownAreaEstimate = computed(() => estimateTotalCrownAreaM2(filteredTrees.value))
    const densityDimensionItems: Array<{ title: string; value: TreeDensityDimension }> = [
      { title: 'Espécie', value: 'species' },
      { title: 'Status', value: 'status' },
      { title: 'Vigor', value: 'vigor' },
      { title: 'Risco operacional', value: 'proximity' },
      { title: `${NEST_ICON} Ninhos registrados`, value: 'nests' },
      { title: 'Área de copa estimada', value: 'canopy' },
    ]

    // Contagens rápidas respeitam status e categoria; a camada de inventário usa a mesma seleção.
    const treeCount = computed(() => filteredTrees.value.length)
    const allFilterCount = computed(() => categoryFilteredTrees.value.length)
    const dangerCount = computed(
      () =>
        categoryFilteredTrees.value.filter((tree) =>
          ['CRITICAL', 'TO_PRUNE', 'DANGER'].includes(tree.status.toUpperCase()),
        ).length,
    )
    const criticalCount = computed(
      () => categoryFilteredTrees.value.filter((tree) => tree.status === 'CRITICAL').length,
    )
    const toPruneCount = computed(
      () => categoryFilteredTrees.value.filter((tree) => tree.status === 'TO_PRUNE').length,
    )
    // Refs reativas para bounds do mapa (para tornar visibleTreeCount reativo)
    const mapBounds = ref<L.LatLngBounds | null>(null)
    const mapZoom = ref<number>(DEFAULT_ZOOM)
    const mapStylePreview = computed(() => {
      const center = mapBounds.value?.getCenter()
      const latitude = Math.max(-85.05112878, Math.min(85.05112878, center?.lat ?? DEFAULT_LAT))
      const longitude = Math.max(-180, Math.min(180, center?.lng ?? DEFAULT_LNG))
      const zoom = Math.max(13, Math.min(17, Math.round(mapZoom.value)))
      const worldSize = 2 ** zoom
      const tileX = Math.max(
        0,
        Math.min(worldSize - 1, Math.floor(((longitude + 180) / 360) * worldSize)),
      )
      const latitudeRadians = (latitude * Math.PI) / 180
      const tileY = Math.max(
        0,
        Math.min(
          worldSize - 1,
          Math.floor(
            ((1 - Math.asinh(Math.tan(latitudeRadians)) / Math.PI) / 2) * worldSize,
          ),
        ),
      )
      const imageUrl =
        mapStyle.value === 'street'
          ? `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${tileY}/${tileX}`
          : `https://a.tile.openstreetmap.org/${zoom}/${tileX}/${tileY}.png`

      return {
        backgroundImage: `linear-gradient(180deg, rgb(0 0 0 / 5%) 20%, rgb(0 0 0 / 58%) 100%), url("${imageUrl}")`,
        label: mapStyle.value === 'street' ? 'Satélite' : 'Mapa',
        attribution:
          mapStyle.value === 'street' ? '© Esri' : '© OpenStreetMap contributors',
      }
    })

    // Contador de árvores visíveis na tela (bounds atual do mapa).
    // Os bounds só mudam no 'moveend', não a cada frame. Conta com loop simples, sem alocar
    // array intermediário, para suportar volumes grandes sem travar.
    const visibleTreeCount = computed(() => {
      const list = filteredTrees.value
      const bounds = mapBounds.value
      if (!map || !bounds) return list.length
      let count = 0
      for (let i = 0; i < list.length; i++) {
        const t = list[i]!
        if (bounds.contains([t.latitude, t.longitude])) count++
      }
      return count
    })

    /* ---------- Notificação ---------- */
    const notify = (text: string, color = 'success') => {
      snackbarText.value = text
      snackbarColor.value = color
      snackbar.value = true
    }

    const routeStopIcon = (order: number): L.DivIcon =>
      L.divIcon({
        html: `<div class="daily-route-stop-icon"><span>${order}</span></div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        className: 'daily-route-marker',
      })

    const renderDailyRoute = () => {
      if (!dailyRouteLayer || !map) return
      dailyRouteLayer.clearLayers()
      if (dailyRoadRoutingControl && map) {
        map.removeControl(dailyRoadRoutingControl)
        dailyRoadRoutingControl = null
      }
      if (!dailyRouteStops.value.length) return
      treeClusterGroup?.clearLayers()

      const points = dailyRouteStops.value.map((stop) => L.latLng(stop.latitude, stop.longitude))

      if (points.length > 1) {
        // Linha de referência imediata enquanto o provedor calcula o trajeto por ruas.
        L.polyline(points, {
          color: '#2563EB',
          weight: 4,
          opacity: 0.28,
          dashArray: '8 8',
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(dailyRouteLayer)

        // O Routing Machine transforma os waypoints em um trajeto viário real.
        dailyRoadRoutingControl = L.Routing.control({
          plan: L.Routing.plan(points, {
            addWaypoints: false,
            draggableWaypoints: false,
            createMarker: () => false,
          }),
          lineOptions: {
            extendToWaypoints: false,
            missingRouteTolerance: 0,
            styles: [
              { color: '#0F2F5F', opacity: 0.18, weight: 11 },
              { color: '#2563EB', opacity: 0.92, weight: 6 },
            ],
          },
          addWaypoints: false,
          fitSelectedRoutes: true,
          showAlternatives: false,
          show: false,
        }).addTo(map)

        dailyRoadRoutingControl.on('routingerror', () => {
          notify(
            'Não foi possível calcular o trajeto pelas ruas. A sequência das paradas continua disponível.',
            'warning',
          )
        })
      }

      dailyRouteStops.value.forEach((stop) => {
        const marker = L.marker([stop.latitude, stop.longitude], {
          icon: routeStopIcon(stop.order),
          zIndexOffset: 1200,
        })
        marker.bindTooltip(`Parada ${stop.order}`, {
          direction: 'top',
          offset: [0, -15],
          className: 'daily-route-tooltip',
        })
        marker.bindPopup(
          `
          <div style="min-width:180px;font-family:system-ui,sans-serif;">
            <strong style="color:var(--mt-status-success);">Parada ${stop.order}</strong>
            <p style="margin:6px 0 2px;font-weight:700;">${escapeHtml(stop.label || `Árvore #${stop.id.slice(-6)}`)}</p>
            <p style="margin:0;color:var(--mt-text-muted);font-size:12px;">${stop.latitude.toFixed(5)}, ${stop.longitude.toFixed(5)}</p>
          </div>
        `,
          { className: 'daily-route-popup' },
        )
        dailyRouteLayer!.addLayer(marker)
      })

      if (points.length > 1)
        map.fitBounds(L.latLngBounds(points), { padding: [80, 80], maxZoom: 16 })
      else map.setView(points[0]!, 17)
    }

    const loadDailyRoute = async () => {
      const request = ++dailyRouteRequest
      const date = dailyRouteDate.value
      if (!isMapActive) return
      dailyRouteStops.value = []
      dailyRouteState.value = 'loading'
      renderDailyRoute()
      if (!date) return

      try {
        const schedules = await getDailyRouteSchedules(date)
        if (isDestroyed || !isMapActive || request !== dailyRouteRequest) return
        dailyRouteStops.value = getPendingMapStops(schedules)
        if (dailyRouteStops.value.length) dailyRouteState.value = 'ready'
        else if (schedules.some((stop) => stop.status === 'PENDING'))
          dailyRouteState.value = 'empty'
        else
          dailyRouteState.value = schedules.some((stop) => stop.status === 'COMPLETED')
            ? 'completed'
            : 'empty'
        renderDailyRoute()
      } catch {
        if (!isDestroyed && isMapActive && request === dailyRouteRequest) dailyRouteState.value = 'error'
      }
    }

    const exitDailyRoute = () => {
      const query = { ...currentRoute.query }
      delete query.routeDate
      void router.replace({ query })
    }

    const refreshVisibleDailyRoute = () => {
      if (document.visibilityState !== 'visible' || !isMapActive) return
      void (async () => {
        const membershipChanged = await refreshCurrentUserProfile()
        if (membershipChanged) await refreshMapAfterMembershipChange()
        else if (getPendingMapTreeSelectionRestore()) await refreshMapAfterMembershipChange()
        else if (dailyRouteDate.value) await loadDailyRoute()
        else await refreshMapDataIfStale()
        if (
          isMapActive &&
          canCreateTreeInOrganization.value &&
          quickTreeRequiresMunicipalityBoundary.value &&
          !quickTreeMunicipalityGeometry.value
        ) {
          void loadQuickTreeMunicipalityBoundary()
        }
      })()
    }

    const openExternalNavigation = (stop: DailyRouteStopSnapshot | null) => {
      if (!stop) return
      const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${stop.latitude},${stop.longitude}`)}&travelmode=driving`
      window.open(url, '_blank', 'noopener,noreferrer')
    }

    watch(dailyRouteDate, loadDailyRoute)

    /* ---------- Ícones ---------- */
    const createTreeIcon = (
      status: string,
      commonName: string,
      scientificName: string,
      source?: string | null,
    ): L.DivIcon => {
      const cfg = getStatusCfg(status)
      return createTreeSpeciesMarkerIcon({
        commonName,
        scientificName,
        source,
        statusColor: cfg.border,
        size: treeMarkerSize.value,
      })
    }

    const createLocationEditIcon = (): L.DivIcon =>
      L.divIcon({
        html: `<div aria-hidden="true" style="
          width:42px;height:42px;border:4px solid #fff;border-radius:50% 50% 50% 0;
          transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;
          background:#f59e0b;box-shadow:0 0 0 5px rgba(245,158,11,.35),0 4px 12px rgba(0,0,0,.45);
          font-size:20px;cursor:grab;
        "><span style="transform:rotate(45deg)">↕</span></div>`,
        iconSize: [46, 46],
        iconAnchor: [23, 42],
        popupAnchor: [0, -42],
        className: 'tree-location-edit-marker',
      })

    const createUserIcon = (): L.DivIcon =>
      L.divIcon({
        html: `<div style="
        background:linear-gradient(135deg,#1565C0,#42A5F5);border:3px solid #fff;border-radius:50%;
        width:100%;height:100%;display:flex;align-items:center;justify-content:center;
        font-size:16px;box-shadow:0 0 16px rgba(25,118,210,0.5);animation:userPulse 2s infinite;
      ">📍</div>`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
        className: 'user-icon-marker',
      })

    /* ---------- API ---------- */

    /**
     * Converte dados da API para o formato TreeOnMap
     */
    const parseTreeData = (t: TreeApiRecord): TreeOnMap | null => {
      if (archivedTreeMapIds.has(t.id)) return null
      const latValue = t.lat ?? t.latitude
      const lngValue = t.lng ?? t.longitude
      if (latValue == null || lngValue == null || latValue === '' || lngValue === '') return null
      const lat = Number(latValue)
      const lng = Number(lngValue)
      if (!isValidGeoPoint(lat, lng)) return null

      const latestMeasurement = t.measurements?.find(
        ({ height }) => Number.isFinite(height) && height >= 0,
      )
      const curH =
        t.currentHeight ??
        latestMeasurement?.height ??
        t.estimatedHeight ??
        t.estimated_height_m ??
        t.aiPrediction?.estimated_height_m
      const wireH = t.wireHeight ?? t.wire_height_m ?? t.aiPrediction?.wire_height_m
      const treeStatus = t.effectiveStatus || t.measuredStatus || t.status || 'NORMAL'
      const isDanger = ['CRITICAL', 'TO_PRUNE', 'DANGER'].includes(treeStatus.toUpperCase())
      const pruningDate = t.lastPruneDate ? Date.parse(t.lastPruneDate) : NaN
      const pruningLabel = Number.isFinite(pruningDate)
        ? `Última poda em ${pruningDateFormatter.format(pruningDate)}`
        : t.status === 'PRUNED'
          ? 'Poda registrada'
          : undefined

      // Extrair dados de solo se disponíveis
      const savedSoil = t.solo?.[0] || t.soil || t.aiPrediction?.soil
      const soilQuality = t.soil?.quality || t.soilQuality || savedSoil?.quality || 'UNKNOWN'
      const vigor = t.vigor || t.soil?.vigor || 'UNKNOWN'
      const nestObservation = Array.isArray(t.nestObservations) ? t.nestObservations[0] : null

      return {
        id: t.id,
        name: t.name || undefined,
        speciesId: t.idSpecies || t.speciesId || t.species?.id || undefined,
        createdById: t.createdById || undefined,
        source: t.source,
        isMine: t.isMine ?? Boolean(appStore.user?.id && t.createdById === appStore.user.id),
        canReviewMunicipality: t.canReviewMunicipality,
        canConfirmMunicipality: t.canConfirmMunicipality,
        reviewState: t.reviewState,
        verificationStatus: t.verificationStatus,
        municipalityCode: t.municipalityCode,
        reviewedAt: t.reviewedAt
          ? t.reviewedAt instanceof Date
            ? t.reviewedAt.toISOString()
            : String(t.reviewedAt)
          : null,
        reviewedById: t.reviewedById ?? null,
        updatedAt: t.updatedAt
          ? t.updatedAt instanceof Date
            ? t.updatedAt.toISOString()
            : String(t.updatedAt)
          : undefined,
        latitude: lat,
        longitude: lng,
        address: t.address ?? undefined,
        status: treeStatus,
        registeredStatus: t.status || undefined,
        lastPruneDate: t.lastPruneDate ?? null,
        pruningLabel,
        speciesName: t.species?.commonName || 'Espécie não identificada',
        scientificName: t.species?.scientificName || '',
        family: t.species?.family || '',
        nearPowerLine: isDanger,
        soilQuality: soilQuality,
        soilStatus: t.soilStatus || (savedSoil ? 'COMPLETED' : undefined),
        vigor: vigor,
        currentHeight: curH,
        wireHeight: wireH,
        ...(latestMeasurement &&
        Number.isFinite(latestMeasurement.canopyWidth) &&
        latestMeasurement.canopyWidth > 0
          ? { canopyWidthMeters: latestMeasurement.canopyWidth }
          : {}),
        ...(nestObservation
          ? {
              nestCount: Number(nestObservation.quantity),
              nestAgeYears: Number.isFinite(nestObservation.estimatedAgeYears)
                ? nestObservation.estimatedAgeYears
                : undefined,
              averageNestSizeCm: Number.isFinite(nestObservation.averageSizeCm)
                ? nestObservation.averageSizeCm
                : undefined,
            }
          : {}),
      }
    }

    /**
     * Carrega árvores próximas ao usuário com raio progressivo
     * Inicia com 2km e permite expandir até o máximo definido
     */
    const fetchTreesNearby = async (reset = false, silent = false) => {
      if (!isMapActive) return
      const activationId = mapActivationId
      if (isMobile.value) return fetchTreesInBounds(silent, true)
      console.log(
        '[PruningMap] fetchTreesNearby chamado. userLat:',
        userLat.value,
        'userLng:',
        userLng.value,
      )
      if (!userLat.value || !userLng.value) {
        // A consulta acompanha a área visível e não pede localização ao abrir o mapa.
        return fetchTreesLegacy(silent)
      }

      loadingTrees.value = true
      try {
        if (reset) {
          // Começa pelo raio inicial sem apagar os dados até a consulta confirmar.
          loadRadius.value = 2
        }

        const limit = loadRadius.value <= 2 ? 500 : loadRadius.value <= 5 ? 2000 : 5000
        const res = await apiConnect.getTreesNearby(
          userLat.value,
          userLng.value,
          loadRadius.value,
          limit,
          false,
          treeOriginFilter.value,
        )
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
        treeDataError.value = ''

        if (reset) {
          clearTreeLoadCache()
          trees.value = []
        }

        const newTrees: TreeOnMap[] = []
        let duplicates = 0

        ;(res.data || []).forEach((t: TreeApiRecord) => {
          if (loadedTreeIds.has(t.id)) {
            duplicates++
            return
          }
          const parsed = parseTreeData(t)
          if (parsed) {
            loadedTreeIds.add(t.id)
            newTrees.push(parsed)
          }
        })

        // Adiciona novas árvores à lista existente
        trees.value = [...trees.value, ...newTrees]

        // Verifica se há mais árvores para carregar
        totalTreesInArea.value = res.data?.length || 0
        hasMoreTrees.value = loadRadius.value < maxRadius.value && totalTreesInArea.value >= limit

        console.log(
          `Raio ${loadRadius.value}km: ${newTrees.length} novas, ${duplicates} duplicatas, total: ${trees.value.length}`,
        )
        if (!silent) notify(`${trees.value.length} árvore(s) próximas carregada(s)`, 'success')

        // Centraliza no usuário na primeira carga
        if (reset && map && trees.value.length > 0) {
          map.setView([userLat.value, userLng.value], 15)
        }
      } catch (err: unknown) {
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
        console.error('Erro ao buscar árvores próximas:', err)
        const status = isAxiosError(err) ? err.response?.status : undefined
        if (status === 500 || status === 404) {
          console.log('[PruningMap] API /trees/nearby indisponível, consultando a área visível')
          return fetchTreesInBounds(silent, false)
        }
        treeDataError.value = 'Não foi possível carregar as árvores desta área.'
        if (!silent) notify('Erro ao carregar árvores próximas', 'error')
      } finally {
        loadingTrees.value = false
      }
    }

    /**
     * Expande o raio de busca e carrega mais árvores
     */
    const loadMoreTrees = async () => {
      if (loadRadius.value < 5) loadRadius.value = 5
      else if (loadRadius.value < 10) loadRadius.value = 10
      else if (loadRadius.value < 20) loadRadius.value = 20
      else loadRadius.value = maxRadius.value

      await fetchTreesNearby(false)
    }

    const zoomInToSeeMoreTrees = () => map?.zoomIn()

    /**
     * Carrega árvores da área visível no mapa (bounds)
     * Útil quando usuário navega para outra região
     */
    const fetchTreesInBounds = async (silent = false, replaceVisibleArea = isMobile.value) => {
      if (!map || !isMapActive) return false
      const activationId = mapActivationId

      const bounds = map.getBounds()
      const north = bounds.getNorth()
      const south = bounds.getSouth()
      const east = bounds.getEast()
      const west = bounds.getWest()
      const requestId = ++boundsRequestId
      boundsRequestController?.abort()
      const controller = new AbortController()
      boundsRequestController = controller

      loadingTrees.value = true
      try {
        const res = await apiConnect.getTreesInBounds(
          north,
          south,
          east,
          west,
          TREE_MAP_BOUNDS_LIMIT,
          controller.signal,
          treeOriginFilter.value,
        )
        if (
          requestId !== boundsRequestId || isDestroyed || !isMapActive ||
          activationId !== mapActivationId || !map || !map.getBounds().equals(bounds)
        )
          return false

        treeDataError.value = ''
        const records = res.data || []
        const areaTrees = uniqueTreeMapPoints(
          records
            .map((tree: TreeApiRecord) => parseTreeData(tree))
            .filter((tree): tree is TreeOnMap => tree !== null),
        )
        partialBoundsView.value = records.length >= TREE_MAP_BOUNDS_LIMIT
        totalTreesInArea.value = records.length
        hasMoreTrees.value = partialBoundsView.value

        if (replaceVisibleArea) {
          clearTreeLoadCache()
          areaTrees.forEach((tree) => loadedTreeIds.add(tree.id))
          trees.value = areaTrees
        } else {
          const current = new Map(trees.value.map((tree) => [tree.id, tree]))
          areaTrees.forEach((tree) => {
            current.set(tree.id, tree)
            loadedTreeIds.add(tree.id)
          })
          trees.value = [...current.values()]
        }

        if (!silent) {
          notify(
            partialBoundsView.value
              ? `Exibindo até ${TREE_MAP_BOUNDS_LIMIT.toLocaleString('pt-BR')} árvores. Aproxime o mapa para detalhar esta área.`
              : `${areaTrees.length} árvore(s) da área visível carregada(s)`,
            partialBoundsView.value ? 'info' : 'success',
          )
        }
        return true
      } catch (err) {
        if (!controller.signal.aborted && isMapActive && activationId === mapActivationId) {
          console.error('Erro ao buscar árvores na área:', err)
          treeDataError.value = 'Não foi possível carregar as árvores desta área.'
          if (!silent) notify('Não foi possível carregar as árvores desta área.', 'error')
        }
        return false
      } finally {
        if (requestId === boundsRequestId) {
          loadingTrees.value = false
          boundsRequestController = null
        }
      }
    }

    const focusInitialTreeCluster = () => {
      if (!map || trees.value.length === 0 || !isInitialLoad.value) return

      const cluster = getDensestTreeMapCluster(trees.value)
      if (cluster.length === 0) return

      if (cluster.length === 1) {
        const tree = cluster[0]!
        map.setView([tree.latitude, tree.longitude], 14)
      } else {
        map.fitBounds(L.latLngBounds(cluster.map((tree) => [tree.latitude, tree.longitude])), {
          padding: [50, 50],
          maxZoom: 15,
        })
      }

      isInitialLoad.value = false
    }

    /**
     * Fallback: endpoint tradicional quando não há geolocalização
     */
    const fetchTreesLegacy = async (silent = false) => fetchTreesInBounds(silent, true)

    // Alias para compatibilidade com código existente
    const fetchTrees = fetchTreesNearby

    /* ---------- Carregamento por Região ---------- */
    const fetchTreesByRegion = async (region: Region, reset = true, preserveViewport = false) => {
      if (!isMapActive) return
      const activationId = mapActivationId
      if (reset) {
        trees.value = []
        clearTreeLoadCache()
        regionTrees.value.clear()
        selectedRegion.value = region
      }

      loadingRegion.value = true
      try {
        // Verifica se já temos dados desta região em cache
        const cached = regionTrees.value.get(region.id)
        if (cached && !reset) {
          const newTrees = cached.filter((t) => !loadedTreeIds.has(t.id))
          newTrees.forEach((t) => loadedTreeIds.add(t.id))
          trees.value = [...trees.value, ...newTrees]
          notify(`${newTrees.length} árvores da região ${region.name} (cache)`, 'success')
          return
        }

        // Tenta usar endpoint de cidade (mais eficiente) ou fallback para bounds
        let regionTreeList: TreeOnMap[] = []

        try {
          // Primeiro tenta o endpoint específico de cidade
          const cityRes = await apiConnect.getTreesByCity(region.id, 10000, treeOriginFilter.value)
          regionTreeList = (cityRes.data.trees || [])
            .map((t: TreeApiRecord) => parseTreeData(t))
            .filter((t): t is TreeOnMap => t !== null)
        } catch {
          if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
          // Fallback: usa bounds se endpoint de cidade não existir ou falhar
          const res = await apiConnect.getTreesInBounds(
            region.bounds.north,
            region.bounds.south,
            region.bounds.east,
            region.bounds.west,
            10000,
            undefined,
            treeOriginFilter.value,
          )
          regionTreeList = (res.data || [])
            .map((t: TreeApiRecord) => parseTreeData(t))
            .filter((t): t is TreeOnMap => t !== null)
        }

        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return

        // Armazena em cache
        regionTrees.value.set(region.id, regionTreeList)

        // Adiciona à lista global
        regionTreeList.forEach((t) => {
          if (!loadedTreeIds.has(t.id)) {
            loadedTreeIds.add(t.id)
            trees.value.push(t)
          }
        })

        notify(`${regionTreeList.length} árvores carregadas de ${region.name}`, 'success')

        // Centraliza no mapa
        if (map && !preserveViewport) {
          map.flyTo([region.center.lat, region.center.lng], 13, { duration: 1 })
        }
      } catch (err) {
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
        console.error('Erro ao carregar região:', err)
        notify('Erro ao carregar dados da região', 'error')
      } finally {
        loadingRegion.value = false
      }
    }

    /* ---------- Carregar Estatísticas de Cidade ---------- */
    const loadCityStats = async (region: Region | string) => {
      // Se receber string (ID), busca o objeto completo
      let regionObj: Region | null = null
      if (typeof region === 'string') {
        regionObj = availableRegions.value.find((r) => r.id === region) || null
        if (!regionObj) {
          notify('Região não encontrada', 'error')
          return null
        }
      } else {
        regionObj = region
      }

      selectedRegion.value = regionObj
      const activationId = mapActivationId

      try {
        const res = await apiConnect.getCityStats(regionObj.id, treeOriginFilter.value)
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return null
        const stats = res.data
        cityStats.value = stats

        // Atualiza contadores na UI (pode ser usado para mostrar preview)
        notify(`${stats.name}: ${stats.total} árvores (${stats.withRisk} em risco)`, 'info')

        return stats
      } catch {
        if (!isMapActive || activationId !== mapActivationId) return null
        // Silencioso - estatísticas são opcionais
        cityStats.value = null
        return null
      }
    }

    const onRegionSelected = async (region: Region) => {
      selectedRegion.value = region
      if (map) {
        map.flyTo([region.center.lat, region.center.lng], 13, { duration: 1 })
      }
      if (isMobile.value) {
        await loadCityStats(region)
        return
      }
      await Promise.all([loadCityStats(region), fetchTreesByRegion(region, true)])
    }

    /* ---------- Carregamento por Tiles (Dinâmico) ---------- */
    let isLoadingTiles = false
    const loadVisibleTiles = async (silent = false) => {
      if (!map || !isMapActive || isLoadingTiles) return false
      const activationId = mapActivationId

      if (isMobile.value) return fetchTreesInBounds(silent, false)

      const bounds = map.getBounds()
      const zoom = map.getZoom()

      if (zoom < 8) {
        if (!silent) notify('Aproxime o mapa para carregar árvores individuais', 'info')
        return false
      }

      if (zoom < 12) {
        return fetchTreesInBounds(silent, false)
      }

      const visibleTiles = getVisibleTiles(
        {
          north: bounds.getNorth(),
          south: bounds.getSouth(),
          east: bounds.getEast(),
          west: bounds.getWest(),
        },
        Math.min(zoom, 16),
      ) // Limita zoom para tiles

      isLoadingTiles = true
      loadingTrees.value = true
      let newTreesCount = 0
      let tileLoadFailed = false

      try {
        for (const tileCoord of visibleTiles.slice(0, 20)) {
          if (isDestroyed || !isMapActive || activationId !== mapActivationId) return false
          // Máximo 20 tiles por vez (aumentado para grandes volumes)
          const tileKey = getTileKey(tileCoord, treeOriginFilter.value)

          // Pula se já está em cache
          if (tileCache.value.has(tileKey)) continue

          const tileData = await loadTileData(tileCoord, treeOriginFilter.value)
          if (isDestroyed || !isMapActive || activationId !== mapActivationId) return false
          if (!tileData || !tileData.trees) {
            tileLoadFailed = true
            continue
          }

          // Processa árvores do tile
          const tileTrees = tileData.trees
            .map((t: TreeApiRecord) => parseTreeData(t))
            .filter((t): t is TreeOnMap => t !== null)

          tileCache.value.set(tileKey, tileTrees)

          newTreesCount += tileTrees.length
        }

        if (tileLoadFailed) {
          treeDataError.value = 'Não foi possível carregar árvores de parte desta área.'
          if (!silent) notify(treeDataError.value, 'error')
          return false
        }

        const visibleTileKeys = new Set(visibleTiles.slice(0, 20).map((tile) => getTileKey(tile, treeOriginFilter.value)))
        for (const cachedTileKey of tileCache.value.keys()) {
          if (!visibleTileKeys.has(cachedTileKey)) tileCache.value.delete(cachedTileKey)
        }
        const areaTrees = uniqueTreeMapPoints(
          [...visibleTileKeys].flatMap((tileKey) => tileCache.value.get(tileKey) || []),
        )
        const mergedTrees = new Map(trees.value.map((tree) => [tree.id, tree]))
        areaTrees.forEach((tree) => {
          mergedTrees.set(tree.id, tree)
          loadedTreeIds.add(tree.id)
        })
        trees.value = [...mergedTrees.values()]
        treeDataError.value = ''
        partialBoundsView.value = visibleTiles.length > 20
        totalTreesInArea.value = areaTrees.length
        lastLoadedBounds = bounds
        lastLoadedZoom = zoom

        if (silent) {
          return true
        }

        if (newTreesCount > 0) {
          notify(`${newTreesCount} árvores carregadas da área visível`, 'success')
        } else {
          notify('Área já carregada ou sem árvores novas', 'info')
        }
        return true
      } finally {
        loadingTrees.value = false
        isLoadingTiles = false
      }
    }

    const fetchSoilData = async () => {
      if (!canAccessSoilLayer.value || !isMapActive) return
      const activationId = mapActivationId
      loadingSoil.value = true
      soilDataError.value = ''
      console.log('[PruningMap] Carregando dados de solo...')
      try {
        const res = await apiConnect.get<SoilMapPoint[]>('/soil/map')
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
        soilPoints.value = res.data || []
        console.log(`[PruningMap] ${soilPoints.value.length} pontos de solo carregados da API`)
        if (!soilPoints.value.some((point) => point.hasSoilData)) {
          notify('Nenhum dado de solo disponível nesta área.', 'info')
        }
      } catch (err: unknown) {
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
        console.error('[PruningMap] Erro ao carregar solo:', err)
        soilPoints.value = []
        soilDataError.value = getApiErrorMessage(
          err,
          'Não foi possível carregar os dados de solo desta área.',
        )
        notify('Não foi possível carregar os dados de solo desta área.', 'error')
      } finally {
        loadingSoil.value = false
      }
    }

    const renderSoilLayerLocal = () => {
      if (!soilLayer || !map) {
        console.log('[PruningMap] Não pode renderizar: soilLayer ou map não existe')
        return
      }
      soilLayer.clearLayers()
      if (!showSoilLayer.value) {
        console.log('[PruningMap] Camada de solo desativada')
        return
      }

      console.log(`[PruningMap] Renderizando ${soilPoints.value.length} pontos de solo`)

      // Converte SoilMapPoint para SoilPoint
      const points = soilPoints.value.filter((p) => p.hasSoilData).map((p) => ({
        lat: p.lat,
        lng: p.lng,
        soilType: p.soilType,
        soilQuality: p.soilQuality,
      }))

      if (points.length === 0) return

      // Usa o novo sistema de renderização
      renderSoilLayer(map, soilLayer, points, soilRenderMode.value, {
        opacity: 0.2,
        interactive: true,
        showLabels: true,
      })

      console.log('[PruningMap] Renderização de solo concluída')
    }

    const changeSoilRenderMode = (mode: SoilRenderMode) => {
      if (!canAccessSoilLayer.value) return
      soilRenderMode.value = mode
      renderSoilLayerLocal()
      notify(`Modo de visualização de solo: ${mode}`, 'info')
    }

    const toggleSoilControls = () => {
      showSoilControls.value = !showSoilControls.value
    }

    const detectAndLoadRegion = async () => {
      if (!userLat.value || !userLng.value) {
        notify('Localização não disponível. Ative a geolocalização.', 'warning')
        await goToUserLocation()
        return
      }

      const region = findRegionAtLocation(userLat.value, userLng.value)
      if (region) {
        selectedRegion.value = region
        await fetchTreesByRegion(region, true)
        notify(`Região detectada: ${region.name}`, 'success')
      } else {
        notify('Você está fora das regiões mapeadas. Usando carregamento por raio.', 'info')
        await fetchTreesNearby(true)
      }
    }

    const toggleSoilLayer = async () => {
      if (!canAccessSoilLayer.value) return
      console.log('[PruningMap] toggleSoilLayer chamado. Estado atual:', showSoilLayer.value)
      showSoilLayer.value = !showSoilLayer.value
      activeTab.value = 'config'
      sidebarOpen.value = true
      console.log(
        '[PruningMap] Novo estado:',
        showSoilLayer.value,
        'soilPoints:',
        soilPoints.value.length,
      )

      if (showSoilLayer.value && !soilPoints.value.some((point) => point.hasSoilData)) {
        console.log('[PruningMap] Carregando dados de solo...')
        await fetchSoilData()
        console.log('[PruningMap] Dados carregados. Total:', soilPoints.value.length)
      }

      renderSoilLayerLocal()
      notify(showSoilLayer.value ? 'Camada de solo ativada' : 'Camada de solo oculta', 'info')
    }

    const toggleSimulationMode = () => {
      isSimulationMode.value = !isSimulationMode.value
      if (isSimulationMode.value) {
        notify(
          'Modo Simulação Ativo: Clique em qualquer lugar do mapa para definir sua posição.',
          'info',
        )
      } else {
        notify('Modo Simulação Desativado.', 'info')
      }
    }

    /* ---------- Renderização ---------- */
    const renderTrees = () => {
      if (!treeClusterGroup) {
        console.error('[PruningMap] treeClusterGroup não existe!')
        return
      }
      if (dailyRouteVisible.value) {
        treeClusterGroup.clearLayers()
        treeMarkerCache.clear()
        return
      }

      const visibleIds = new Set(filteredTrees.value.map((tree) => tree.id))
      for (const [id, cached] of treeMarkerCache) {
        if (visibleIds.has(id)) continue
        treeClusterGroup.removeLayer(cached.marker)
        treeMarkerCache.delete(id)
      }

      const markersArray: L.Marker[] = []
      filteredTrees.value.forEach((t) => {
        if (isNaN(t.latitude) || isNaN(t.longitude)) return
        const signature = JSON.stringify(t)
        const existing = treeMarkerCache.get(t.id)
        if (existing?.signature === signature) {
          if (!treeClusterGroup!.hasLayer(existing.marker)) markersArray.push(existing.marker)
          return
        }
        if (existing) treeClusterGroup!.removeLayer(existing.marker)

        const icon = createTreeIcon(t.status, t.speciesName, t.scientificName, t.source)
        const marker = L.marker([t.latitude, t.longitude], {
          icon,
          title: t.name ? `${t.name} · ${t.speciesName}` : t.speciesName,
          alt: t.speciesName,
          keyboard: true,
        })
        marker.on('add', () => {
          const element = marker.getElement()
          if (!element) return
          element.setAttribute('role', 'button')
          const originLabel = t.source === 'MAPTREE' ? ', Base MapTree' : ''
          element.setAttribute('aria-label', `Analisar ${t.name || t.speciesName}, espécie ${t.speciesName}, identificação ${t.id}${originLabel}`)
          element.setAttribute('aria-keyshortcuts', 'Enter Space')
          element.tabIndex = 0
          element.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            event.stopPropagation()
            void openAiDrawer(t)
          })
        })
        marker.on('click', () => void openAiDrawer(t))
        marker.on('contextmenu', () => void openAiDrawer(t))

        markersArray.push(marker)
        treeMarkerBaseOrigins.set(marker, t.source === 'MAPTREE')
        treeMarkerCache.set(t.id, { marker, signature })
      })
      if (markersArray.length) treeClusterGroup.addLayers(markersArray)
    }

    const renderTreeDensity = () => {
      const heatVisible = showTreeDensityLayer.value && !dailyRouteDate.value
      treeDensityLayer?.setLatLngs(heatVisible ? treeDensityHeatPoints.value : [])
    }

    const refreshTreeMarkerIcons = () => {
      for (const tree of filteredTrees.value) {
        if (tree.id === locationEditTree.value?.id) continue
        const marker = treeMarkerCache.get(tree.id)?.marker
        marker?.setIcon(createTreeIcon(tree.status, tree.speciesName, tree.scientificName, tree.source))
      }
      treeClusterGroup?.refreshClusters()
    }

    const drawPowerLines = () => {
      if (!powerLinesLayer) return
      powerLinesLayer.clearLayers()
    }

    /* ---------- Geolocalização ---------- */
    /**
     * Obtém a posição do usuário.
     * Se followUserPosition=true, move o mapa para a posição.
     * Se false, apenas atualiza o marcador sem mover o mapa.
     */
    const goToUserLocation = (moveMapOnSuccess = false): Promise<boolean> => {
      const activationId = mapActivationId
      return new Promise((resolve) => {
        if (!navigator.geolocation) {
          locationError.value = 'Geolocalização não suportada neste navegador'
          resolve(false)
          return
        }
        locating.value = true
        locationError.value = ''

        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (isDestroyed || !isMapActive || activationId !== mapActivationId) {
              locating.value = false
              resolve(false)
              return
            }
            const { latitude, longitude, accuracy } = pos.coords
            userLat.value = latitude
            userLng.value = longitude

            if (map) {
              // SEMPRE move o mapa para o usuário na inicialização
              const shouldMoveMap = moveMapOnSuccess || followUserPosition.value

              if (shouldMoveMap) {
                map.flyTo([latitude, longitude], 17, { duration: 1.5 })
              }

              if (userMarker) {
                userMarker.setLatLng([latitude, longitude])
              } else {
                userMarker = L.marker([latitude, longitude], {
                  icon: createUserIcon(),
                  zIndexOffset: 1000,
                })
                  .addTo(map)
                  .bindPopup(
                    '<div style="text-align:center;font-weight:600;">📍 Você está aqui</div>',
                  )
              }

              if (userAccuracyCircle) {
                userAccuracyCircle.setLatLng([latitude, longitude]).setRadius(accuracy)
              } else {
                userAccuracyCircle = L.circle([latitude, longitude], {
                  radius: accuracy,
                  color: '#1976D2',
                  fillColor: '#1976D2',
                  fillOpacity: 0.08,
                  weight: 1,
                }).addTo(map)
              }

              userMarker.openPopup()
            }

            notify('📍 Localização encontrada!')
            locating.value = false
            if (moveMapOnSuccess) startWatchingPosition()
            resolve(true)
          },
          (err) => {
            if (isDestroyed || !isMapActive || activationId !== mapActivationId) {
              locating.value = false
              resolve(false)
              return
            }
            const msgs: Record<number, string> = {
              1: 'Permissão de localização negada pelo navegador',
              2: 'Localização indisponível no momento',
              3: 'Tempo esgotado ao buscar localização',
            }
            locationError.value = msgs[err.code] || 'Erro desconhecido'

            // As árvores carregam em paralelo com a geolocalização. Se já
            // chegaram, enquadra o grupo local mais denso e ignora outliers.
            if (trees.value.length > 0) {
              focusInitialTreeCluster()
              notify('Não foi possível obter sua posição. Centralizando nas árvores.', 'warning')
            } else {
              notify(locationError.value, 'warning')
            }

            locating.value = false
            resolve(false)
          },
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
        )
      })
    }

    const startWatchingPosition = () => {
      if (!navigator.geolocation || !isMapActive || locationWatchId !== null) return
      locationWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (isDestroyed || !isMapActive || !map) return
          const { latitude, longitude, accuracy } = pos.coords
          userLat.value = latitude
          userLng.value = longitude
          if (userMarker) userMarker.setLatLng([latitude, longitude])
          if (userAccuracyCircle)
            userAccuracyCircle.setLatLng([latitude, longitude]).setRadius(accuracy)

          if (followUserPosition.value && map) {
            map.panTo([latitude, longitude], { animate: true, duration: 0.5 })
          }

        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 5000 },
      )
    }

    /* ---------- Busca, histórico e ações de locais ---------- */
    const mapPreferenceStorageKey = (kind: 'search' | 'saved' | 'favorites' | 'saved-trees') =>
      `maptree-map-${kind}:v2:${encodeURIComponent(mapPreferenceScope.value)}`

    const readMapPreference = <T,>(kind: 'search' | 'saved' | 'favorites' | 'saved-trees', fallback: T): T => {
      try {
        const value = window.localStorage.getItem(mapPreferenceStorageKey(kind))
        return value ? (JSON.parse(value) as T) : fallback
      } catch {
        return fallback
      }
    }

    const persistMapPreference = (kind: 'search' | 'saved' | 'favorites' | 'saved-trees', value: unknown) => {
      try {
        window.localStorage.setItem(mapPreferenceStorageKey(kind), JSON.stringify(value))
      } catch {
        notify('Não foi possível salvar esta preferência neste navegador.', 'warning')
      }
    }

    const loadMapPreferences = () => {
      const storedHistory = readMapPreference<unknown[]>('search', [])
      searchHistory.value = Array.isArray(storedHistory)
        ? storedHistory.filter((item): item is MapPlaceSearchResult => {
            if (!item || typeof item !== 'object') return false
            const place = item as Partial<MapPlaceSearchResult>
            return Boolean(
              typeof place.key === 'string' &&
                typeof place.title === 'string' &&
                typeof place.address === 'string' &&
                typeof place.latitude === 'number' &&
                typeof place.longitude === 'number' &&
                typeof place.searchedAt === 'string' &&
                Number.isFinite(new Date(place.searchedAt).getTime()) &&
                isValidGeoPoint(place.latitude, place.longitude),
            )
          })
            .sort((a, b) => new Date(b.searchedAt).getTime() - new Date(a.searchedAt).getTime())
            .slice(0, 20)
        : []
      const storedSavedItems = readMapPreference<unknown[]>('saved', [])
      savedMapItems.value = Array.isArray(storedSavedItems)
        ? storedSavedItems.filter((item): item is string => typeof item === 'string').slice(0, 100)
        : []
      const storedFavorites = readMapPreference<unknown[]>('favorites', [])
      savedMapPlaces.value = Array.isArray(storedFavorites)
        ? storedFavorites.filter((item): item is MapPlaceSearchResult => {
            if (!item || typeof item !== 'object') return false
            const place = item as Partial<MapPlaceSearchResult>
            return Boolean(
              typeof place.key === 'string' &&
                typeof place.title === 'string' &&
                typeof place.address === 'string' &&
                typeof place.latitude === 'number' &&
                typeof place.longitude === 'number' &&
                typeof place.searchedAt === 'string' &&
                Number.isFinite(new Date(place.searchedAt).getTime()) &&
                isValidGeoPoint(place.latitude, place.longitude),
            )
          })
            .slice(0, 100)
        : []
      const storedTrees = readMapPreference<unknown[]>('saved-trees', [])
      savedMapTrees.value = Array.isArray(storedTrees)
        ? storedTrees.filter((item): item is TreeOnMap => {
            if (!item || typeof item !== 'object') return false
            const tree = item as Partial<TreeOnMap>
            return Boolean(
              typeof tree.id === 'string' &&
                typeof tree.speciesName === 'string' &&
                typeof tree.latitude === 'number' &&
                typeof tree.longitude === 'number' &&
                isValidGeoPoint(tree.latitude, tree.longitude),
            )
          })
            .slice(0, 100)
        : []
      savedMapTrees.value = uniqueTreeMapPoints(savedMapTrees.value)
    }

    watch(mapPreferenceScope, loadMapPreferences, { immediate: true })

    const rememberMapPlace = (place: MapPlaceSearchResult) => {
      searchHistory.value = [
        place,
        ...searchHistory.value.filter((item) => item.key !== place.key),
      ].slice(0, 20)
      persistMapPreference('search', searchHistory.value)
    }

    const clearSearchHistory = () => {
      searchHistory.value = []
      persistMapPreference('search', [])
      searchHistoryOpen.value = false
    }

    const isMapItemSaved = (key: string) =>
      savedMapItems.value.includes(key) ||
      savedMapPlaces.value.some((place) => `place:${place.key}` === key) ||
      savedMapTrees.value.some((tree) => `tree:${tree.id}` === key)

    const toggleSavedMapItem = (
      key: string,
      label: string,
      item?: MapPlaceSearchResult | TreeOnMap,
    ) => {
      const wasSaved = isMapItemSaved(key)
      savedMapItems.value = wasSaved
        ? savedMapItems.value.filter((item) => item !== key)
        : [key, ...savedMapItems.value].slice(0, 100)
      persistMapPreference('saved', savedMapItems.value)
      if (item && 'searchedAt' in item) {
        const place = item
        savedMapPlaces.value = wasSaved
          ? savedMapPlaces.value.filter((item) => item.key !== place.key)
          : [place, ...savedMapPlaces.value.filter((item) => item.key !== place.key)].slice(0, 100)
        persistMapPreference('favorites', savedMapPlaces.value)
      } else if (item) {
        const tree = item as TreeOnMap
        savedMapTrees.value = wasSaved
          ? savedMapTrees.value.filter((savedTree) => savedTree.id !== tree.id)
          : [tree, ...savedMapTrees.value.filter((savedTree) => savedTree.id !== tree.id)].slice(0, 100)
        persistMapPreference('saved-trees', savedMapTrees.value)
      }
      notify(wasSaved ? `${label} removido dos salvos.` : `${label} salvo neste dispositivo.`, 'success')
    }

    const googleMapsDirectionsUrl = (latitude: number, longitude: number) =>
      `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${latitude},${longitude}`)}`

    const googleMapsStreetViewUrl = (latitude: number, longitude: number) =>
      `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${encodeURIComponent(`${latitude},${longitude}`)}`

    const shareMapLocation = async (title: string, latitude: number, longitude: number) => {
      const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`
      const text = `${title} · ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
      try {
        if (navigator.share) {
          await navigator.share({ title, text, url })
        } else if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(`${text}\n${url}`)
          notify('Link da localização copiado.', 'success')
        } else {
          window.prompt('Copie o link da localização:', url)
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
        notify('Não foi possível compartilhar a localização.', 'warning')
      }
    }

    const clearSelectedMapPlace = () => {
      if (searchPlaceMarker && map) map.removeLayer(searchPlaceMarker)
      searchPlaceMarker = null
      selectedMapPlace.value = null
      showNearbyTrees.value = false
    }

    const openMapPlace = (place: MapPlaceSearchResult) => {
      aiDrawerOpen.value = false
      selectedMapPlace.value = place
      searchQuery.value = place.title
      searchHistoryOpen.value = false
      showNearbyTrees.value = false
      if (searchPlaceMarker && map) map.removeLayer(searchPlaceMarker)
      if (map) {
        map.flyTo([place.latitude, place.longitude], 16, { duration: 1 })
        searchPlaceMarker = L.marker([place.latitude, place.longitude], {
          title: place.title,
          alt: `Local selecionado: ${place.title}`,
          icon: L.divIcon({
            html: '<span class="map-place-marker__pin" aria-hidden="true"><span></span></span>',
            iconSize: [34, 42],
            iconAnchor: [17, 38],
            className: 'map-place-marker',
          }),
          keyboard: true,
        }).addTo(map)
      }
    }

    const openRecentMapPlace = (place: MapPlaceSearchResult) => openMapPlace(place)

    const openSavedMapTree = (tree: TreeOnMap) => {
      clearSelectedMapPlace()
      openAiDrawer(tree)
    }

    const searchAddress = async () => {
      if (!isMapActive) return
      const activationId = mapActivationId
      const query = searchQuery.value.trim()
      if (!query || query.length < 2) return
      if (searching.value) return
      if (query.length > 100) {
        notify('Endereço muito longo', 'warning')
        return
      }
      searching.value = true
      try {
        const q = encodeURIComponent(query.substring(0, 100))
        const resp = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${q}&countrycodes=br&limit=1`,
          {
            headers: { 'Accept-Language': 'pt-BR' },
          },
        )
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
        if (!resp.ok) throw new Error('Falha na busca de endereço')
        const results = await resp.json()
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
        if (Array.isArray(results) && results.length > 0) {
          const result = results[0] as {
            lat?: string
            lon?: string
            name?: string
            display_name?: string
            type?: string
            class?: string
          }
          const latitude = Number(result.lat)
          const longitude = Number(result.lon)
          const address = result.display_name?.trim() || query
          if (!isValidGeoPoint(latitude, longitude)) {
            notify('O endereço retornou uma posição inválida.', 'warning')
            return
          }
          const placeCategories: Record<string, string> = {
            house: 'Endereço',
            residential: 'Endereço',
            neighbourhood: 'Bairro',
            suburb: 'Bairro',
            village: 'Localidade',
            town: 'Cidade',
            city: 'Cidade',
            park: 'Parque',
            school: 'Escola',
            hospital: 'Saúde',
            restaurant: 'Comércio',
            cafe: 'Comércio',
          }
          const place: MapPlaceSearchResult = {
            key: `${latitude.toFixed(5)},${longitude.toFixed(5)}:${address.toLocaleLowerCase('pt-BR')}`,
            title: result.name?.trim() || address.split(',')[0]?.trim() || query,
            address,
            latitude,
            longitude,
            category: placeCategories[result.type || ''] || placeCategories[result.class || ''] || 'Local no mapa',
            searchedAt: new Date().toISOString(),
          }
          rememberMapPlace(place)
          openMapPlace(place)
          notify(`📍 ${place.title}`)
        } else {
          notify('Endereço não encontrado', 'warning')
        }
      } catch {
        notify('Erro ao buscar endereço', 'error')
      } finally {
        searching.value = false
      }
    }

    const openNearestTree = (tree: TreeOnMap) => {
      clearSelectedMapPlace()
      openAiDrawer(tree)
    }

    const handleSearchHistoryPointerDown = (event: PointerEvent) => {
      if (searchShell.value && !searchShell.value.contains(event.target as Node)) {
        searchHistoryOpen.value = false
      }
    }

    /* ---------- Ações ---------- */
    const removeQuickTreeMunicipalityLayer = () => {
      if (quickTreeMunicipalityLayer && map) {
        map.removeLayer(quickTreeMunicipalityLayer)
      }
      quickTreeMunicipalityLayer = null
    }

    const fitQuickTreeMunicipalityArea = () => {
      if (!map || !quickTreeMunicipalityLayer) return
      const bounds = quickTreeMunicipalityLayer.getBounds()
      if (!bounds.isValid()) return
      const leftPadding = !isMobile.value && sidebarOpen.value ? 496 : 16
      map.fitBounds(bounds.pad(0.04), {
        paddingTopLeft: [leftPadding, isMobile.value ? 206 : 158],
        paddingBottomRight: [isMobile.value ? 88 : 32, isMobile.value ? 126 : 40],
        maxZoom: 12,
        animate: false,
      })
    }

    const drawQuickTreeMunicipalityLayer = (
      geometry: MunicipalityGeometry,
      fitBounds = false,
    ) => {
      if (!map || isDestroyed) return
      removeQuickTreeMunicipalityLayer()
      const paneName = 'quickTreeMunicipalityPane'
      if (!map.getPane(paneName)) map.createPane(paneName)
      const pane = map.getPane(paneName)
      if (pane) {
        pane.style.zIndex = '420'
        pane.dataset.testid = 'municipality-boundary-layer'
      }

      quickTreeMunicipalityLayer = L.geoJSON(geometry as unknown as GeoJSON.GeoJsonObject, {
        pane: paneName,
        interactive: false,
        style: () => ({
          color: '#16803c',
          weight: 3,
          opacity: 0.96,
          dashArray: '8 5',
          fillColor: '#4caf50',
          fillOpacity: 0.13,
        }),
      }).addTo(map)

      if (fitBounds) fitQuickTreeMunicipalityArea()
    }

    const quickTreeTutorialStorageKey = () => {
      const userId = quickTreeTutorialUserId.value || appStore.user?.id || ''
      const organizationId = quickTreeOrganizationId.value || appStore.user?.organizationId || 'none'
      return userId
        ? `map-registration-tutorial:v${quickTreeTutorialVersion}:${userId}:${organizationId}`
        : ''
    }

    const findQuickTreeTutorialMapPoint = (bounds = map?.getBounds() ?? null) => {
      if (!map || !bounds) return null
      const geometry = quickTreeMunicipalityGeometry.value
      if (quickTreeRequiresMunicipalityBoundary.value && !geometry) return null

      const center = bounds.getCenter()
      const steps = 24
      let bestPoint: L.LatLng | null = null
      let bestTreeDistance = -1
      let bestCenterDistance = Number.POSITIVE_INFINITY

      for (let row = 0; row <= steps; row++) {
        const lat = bounds.getSouth() + ((bounds.getNorth() - bounds.getSouth()) * row) / steps
        for (let column = 0; column <= steps; column++) {
          const lng = bounds.getWest() + ((bounds.getEast() - bounds.getWest()) * column) / steps
          if (
            quickTreeRequiresMunicipalityBoundary.value &&
            geometry &&
            !isPointInsideMunicipality(lng, lat, geometry)
          ) continue

          const candidate = L.latLng(lat, lng)
          let nearestTreeDistance = Number.POSITIVE_INFINITY
          for (const tree of trees.value) {
            if (tree.isDemoData) continue
            nearestTreeDistance = Math.min(
              nearestTreeDistance,
              candidate.distanceTo([tree.latitude, tree.longitude]),
            )
          }
          const centerDistance = candidate.distanceTo(center)
          const improvesTreeDistance = Number.isFinite(nearestTreeDistance)
            ? !Number.isFinite(bestTreeDistance) || nearestTreeDistance > bestTreeDistance + 1
            : !Number.isFinite(bestTreeDistance)
          const tiesTreeDistance = nearestTreeDistance === bestTreeDistance ||
            (Number.isFinite(nearestTreeDistance) &&
              Number.isFinite(bestTreeDistance) &&
              Math.abs(nearestTreeDistance - bestTreeDistance) <= 1)

          if (
            !bestPoint ||
            improvesTreeDistance ||
            (tiesTreeDistance && centerDistance < bestCenterDistance)
          ) {
            bestPoint = candidate
            bestTreeDistance = nearestTreeDistance
            bestCenterDistance = centerDistance
          }
        }
      }

      return bestPoint
    }

    const scheduleQuickTreeTutorialMeasurement = () => {
      if (!quickTreeTutorialOpen.value || quickTreeTutorialMeasureFrame) return
      quickTreeTutorialMeasureFrame = window.requestAnimationFrame(() => {
        quickTreeTutorialMeasureFrame = 0
        void updateQuickTreeTutorialTarget()
      })
    }

    const startQuickTreeTutorialViewportEvents = () => {
      if (quickTreeTutorialViewportEventsActive) return
      quickTreeTutorialViewportEventsActive = true
      window.addEventListener('resize', scheduleQuickTreeTutorialMeasurement)
      window.addEventListener('scroll', scheduleQuickTreeTutorialMeasurement, true)
      window.visualViewport?.addEventListener('resize', scheduleQuickTreeTutorialMeasurement)
      window.visualViewport?.addEventListener('scroll', scheduleQuickTreeTutorialMeasurement)
      map?.on('moveend zoomend resize', scheduleQuickTreeTutorialMeasurement)
    }

    const stopQuickTreeTutorialObservers = () => {
      if (quickTreeTutorialMeasureFrame) {
        window.cancelAnimationFrame(quickTreeTutorialMeasureFrame)
        quickTreeTutorialMeasureFrame = 0
      }
      quickTreeTutorialResizeObserver?.disconnect()
      quickTreeTutorialResizeObserver = null
      quickTreeTutorialMutationObserver?.disconnect()
      quickTreeTutorialMutationObserver = null
      if (!quickTreeTutorialViewportEventsActive) return
      quickTreeTutorialViewportEventsActive = false
      window.removeEventListener('resize', scheduleQuickTreeTutorialMeasurement)
      window.removeEventListener('scroll', scheduleQuickTreeTutorialMeasurement, true)
      window.visualViewport?.removeEventListener('resize', scheduleQuickTreeTutorialMeasurement)
      window.visualViewport?.removeEventListener('scroll', scheduleQuickTreeTutorialMeasurement)
      map?.off('moveend zoomend resize', scheduleQuickTreeTutorialMeasurement)
    }

    const quickTreeTutorialRect = (element: Element | null | undefined) => {
      if (!element) return null
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) return null
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    }

    const updateQuickTreeTutorialTarget = async () => {
      await nextTick()
      if (!quickTreeTutorialOpen.value) return
      const step = quickTreeTutorialStep.value
      let target: Element | null = null
      let secondaryTarget: Element | null = null
      if (step === 0 && map && quickTreeBoundaryReady.value) {
        const focusedPoint = quickTreeTutorialFocusPoint.value
        const focusedLatLng = focusedPoint ? L.latLng(focusedPoint.lat, focusedPoint.lng) : null
        const focusedPointVisible = Boolean(focusedLatLng && map.getBounds().contains(focusedLatLng))
        let point = focusedPointVisible ? focusedLatLng : findQuickTreeTutorialMapPoint()
        if (!point && quickTreeMunicipalityGeometry.value) {
          fitQuickTreeMunicipalityArea()
          await nextTick()
          point = findQuickTreeTutorialMapPoint()
        }
        if (point) {
          const needsFocus = !quickTreeTutorialHasFocusedMap.value || !focusedPointVisible
          if (needsFocus) {
            quickTreeTutorialFocusPoint.value = { lat: point.lat, lng: point.lng }
            quickTreeTutorialHasFocusedMap.value = true
            const focusZoom = Math.min(
              Math.max(map.getZoom(), QUICK_TREE_TUTORIAL_FOCUS_ZOOM),
              QUICK_TREE_TUTORIAL_MAX_ZOOM,
            )
            map.setView(point, focusZoom, {
              animate: false,
            })
          }
          if (quickTreeTutorialTargetMarker) quickTreeTutorialTargetMarker.setLatLng(point)
          else {
            quickTreeTutorialTargetMarker = L.circleMarker(point, {
              radius: 16,
              color: 'var(--mt-surface)',
              weight: 4,
              fillColor: 'var(--mt-green-bright)',
              fillOpacity: 0.96,
              interactive: false,
            }).addTo(map)
          }
          quickTreeTutorialTargetMarker.bringToFront()
          target = quickTreeTutorialTargetMarker.getElement() ?? null
        } else if (quickTreeTutorialTargetMarker) {
          map.removeLayer(quickTreeTutorialTargetMarker)
          quickTreeTutorialTargetMarker = null
          quickTreeTutorialFocusPoint.value = null
          quickTreeTutorialHasFocusedMap.value = false
        }
      } else if (quickTreeTutorialTargetMarker && map) {
        map.removeLayer(quickTreeTutorialTargetMarker)
        quickTreeTutorialTargetMarker = null
      }

      const selectors = [
        '[data-testid="map-area-banner"]',
        '.tree-registration-pin-shell',
        '.tree-registration-species-picker',
        '[data-testid="quick-tree-save"]',
        '[data-testid="quick-tree-complete"]',
      ]
      if (!target) target = document.querySelector<HTMLElement>(selectors[step] || selectors[0]!)
      if (step === 1) secondaryTarget = document.querySelector('[data-testid="quick-tree-panel-header"]')

      const speciesField = step === 2
        ? document.querySelector<HTMLElement>('.tree-registration-species-picker')
        : null
      const speciesMenu = step === 2
        ? document.querySelector<HTMLElement>('.quick-tree-species-menu')
        : null
      const panelHeader = document.querySelector<HTMLElement>('[data-testid="quick-tree-panel-header"]')
      const popover = document.querySelector<HTMLElement>('.quick-tree-guided-tour__popover')
      quickTreeTutorialTargetRect.value = quickTreeTutorialRect(target)
      quickTreeTutorialSecondaryRect.value = quickTreeTutorialRect(secondaryTarget)
      quickTreeTutorialAvoidRect.value = quickTreeTutorialRect(speciesMenu)
      quickTreeTutorialHeaderRect.value = quickTreeTutorialRect(panelHeader)
      if (popover) quickTreeTutorialPopoverHeight.value = popover.getBoundingClientRect().height || popover.scrollHeight || 292
      quickTreeTutorialLayoutRevision.value += 1

      startQuickTreeTutorialViewportEvents()
      quickTreeTutorialResizeObserver ||= new ResizeObserver(scheduleQuickTreeTutorialMeasurement)
      quickTreeTutorialResizeObserver.disconnect()
      const observedElements = [
        target,
        secondaryTarget,
        panelHeader,
        speciesField,
        speciesMenu,
        popover,
        document.getElementById('pruning-map-container'),
      ]
      for (const element of new Set(observedElements.filter((value): value is Element => Boolean(value)))) {
        quickTreeTutorialResizeObserver.observe(element)
      }

      quickTreeTutorialMutationObserver ||= new MutationObserver(scheduleQuickTreeTutorialMeasurement)
      quickTreeTutorialMutationObserver.disconnect()
      if (speciesField) {
        quickTreeTutorialMutationObserver.observe(speciesField, {
          attributes: true,
          childList: true,
          subtree: true,
        })
      }
      if (speciesMenu) {
        quickTreeTutorialMutationObserver.observe(speciesMenu, {
          attributes: true,
          childList: true,
          subtree: true,
        })
      }
    }

    watch(trees, () => {
      const focus = quickTreeTutorialFocusPoint.value
      if (
        !quickTreeTutorialOpen.value ||
        quickTreeTutorialStep.value !== 0 ||
        treeRegistrationPoint.value ||
        !focus ||
        !map
      ) return
      const nearestTreeDistance = trees.value.reduce((nearest, tree) => {
        if (tree.isDemoData) return nearest
        return Math.min(
          nearest,
          L.latLng(focus.lat, focus.lng).distanceTo([tree.latitude, tree.longitude]),
        )
      }, Number.POSITIVE_INFINITY)
      if (nearestTreeDistance < QUICK_TREE_TUTORIAL_TREE_CLEARANCE_METERS) {
        quickTreeTutorialFocusPoint.value = null
        quickTreeTutorialHasFocusedMap.value = false
        void updateQuickTreeTutorialTarget()
      }
    })

    const restoreQuickTreeTutorialPractice = (restoreFocus = true) => {
      stopQuickTreeTutorialObservers()
      if (quickTreeTutorialTargetMarker && map) map.removeLayer(quickTreeTutorialTargetMarker)
      quickTreeTutorialTargetMarker = null
      quickTreeTutorialOpen.value = false
      quickTreeTutorialPractice.value = false
      quickTreeTutorialTargetRect.value = null
      quickTreeTutorialSecondaryRect.value = null
      quickTreeTutorialAvoidRect.value = null
      quickTreeTutorialHeaderRect.value = null
      quickTreeTutorialFocusPoint.value = null
      quickTreeTutorialHasFocusedMap.value = false
      clearTreeRegistrationPoint()
      const snapshot = quickTreeTutorialSnapshot.value
      quickTreeTutorialSnapshot.value = null
      if (snapshot) {
        quickTreeSpeciesId.value = snapshot.speciesId
        quickTreeSpeciesPrompt.value = snapshot.speciesPrompt
        if (snapshot.point && isValidGeoPoint(snapshot.point.lat, snapshot.point.lng)) {
          const outside = Boolean(
            quickTreeRequiresMunicipalityBoundary.value &&
              quickTreeMunicipalityGeometry.value &&
              !isPointInsideMunicipality(
                snapshot.point.lng,
                snapshot.point.lat,
                quickTreeMunicipalityGeometry.value,
              ),
          )
          setTreeRegistrationPoint(L.latLng(snapshot.point.lat, snapshot.point.lng), outside)
        }
        completeTreeDraft.value = { ...snapshot.draft }
        quickTreeFlowState.value = snapshot.flowState
        quickTreeSaveError.value = snapshot.saveError
        quickTreeDefinitiveSaveError.value = snapshot.definitiveSaveError
        quickTreeSuccessMessage.value = snapshot.successMessage
        quickTreeBoundaryRejected.value = snapshot.boundaryRejected
        treeRegistrationMode.value = snapshot.registrationMode
        treeRegistrationMinimized.value = snapshot.minimized
        treeRegistrationAction.value = snapshot.action
        if (snapshot.mapCenter && snapshot.mapZoom !== null) {
          map?.setView([snapshot.mapCenter.lat, snapshot.mapCenter.lng], snapshot.mapZoom, {
            animate: false,
          })
        }
      } else {
        treeRegistrationMode.value = false
        quickTreeFlowState.value = 'selection'
      }
      if (treeRegistrationMode.value) map?.doubleClickZoom.disable()
      else map?.doubleClickZoom.enable()
      if (restoreFocus && !treeRegistrationMode.value) void focusMapTapInstruction()
    }

    const interruptQuickTreeTutorialPractice = () => {
      if (!quickTreeTutorialOpen.value) return
      restoreQuickTreeTutorialPractice(false)
      quickTreeTutorialCheckedKey.value = ''
    }

    const persistQuickTreeTutorialDismissal = () => {
      const key = quickTreeTutorialStorageKey()
      if (key) {
        try {
          window.localStorage.setItem(key, 'completed')
        } catch {
          // A indisponibilidade do armazenamento não impede o uso do mapa.
        }
      }
    }

    const beginQuickTreeTutorialPractice = () => {
      if (!canCreateTreeInOrganization.value) return
      if (quickTreeSaving.value || quickTreeTutorialPractice.value) return
      if (quickTreeAttemptKey.value && quickTreeSaveError.value) {
        notify('Confirme primeiro o resultado da tentativa de cadastro antes de abrir a prática.', 'warning')
        return
      }
      quickTreeTutorialSnapshot.value = {
        registrationMode: treeRegistrationMode.value,
        minimized: treeRegistrationMinimized.value,
        action: treeRegistrationAction.value,
        flowState: quickTreeFlowState.value,
        point: treeRegistrationPoint.value ? { ...treeRegistrationPoint.value } : null,
        speciesId: quickTreeSpeciesId.value,
        speciesPrompt: quickTreeSpeciesPrompt.value,
        saveError: quickTreeSaveError.value,
        definitiveSaveError: quickTreeDefinitiveSaveError.value,
        successMessage: quickTreeSuccessMessage.value,
        boundaryRejected: quickTreeBoundaryRejected.value,
        draft: { ...completeTreeDraft.value },
        mapCenter: map ? { lat: map.getCenter().lat, lng: map.getCenter().lng } : null,
        mapZoom: map?.getZoom() ?? null,
      }
      quickTreeTutorialFocusPoint.value = null
      quickTreeTutorialHasFocusedMap.value = false
      quickTreeTutorialPractice.value = true
      quickTreeTutorialStep.value = 0
      quickTreeTutorialOpen.value = true
      treeRegistrationMode.value = true
      treeRegistrationMinimized.value = false
      treeRegistrationAction.value = 'quick'
      quickTreeFlowState.value = 'selection'
      quickTreeSpeciesId.value = ''
      quickTreeSaveError.value = ''
      quickTreeDefinitiveSaveError.value = ''
      quickTreeSuccessMessage.value = ''
      quickTreeBoundaryRejected.value = false
      clearTreeRegistrationPoint()
      map?.doubleClickZoom.disable()
      if (!quickTreeSpecies.value.length) void loadQuickTreeSpecies()
      void updateQuickTreeTutorialTarget()
    }

    const checkQuickTreeTutorial = () => {
      if (!map || !canCreateTreeInOrganization.value) return
      const key = quickTreeTutorialStorageKey()
      if (!key || quickTreeTutorialCheckedKey.value === key) return
      quickTreeTutorialCheckedKey.value = key
      try {
        if (window.localStorage.getItem(key) === 'completed') return
      } catch {
        // A indisponibilidade do armazenamento mostra o tutorial nesta sessão.
      }
      beginQuickTreeTutorialPractice()
    }

    const saveQuickTreeTutorialDismissal = () => {
      persistQuickTreeTutorialDismissal()
      restoreQuickTreeTutorialPractice()
    }

    const openQuickTreeTutorial = () => {
      beginQuickTreeTutorialPractice()
    }

    const advanceQuickTreeTutorial = () => {
      if (!quickTreeTutorialCanAdvance.value) return
      if (quickTreeTutorialStep.value >= quickTreeTutorialSteps.length - 1) {
        saveQuickTreeTutorialDismissal()
        return
      }
      quickTreeTutorialStep.value += 1
      void updateQuickTreeTutorialTarget()
    }

    watch(
      () => currentRoute.path,
      (path, previousPath) => {
        if (path !== previousPath) interruptQuickTreeTutorialPractice()
      },
    )

    const profileOrganizationId = (user: User | null | undefined) =>
      user?.organization?.id || user?.organizationId || ''

    const getPendingMapTreeSelectionRestore = () => {
      if (selectionRestoreController) return selectionRestoreController.getPending()
      const intent = localSelectionRestoreIntent
      if (
        !intent ||
        appStore.user?.id !== intent.userId ||
        mapProfileRestoreKey(appStore.user) !== intent.targetProfileKey
      ) {
        localSelectionRestoreIntent = null
        return null
      }
      return intent
    }

    const isCurrentMapTreeSelectionRestore = (intent: MapTreeSelectionRestoreIntent) =>
      selectionRestoreController
        ? selectionRestoreController.isCurrent(intent)
        : localSelectionRestoreIntent?.id === intent.id &&
          appStore.user?.id === intent.userId &&
          mapProfileRestoreKey(appStore.user) === intent.targetProfileKey

    const cancelMapTreeSelectionRestore = (intent?: MapTreeSelectionRestoreIntent) => {
      selectionRestoreController?.cancel(intent)
      if (!intent || localSelectionRestoreIntent?.id === intent.id) {
        localSelectionRestoreIntent = null
      }
      selectionRestoreError.value = ''
    }

    const captureMapTreeSelectionRestore = (
      userId: string,
      treeId: string,
      targetProfileKey: string,
    ) => {
      selectionRestoreError.value = ''
      if (selectionRestoreController) {
        localSelectionRestoreIntent = null
        return selectionRestoreController.capture({ userId, treeId, targetProfileKey })
      }
      const intent: MapTreeSelectionRestoreIntent = {
        id: ++localSelectionRestoreId,
        sessionVersion: 0,
        userId,
        treeId,
        targetProfileKey,
      }
      localSelectionRestoreIntent = intent
      return intent
    }

    const completeMapTreeSelectionRestore = (intent: MapTreeSelectionRestoreIntent) => {
      selectionRestoreController?.complete(intent)
      if (localSelectionRestoreIntent?.id === intent.id) localSelectionRestoreIntent = null
      selectionRestoreError.value = ''
    }

    const applyCurrentUserProfile = (profile: User) => {
      if (!profile.id) return false
      const previousUser = appStore.user
      const previousOrganizationId = profileOrganizationId(previousUser)
      const nextOrganizationId = profileOrganizationId(profile)
      const membershipChanged = Boolean(
        previousUser &&
          (previousUser.id !== profile.id ||
            previousUser.role !== profile.role ||
            previousOrganizationId !== nextOrganizationId ||
            previousUser.organization?.id !== profile.organization?.id ||
            previousUser.organization?.isActive !== profile.organization?.isActive ||
            previousUser.isActive !== profile.isActive),
      )

      const existingRestoreIntent = getPendingMapTreeSelectionRestore()
      let selectionRestoreIntent: MapTreeSelectionRestoreIntent | null = null
      const pendingIntentMatchesProfile = Boolean(
        existingRestoreIntent &&
          existingRestoreIntent.userId === profile.id &&
          existingRestoreIntent.targetProfileKey === mapProfileRestoreKey(profile),
      )
      if (membershipChanged && previousUser?.id === profile.id) {
        if (aiDrawerOpen.value && selectedTree.value?.source === 'MAPTREE') {
          selectionRestoreIntent = captureMapTreeSelectionRestore(
            profile.id,
            selectedTree.value.id,
            mapProfileRestoreKey(profile),
          )
        } else if (pendingIntentMatchesProfile) {
          selectionRestoreIntent = existingRestoreIntent
        }
      } else if (pendingIntentMatchesProfile) {
        selectionRestoreIntent = existingRestoreIntent
      }
      if (!selectionRestoreIntent) cancelMapTreeSelectionRestore()

      appStore.setUser(profile)
      quickTreeTutorialUserId.value = profile.id
      quickTreeOrganizationId.value = nextOrganizationId
      quickTreeOrganizationName.value = profile.organization?.name?.trim() || ''

      if (!membershipChanged) return false
      membershipDataRefreshPending = true

      treeDetailsRequest += 1
      closeAiDrawer(Boolean(selectionRestoreIntent))
      selectedTree.value = null
      if (quickTreeTutorialOpen.value) restoreQuickTreeTutorialPractice(false)
      quickTreeTutorialCheckedKey.value = ''
      quickTreeBoundaryLoading.value = false
      quickTreeBoundaryError.value = ''
      quickTreeBoundaryNeedsManager.value = false
      quickTreeMunicipalityGeometry.value = null
      quickTreeMunicipalityName.value = ''
      quickTreeMunicipalityCode.value = ''
      quickTreeMunicipalityUf.value = ''
      quickTreeBoundaryRejected.value = false
      municipalityBoundaryRequestId += 1
      quickTreeSpeciesRequestId += 1
      quickSpeciesLoading.value = false
      boundsRequestId += 1
      boundsRequestController?.abort()
      boundsRequestController = null
      if (tileLoadTimeout) clearTimeout(tileLoadTimeout)
      tileLoadTimeout = null
      clearTreeLoadCache()
      regionTrees.value = new Map()
      selectedRegion.value = null
      trees.value = []
      totalTreesInArea.value = 0
      hasMoreTrees.value = false
      partialBoundsView.value = false
      treeDataError.value = ''
      treeClusterGroup?.clearLayers()
      treeMarkerCache.clear()
      renderTreeDensity()
      if (treeOriginFilter.value === 'MINE') treeOriginFilter.value = 'ALL'
      loadMapPreferences()

      if (quickTreeAttemptKey.value && !quickTreeSaving.value) {
        clearTreeCreateAttemptKey(quickTreeAttemptKey.value)
        quickTreeAttemptKey.value = ''
      }
      if (!quickTreeSaving.value) {
        quickTreePendingPayload.value = null
        quickTreePendingMeasurement.value = null
      }
      clearTreeRegistrationPoint()
      treeRegistrationMode.value = false
      treeRegistrationMinimized.value = false
      treeRegistrationAction.value = 'quick'
      quickTreeFlowState.value = quickTreeSaving.value ? 'saving' : 'selection'
      quickTreeSaveError.value = ''
      quickTreeDefinitiveSaveError.value = ''
      quickTreeSuccessMessage.value = ''
      quickTreeSpeciesPrompt.value = false
      quickTreeSpeciesId.value = ''
      quickTreeLastSpeciesId.value = ''
      quickTreeSessionCount.value = 0
      pendingMapMeasurement.value = null
      nestObservationDialog.value = false
      completeTreeDraft.value = {
        speciesId: '',
        status: 'NORMAL',
        latitude: '',
        longitude: '',
        height: '',
        canopyWidth: '',
        age: '',
        vigor: 'GOOD',
      }
      map?.doubleClickZoom.enable()
      closeTreeIdentityEditor()
      if (locationEditTree.value) finishTreeLocationEdit(true)
      clearTreeMapDraftContext()
      return true
    }

    const refreshCurrentUserProfile = async () => {
      if (!isMapActive || isDestroyed) return false
      if (profileRefreshPromise && profileRefreshActivationId === mapActivationId) {
        return profileRefreshPromise
      }

      const activationId = mapActivationId
      profileRefreshActivationId = activationId
      const request = apiConnect
        .get<User>('/users/me/profile')
        .then(({ data }) => {
          if (isDestroyed || !isMapActive || activationId !== mapActivationId || !data) return false
          return applyCurrentUserProfile(data)
        })
        .catch(() => false)
      profileRefreshPromise = request
      try {
        return await request
      } finally {
        if (profileRefreshPromise === request) {
          profileRefreshPromise = null
          profileRefreshActivationId = -1
        }
      }
    }

    const restoreMapTreeSelection = async (activationId: number) => {
      const intent = getPendingMapTreeSelectionRestore()
      if (!intent || !isMapActive || isDestroyed || activationId !== mapActivationId) return
      const isCurrent = () =>
        isMapActive &&
        !isDestroyed &&
        activationId === mapActivationId &&
        isCurrentMapTreeSelectionRestore(intent)

      try {
        const { data } = await apiConnect.get<TreeApiRecord>(
          `/trees/${encodeURIComponent(intent.treeId)}`,
        )
        if (!isCurrent()) return

        if (!data || String(data.id || '') !== intent.treeId || data.source !== 'MAPTREE') {
          cancelMapTreeSelectionRestore(intent)
          selectedTree.value = null
          aiDrawerOpen.value = false
          return
        }

        const refreshedTree = parseTreeData(data)
        if (!refreshedTree || refreshedTree.id !== intent.treeId || refreshedTree.source !== 'MAPTREE') {
          cancelMapTreeSelectionRestore(intent)
          selectedTree.value = null
          aiDrawerOpen.value = false
          return
        }

        completeMapTreeSelectionRestore(intent)
        updateTreeCaches(refreshedTree)
        renderTrees()
        await openAiDrawer(refreshedTree, undefined, data)
      } catch (error) {
        if (!isCurrent()) return
        const status = isAxiosError(error) ? error.response?.status : undefined
        if (status === 403 || status === 404) {
          cancelMapTreeSelectionRestore(intent)
          selectedTree.value = null
          aiDrawerOpen.value = false
          return
        }
        selectionRestoreError.value =
          'Não foi possível atualizar os detalhes da árvore. Tente novamente para consultar a Base MapTree.'
      }
    }

    const refreshMapAfterMembershipChange = async () => {
      if (membershipRefreshPromise) return membershipRefreshPromise
      const activationId = mapActivationId
      membershipRefreshInProgress = true
      const refresh = (async () => {
        try {
          if (!isMapActive || isDestroyed || !map) return
          let refreshed = await fetchTreesInBounds(true, true)
          if (!refreshed && isMapActive && !isDestroyed && activationId === mapActivationId) {
            refreshed = await fetchTreesInBounds(true, true)
          }
          if (!refreshed || !isMapActive || isDestroyed || activationId !== mapActivationId) {
            if (getPendingMapTreeSelectionRestore() && isMapActive && !isDestroyed) {
              selectionRestoreError.value =
                'Não foi possível atualizar a área do mapa. Tente novamente para restaurar a árvore selecionada.'
            }
            return
          }
          membershipDataRefreshPending = false

          renderTrees()
          renderTreeDensity()
          lastMapDataRefreshAt = Date.now()

          await restoreMapTreeSelection(activationId)

          if (
            canCreateTreeInOrganization.value &&
            quickTreeRequiresMunicipalityBoundary.value &&
            !quickTreeMunicipalityGeometry.value
          ) {
            void loadQuickTreeMunicipalityBoundary()
          }
        } finally {
          membershipRefreshInProgress = false
        }
      })()
      membershipRefreshPromise = refresh
      try {
        await refresh
      } finally {
        if (membershipRefreshPromise === refresh) membershipRefreshPromise = null
      }
    }

    const retryMapTreeSelectionRestore = () => {
      if (!getPendingMapTreeSelectionRestore()) {
        selectionRestoreError.value = ''
        return
      }
      selectionRestoreError.value = ''
      void refreshMapAfterMembershipChange()
    }

    const revalidateProfileAfterWriteRefusal = async (error: unknown) => {
      const status = isAxiosError(error) ? error.response?.status : undefined
      if (status !== 401 && status !== 403 && status !== 404) return false
      const membershipChanged = await refreshCurrentUserProfile()
        if (membershipChanged || membershipDataRefreshPending) await refreshMapAfterMembershipChange()
      return membershipChanged
    }

    const loadQuickTreeMunicipalityBoundary = async (fitBounds = false) => {
      if (!isMapActive) return
      const activationId = mapActivationId
      const membershipChanged = await refreshCurrentUserProfile()
      if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
      if (membershipChanged) await refreshMapAfterMembershipChange()
      if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
      quickTreeBoundaryError.value = ''
      quickTreeBoundaryNeedsManager.value = false
      if (quickTreeIsAdmin.value) {
        if (quickTreeMunicipalityGeometry.value) {
          drawQuickTreeMunicipalityLayer(quickTreeMunicipalityGeometry.value, fitBounds)
        }
        return
      }
      if (quickTreeRequiresMunicipalityBoundary.value && quickTreeMunicipalityGeometry.value) {
        drawQuickTreeMunicipalityLayer(quickTreeMunicipalityGeometry.value, fitBounds)
        return
      }
      if (quickTreeBoundaryLoading.value) return

      const requestId = ++municipalityBoundaryRequestId
      quickTreeBoundaryLoading.value = true
      try {
        const organizationId = profileOrganizationId(appStore.user)

        if (quickTreeIsAdmin.value) return
        if (!quickTreeRequiresMunicipalityBoundary.value) return
        if (!organizationId) {
          quickTreeBoundaryNeedsManager.value = true
          throw new Error('Sua conta precisa estar vinculada a uma empresa com município configurado.')
        }

        const { data: organization } = await apiConnect.get<QuickTreeOrganizationBoundary>(
          `/organizations/${encodeURIComponent(organizationId)}`,
        )
        if (isDestroyed || !isMapActive || activationId !== mapActivationId || requestId !== municipalityBoundaryRequestId) return
        quickTreeOrganizationName.value = organization.name?.trim() || quickTreeOrganizationName.value
        if (!isMunicipalityGeometry(organization.municipalityGeometry)) {
          quickTreeBoundaryNeedsManager.value = true
          throw new Error('O limite municipal oficial da empresa não está configurado.')
        }
        if (isDestroyed) return

        quickTreeMunicipalityGeometry.value = organization.municipalityGeometry
        quickTreeMunicipalityName.value =
          [organization.municipalityName?.trim(), organization.municipalityUf?.trim()]
            .filter(Boolean)
            .join(' / ') || 'município da empresa'
        drawQuickTreeMunicipalityLayer(organization.municipalityGeometry, fitBounds)
        if (treeRegistrationPoint.value) {
          const point = treeRegistrationPoint.value
          const outside = !isPointInsideMunicipality(
            point.lng,
            point.lat,
            organization.municipalityGeometry,
          )
          setTreeRegistrationPoint(L.latLng(point.lat, point.lng), outside)
        }
      } catch (error: unknown) {
        if (isDestroyed || !isMapActive || activationId !== mapActivationId || requestId !== municipalityBoundaryRequestId) return
        quickTreeTutorialUserId.value ||= appStore.user?.id || ''
        quickTreeOrganizationId.value ||= appStore.user?.organizationId || ''
        if (!quickTreeRequiresMunicipalityBoundary.value) return
        const response = (error as { response?: unknown })?.response
        quickTreeBoundaryError.value =
          !response && error instanceof Error
            ? error.message
            : getApiErrorMessage(
                error,
                'Não foi possível carregar o limite municipal oficial da empresa.',
              )
      } finally {
        if (requestId === municipalityBoundaryRequestId) {
          quickTreeBoundaryLoading.value = false
          if (!isDestroyed && isMapActive && activationId === mapActivationId) {
            checkQuickTreeTutorial()
          }
        }
      }
    }

    const updateQuickTreeMunicipality = (value: AdminMunicipalitySelection | null) => {
      quickTreeMunicipalityCode.value = value?.code ?? ''
      quickTreeMunicipalityUf.value = value?.uf ?? ''
      quickTreeMunicipalityName.value = value
        ? `${value.name} / ${value.uf}`
        : ''
      quickTreeMunicipalityGeometry.value = value?.geometry ?? null
      quickTreeBoundaryError.value = ''
      quickTreeBoundaryRejected.value = false
      if (value) {
        drawQuickTreeMunicipalityLayer(value.geometry)
        const point = treeRegistrationPoint.value
        if (point) {
          setTreeRegistrationPoint(
            L.latLng(point.lat, point.lng),
            !isPointInsideMunicipality(point.lng, point.lat, value.geometry),
          )
        }
      } else {
        removeQuickTreeMunicipalityLayer()
      }
    }

    const showQuickTreeMunicipalityArea = () => {
      if (!quickTreeMunicipalityGeometry.value) return
      if (!quickTreeMunicipalityLayer) {
        drawQuickTreeMunicipalityLayer(quickTreeMunicipalityGeometry.value)
      }
      fitQuickTreeMunicipalityArea()
    }

    const openQuickTreeMunicipalitySettings = () => {
      if (quickTreeCanConfigureMunicipality.value) void router.push({ name: 'ManagerMunicipality' })
    }

    const treeRegistrationPinIcon = (outsideMunicipality: boolean) =>
      L.divIcon({
        html: `<div class="tree-registration-pin${outsideMunicipality ? ' tree-registration-pin--outside' : ''}"><span>+</span></div>`,
        iconSize: [38, 44],
        iconAnchor: [19, 42],
        className: 'tree-registration-pin-shell',
      })

    const setTreeRegistrationPoint = (point: L.LatLng, outsideMunicipality = false) => {
      treeRegistrationPoint.value = { lat: point.lat, lng: point.lng }
      completeTreeDraft.value = {
        ...completeTreeDraft.value,
        latitude: String(point.lat),
        longitude: String(point.lng),
      }
      quickTreeFlowState.value = 'draft'
      quickTreeSaveError.value = ''
      quickTreeDefinitiveSaveError.value = ''
      quickTreeBoundaryRejected.value = false
      quickTreeSpeciesPrompt.value = false
      quickTreeSuccessMessage.value = ''
      if (treeRegistrationMarker) {
        treeRegistrationMarker.setLatLng(point)
        treeRegistrationMarker.setIcon(treeRegistrationPinIcon(outsideMunicipality))
        return
      }
      treeRegistrationMarker = L.marker(point, {
        icon: treeRegistrationPinIcon(outsideMunicipality),
        keyboard: true,
        draggable: true,
        title: 'Local escolhido para cadastro da árvore',
      }).addTo(map!)
      treeRegistrationMarker.on('dragend', () => {
        if (quickTreeSaving.value || quickTreeSaveError.value) return
        const movedPoint = treeRegistrationMarker?.getLatLng()
        if (!movedPoint || !isValidGeoPoint(movedPoint.lat, movedPoint.lng)) return
        const outside = Boolean(
          quickTreeRequiresMunicipalityBoundary.value &&
            quickTreeMunicipalityGeometry.value &&
            !isPointInsideMunicipality(
              movedPoint.lng,
              movedPoint.lat,
              quickTreeMunicipalityGeometry.value,
            ),
        )
        setTreeRegistrationPoint(movedPoint, outside)
      })
    }

    const updateTreeRegistrationDraft = (draft: TreeRegistrationDraft) => {
      if (quickTreeSaving.value || (quickTreeAttemptKey.value && quickTreeSaveError.value)) return
      const previous = completeTreeDraft.value
      completeTreeDraft.value = { ...draft }
      quickTreeSpeciesId.value = draft.speciesId
      completeTreeValidationError.value = ''

      if (draft.latitude === previous.latitude && draft.longitude === previous.longitude) return
      if (!draft.latitude.trim() || !draft.longitude.trim()) return
      const latitude = Number(draft.latitude)
      const longitude = Number(draft.longitude)
      if (!isValidGeoPoint(latitude, longitude)) return
      const outside = Boolean(
        quickTreeRequiresMunicipalityBoundary.value &&
          quickTreeMunicipalityGeometry.value &&
          !isPointInsideMunicipality(longitude, latitude, quickTreeMunicipalityGeometry.value),
      )
      setTreeRegistrationPoint(L.latLng(latitude, longitude), outside)
    }

    const clearTreeRegistrationPoint = () => {
      treeRegistrationPoint.value = null
      if (treeRegistrationMarker && map) map.removeLayer(treeRegistrationMarker)
      treeRegistrationMarker = null
    }

    const clearTreeMapDraftContext = () => {
      if (currentRoute.query.treeMapDraftOpen !== 'true') return
      const query = { ...currentRoute.query }
      delete query.treeMapDraftOpen
      delete query.treeMapDraftLat
      delete query.treeMapDraftLng
      delete query.treeMapDraftSpeciesId
      void router.replace({ path: currentRoute.path, query })
    }

    const focusMapTapInstruction = async () => {
      await nextTick()
      document.querySelector<HTMLElement>('[data-testid="map-tap-instruction"]')?.focus()
    }

    const exitTreeRegistrationMode = (restoreFocus = true, keepDraftReturnContext = false) => {
      if (quickTreeAttemptKey.value && quickTreeSaveError.value) return
      const savePending = quickTreeSaving.value
      treeRegistrationMode.value = false
      treeRegistrationAction.value = 'quick'
      if (!savePending && !keepDraftReturnContext) clearTreeRegistrationPoint()
      if (!savePending) quickTreeSaveError.value = ''
      if (!savePending) quickTreeDefinitiveSaveError.value = ''
      quickTreeSpeciesPrompt.value = false
      if (!savePending) {
        quickTreeSuccessMessage.value = ''
        quickTreeBoundaryRejected.value = false
        quickTreeFlowState.value = 'selection'
        quickTreeAttemptKey.value = ''
      }
      if (!keepDraftReturnContext && !savePending) clearTreeMapDraftContext()
      map?.doubleClickZoom.enable()
      if (restoreFocus) void focusMapTapInstruction()
    }

    const toggleTreeRegistrationMode = (enabled = !treeRegistrationMode.value) => {
      if (!enabled) {
        exitTreeRegistrationMode()
        return
      }
      if (!canCreateTreeInOrganization.value && !quickTreeTutorialPractice.value) {
        notify('O cadastro de árvores exige um vínculo ativo com uma empresa.', 'info')
        return
      }
      if (quickTreeSaving.value) return

      const recoveringUncertainSave = Boolean(quickTreeAttemptKey.value && quickTreeSaveError.value)
      treeRegistrationMode.value = true
      treeRegistrationMinimized.value = false
      treeRegistrationAction.value = quickTreeTutorialPractice.value ? 'quick' : treeRegistrationFormat.value
      if (!recoveringUncertainSave) quickTreeFlowState.value = 'selection'
      isSimulationMode.value = false
      if (!recoveringUncertainSave) quickTreeSaveError.value = ''
      quickTreeDefinitiveSaveError.value = ''
      quickTreeSpeciesPrompt.value = false
      if (!recoveringUncertainSave) quickTreeSuccessMessage.value = ''
      quickTreeBoundaryRejected.value = false
      map?.doubleClickZoom.disable()
      checkQuickTreeTutorial()
      if (!quickTreeSpecies.value.length) void loadQuickTreeSpecies()
      if (quickTreeRequiresMunicipalityBoundary.value && !quickTreeMunicipalityGeometry.value) {
        void loadQuickTreeMunicipalityBoundary()
      }
    }

    const loadQuickTreeSpecies = async () => {
      if (!isMapActive || quickSpeciesLoading.value) return
      const activationId = mapActivationId
      const requestId = ++quickTreeSpeciesRequestId
      quickSpeciesLoading.value = true
      quickSpeciesError.value = ''
      quickTreeSpeciesLoaded.value = false
      try {
        const catalog: QuickTreeSpecies[] = []
        const pageSize = 100
        for (let page = 1; ; page++) {
          const { data } = await apiConnect.get<QuickTreeSpecies[]>('/species', {
            params: { page, limit: pageSize },
          })
          if (isDestroyed || !isMapActive || activationId !== mapActivationId || requestId !== quickTreeSpeciesRequestId) return
          const batch = data || []
          catalog.push(...batch)
          if (batch.length < pageSize) break
        }
        quickTreeSpecies.value = catalog.sort((a, b) =>
          a.commonName.localeCompare(b.commonName, 'pt-BR'),
        )
        quickTreeSpeciesLoaded.value = true
        if (!quickTreeSpecies.value.some(({ id }) => id === quickTreeSpeciesId.value)) {
          quickTreeSpeciesId.value = ''
        }
      } catch {
        if (isDestroyed || !isMapActive || activationId !== mapActivationId || requestId !== quickTreeSpeciesRequestId) return
        quickSpeciesError.value = 'Não foi possível carregar as espécies. Tente novamente.'
      } finally {
        if (requestId === quickTreeSpeciesRequestId) quickSpeciesLoading.value = false
      }
    }

    const addQuickTreeSpecies = (species: TreeSpeciesOption) => {
      quickTreeSpecies.value = [
        ...quickTreeSpecies.value.filter(({ id }) => id !== species.id),
        species,
      ].sort((left, right) => left.commonName.localeCompare(right.commonName, 'pt-BR'))
      quickTreeSpeciesLoaded.value = true
      quickSpeciesError.value = ''
    }

    const handleTreeRegistrationMapTap = (
      point: L.LatLng,
      _selectedSpecies: QuickTreeSpecies | null,
      action: 'quick' | 'complete',
    ) => {
      if (
        !treeRegistrationMode.value ||
        quickTreeSaving.value ||
        quickTreeFlowState.value === 'success'
      ) return
      if (quickTreeTutorialPractice.value && action === 'complete') return
      if (quickTreeAttemptKey.value && quickTreeSaveError.value) {
        return
      }
      if (!canChooseTreeRegistrationPoint({
        isAdmin: quickTreeIsAdmin.value,
        requiresMunicipalityBoundary: quickTreeRequiresMunicipalityBoundary.value,
        boundaryLoading: quickTreeBoundaryLoading.value,
        boundaryError: quickTreeBoundaryError.value,
        hasMunicipalityGeometry: Boolean(quickTreeMunicipalityGeometry.value),
      })) return
      if (!isValidGeoPoint(point.lat, point.lng)) {
        return
      }

      const outsideMunicipality = Boolean(
        quickTreeRequiresMunicipalityBoundary.value &&
          quickTreeMunicipalityGeometry.value &&
          !isPointInsideMunicipality(point.lng, point.lat, quickTreeMunicipalityGeometry.value),
      )
      setTreeRegistrationPoint(point, outsideMunicipality)
      if (outsideMunicipality) {
        return
      }

      void action
    }

    const queueTreeRegistrationMapTap = (point: L.LatLng) => {
      if (!canCreateTreeInOrganization.value && !quickTreeTutorialPractice.value) return
      if (quickTreeSaving.value) return
      if (quickTreeTutorialPractice.value && quickTreeTutorialStep.value >= 3) return
      if (quickTreeAttemptKey.value && quickTreeSaveError.value) return
      if (!canChooseTreeRegistrationPoint({
        isAdmin: quickTreeIsAdmin.value,
        requiresMunicipalityBoundary: quickTreeRequiresMunicipalityBoundary.value,
        boundaryLoading: quickTreeBoundaryLoading.value,
        boundaryError: quickTreeBoundaryError.value,
        hasMunicipalityGeometry: Boolean(quickTreeMunicipalityGeometry.value),
      })) return
      if (!isValidGeoPoint(point.lat, point.lng)) return

      if (quickTreeFlowState.value === 'success') startAnotherQuickTree()
      if (!treeRegistrationMode.value) {
        treeRegistrationMode.value = true
        treeRegistrationMinimized.value = false
        treeRegistrationAction.value = quickTreeTutorialPractice.value ? 'quick' : treeRegistrationFormat.value
        quickTreeFlowState.value = 'selection'
        isSimulationMode.value = false
        const rememberedSpecies = quickTreeSpecies.value.some(({ id }) => id === quickTreeLastSpeciesId.value)
          ? quickTreeLastSpeciesId.value
          : ''
        quickTreeSpeciesId.value = rememberedSpecies
        completeTreeDraft.value = {
          speciesId: rememberedSpecies,
          status: 'NORMAL',
          latitude: '',
          longitude: '',
          height: '',
          canopyWidth: '',
          age: '',
          vigor: 'GOOD',
        }
        completeTreeValidationError.value = ''
        map?.doubleClickZoom.disable()
        if (!quickTreeSpecies.value.length) void loadQuickTreeSpecies()
      }

      handleTreeRegistrationMapTap(point, selectedQuickTreeSpecies.value, treeRegistrationAction.value)
      if (
        quickTreeTutorialPractice.value &&
        quickTreeTutorialStep.value === 0 &&
        treeRegistrationPoint.value &&
        !quickTreePointOutsideMunicipality.value
      ) {
        quickTreeTutorialStep.value = 1
        void updateQuickTreeTutorialTarget()
      }
    }

    const postPendingMapMeasurement = async () => {
      const pending = pendingMapMeasurement.value
      if (!pending || pending.state !== 'ready') return
      pending.state = 'saving'
      pending.message = 'Salvando apenas a medição…'
      try {
        const { data } = await apiConnect.post<Measurement>('/measurements', {
          treeId: pending.treeId,
          height: pending.height,
          canopyWidth: pending.canopyWidth,
        })
        if (data?.treeId !== pending.treeId || !data.id) {
          pending.state = 'uncertain'
          pending.message = 'A árvore foi salva, mas a API não confirmou a medição. Confira o histórico antes de tentar novamente.'
          return
        }
        pendingMapMeasurement.value = null
        notify('Árvore e medição cadastradas.', 'success')
      } catch (error) {
        await revalidateProfileAfterWriteRefusal(error)
        pending.state = 'uncertain'
        pending.message = `A árvore foi salva. A medição não foi confirmada: ${getApiErrorMessage(error, 'confira o histórico antes de tentar novamente.')}`
      }
    }

    const checkPendingMapMeasurement = async () => {
      const pending = pendingMapMeasurement.value
      if (!pending || pending.state === 'checking' || pending.state === 'saving') return
      pending.state = 'checking'
      pending.message = 'Conferindo o histórico da árvore…'
      try {
        const { data } = await apiConnect.get<TreeApiRecord>(`/trees/${encodeURIComponent(pending.treeId)}`)
        const found = data?.measurements?.some((measurement) =>
          Math.abs(Number(measurement.height) - pending.height) < 0.001 &&
          Math.abs(Number(measurement.canopyWidth) - pending.canopyWidth) < 0.001,
        )
        if (found) {
          pendingMapMeasurement.value = null
          notify('A medição já consta no histórico da árvore.', 'success')
          return
        }
        pending.state = 'ready'
        pending.message = `A árvore foi salva em ${pending.location}. A medição não consta no histórico e pode ser enviada novamente.`
      } catch (error) {
        pending.state = 'uncertain'
        pending.message = `A árvore foi salva, mas não foi possível consultar o histórico: ${getApiErrorMessage(error, 'tente conferir novamente.')}`
      }
    }

    const saveQuickTree = async () => {
      if (!canCreateTreeInOrganization.value && !quickTreeTutorialPractice.value) return
      if (quickTreeSaving.value) return
      const retryingUncertainAttempt = Boolean(
        quickTreeAttemptKey.value &&
          quickTreeSaveError.value &&
          quickTreeFlowState.value === 'failure',
      )
      const point = treeRegistrationPoint.value
      const selectedSpecies = selectedQuickTreeSpecies.value
      if (!retryingUncertainAttempt && !selectedSpecies) {
        quickTreeSpeciesPrompt.value = true
        return
      }
      if (!retryingUncertainAttempt && !point) return

      if (quickTreeTutorialPractice.value) {
        if (quickTreeTutorialStep.value !== 3) return
        quickTreeFlowState.value = 'success'
        quickTreeSuccessMessage.value = 'Demonstração concluída. Nenhuma árvore foi enviada para a API.'
        quickTreeTutorialStep.value = 4
        void updateQuickTreeTutorialTarget()
        return
      }

      if (!retryingUncertainAttempt && activeTreeRegistrationFormat.value === 'complete') {
        if (!completeTreeCoordinatesMatchPoint.value) {
          completeTreeValidationError.value = 'Informe latitude e longitude válidas para atualizar o pino.'
          return
        }
        if (!completeTreeMeasurementValid.value) {
          const height = completeTreeDraft.value.height.trim()
          const width = completeTreeDraft.value.canopyWidth.trim()
          completeTreeValidationError.value = height && !width
            ? 'Informe também a largura da copa.'
            : width && !height
              ? 'Informe também a altura.'
              : 'Informe altura maior que zero e largura da copa válida.'
          return
        }
        if (!completeTreeAgeValid.value) {
          completeTreeValidationError.value = `Informe um ano entre 1900 e ${new Date().getFullYear()}.`
          return
        }
      }
      if (!retryingUncertainAttempt && !quickTreeCanSave.value) return

      let measurement = retryingUncertainAttempt ? quickTreePendingMeasurement.value : null
      let payload = retryingUncertainAttempt ? quickTreePendingPayload.value : null
      if (!retryingUncertainAttempt && point && selectedSpecies) {
        const isComplete = activeTreeRegistrationFormat.value === 'complete'
        payload = {
          idSpecies: selectedSpecies.id,
          latitude: point.lat,
          longitude: point.lng,
          status: isComplete ? completeTreeDraft.value.status : 'NORMAL',
          vigor: isComplete ? completeTreeDraft.value.vigor : 'GOOD',
          ...(quickTreeIsAdmin.value && quickTreeMunicipalityCode.value
            ? { sharedMunicipalityCode: quickTreeMunicipalityCode.value }
            : {}),
          ...(isComplete && completeTreeDraft.value.age.trim()
            ? { age: new Date(`${completeTreeDraft.value.age.trim()}-01-01`).toISOString() }
            : {}),
        }
        if (isComplete && (completeTreeDraft.value.height.trim() || completeTreeDraft.value.canopyWidth.trim())) {
          const parsed = parseMeasurementPair(completeTreeDraft.value.height, completeTreeDraft.value.canopyWidth)
          if (!parsed.ok) {
            completeTreeValidationError.value = parsed.error
            return
          }
          measurement = parsed.value
        }
        quickTreePendingPayload.value = payload
        quickTreePendingMeasurement.value = measurement
      }
      if (!payload) return

      quickTreeSaving.value = true
      quickTreeFlowState.value = 'saving'
      treeRegistrationMarker?.dragging?.disable()
      quickTreeSaveError.value = ''
      quickTreeDefinitiveSaveError.value = ''
      quickTreeSuccessMessage.value = ''
      completeTreeValidationError.value = ''
      try {
        const key = quickTreeAttemptKey.value || (await getTreeCreateAttemptKey(payload))
        quickTreeAttemptKey.value = key
        const { data } = await apiConnect.createTree<{
          id?: string
          createdById?: string
          soilStatus?: string
          source?: string
          isMine?: boolean
          verificationStatus?: string
          municipalityCode?: string | null
        }>(payload, key)
        if (typeof data?.id !== 'string' || !data.id.trim()) {
          throw new Error('A API não confirmou o identificador da árvore.')
        }
        const savedTree: TreeOnMap = {
          id: data.id,
          createdById: data.createdById || appStore.user?.id || undefined,
          source: data.source || (quickTreeIsAdmin.value ? 'MAPTREE' : 'USER'),
          isMine: data.isMine ?? true,
          verificationStatus: data.verificationStatus || (quickTreeIsAdmin.value ? 'PENDING' : undefined),
          municipalityCode: data.municipalityCode ?? (quickTreeIsAdmin.value ? quickTreeMunicipalityCode.value : null),
          latitude: payload.latitude,
          longitude: payload.longitude,
          status: payload.status,
          speciesName: selectedSpecies?.commonName || quickTreeSpecies.value.find(({ id }) => id === payload!.idSpecies)?.commonName || '',
          scientificName: quickTreeSpecies.value.find(({ id }) => id === payload!.idSpecies)?.scientificName || '',
          family: quickTreeSpecies.value.find(({ id }) => id === payload!.idSpecies)?.family || '',
          nearPowerLine: false,
          soilQuality: 'UNKNOWN',
          soilStatus: data.soilStatus || 'PENDING',
          vigor: payload.vigor || 'GOOD',
        }
        loadedTreeIds.add(savedTree.id)
        trees.value = [...trees.value.filter(({ id }) => id !== savedTree.id), savedTree]
        renderTrees()
        renderTreeDensity()
        lastMapDataRefreshAt = Date.now()
        if (['PENDING', 'PROCESSING'].includes(savedTree.soilStatus || '')) {
          soilEnrichmentPollAttempts.set(savedTree.id, 0)
          scheduleTreeSoilRefresh(savedTree.id, savedTree.latitude, savedTree.longitude)
        }
        quickTreeSessionCount.value += 1
        quickTreeLastSpeciesId.value = payload.idSpecies
        quickTreeSpeciesId.value = payload.idSpecies
        clearTreeCreateAttemptKey(key)
        quickTreeAttemptKey.value = ''
        quickTreePendingPayload.value = null
        quickTreePendingMeasurement.value = null

        clearTreeRegistrationPoint()
        treeRegistrationMode.value = false
        treeRegistrationAction.value = 'quick'
        quickTreeFlowState.value = 'selection'
        quickTreeSaveError.value = ''
        quickTreeDefinitiveSaveError.value = ''
        quickTreeSuccessMessage.value = ''
        quickTreeBoundaryRejected.value = false
        map?.doubleClickZoom.enable()
        clearTreeMapDraftContext()
        treeRegistrationAnnouncement.value = 'Árvore cadastrada'
        notify('Árvore cadastrada', 'success')

        if (measurement) {
          const location = `${payload.latitude}, ${payload.longitude}`
          pendingMapMeasurement.value = {
            treeId: data.id,
            location,
            height: measurement.height,
            canopyWidth: measurement.canopyWidth,
            state: 'ready',
            message: 'Árvore salva. Registrando a medição separadamente…',
          }
          void postPendingMapMeasurement()
        }
      } catch (error) {
        const membershipChanged = await revalidateProfileAfterWriteRefusal(error)
        if (membershipChanged) {
          if (quickTreeAttemptKey.value) clearTreeCreateAttemptKey(quickTreeAttemptKey.value)
          quickTreeAttemptKey.value = ''
          quickTreePendingPayload.value = null
          quickTreePendingMeasurement.value = null
          quickTreeFlowState.value = 'selection'
          quickTreeSaveError.value = ''
          quickTreeDefinitiveSaveError.value = ''
          treeRegistrationMode.value = false
          clearTreeRegistrationPoint()
          notify('Seu vínculo mudou. O rascunho foi encerrado; confira o perfil antes de cadastrar.', 'warning')
          return
        }
        const response = (error as {
          response?: { status?: number; data?: { message?: string | string[] } }
        })?.response
        const responseMessage = Array.isArray(response?.data?.message)
          ? response.data.message.join(' ')
          : response?.data?.message || ''
        const boundaryRejected = Boolean(
          response?.status === 400 &&
            /(ponto|árvore|localiza|coordenad).*(município|limite)|(município|limite).*(ponto|árvore|localiza|coordenad)/i.test(
              responseMessage,
            ),
        )
        if (boundaryRejected) {
          if (quickTreeAttemptKey.value) clearTreeCreateAttemptKey(quickTreeAttemptKey.value)
          quickTreeAttemptKey.value = ''
          quickTreePendingPayload.value = null
          quickTreePendingMeasurement.value = null
          quickTreeSaveError.value = ''
          quickTreeDefinitiveSaveError.value = ''
          quickTreeSuccessMessage.value = ''
          quickTreeFlowState.value = 'draft'
          treeRegistrationMarker?.dragging?.enable()
          quickTreeBoundaryRejected.value = true
          treeRegistrationMarker?.setIcon(treeRegistrationPinIcon(true))
        } else if (response?.status && response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) {
          if (quickTreeAttemptKey.value) clearTreeCreateAttemptKey(quickTreeAttemptKey.value)
          quickTreeAttemptKey.value = ''
          quickTreePendingPayload.value = null
          quickTreePendingMeasurement.value = null
          quickTreeSaveError.value = ''
          quickTreeDefinitiveSaveError.value = getApiErrorMessage(
            error,
            'O cadastro foi recusado. Confira a espécie e o ponto antes de tentar novamente.',
          )
          quickTreeSuccessMessage.value = ''
          quickTreeFlowState.value = 'draft'
          treeRegistrationMarker?.dragging?.enable()
        } else {
          quickTreeFlowState.value = 'failure'
          quickTreeSaveError.value = getApiErrorMessage(
            error,
            'Não foi possível confirmar o cadastro. Tente novamente no mesmo ponto.',
          )
        }
      } finally {
        quickTreeSaving.value = false
        if (quickTreeFlowState.value === 'saving') {
          quickTreeFlowState.value = quickTreeSaveError.value ? 'failure' : 'draft'
        }
        if (quickTreeFlowState.value === 'draft') treeRegistrationMarker?.dragging?.enable()
      }
    }

    const retryQuickTree = () => {
      void saveQuickTree()
    }

    const retryMapMeasurement = () => {
      if (pendingMapMeasurement.value?.state !== 'ready') return
      void postPendingMapMeasurement()
    }

    const startAnotherQuickTree = () => {
      if (quickTreeSaving.value || quickTreeFlowState.value !== 'success') return
      clearTreeRegistrationPoint()
      clearTreeMapDraftContext()
      quickTreeFlowState.value = 'selection'
      quickTreeSaveError.value = ''
      quickTreeDefinitiveSaveError.value = ''
      quickTreeSuccessMessage.value = ''
      quickTreeBoundaryRejected.value = false
    }

    const cancelQuickTreeDraft = () => {
      if (quickTreeSaving.value || (quickTreeAttemptKey.value && quickTreeSaveError.value)) return
      clearTreeRegistrationPoint()
      clearTreeMapDraftContext()
      quickTreeFlowState.value = 'selection'
      quickTreeSaveError.value = ''
      quickTreeDefinitiveSaveError.value = ''
      quickTreeSuccessMessage.value = ''
      quickTreeBoundaryRejected.value = false
      quickTreeAttemptKey.value = ''
      quickTreeSpeciesId.value = quickTreeLastSpeciesId.value
      completeTreeDraft.value = {
        speciesId: quickTreeLastSpeciesId.value,
        status: 'NORMAL',
        latitude: '',
        longitude: '',
        height: '',
        canopyWidth: '',
        age: '',
        vigor: 'GOOD',
      }
      treeRegistrationMode.value = false
      treeRegistrationAction.value = 'quick'
      map?.doubleClickZoom.enable()
      quickTreeSpeciesPrompt.value = false
      completeTreeValidationError.value = ''
    }

    const openTreePruning = (tree: TreeOnMap) => {
      if (isManager.value && !hasActiveManagerOrganization.value) return
      const profileBase = currentRoute.path.startsWith('/admin')
        ? '/admin'
        : currentRoute.path.startsWith('/manager')
          ? '/manager'
          : '/user'
      void router.push({
        path: `${profileBase}/podas/nova`,
        query: { treeId: tree.id, date: dailyRouteDate.value || localDate() },
      })
    }

    const beginTreeArchive = (tree: TreeOnMap) => {
      if (!hasActiveManagerOrganization.value) return
      void router.push({
        path: '/manager/trees',
        query: { archiveTreeId: tree.id },
      })
    }

    const canEditTree = (tree: TreeOnMap) => {
      const user = appStore.user
      return canEditTreeIdentity(user, tree)
    }
    const isManager = computed(() => appStore.user?.role === 'MANAGER')

    const loadTreeSpeciesCatalog = async (): Promise<TreeSpeciesOption[]> => {
      if (treeSpeciesCatalog.value.length) return treeSpeciesCatalog.value
      if (!treeSpeciesCatalogRequest) {
        treeSpeciesCatalogRequest = (async () => {
          const catalog: TreeSpeciesOption[] = []
          const pageSize = 100
          for (let page = 1; ; page++) {
            const response = await apiConnect.get<TreeSpeciesOption[]>('/species', {
              params: { page, limit: pageSize },
            })
            const batch = response.data || []
            catalog.push(...batch)
            if (batch.length < pageSize) break
          }
          return catalog.sort((a, b) => a.commonName.localeCompare(b.commonName, 'pt-BR'))
        })()
      }

      treeIdentitySpeciesLoading.value = true
      try {
        treeSpeciesCatalog.value = await treeSpeciesCatalogRequest
        return treeSpeciesCatalog.value
      } finally {
        treeIdentitySpeciesLoading.value = false
        treeSpeciesCatalogRequest = null
      }
    }

    const closeTreeIdentityEditor = () => {
      treeIdentityEditRequest++
      treeIdentityEditOpen.value = false
      treeIdentityEditingTreeId.value = null
      treeIdentityLoading.value = false
      treeIdentityError.value = ''
    }

    const beginTreeIdentityEdit = async (tree: TreeOnMap) => {
      if (!hasActiveManagerOrganization.value || !canEditTree(tree) || treeIdentityLoading.value || treeIdentitySaving.value) return

      const request = ++treeIdentityEditRequest
      treeIdentityEditingTreeId.value = tree.id
      treeIdentityEditOpen.value = true
      treeIdentityName.value = tree.name || ''
      treeIdentitySpeciesId.value = ''
      treeIdentityUpdatedAt.value = ''
      treeIdentitySpeciesOptions.value = []
      treeIdentityError.value = ''
      treeIdentityLoading.value = true

      try {
        const { data } = await apiConnect.get<TreeApiRecord>(`/trees/${encodeURIComponent(tree.id)}`)
        if (request !== treeIdentityEditRequest || selectedTree.value?.id !== tree.id) return

        const freshIdentity = {
          ...tree,
          createdById: data.createdById ?? tree.createdById,
          isMine: data.isMine ?? tree.isMine,
          source: data.source ?? tree.source,
        }
        if (!canEditTree(freshIdentity)) {
          throw new Error('Somente o gestor que cadastrou esta árvore pode corrigir o nome e a espécie.')
        }

        const updatedAt = data.updatedAt instanceof Date
          ? data.updatedAt.toISOString()
          : data.updatedAt ? String(data.updatedAt) : ''
        if (!updatedAt) throw new Error('A API não devolveu a versão atual da árvore. Feche e abra o painel novamente.')

        const speciesId = data.idSpecies || data.speciesId || data.species?.id || ''
        const currentSpecies = data.species?.commonName
          ? {
              id: data.species.id || speciesId,
              commonName: data.species.commonName,
              scientificName: data.species.scientificName,
              family: data.species.family,
            }
          : undefined
        treeIdentityName.value = data.name ?? tree.name ?? ''
        treeIdentityUpdatedAt.value = updatedAt

        const catalog = await loadTreeSpeciesCatalog()
        if (request !== treeIdentityEditRequest || selectedTree.value?.id !== tree.id) return

        treeIdentitySpeciesOptions.value = currentSpecies?.id && !catalog.some((item) => item.id === currentSpecies.id)
          ? [currentSpecies, ...catalog]
          : catalog
        const normalizeSpecies = (value: string) => value
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
          .toLocaleLowerCase('pt-BR')
        treeIdentitySpeciesId.value = speciesId || (
          currentSpecies
            ? treeIdentitySpeciesOptions.value.find((item) =>
                normalizeSpecies(item.commonName) === normalizeSpecies(currentSpecies.commonName),
              )?.id || ''
            : ''
        )
      } catch (error) {
        if (request !== treeIdentityEditRequest) return
        treeIdentityError.value = getApiErrorMessage(error, 'Não foi possível carregar os dados para editar esta árvore.')
      } finally {
        if (request === treeIdentityEditRequest) treeIdentityLoading.value = false
      }
    }

    const saveTreeIdentityEdit = async () => {
      const tree = selectedTree.value
      const treeId = treeIdentityEditingTreeId.value
      if (!tree || !treeId || tree.id !== treeId || treeIdentitySaving.value) return
      if (!treeIdentitySpeciesId.value) {
        treeIdentityError.value = 'Selecione uma espécie do catálogo.'
        return
      }
      if (!treeIdentityUpdatedAt.value) {
        treeIdentityError.value = 'Feche e abra novamente a edição para carregar a versão atual da árvore.'
        return
      }

      treeIdentitySaving.value = true
      treeIdentityError.value = ''
      try {
        const { data } = await apiConnect.patch<TreeApiRecord>(
          `/trees/${encodeURIComponent(treeId)}`,
          {
            name: treeIdentityName.value.trim() || null,
            idSpecies: treeIdentitySpeciesId.value,
            expectedUpdatedAt: treeIdentityUpdatedAt.value,
          },
        )
        const selectedSpecies = treeIdentitySpeciesOptions.value.find(
          (species) => species.id === treeIdentitySpeciesId.value,
        )
        const savedTree = parseTreeData({
          ...tree,
          ...data,
          idSpecies: data.idSpecies || treeIdentitySpeciesId.value,
          updatedAt: data.updatedAt ?? tree.updatedAt,
          species: {
            ...data.species,
            id: data.species?.id || treeIdentitySpeciesId.value,
            commonName: data.species?.commonName || selectedSpecies?.commonName || tree.speciesName,
            scientificName: data.species?.scientificName || selectedSpecies?.scientificName || tree.scientificName,
            family: data.species?.family || selectedSpecies?.family || tree.family,
          },
        } as TreeApiRecord)
        if (!savedTree) throw new Error('A API não confirmou a atualização da árvore.')

        updateTreeCaches(savedTree)
        renderTrees()
        if (dailyRouteDate.value) void loadDailyRoute()
        closeTreeIdentityEditor()
        notify('Nome e espécie atualizados no mapa.', 'success')
      } catch (error) {
        const membershipChanged = await revalidateProfileAfterWriteRefusal(error)
        if (membershipChanged) return
        const status = isAxiosError(error) ? error.response?.status : undefined
        treeIdentityError.value = status === 409
          ? 'A árvore foi atualizada por outra pessoa. Feche esta edição e abra novamente para carregar a versão atual.'
          : getApiErrorMessage(error, 'Não foi possível salvar. O que você digitou continua no formulário.')
      } finally {
        treeIdentitySaving.value = false
      }
    }

    const canEditTreeLocation = (tree: TreeOnMap) => {
      const user = appStore.user
      if (!user?.id) return false
      if (user.role === 'MANAGER') return hasActiveManagerOrganization.value
      return user.role === 'USER' && tree.createdById === user.id
    }

    const updateTreeCaches = (updatedTree: TreeOnMap) => {
      const replace = (items: TreeOnMap[]) =>
        items.map((tree) => tree.id === updatedTree.id ? updatedTree : tree)
      trees.value = replace(trees.value)
      for (const [regionId, items] of regionTrees.value) {
        regionTrees.value.set(regionId, replace(items))
      }
      for (const [tileId, items] of tileCache.value) {
        tileCache.value.set(tileId, replace(items))
      }
      if (selectedTree.value?.id === updatedTree.id) selectedTree.value = updatedTree
    }

    const canConfirmMunicipalityTree = (tree: TreeOnMap) =>
      canReviewTreeMunicipality(appStore.user, tree)

    const refreshMunicipalityTreeState = async (tree: TreeOnMap) => {
      try {
        const { data } = await apiConnect.get<TreeApiRecord>(`/trees/${encodeURIComponent(tree.id)}`)
        const refreshedTree = parseTreeData(data)
        if (!refreshedTree) throw new Error('A API não retornou a árvore atualizada.')
        updateTreeCaches(refreshedTree)
        renderTrees()
        municipalityReviewRefreshPendingTreeId.value = null
        return true
      } catch {
        municipalityReviewRefreshPendingTreeId.value = tree.id
        return false
      }
    }

    const confirmMunicipalityTree = async (tree: TreeOnMap) => {
      if (!canConfirmMunicipalityTree(tree) || confirmingMunicipalityTreeId.value) return
      const municipalityCode = tree.municipalityCode?.trim() || ''
      if (!municipalityCode) {
        await refreshMunicipalityTreeState(tree)
        return
      }
      if (!/^\d{7}$/.test(municipalityCode)) {
        notify('Informe um código IBGE de 7 dígitos.', 'warning')
        return
      }

      confirmingMunicipalityTreeId.value = tree.id
      try {
        await confirmExistingTreeMunicipality(tree.id, municipalityCode)
        if (await refreshMunicipalityTreeState(tree)) {
          notify('Árvore confirmada e estado persistido recarregado.', 'success')
        } else {
          notify('Confirmação enviada. Não foi possível reler o estado; use Atualizar estado para consultar novamente.', 'warning')
        }
      } catch (error) {
        const membershipChanged = await revalidateProfileAfterWriteRefusal(error)
        if (!membershipChanged) await refreshMunicipalityTreeState(tree)
        notify(getApiErrorMessage(error, 'Não foi possível confirmar esta árvore.'), 'error')
      } finally {
        confirmingMunicipalityTreeId.value = null
      }
    }

    const scheduleTreeSoilRefresh = (
      treeId: string,
      latitude: number,
      longitude: number,
      attempt = soilEnrichmentPollAttempts.get(treeId) || 0,
    ) => {
      if (
        isDestroyed ||
        !isMapActive ||
        attempt >= 20 ||
        soilEnrichmentTimers.has(treeId)
      ) return

      const timer = setTimeout(async () => {
        soilEnrichmentTimers.delete(treeId)
        if (isDestroyed || !isMapActive) return

        const nextAttempt = attempt + 1
        soilEnrichmentPollAttempts.set(treeId, nextAttempt)
        try {
          const { data } = await apiConnect.get<TreeApiRecord[]>('/trees/nearby', {
            params: { lat: latitude, lng: longitude, radius: 0.15, limit: 5 },
          })
          if (isDestroyed || !isMapActive) return

          const freshTree = Array.isArray(data)
            ? data.find((tree) => tree.id === treeId && Boolean(tree.solo?.length))
            : undefined
          const updatedTree = freshTree ? parseTreeData(freshTree) : null
          if (updatedTree && updatedTree.soilQuality !== 'UNKNOWN') {
            updateTreeCaches(updatedTree)
            renderTrees()
            renderTreeDensity()
            if (showSoilLayer.value) {
              await fetchSoilData()
              renderSoilLayerLocal()
            }
            notify('Dados de solo atualizados automaticamente para esta árvore.', 'success')
            soilEnrichmentPollAttempts.delete(treeId)
            return
          }
        } catch {
          // O cadastro permanece confirmado; a consulta tenta novamente enquanto a tela estiver ativa.
        }

        if (nextAttempt < 20 && isMapActive && !isDestroyed) {
          scheduleTreeSoilRefresh(treeId, latitude, longitude, nextAttempt)
        }
      }, attempt === 0 ? 1500 : attempt <= 6 ? 3000 : 6000)

      soilEnrichmentTimers.set(treeId, timer)
    }

    const finishTreeLocationEdit = (restoreOriginal: boolean) => {
      const marker = locationEditMarker
      if (marker) {
        if (restoreOriginal && locationOriginalPosition.value) {
          marker.setLatLng([
            locationOriginalPosition.value.latitude,
            locationOriginalPosition.value.longitude,
          ])
        }
        if (locationDragListener) marker.off('drag', locationDragListener)
        if (locationDragEndListener) marker.off('dragend', locationDragEndListener)
        marker.dragging?.disable()
        if (restoreOriginal && locationEditTree.value) {
          const tree = locationEditTree.value
          marker.setIcon(createTreeIcon(tree.status, tree.speciesName, tree.scientificName, tree.source))
        } else if (locationOriginalIcon) {
          marker.setIcon(locationOriginalIcon)
        }
        marker.setZIndexOffset(locationOriginalZIndex)
      }

      locationEditMarker = null
      locationOriginalIcon = undefined
      locationDragListener = null
      locationDragEndListener = null
      locationEditTree.value = null
      locationDraft.value = null
      locationOriginalPosition.value = null
      locationLatitudeInput.value = ''
      locationLongitudeInput.value = ''
      locationAddressInput.value = ''
      locationEditDialog.value = false
      locationEditError.value = ''
      locationEditConflict.value = false
    }

    const openTreeLocationEdit = async (tree: TreeOnMap) => {
      if (!canEditTreeLocation(tree) || locationEditLoading.value || locationEditTree.value) return
      const activationId = mapActivationId

      closeAiDrawer()
      locationEditLoading.value = true
      locationEditError.value = ''
      try {
        const { data } = await apiConnect.get<TreeApiRecord>(`/trees/${encodeURIComponent(tree.id)}`)
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
        const freshTree = parseTreeData(data)
        if (freshTree && !canEditTreeLocation(freshTree)) {
          throw new Error('Você não tem permissão para alterar a localização desta árvore.')
        }
        if (!freshTree?.updatedAt || !Number.isFinite(new Date(freshTree.updatedAt).getTime())) {
          throw new Error('A API não retornou a versão atual da árvore. Recarregue o mapa e tente novamente.')
        }

        updateTreeCaches(freshTree)
        renderTrees()
        const marker = treeMarkerCache.get(freshTree.id)?.marker
        if (!marker) throw new Error('O marcador não está visível no mapa. Aplique os filtros e tente novamente.')

        locationEditTree.value = freshTree
        locationEditMarker = marker
        locationOriginalIcon = marker.options.icon
        locationOriginalZIndex = marker.options.zIndexOffset ?? 0
        locationOriginalPosition.value = {
          latitude: freshTree.latitude,
          longitude: freshTree.longitude,
        }
        locationDraft.value = { ...locationOriginalPosition.value }
        locationLatitudeInput.value = String(freshTree.latitude)
        locationLongitudeInput.value = String(freshTree.longitude)
        locationAddressInput.value = freshTree.address || ''
        locationEditConflict.value = false
        marker.setIcon(createLocationEditIcon())
        marker.setZIndexOffset(1200)
        marker.dragging?.enable()

        const syncDraftFromMarker = () => {
          const point = marker.getLatLng()
          locationLatitudeInput.value = String(point.lat)
          locationLongitudeInput.value = String(point.lng)
          locationDraft.value = { latitude: point.lat, longitude: point.lng }
        }
        locationDragListener = syncDraftFromMarker
        locationDragEndListener = () => {
          syncDraftFromMarker()
          locationEditError.value = ''
          locationEditDialog.value = true
        }
        marker.on('drag', locationDragListener)
        marker.on('dragend', locationDragEndListener)
        map?.closePopup()
      } catch (error) {
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
        locationEditError.value = getApiErrorMessage(
          error,
          error instanceof Error ? error.message : 'Não foi possível abrir a edição da localização.',
        )
        notify(locationEditError.value, 'error')
      } finally {
        locationEditLoading.value = false
      }
    }

    const reviewTreeLocation = () => {
      if (!locationEditTree.value) return
      locationEditDialog.value = true
    }

    const cancelTreeLocationEdit = () => finishTreeLocationEdit(true)

    const reloadTreeAfterLocationConflict = async () => {
      const tree = locationEditTree.value
      if (!tree) return
      const activationId = mapActivationId
      locationEditLoading.value = true
      try {
        const { data } = await apiConnect.get<TreeApiRecord>(`/trees/${encodeURIComponent(tree.id)}`)
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
        const latestTree = parseTreeData(data)
        finishTreeLocationEdit(false)
        if (latestTree) {
          updateTreeCaches(latestTree)
          renderTrees()
          if (dailyRouteDate.value) void loadDailyRoute()
        }
        notify('A localização atual foi recarregada. Confira o marcador antes de editar novamente.', 'warning')
      } catch (error) {
        if (isDestroyed || !isMapActive || activationId !== mapActivationId) return
        locationEditError.value = getApiErrorMessage(error, 'Não foi possível recarregar a árvore atualizada.')
      } finally {
        locationEditLoading.value = false
      }
    }

    const saveTreeLocation = async () => {
      const tree = locationEditTree.value
      const draft = locationDraft.value
      if (!tree?.updatedAt || !draft || !canSaveLocation.value) return

      locationSaving.value = true
      locationEditError.value = ''
      locationEditConflict.value = false
      try {
        const { data } = await apiConnect.patch<TreeApiRecord>(
          `/trees/${encodeURIComponent(tree.id)}/location`,
          {
            latitude: draft.latitude,
            longitude: draft.longitude,
            address: locationAddressInput.value.trim(),
            expectedUpdatedAt: tree.updatedAt,
          },
        )
        const savedTree = parseTreeData(data)
        if (!savedTree) throw new Error('A API não confirmou a nova localização da árvore.')

        finishTreeLocationEdit(false)
        updateTreeCaches(savedTree)
        renderTrees()
        if (dailyRouteDate.value) void loadDailyRoute()
        notify('Localização da árvore atualizada e registrada no histórico.', 'success')
      } catch (error) {
        const membershipChanged = await revalidateProfileAfterWriteRefusal(error)
        if (membershipChanged) return
        const status = isAxiosError(error) ? error.response?.status : undefined
        if (status === 409) {
          locationEditConflict.value = true
          locationEditError.value = 'Outra pessoa atualizou esta árvore enquanto você editava. Recarregue a versão atual para revisar a posição.'
        } else {
          locationEditError.value = getApiErrorMessage(
            error,
            error instanceof Error ? error.message : 'Não foi possível salvar a localização. Seus dados continuam no rascunho.',
          )
        }
      } finally {
        locationSaving.value = false
      }
    }

    const openTreeEdit = (tree: TreeOnMap) => {
      const user = appStore.user
      if (!user || !canEditTree(tree)) return

      const returnMap = user.role === 'MANAGER' ? '/manager/map' : '/user/mapUser'
      const query: Record<string, string> = { returnMap }
      for (const key of [
        'treeMapLat',
        'treeMapLng',
        'treeMapZoom',
        'treeMapRegion',
        'treeMapFilter',
        'treeMapOrigin',
        'treeMapDimension',
        'treeMapCategory',
        'treeMapHeat',
        'routeDate',
      ]) {
        const value = currentRoute.query[key]
        if (typeof value === 'string' && value) query[key] = value
      }
      if (map) {
        const center = map.getCenter()
        query.treeMapLat = String(center.lat)
        query.treeMapLng = String(center.lng)
        query.treeMapZoom = String(map.getZoom())
        query.treeMapFilter = activeFilter.value
        query.treeMapOrigin = treeOriginFilter.value
        query.treeMapDimension = treeDensityDimension.value
        query.treeMapCategory = treeDensityCategory.value
        query.treeMapHeat = String(showTreeDensityLayer.value)
      }

      void router.push({
        path: `${user.role === 'MANAGER' ? '/manager' : '/user'}/trees/${encodeURIComponent(tree.id)}/edit`,
        query,
      })
    }

    const showTreesNearPowerLine = () => {
      treeDensityDimension.value = 'proximity'
      treeDensityCategory.value = 'Risco operacional ativo'
      showTreeDensityLayer.value = true
      activeFilter.value = 'ALL'
      activeTab.value = 'arvores'
      sidebarOpen.value = true
    }

    const setTreeOriginFilter = (origin: TreeMapOriginFilter) => {
      if (treeOriginFilter.value === origin) return
      treeOriginFilter.value = origin
      clearTreeLoadCache()
      clearRegionPipelineCache()
      regionTrees.value = new Map()
      trees.value = []
      const region = selectedRegion.value
      if (region) {
        void Promise.all([loadCityStats(region), fetchTreesByRegion(region, true, true)])
      } else if (map) {
        void fetchTreesInBounds(true, true)
      }
      void router.replace({
        path: currentRoute.path,
        query: { ...currentRoute.query, treeMapOrigin: origin },
      })
    }

    const setSpeciesFilter = (speciesName: string) => {
      const nextSpecies = selectedSpecies.value === speciesName ? 'all' : speciesName
      if (treeDensityDimension.value !== 'species') treeDensityDimension.value = 'species'
      treeDensityCategory.value = nextSpecies
      selectedSpecies.value = nextSpecies
    }

    const toggleExpand = () => {
      isExpanded.value = !isExpanded.value
      nextTick(() => {
        map?.invalidateSize()
      })
    }

    const toggleMapStyle = () => {
      if (!map || !streetLayer || !satelliteLayer) return
      if (mapStyle.value === 'street') {
        map.removeLayer(streetLayer)
        map.addLayer(satelliteLayer)
        mapStyle.value = 'satellite'
      } else {
        map.removeLayer(satelliteLayer)
        map.addLayer(streetLayer)
        mapStyle.value = 'street'
      }
    }

    const setFollowUserPosition = (enabled: boolean | null) => {
      followUserPosition.value = Boolean(enabled)

      if (followUserPosition.value) {
        userHasMovedMap.value = false
        goToUserLocation(true).then((success) => {
          if (success) notify('Seguindo sua posição em tempo real', 'info')
        })
      } else {
        notify('Modo de seguir posição desativado', 'info')
      }
    }

    const flyToTree = (t: TreeOnMap) => {
      map?.flyTo([t.latitude, t.longitude], 18, { duration: 1 })
      selectedTree.value = t
      if (isMobile.value) sidebarOpen.value = false
    }

    const refreshData = async (reset = false, silent = false) => {
      await fetchTreesNearby(reset, silent)
      renderTrees()
    }

    const retryMapBaseTiles = () => {
      mapBaseUnavailable.value = false
      streetLayer?.redraw()
    }

    /* ---------- IA Import ---------- */
    const importingIA = ref(false)
    const syncIA = async () => {
      importingIA.value = true
      try {
        await apiConnect.importExternalData()
        notify('Sincronização de IA concluída!', 'success')
        await refreshData(false, true)
      } catch (err) {
        console.error(err)
        notify('Erro ao sincronizar dados da IA', 'error')
      } finally {
        importingIA.value = false
      }
    }

    const importCsvMode = ref(false)
    const csvFile = ref<File | null>(null)
    const setCsvFile = (value: File | File[] | null) => {
      csvFile.value = Array.isArray(value) ? (value[0] ?? null) : value
    }
    const closeCsvImport = () => {
      importCsvMode.value = false
      csvFile.value = null
    }
    const openCsvImportFromQuery = () => {
      if (
        !canImportTreeCsv.value ||
        currentRoute.query.openTreeCsvImport !== 'true'
      )
        return
      activeTab.value = 'config'
      sidebarOpen.value = true
      importCsvMode.value = true
      const query = { ...currentRoute.query }
      delete query.openTreeCsvImport
      void router.replace({ path: currentRoute.path, query })
    }
    watch(
      [() => currentRoute.query.openTreeCsvImport, canImportTreeCsv],
      openCsvImportFromQuery,
      { immediate: true },
    )
    const syncCsvIA = async () => {
      if (!csvFile.value) {
        notify('Selecione um arquivo CSV para importar.', 'error')
        return
      }
      if (csvFile.value.size > 10 * 1024 * 1024) {
        notify('O arquivo CSV deve ter no máximo 10 MB.', 'error')
        return
      }
      importingIA.value = true
      try {
        const { data } = await apiConnect.importMapTreeCsvUpload(csvFile.value)
        const otherSkipped = Math.max(
          0,
          data.skipped - data.skippedOutsideMunicipality - data.skippedInvalidCoordinates,
        )
        const reasons = [
          data.skippedOutsideMunicipality
            ? `${data.skippedOutsideMunicipality} fora do limite municipal`
            : '',
          data.skippedInvalidCoordinates
            ? `${data.skippedInvalidCoordinates} com coordenadas inválidas`
            : '',
          otherSkipped ? `${otherSkipped} fora dos critérios de importação` : '',
          data.errors ? `${data.errors} com erro de processamento` : '',
        ].filter(Boolean)
        if (data.imported === 0) {
          notify(
            `Nenhuma árvore importada. ${reasons.length ? reasons.join('; ') + '.' : 'Não há registros elegíveis no arquivo.'}`,
            'warning',
          )
          return
        }
        notify(
          `${data.imported} árvore(s) adicionada(s).${reasons.length ? ' Linhas não importadas: ' + reasons.join('; ') + '.' : ''}`,
          'success',
        )
        closeCsvImport()
        await refreshData(false, true)
      } catch (err) {
        console.error(err)
        const response = isAxiosError<{ message?: unknown }>(err) ? err.response : undefined
        const message =
          response && response.status >= 400 && response.status < 500
            ? response.data?.message
            : undefined
        const detail =
          typeof message === 'string'
            ? message
            : Array.isArray(message)
              ? message.filter((item): item is string => typeof item === 'string').join(' ')
              : ''
        notify(detail.trim() || 'Não foi possível importar o CSV. Tente novamente.', 'error')
      } finally {
        importingIA.value = false
      }
    }

    /* ---------- IA Drawer ---------- */
    const toTreeWithAiSummary = (
      tree: TreeOnMap,
      details: Partial<TreeApiRecord> = {},
      aiPrediction: TreeWithAi['aiPrediction'] = null,
    ): TreeWithAi => ({
      id: tree.id,
      commonName: details.species?.commonName || tree.speciesName || 'Árvore Independente',
      status: (details.status ?? tree.registeredStatus ?? tree.status) as TreeWithAi['status'],
      effectiveStatus: details.effectiveStatus ?? details.measuredStatus ?? tree.status,
      lastPruneDate:
        details.lastPruneDate !== undefined ? details.lastPruneDate : (tree.lastPruneDate ?? null),
      aiPrediction,
      soil: details.soil || details.solo?.[0] || details.aiPrediction?.soil,
      vigor: (details.vigor || details.soil?.vigor || tree.vigor) as TreeWithAi['vigor'],
      measurements: details.measurements || [],
      maintenanceSchedule: details.maintenanceSchedule || [],
    })

    const openAiDrawer = async (
      t: TreeOnMap,
      savedMeasurement?: Measurement,
      freshDetails?: TreeApiRecord,
    ) => {
      cancelMapTreeSelectionRestore()
      if (selectedMapPlace.value) clearSelectedMapPlace()
      if (treeIdentityEditingTreeId.value && treeIdentityEditingTreeId.value !== t.id) {
        closeTreeIdentityEditor()
      }
      const request = ++treeDetailsRequest
      const activationId = mapActivationId
      const isCurrent = () =>
        !isDestroyed && isMapActive && activationId === mapActivationId && request === treeDetailsRequest
      selectedTree.value = t
      aiDrawerOpen.value = true
      aiDetailsError.value = ''
      aiPredictionState.value = 'loading'
      aiTreeData.value = toTreeWithAiSummary(t)
      fieldMeasurement.value = savedMeasurement
      if (!savedMeasurement) fieldWireHeight.value = undefined

      try {
        // LAZY LOAD: Busca detalhes completos apenas ao abrir a gaveta
        const data = freshDetails || (await apiConnect.get<TreeApiRecord>(`/trees/${t.id}`)).data || {}
        if (!isCurrent()) return
        const updatedTree = parseTreeData({
          ...t,
          ...data,
          species: {
            ...data.species,
            commonName: data.species?.commonName || t.speciesName,
            scientificName: data.species?.scientificName || t.scientificName,
            family: data.species?.family || t.family,
          },
          id: t.id,
          latitude: data.latitude ?? data.lat ?? t.latitude,
          longitude: data.longitude ?? data.lng ?? t.longitude,
        } as TreeApiRecord)
        if (updatedTree) {
          updateTreeCaches(updatedTree)
          selectedTree.value = updatedTree
          renderTrees()
        }
        const summaryTree = updatedTree ?? t
        const isValidPrediction = (
          prediction: unknown,
        ): prediction is NonNullable<TreeWithAi['aiPrediction']> => {
          if (!prediction || typeof prediction !== 'object') return false
          const candidate = prediction as { estimated_height_m?: unknown; wire_height_m?: unknown }
          const estimatedHeight = candidate.estimated_height_m
          const wireHeight = candidate.wire_height_m
          return (
            typeof estimatedHeight === 'number' &&
            Number.isFinite(estimatedHeight) &&
            estimatedHeight > 0 &&
            typeof wireHeight === 'number' &&
            Number.isFinite(wireHeight) &&
            wireHeight > 0
          )
        }

        let aiPrediction = isValidPrediction(data.aiPrediction) ? data.aiPrediction : null
        aiTreeData.value = toTreeWithAiSummary(summaryTree, data, aiPrediction)
        aiPredictionState.value = aiPrediction ? 'available' : 'loading'

        fieldMeasurement.value =
          data.measurements?.find(({ height }) => Number.isFinite(height) && height >= 0) ??
          savedMeasurement
        fieldWireHeight.value = data.wireHeight ?? data.wire_height_m

        // Se não tiver predição nos dados básicos, tenta buscar no novo endpoint
        if (!aiPrediction) {
          try {
            const referenceWireHeightM = Number(data.wireHeight ?? data.wire_height_m)
            const predRes = await apiConnect.getAiPrediction(
              t.id,
              Number.isFinite(referenceWireHeightM) && referenceWireHeightM > 0
                ? referenceWireHeightM
                : undefined,
            )
            if (!isCurrent()) return
            aiPrediction = isValidPrediction(predRes.data) ? predRes.data : null
            aiPredictionState.value = aiPrediction ? 'available' : 'unavailable'
          } catch (pErr) {
            if (!isCurrent()) return
            const predictionStatus = isAxiosError(pErr) ? pErr.response?.status : undefined
            aiPredictionState.value = predictionStatus === 404 ? 'unavailable' : 'error'
            if (predictionStatus !== 404)
              console.warn('Falha ao consultar previsão da árvore', pErr)
          }
        }

        if (!isCurrent()) return
        aiTreeData.value = toTreeWithAiSummary(summaryTree, data, aiPrediction)
      } catch (err) {
        if (!isCurrent()) return
        console.error('Erro ao buscar dados completos da árvore:', err)
        aiDetailsError.value = savedMeasurement
          ? 'Medição registrada. Não foi possível atualizar os detalhes agora.'
          : getApiErrorMessage(err, 'Não foi possível consultar os detalhes da árvore.')
        aiPredictionState.value = 'error'
      }
    }

    const retryAiAnalysis = () => {
      const tree = selectedTree.value
      if (tree) void openAiDrawer(tree)
    }

    const fieldMeasurementSaved = (measurement: Measurement) => {
      const tree = selectedTree.value
      if (tree?.id === measurement.treeId && aiDrawerOpen.value) {
        void openAiDrawer(tree, measurement)
      }
    }

    const closeAiDrawer = (preserveSelectionRestore = false) => {
      if (!preserveSelectionRestore) cancelMapTreeSelectionRestore()
      preserveSelectionRestoreOnDrawerClose = preserveSelectionRestore
      treeDetailsRequest += 1
      closeTreeIdentityEditor()
      aiDrawerOpen.value = false
      preserveSelectionRestoreOnDrawerClose = false
    }

    const openNestObservationDialog = () => {
      if (isManager.value && !hasActiveManagerOrganization.value) return
      if (!selectedTree.value) return
      nestObservationForm.value = {
        quantity:
          selectedTree.value.nestCount === undefined ? '' : String(selectedTree.value.nestCount),
        estimatedAgeYears:
          selectedTree.value.nestAgeYears === undefined
            ? ''
            : String(selectedTree.value.nestAgeYears),
        averageSizeCm:
          selectedTree.value.averageNestSizeCm === undefined
            ? ''
            : String(selectedTree.value.averageNestSizeCm),
        notes: '',
      }
      nestObservationDialog.value = true
    }

    const submitNestObservation = async () => {
      const tree = selectedTree.value
      const form = nestObservationForm.value
      if (!tree) return
      const quantity = Number(form.quantity)
      const age = form.estimatedAgeYears.trim() ? Number(form.estimatedAgeYears) : undefined
      const size = form.averageSizeCm.trim() ? Number(form.averageSizeCm) : undefined
      if (form.quantity.trim() === '' || !Number.isInteger(quantity) || quantity < 0) {
        notify('Informe uma quantidade inteira igual ou maior que zero.', 'error')
        return
      }
      if (quantity > 0 && age !== undefined && (!Number.isFinite(age) || age < 0)) {
        notify('Informe uma idade estimada válida em anos.', 'error')
        return
      }
      if (quantity > 0 && size !== undefined && (!Number.isFinite(size) || size <= 0)) {
        notify('Informe um tamanho médio válido em centímetros.', 'error')
        return
      }

      const payload = {
        quantity,
        ...(quantity > 0 && age !== undefined ? { estimatedAgeYears: age } : {}),
        ...(quantity > 0 && size !== undefined ? { averageSizeCm: size } : {}),
        ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      }

      savingNestObservation.value = true
      try {
        await apiConnect.post(`/trees/${encodeURIComponent(tree.id)}/nest-observations`, payload)
        tree.nestCount = quantity
        tree.nestAgeYears = quantity > 0 ? age : undefined
        tree.averageNestSizeCm = quantity > 0 ? size : undefined
        nestObservationDialog.value = false
        notify('Vistoria de ninhos registrada.', 'success')
      } catch (error) {
        console.error('Erro ao registrar vistoria de ninhos:', error)
        const membershipChanged = await revalidateProfileAfterWriteRefusal(error)
        if (membershipChanged) {
          notify('Seu vínculo mudou. A vistoria foi encerrada; confira o perfil antes de tentar novamente.', 'warning')
          return
        }
        notify('Não foi possível registrar a vistoria. Tente novamente.', 'error')
      } finally {
        savingNestObservation.value = false
      }
    }

    /* ---------- Watcher Reativo para Render ---------- */
    let renderTimeout: ReturnType<typeof setTimeout> | null = null
    watch(filteredTrees, () => {
      if (renderTimeout) clearTimeout(renderTimeout)
      renderTimeout = setTimeout(() => {
        renderTrees()
        renderTimeout = null
      }, 100)
    })
    watch(treeMarkerSize, refreshTreeMarkerIcons)
    watch([showTreeDensityLayer, treeDensityHeatPoints, dailyRouteDate], renderTreeDensity)
    watch(
      () => themePreference?.preference.value,
      () => {
        if (showSoilLayer.value) renderSoilLayerLocal()
      },
    )
    watch(dailyRouteVisible, () => {
      renderTrees()
      renderTreeDensity()
    })
    watch(
      treeDensityDimension,
      () => {
        treeDensityCategory.value = 'all'
        selectedSpecies.value = 'all'
      },
      { flush: 'sync' },
    )
    watch(
      [treeDensityDimension, treeDensityCategory],
      ([dimension, category]) => {
        if (dimension === 'species') selectedSpecies.value = category
      },
      { flush: 'sync' },
    )

    /* ---------- Teclado / Resize ---------- */
    const handleKeydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isExpanded.value) toggleExpand()
    }

    const handleResize = () => {
      isMobile.value = window.innerWidth <= 768
    }

    const attachMapKeyboard = () => {
      if (!map || mapKeyboardHandler) return
      mapKeyboardContainer = map.getContainer()
      mapKeyboardContainer.tabIndex = 0
      mapKeyboardContainer.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown ArrowLeft ArrowRight Enter')
      mapKeyboardHandler = (event: KeyboardEvent) => {
        if (event.target !== mapKeyboardContainer || document.activeElement !== mapKeyboardContainer || !map) return
        const pan = 80
        const offsets: Record<string, L.PointExpression> = {
          ArrowLeft: [-pan, 0],
          ArrowRight: [pan, 0],
          ArrowUp: [0, -pan],
          ArrowDown: [0, pan],
        }
        const offset = offsets[event.key]
        if (offset) {
          event.preventDefault()
          map.panBy(offset, { animate: false })
          return
        }
        if (event.key === 'Enter' && !event.repeat) {
          event.preventDefault()
          queueTreeRegistrationMapTap(map.getCenter())
        }
      }
      mapKeyboardContainer.addEventListener('keydown', mapKeyboardHandler)
    }

    const detachMapKeyboard = () => {
      if (mapKeyboardContainer && mapKeyboardHandler) {
        mapKeyboardContainer.removeEventListener('keydown', mapKeyboardHandler)
      }
      mapKeyboardContainer = null
      mapKeyboardHandler = null
    }

    /* ---------- Init ---------- */
    const initMap = () => {
      console.log('[PruningMap] initMap() - inicializando mapa...')
      const container = document.getElementById('pruning-map-container')
      console.log('[PruningMap] Container do mapa:', container ? 'encontrado' : 'NÃO ENCONTRADO!')

      if (!container) {
        console.error('[PruningMap] Container pruning-map-container não existe no DOM!')
        return
      }

      const restoredLatitude = Number(currentRoute.query.treeMapLat)
      const restoredLongitude = Number(currentRoute.query.treeMapLng)
      const hasRestoredMapPosition = isValidGeoPoint(restoredLatitude, restoredLongitude)
      const restoredZoom = Number(currentRoute.query.treeMapZoom)
      const initialZoom =
        Number.isFinite(restoredZoom) && restoredZoom >= 3 && restoredZoom <= 20
          ? restoredZoom
          : DEFAULT_ZOOM
      if (hasRestoredMapPosition) isInitialLoad.value = false
      map = L.map('pruning-map-container', { zoomControl: false, keyboard: false }).setView(
        hasRestoredMapPosition ? [restoredLatitude, restoredLongitude] : [DEFAULT_LAT, DEFAULT_LNG],
        initialZoom,
      )
      mapState.value = map
      attachMapKeyboard()
      console.log('[PruningMap] Mapa criado:', !!map)

      // Inicializa bounds e zoom reativos
      mapBounds.value = map.getBounds()
      mapZoom.value = map.getZoom()

      streetLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
        detectRetina: true,
      })
      streetLayer.on('tileerror', () => {
        mapBaseUnavailable.value = true
      })
      streetLayer.on('tileload', () => {
        mapBaseUnavailable.value = false
      })

      satelliteLayer = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: '&copy; Esri',
          maxZoom: 20,
          maxNativeZoom: 18,
        },
      )

      streetLayer.addTo(map)

      L.control.zoom({ position: 'bottomright' }).addTo(map)
      L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map)

      treeClusterGroup = L.markerClusterGroup({
        maxClusterRadius: 50,
        spiderfyOnMaxZoom: true,
        showCoverageOnHover: false,
        disableClusteringAtZoom: 18,
        chunkedLoading: true,
        removeOutsideVisibleBounds: true,
        iconCreateFunction: (cluster: L.MarkerCluster) =>
          createTreeClusterIcon(
            cluster.getChildCount(),
            treeMarkerSize.value,
            cluster.getAllChildMarkers().some((marker) => treeMarkerBaseOrigins.get(marker)),
          ),
      })
      map.addLayer(treeClusterGroup)
      dailyRouteLayer = L.layerGroup().addTo(map)
      void loadDailyRoute()

      powerLinesLayer = L.layerGroup().addTo(map)
      // Criar pane para solo com z-index maior que o menu (1001) para ficar na frente
      map.createPane('soilPane')
      map.getPane('soilPane')!.style.zIndex = '1100'
      soilLayer = L.layerGroup([], { pane: 'soilPane' } as L.LayerOptions).addTo(map)
      map.createPane('densityPane')
      map.getPane('densityPane')!.style.zIndex = '450'
      treeDensityLayer = new HeatLayer([], {
        pane: 'densityPane',
        radius: 42,
        blur: 20,
        minOpacity: 0.42,
        max: 1,
        gradient: { 0.15: '#16803c', 0.4: '#b5d928', 0.68: '#ff9e1b', 1: '#bd1028' },
      })
      // Leaflet.heat ships Leaflet 2 declarations; at runtime it supports Leaflet 1.9,
      // which this app uses, so bridge the declaration mismatch at the adapter boundary.
      map.addLayer(treeDensityLayer as unknown as L.Layer)
      renderTreeDensity()
      drawPowerLines()

      // Cada toque em espaço livre marca ou reposiciona o rascunho atual.
      map.on('click', (ev: L.LeafletMouseEvent) => {
        if (isSimulationMode.value) {
          userLat.value = ev.latlng.lat
          userLng.value = ev.latlng.lng

          if (userMarker) {
            userMarker.setLatLng(ev.latlng)
          } else {
            userMarker = L.marker(ev.latlng, { icon: createUserIcon(), zIndexOffset: 1000 }).addTo(
              map!,
            )
          }

          if (userAccuracyCircle) {
            userAccuracyCircle.setLatLng(ev.latlng).setRadius(10)
          }

          notify('📍 Posição definida manualmente!', 'success')
          isSimulationMode.value = false
          return
        }

        const target = ev.originalEvent.target
        if (
          target instanceof Element &&
          target.closest(
            '.leaflet-control, .leaflet-marker-icon, .leaflet-popup, .tree-registration-bar',
          )
        ) {
          return
        }
        queueTreeRegistrationMapTap(ev.latlng)
      })

      // A localização do aparelho só é solicitada depois de a pessoa acionar “Minha posição”.
      // O limite da empresa enquadra a primeira entrada; a posição da URL preserva retornos.
      void loadQuickTreeMunicipalityBoundary(!hasRestoredMapPosition && !dailyRouteDate.value)
      const draftLatitude = Number(currentRoute.query.treeMapDraftLat)
      const draftLongitude = Number(currentRoute.query.treeMapDraftLng)
      if (
        currentRoute.query.treeMapDraftOpen === 'true' &&
        isValidGeoPoint(draftLatitude, draftLongitude)
      ) {
        quickTreeSpeciesId.value =
          typeof currentRoute.query.treeMapDraftSpeciesId === 'string'
            ? currentRoute.query.treeMapDraftSpeciesId
            : ''
        toggleTreeRegistrationMode(true)
        const draftPoint = L.latLng(draftLatitude, draftLongitude)
        const outside = Boolean(
          quickTreeRequiresMunicipalityBoundary.value &&
            quickTreeMunicipalityGeometry.value &&
            !isPointInsideMunicipality(
              draftPoint.lng,
              draftPoint.lat,
              quickTreeMunicipalityGeometry.value,
            ),
        )
        setTreeRegistrationPoint(draftPoint, outside)
      }
      console.log('[PruningMap] Carregando árvores...')
      const loadInitialTrees = async () => {
        if (dailyRouteDate.value) {
          trees.value = []
          isInitialMapLoading.value = false
          return
        }
        if (isMobile.value) {
          await fetchTreesInBounds(true, true)
          return
        }
        const regionId = currentRoute.query.treeMapRegion
        if (typeof regionId === 'string' && regionId) {
          let region = availableRegions.value.find((item) => item.id === regionId)
          if (!region) {
            await loadRegionsFromApi()
            region = availableRegions.value.find((item) => item.id === regionId)
          }
          if (region) {
            selectedRegion.value = region
            void loadCityStats(region)
            await fetchTreesByRegion(region, true, hasRestoredMapPosition)
            return
          }
        }
        await fetchTrees()
      }
      void loadInitialTrees()
        .then(() => {
          console.log(`[PruningMap] Árvores carregadas: ${trees.value.length}`)
          renderTrees()
          console.log('[PruningMap] Marcadores renderizados no cluster')
        })
        .catch((err) => {
          console.error('[PruningMap] Erro ao carregar árvores:', err)
        })
        .finally(() => {
          isInitialMapLoading.value = false
          if (isMapActive) lastMapDataRefreshAt = Date.now()
        })
      // Refresh automático a cada 5 minutos (sem resetar - só atualiza dados existentes)
      refreshInterval = setInterval(() => void refreshMapDataIfStale(), 300000)

      // Carregamento dinâmico: Carrega tiles quando usuário navega/zoom
      // (tileLoadTimeout agora é declarado no escopo do setup)

      // Detecta quando usuário move o mapa manualmente (drag)
      map.on('dragstart', () => {
        userHasMovedMap.value = true
        // Desativa followUserPosition quando usuário navega manualmente
        if (followUserPosition.value) {
          followUserPosition.value = false
          notify('Modo de seguir usuário desativado (você navegou no mapa)', 'info')
        }
      })

      // Atualiza bounds e zoom reativos sempre que o mapa se move
      const updateMapState = () => {
        if (!map) return
        mapBounds.value = map.getBounds()
        mapZoom.value = map.getZoom()
      }

      // IMPORTANTE (performance): NÃO atualizamos o estado reativo durante
      // 'move'/'zoom'. Esses eventos disparam dezenas de vezes por segundo e
      // cada atualização de bounds força o computed visibleTreeCount a percorrer
      // todas as árvores, travando o mapa durante o arraste. Atualizamos apenas
      // quando o movimento termina ('moveend').
      map.on('moveend', () => {
        updateMapState()
        if (membershipRefreshInProgress) return

        // Debounce para carregamento automático
        if (tileLoadTimeout) clearTimeout(tileLoadTimeout)
        tileLoadTimeout = setTimeout(() => {
          // Aborta se o componente já foi desmontado (evita vnode null)
          if (isDestroyed || !isMapActive || !map || isMapReactivating) return

          const zoom = mapZoom.value
          const currentBounds = mapBounds.value

          if (autoLoadOnZoom.value && currentBounds) {
            // Verifica se já carregamos desta área recentemente (evita recarregar mesma área)
            if (
              lastLoadedBounds &&
              lastLoadedBounds.contains(currentBounds) &&
              lastLoadedZoom === zoom
            ) {
              return // Já temos dados desta área
            }

            // Carrega área visível (com ou sem região selecionada)
            loadVisibleTiles(true).then((loaded) => {
              // Promise pode resolver após sair da rota: não toca em nada
              if (isDestroyed || !isMapActive || !map) return
              if (loaded) {
                lastLoadedBounds = currentBounds
                lastLoadedZoom = zoom
              }
              // Atualiza bounds após carregar
              updateMapState()
              // Só notifica se carregou árvores novas
              const newCount = visibleTreeCount.value
              if (newCount > 0) {
                notify(`${newCount} árvores visíveis na área`, 'info')
              }
            })
          }
        }, 400) // Aguarda 400ms após parar de mover
      })
    }

    const refreshMapDataIfStale = async (force = false) => {
      if (!map || !isMapActive) return false
      if (!force && Date.now() - lastMapDataRefreshAt < 300000) return false
      if (dailyRouteDate.value) {
        await loadDailyRoute()
        lastMapDataRefreshAt = Date.now()
        return true
      }
      const refreshed = await fetchTreesInBounds(true, true)
      if (refreshed) {
        lastMapDataRefreshAt = Date.now()
        renderTrees()
        renderTreeDensity()
      }
      return refreshed
    }

    const pauseMapActivity = () => {
      if (!isMapActive) return
      interruptQuickTreeTutorialPractice()
      detachMapKeyboard()
      isMapActive = false
      mapActivationId += 1
      municipalityBoundaryRequestId += 1
      quickTreeSpeciesRequestId += 1
      boundsRequestId += 1
      boundsRequestController?.abort()
      boundsRequestController = null
      dailyRouteRequest += 1
      if (refreshInterval) clearInterval(refreshInterval)
      refreshInterval = null
      for (const timer of soilEnrichmentTimers.values()) clearTimeout(timer)
      soilEnrichmentTimers.clear()
      if (renderTimeout) clearTimeout(renderTimeout)
      renderTimeout = null
      if (tileLoadTimeout) clearTimeout(tileLoadTimeout)
      tileLoadTimeout = null
      if (locationWatchId !== null) {
        navigator.geolocation?.clearWatch(locationWatchId)
        locationWatchId = null
      }
      isLoadingTiles = false
      loadingTrees.value = false
      loadingRegion.value = false
      quickTreeBoundaryLoading.value = false
      quickSpeciesLoading.value = false
    }

    const resumeMapActivity = async () => {
      if (!map || isDestroyed) return
      const treeMapMutations = applyPendingTreeMapMutations()
      isMapActive = true
      attachMapKeyboard()
      const membershipChanged = await refreshCurrentUserProfile()
      if (!map || isDestroyed || !isMapActive) return
      for (const tree of trees.value) {
        if (['PENDING', 'PROCESSING'].includes(tree.soilStatus || '')) {
          scheduleTreeSoilRefresh(tree.id, tree.latitude, tree.longitude)
        }
      }
      await nextTick()
      isMapReactivating = true
      map.invalidateSize({ pan: false })
      mapBounds.value = map.getBounds()
      mapZoom.value = map.getZoom()
      await nextTick()
      isMapReactivating = false

      if (followUserPosition.value && locationWatchId === null) startWatchingPosition()
      if (refreshInterval) clearInterval(refreshInterval)
      refreshInterval = setInterval(() => void refreshMapDataIfStale(), 300000)

      if (treeMapMutations.length) {
        hasMapActivatedBefore = true
        if (dailyRouteDate.value) {
          await loadDailyRoute()
          lastMapDataRefreshAt = Date.now()
        } else {
          await refreshMapDataIfStale(true)
        }
        return
      }

      if (membershipChanged || membershipDataRefreshPending || getPendingMapTreeSelectionRestore()) {
        hasMapActivatedBefore = true
        await refreshMapAfterMembershipChange()
        if (dailyRouteDate.value) {
          await loadDailyRoute()
          lastMapDataRefreshAt = Date.now()
        }
        if (
          canCreateTreeInOrganization.value &&
          quickTreeRequiresMunicipalityBoundary.value &&
          !quickTreeMunicipalityGeometry.value
        ) {
          await loadQuickTreeMunicipalityBoundary()
        } else {
          checkQuickTreeTutorial()
        }
        return
      }

      if (!hasMapActivatedBefore) {
        hasMapActivatedBefore = true
        return
      }

      const savedTreeId = currentRoute.query.treeMapSavedTreeId
      if (typeof savedTreeId === 'string' && savedTreeId) {
        clearTreeRegistrationPoint()
        treeRegistrationMode.value = false
        treeRegistrationMinimized.value = false
        quickTreeFlowState.value = 'selection'
        quickTreeSaveError.value = ''
        quickTreeDefinitiveSaveError.value = ''
        quickTreeSuccessMessage.value = ''
        quickTreeAttemptKey.value = ''
        map?.doubleClickZoom.enable()
        const query = { ...currentRoute.query }
        delete query.treeMapSavedTreeId
        delete query.treeMapDraftOpen
        delete query.treeMapDraftLat
        delete query.treeMapDraftLng
        delete query.treeMapDraftSpeciesId
        void router.replace({ path: currentRoute.path, query })
        await refreshMapDataIfStale(true)
        return
      }

      if (currentRoute.query.treeMapDraftOpen === 'true' && treeRegistrationPoint.value) {
        const point = treeRegistrationPoint.value
        const outside = Boolean(
          quickTreeRequiresMunicipalityBoundary.value &&
            quickTreeMunicipalityGeometry.value &&
            !isPointInsideMunicipality(point.lng, point.lat, quickTreeMunicipalityGeometry.value),
        )
        if (typeof currentRoute.query.treeMapDraftSpeciesId === 'string') {
          quickTreeSpeciesId.value = currentRoute.query.treeMapDraftSpeciesId
        }
        treeRegistrationMode.value = true
        treeRegistrationMinimized.value = false
        treeRegistrationAction.value = treeRegistrationFormat.value
        setTreeRegistrationPoint(L.latLng(point.lat, point.lng), outside)
        map?.doubleClickZoom.disable()
      }

      if (dailyRouteDate.value) {
        await loadDailyRoute()
        lastMapDataRefreshAt = Date.now()
        return
      }
      await refreshMapDataIfStale()
      if (quickTreeRequiresMunicipalityBoundary.value && !quickTreeMunicipalityGeometry.value) {
        void loadQuickTreeMunicipalityBoundary()
      }
      checkQuickTreeTutorial()
    }

    /* ---------- Lifecycle ---------- */
    onMounted(() => {
      applyPendingTreeMapMutations()
      initMap()
      window.addEventListener('keydown', handleKeydown)
      window.addEventListener('resize', handleResize)
      document.addEventListener('visibilitychange', refreshVisibleDailyRoute)
      document.addEventListener('pointerdown', handleSearchHistoryPointerDown)
    })

    onActivated(() => {
      void resumeMapActivity()
    })

    onDeactivated(() => {
      cancelMapTreeSelectionRestore()
      pauseMapActivity()
      searchHistoryOpen.value = false
      clearSelectedMapPlace()
    })

    onUnmounted(() => {
      cancelMapTreeSelectionRestore()
      stopQuickTreeTutorialObservers()
      if (quickTreeTutorialOpen.value) restoreQuickTreeTutorialPractice(false)
      detachMapKeyboard()
      // Marca como destruído ANTES de limpar, para que qualquer callback
      // assíncrono pendente aborte em vez de mexer em estado/mapa destruído.
      isDestroyed = true

      if (locationWatchId !== null) navigator.geolocation.clearWatch(locationWatchId)
      if (refreshInterval) clearInterval(refreshInterval)
      for (const timer of soilEnrichmentTimers.values()) clearTimeout(timer)
      soilEnrichmentTimers.clear()
      if (renderTimeout) clearTimeout(renderTimeout)
      if (tileLoadTimeout) clearTimeout(tileLoadTimeout)
      window.removeEventListener('keydown', handleKeydown)
      window.removeEventListener('resize', handleResize)
      document.removeEventListener('visibilitychange', refreshVisibleDailyRoute)
      document.removeEventListener('pointerdown', handleSearchHistoryPointerDown)

      // Remove todos os listeners do Leaflet antes de destruir o mapa,
      // para que eventos em voo (moveend etc.) não disparem após o unmount.
      if (map) {
        if (dailyRoadRoutingControl) map.removeControl(dailyRoadRoutingControl)
        map.off()
        map.remove()
        map = null
        mapState.value = null
      }
      quickTreeMunicipalityLayer = null
      dailyRoadRoutingControl = null
      dailyRouteLayer = null
    })

    return {
      speciesMarkerAsset,
      treeStatusLabel,
      BASE_MAPTREE_LOGO_SRC,
      NEST_ICON,
      trees,
      filteredTrees,
      densityTrees,
      isExpanded,
      showTreeDensityLayer,
      treeDensityDimension,
      treeDensityCategory,
      selectedSpecies,
      setSpeciesFilter,
      treeDensityCategories,
      treeDensityHeatPoints,
      topDensityCell,
      speciesDistribution,
      crownAreaEstimate,
      densityDimensionItems,
      loadingTrees,
      partialBoundsView,
      zoomInToSeeMoreTrees,
      blockingMapLoading,
      locating,
      locationError,
      searchQuery,
      searching,
      searchShell,
      searchHistoryOpen,
      searchHistory,
      searchHistoryGroups,
      clearSearchHistory,
      openRecentMapPlace,
      selectedMapPlace,
      clearSelectedMapPlace,
      googleMapsDirectionsUrl,
      googleMapsStreetViewUrl,
      shareMapLocation,
      savedMapItems,
      savedMapPlaces,
      savedMapTrees,
      isMapItemSaved,
      toggleSavedMapItem,
      openSavedMapTree,
      nearbyTrees,
      showNearbyTrees,
      openNearestTree,
      sidebarOpen,
      activeFilter,
      treeOriginFilter,
      setTreeOriginFilter,
      mapStyle,
      mapStylePreview,
      treeMarkerSize,
      treeMarkerSizeOptions: TREE_MARKER_SIZE_OPTIONS,
      setTreeMarkerSize,
      snackbar,
      snackbarText,
      snackbarColor,
      selectionRestoreError,
      retryMapTreeSelectionRestore,
      selectedTree,
      confirmingMunicipalityTreeId,
      municipalityReviewRefreshPendingTreeId,
      canConfirmMunicipalityTree,
      confirmMunicipalityTree,
      refreshMunicipalityTreeState,
      hasActiveManagerOrganization,
      treeIdentityEditOpen,
      treeIdentityEditingTreeId,
      treeIdentityName,
      treeIdentitySpeciesId,
      treeIdentityUpdatedAt,
      treeIdentitySpeciesOptions,
      treeIdentitySpeciesLoading,
      treeIdentityLoading,
      treeIdentitySaving,
      treeIdentityError,
      beginTreeIdentityEdit,
      closeTreeIdentityEditor,
      saveTreeIdentityEdit,
      beginTreeArchive,
      locationEditTree,
      locationLatitudeInput,
      locationLongitudeInput,
      locationAddressInput,
      locationEditDialog,
      locationOriginalPosition,
      locationEditLoading,
      locationSaving,
      locationEditError,
      locationEditConflict,
      locationInputsValid,
      canSaveLocation,
      reviewTreeLocation,
      cancelTreeLocationEdit,
      reloadTreeAfterLocationConflict,
      saveTreeLocation,
      treeCount,
      allFilterCount,
      visibleTreeCount,
      dangerCount,
      criticalCount,
      toPruneCount,
      isMobile,
      goToUserLocation,
      mapState,
      setTreeRegistrationFormat,
      activeTreeRegistrationFormat,
      registrationCardDraft,
      treeRegistrationAnnouncement,
      pendingMapMeasurement,
      checkPendingMapMeasurement,
      retryMapMeasurement,
      treeRegistrationMode,
      treeRegistrationMinimized,
      quickTreeSessionCount,
      treeRegistrationPoint,
      quickTreeFlowState,
      quickTreeRequiresMunicipalityBoundary,
      quickTreeMunicipalityName,
      updateQuickTreeMunicipality,
      quickTreeOrganizationName,
      quickTreeBoundaryLoading,
      quickTreeBoundaryError,
      quickTreeBoundaryNeedsManager,
      quickTreeCanConfigureMunicipality,
      quickTreeIsAdmin,
      quickTreeReadOnly,
      canCreateTreeInOrganization,
      quickTreeCanManageSpecies,
      quickTreeMunicipalityGeometry,
      quickTreePointOutsideMunicipality,
      quickTreeBoundaryRejected,
      quickTreeBoundaryReady,
      quickTreeCanSave,
      toggleTreeRegistrationMode,
      saveQuickTree,
      retryQuickTree,
      startAnotherQuickTree,
      cancelQuickTreeDraft,
      showQuickTreeMunicipalityArea,
      quickTreeTutorialOpen,
      quickTreeTutorialPractice,
      quickTreeTutorialStep,
      quickTreeTutorialSteps,
      quickTreeTutorialCanAdvance,
      quickTreeTutorialTargetRect,
      quickTreeTutorialSecondaryRect,
      quickTreeTutorialPlacement,
      quickTreeTutorialPopoverStyle,
      quickTreeTutorialUsePanelHeader,
      quickTreeTutorialFocusPoint,
      quickTreeTutorialBlockedMessage,
      openQuickTreeTutorial,
      saveQuickTreeTutorialDismissal,
      advanceQuickTreeTutorial,
      scheduleQuickTreeTutorialMeasurement,
      quickTreeSpecies,
      quickTreeSpeciesId,
      quickSpeciesLoading,
      quickSpeciesError,
      quickTreeSaving,
      quickTreeSaveError,
      quickTreeNotice,
      quickTreeCardStatus,
      quickTreeSpeciesPrompt,
      quickTreeAttemptKey,
      quickTreeDefinitiveSaveError,
      quickTreeSpeciesLoaded,
      updateTreeRegistrationDraft,
      addQuickTreeSpecies,
      openQuickTreeMunicipalitySettings,
      loadQuickTreeSpecies,
      loadQuickTreeMunicipalityBoundary,
      selectedQuickTreeSpecies,
      showTreesNearPowerLine,
      toggleExpand,
      toggleMapStyle,
      setFollowUserPosition,
      refreshData,
      searchAddress,
      flyToTree,
      STATUS_CONFIG,
      isSimulationMode,
      toggleSimulationMode,
      dailyRouteDate,
      dailyRouteStops,
      dailyRouteState,
      nextDailyRouteStop,
      loadDailyRoute,
      exitDailyRoute,
      openExternalNavigation,
      aiDrawerOpen,
      aiTreeData,
      fieldMeasurement,
      fieldWireHeight,
      fieldMeasurementSaved,
      aiDetailsError,
      aiPredictionState,
      retryAiAnalysis,
      openAiDrawer,
      closeAiDrawer,
      openTreePruning,
      openTreeEdit,
      isManager,
      openTreeLocationEdit,
      canEditTree,
      canEditTreeLocation,
      nestObservationDialog,
      savingNestObservation,
      nestObservationForm,
      openNestObservationDialog,
      submitNestObservation,
      showSoilLayer,
      canAccessSoilLayer,
      loadingSoil,
      soilDataError,
      fetchSoilData,
      toggleSoilLayer,
      soilQualityLegend,
      soilPointsWithDataCount,
      getSoilQualityLabel,
      importingIA,
      syncIA,
      importCsvMode,
      csvFile,
      setCsvFile,
      closeCsvImport,
      syncCsvIA,
      // Carregamento progressivo
      loadRadius,
      hasMoreTrees,
      totalTreesInArea,
      loadMoreTrees,
      fetchTreesNearby,
      fetchTreesInBounds,
      autoLoadOnZoom,
      followUserPosition,
      userHasMovedMap,
      // Estado do mapa (reativo)
      mapBounds,
      mapZoom,
      // Sistema de regiões e solo
      availableRegions,
      selectedRegion,
      loadingRegion,
      cityStats,
      fetchTreesByRegion,
      loadRegionsFromApi,
      loadCityStats,
      onRegionSelected,
      loadVisibleTiles,
      detectAndLoadRegion,
      soilRenderMode,
      changeSoilRenderMode,
      showSoilControls,
      toggleSoilControls,
      // UI - Abas do novo sidebar v2
      expandedPanels,
      activeTab,
      isAdminProfile,
      isManagerProfile,
      canImportTreeCsv,
      mapBaseUnavailable,
      retryMapBaseTiles,
      treeDataError,
    }
  },
})
</script>

<template>
  <div
    :class="[
      'map-root',
      {
        'map-expanded': isExpanded,
        'map-left-panel-open': sidebarOpen || treeRegistrationMode,
      },
    ]"
  >
    <!-- =====================================================
         SEÇÃO 1: MAPA LEAFLET (Container Principal)
         - Inicializado via initMap() no onMounted
         - Contém: tiles, marcadores de árvores, rede elétrica,
           camada de solo, marcador do usuário
         ===================================================== -->
    <div
      id="pruning-map-container"
      tabindex="0"
      aria-label="Mapa interativo. Use as setas para navegar e Enter para marcar o centro do mapa."
      :data-map-zoom="mapZoom"
      :data-map-center-lat="mapBounds?.getCenter().lat ?? ''"
      :data-map-center-lng="mapBounds?.getCenter().lng ?? ''"
      :data-tutorial-focus-lat="quickTreeTutorialOpen ? quickTreeTutorialFocusPoint?.lat ?? '' : ''"
      :data-tutorial-focus-lng="quickTreeTutorialOpen ? quickTreeTutorialFocusPoint?.lng ?? '' : ''"
    />

    <nav
      v-if="!isMobile"
      class="map-navigation-rail"
      aria-label="Navegação do mapa"
      data-testid="map-navigation-rail"
    >
      <v-btn
        variant="text"
        class="map-navigation-rail__button map-navigation-rail__menu"
        aria-label="Abrir menu do mapa"
        :aria-expanded="sidebarOpen"
        aria-controls="map-sidebar"
        title="Menu do mapa"
        data-testid="map-navigation-toggle"
        @click="sidebarOpen = true"
      >
        <v-icon>mdi-menu</v-icon>
        <span class="map-navigation-rail__label">Menu</span>
      </v-btn>
      <v-divider class="map-navigation-rail__divider" />
      <v-btn
        variant="text"
        class="map-navigation-rail__button"
        :class="{ 'map-navigation-rail__button--active': sidebarOpen && activeTab === 'inventario' }"
        :aria-pressed="sidebarOpen && activeTab === 'inventario'"
        aria-label="Espécies e concentração de árvores"
        title="Espécies e concentração"
        @click="() => { activeTab = 'inventario'; sidebarOpen = true }"
      >
        <v-icon>mdi-heat-wave</v-icon>
        <span class="map-navigation-rail__label">Densidade</span>
      </v-btn>
      <v-btn
        variant="text"
        class="map-navigation-rail__button"
        :class="{ 'map-navigation-rail__button--active': sidebarOpen && activeTab === 'carregar' }"
        :aria-pressed="sidebarOpen && activeTab === 'carregar'"
        aria-label="Carregar região no mapa"
        title="Carregar região"
        @click="() => { activeTab = 'carregar'; sidebarOpen = true }"
      >
        <v-icon>mdi-map-marker-radius-outline</v-icon>
        <span class="map-navigation-rail__label">Região</span>
      </v-btn>
      <v-btn
        variant="text"
        class="map-navigation-rail__button"
        :class="{ 'map-navigation-rail__button--active': sidebarOpen && activeTab === 'arvores' }"
        :aria-pressed="sidebarOpen && activeTab === 'arvores'"
        aria-label="Lista de árvores"
        title="Árvores"
        @click="() => { activeTab = 'arvores'; sidebarOpen = true }"
      >
        <v-icon>mdi-format-list-bulleted</v-icon>
        <span class="map-navigation-rail__label">Árvores</span>
      </v-btn>
      <v-btn
        variant="text"
        class="map-navigation-rail__button"
        :class="{ 'map-navigation-rail__button--active': sidebarOpen && activeTab === 'config' }"
        :aria-pressed="sidebarOpen && activeTab === 'config'"
        aria-label="Configurações do mapa"
        title="Configurações"
        @click="() => { activeTab = 'config'; sidebarOpen = true }"
      >
        <v-icon>mdi-tune-variant</v-icon>
        <span class="map-navigation-rail__label">Ajustes</span>
      </v-btn>
      <v-btn
        v-if="canImportTreeCsv"
        variant="text"
        class="map-navigation-rail__button"
        aria-label="Importar árvores via CSV"
        title="Importar árvores via CSV"
        data-testid="map-import-csv"
        @click="importCsvMode = true"
      >
        <v-icon>mdi-file-delimited-outline</v-icon>
        <span class="map-navigation-rail__label">Importar CSV</span>
      </v-btn>
      <v-divider class="map-navigation-rail__divider" />
      <div class="map-navigation-rail__map-tools" data-testid="map-navigation-tools">
        <v-tooltip text="Minha localização" location="right">
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              variant="text"
              class="map-navigation-rail__button map-tool-btn"
              :color="locating ? 'primary' : undefined"
              :loading="locating"
              :aria-label="locating ? 'Obtendo localização' : 'Minha localização'"
              @click="goToUserLocation(true)"
            >
              <v-icon>mdi-crosshairs-gps</v-icon>
              <span class="map-navigation-rail__label">Meu local</span>
            </v-btn>
          </template>
        </v-tooltip>
        <v-tooltip text="Definir minha posição" location="right">
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              variant="text"
              class="map-navigation-rail__button map-tool-btn"
              :class="{ 'map-tool-btn--active': isSimulationMode }"
              :color="isSimulationMode ? 'primary' : undefined"
              :aria-pressed="isSimulationMode"
              :aria-label="isSimulationMode ? 'Cancelar definição de posição' : 'Definir minha posição'"
              data-testid="define-position-toggle"
              @click="toggleSimulationMode"
            >
              <v-icon>{{ isSimulationMode ? 'mdi-map-marker-question' : 'mdi-map-marker-account' }}</v-icon>
              <span class="map-navigation-rail__label">Definir posição</span>
            </v-btn>
          </template>
        </v-tooltip>
        <v-tooltip v-if="canAccessSoilLayer" text="Camada de solo" location="right">
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              variant="text"
              class="map-navigation-rail__button map-tool-btn"
              :class="{ 'map-tool-btn--active': showSoilLayer }"
              :color="showSoilLayer ? 'primary' : undefined"
              :loading="loadingSoil"
              :aria-pressed="showSoilLayer"
              aria-label="Camada de solo"
              data-testid="soil-layer-toggle"
              @click="toggleSoilLayer"
            >
              <v-icon>{{ showSoilLayer ? 'mdi-layers' : 'mdi-layers-outline' }}</v-icon>
              <span class="map-navigation-rail__label">Solo</span>
            </v-btn>
          </template>
        </v-tooltip>
        <v-tooltip :text="isExpanded ? 'Reduzir mapa' : 'Expandir mapa'" location="right">
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              variant="text"
              class="map-navigation-rail__button map-tool-btn"
              :aria-label="isExpanded ? 'Reduzir mapa' : 'Expandir mapa'"
              :aria-pressed="isExpanded"
              @click="toggleExpand"
            >
              <v-icon>{{ isExpanded ? 'mdi-fullscreen-exit' : 'mdi-fullscreen' }}</v-icon>
              <span class="map-navigation-rail__label">{{ isExpanded ? 'Reduzir' : 'Tela cheia' }}</span>
            </v-btn>
          </template>
        </v-tooltip>
      </div>
    </nav>

    <!-- ============ ROTA DIÁRIA ============ -->
    <v-card v-if="dailyRouteDate" class="daily-route-map-card" elevation="8">
      <div class="d-flex align-center mb-2">
        <v-avatar color="green-darken-2" size="34" class="mr-2"
          ><v-icon color="white" size="19">mdi-map-marker-path</v-icon></v-avatar
        >
        <div class="flex-grow-1">
          <p class="text-subtitle-2 font-weight-bold mb-0">Rota do dia</p>
          <p class="text-caption text-grey-darken-1 mb-0">
            {{ dailyRouteDate.split('-').reverse().join('/') }}
          </p>
        </div>
        <v-btn
          icon="mdi-close"
          variant="text"
          size="small"
          aria-label="Sair da visualização da rota"
          @click="exitDailyRoute"
        />
      </div>
      <template v-if="dailyRouteState === 'ready'">
        <div class="daily-route-next mb-3">
          <span class="text-caption text-grey-darken-1">
            {{ dailyRouteStops.length }} paradas no mapa · Próxima parada
          </span>
          <strong>
            Parada {{ nextDailyRouteStop?.order }} · {{ nextDailyRouteStop?.label || 'Árvore' }}
          </strong>
        </div>
        <v-btn
          block
          color="blue-darken-2"
          variant="flat"
          class="text-none"
          prepend-icon="mdi-navigation-variant"
          @click="openExternalNavigation(nextDailyRouteStop)"
          >Navegar até a próxima</v-btn
        >
      </template>
      <p v-else-if="dailyRouteState === 'completed'" role="status" class="text-body-2 mb-0">
        Rota concluída. O mapa voltou a mostrar as árvores.
      </p>
      <p v-else-if="dailyRouteState === 'loading'" role="status" class="text-body-2 mb-0">
        Conferindo as paradas da rota…
      </p>
      <p v-else-if="dailyRouteState === 'empty'" role="status" class="text-body-2 mb-0">
        Nenhuma parada pendente com coordenadas disponíveis.
      </p>
      <template v-else>
        <p role="alert" class="text-body-2 mb-1">Não foi possível conferir as paradas da rota.</p>
        <v-btn variant="text" color="primary" @click="loadDailyRoute">Tentar novamente</v-btn>
      </template>
    </v-card>

    <TreeRegistrationCard
      v-if="treeRegistrationMode && (canCreateTreeInOrganization || quickTreeTutorialPractice) && !(quickTreeTutorialPractice && quickTreeTutorialStep === 0)"
      :map="mapState"
      :point="treeRegistrationPoint"
      :format="activeTreeRegistrationFormat"
      :draft="registrationCardDraft"
      :species="quickTreeSpecies"
      :species-loading="quickSpeciesLoading"
      :species-error="quickSpeciesError"
      :species-prompt="quickTreeSpeciesPrompt"
      :outside-boundary="quickTreePointOutsideMunicipality || quickTreeBoundaryRejected"
      :can-create-species="quickTreeCanManageSpecies"
      :status="quickTreeCardStatus"
      :saving="quickTreeSaving"
      :disabled="quickTreeSaving || Boolean(quickTreeAttemptKey && quickTreeSaveError)"
      :can-save="quickTreeCanSave"
      :is-mobile="isMobile"
      :session-count="quickTreeSessionCount"
      :municipality-name="quickTreeMunicipalityName"
      :is-admin="quickTreeIsAdmin"
      :tutorial-practice="quickTreeTutorialPractice"
      :tutorial-open="quickTreeTutorialOpen"
      :tutorial-steps="quickTreeTutorialSteps"
      :tutorial-step="quickTreeTutorialStep"
      :tutorial-header-hint="quickTreeTutorialUsePanelHeader"
      :save-error="quickTreeSaveError"
      :definitive-save-error="quickTreeDefinitiveSaveError"
      @update:format="setTreeRegistrationFormat"
      @update:draft="updateTreeRegistrationDraft"
      @save="saveQuickTree"
      @retry="retryQuickTree"
      @cancel="quickTreeTutorialPractice ? saveQuickTreeTutorialDismissal() : cancelQuickTreeDraft()"
      @tutorial="openQuickTreeTutorial"
      @finish-tutorial="saveQuickTreeTutorialDismissal"
      @reload-species="loadQuickTreeSpecies"
      @reload-boundary="loadQuickTreeMunicipalityBoundary"
      @configure-municipality="openQuickTreeMunicipalitySettings"
      @species-created="addQuickTreeSpecies"
      @update:municipality="updateQuickTreeMunicipality"
    />

    <v-card
      v-if="locationEditTree && !locationEditDialog"
      class="tree-location-edit-card"
      elevation="10"
      role="region"
      aria-label="Reposicionar marcador da árvore"
    >
      <div class="d-flex align-center ga-2 mb-2">
        <v-icon color="amber-darken-3">mdi-map-marker-move</v-icon>
        <strong>Editar localização</strong>
      </div>
      <p class="text-body-2 mb-3">
        Arraste o marcador dourado até o ponto correto e solte para revisar. Você também pode
        informar as coordenadas manualmente.
      </p>
      <div class="d-flex flex-wrap justify-end ga-2">
        <v-btn variant="text" @click="cancelTreeLocationEdit">Cancelar</v-btn>
        <v-btn color="amber-darken-3" variant="tonal" @click="reviewTreeLocation">
          Revisar posição
        </v-btn>
      </div>
    </v-card>

    <!-- ============ BARRA DE BUSCA DE ENDEREÇO (Nominatim) ============ -->
    <div class="top-search-bar">
      <div ref="searchShell" class="top-search-bar__row">
        <v-text-field
          v-model="searchQuery"
          aria-label="Buscar endereço"
          density="compact"
          variant="solo"
          rounded
          hide-details
          placeholder="Buscar endereço no Brasil…"
          prepend-inner-icon="mdi-magnify"
          :loading="searching"
          bg-color="surface"
          class="search-input"
          :class="{ 'search-input--centered': !searchQuery }"
          data-testid="map-address-search"
          @focus="searchHistoryOpen = searchHistory.length > 0 || savedMapPlaces.length > 0 || savedMapTrees.length > 0"
          @click="searchHistoryOpen = searchHistory.length > 0 || savedMapPlaces.length > 0 || savedMapTrees.length > 0"
          @keyup.enter="searchAddress"
          @keydown.esc="searchHistoryOpen = false"
        >
          <template #append-inner>
            <v-btn
              icon
              size="small"
              variant="text"
              aria-label="Buscar endereço"
              @click="searchAddress"
              :loading="searching"
            >
              <v-icon>mdi-arrow-right</v-icon>
            </v-btn>
          </template>
        </v-text-field>
        <v-card
          v-if="searchHistoryOpen && (searchHistory.length || savedMapPlaces.length || savedMapTrees.length)"
          class="map-search-history"
          elevation="8"
          role="region"
          aria-label="Buscas recentes"
          data-testid="map-search-history"
        >
          <div class="map-search-history__header">
            <strong>Recentes</strong>
            <v-btn size="small" variant="text" @click="clearSearchHistory">Limpar histórico</v-btn>
          </div>
          <div v-if="savedMapPlaces.length || savedMapTrees.length" class="map-search-history__group">
            <p>Salvos ({{ savedMapPlaces.length + savedMapTrees.length }})</p>
            <button
              v-for="place in savedMapPlaces"
              :key="place.key"
              type="button"
              class="map-search-history__item"
              @click="openRecentMapPlace(place)"
            >
              <v-icon size="20">mdi-bookmark</v-icon>
              <span><strong>{{ place.title }}</strong><small>{{ place.address }}</small></span>
              <v-icon size="18">mdi-chevron-right</v-icon>
            </button>
            <button
              v-for="tree in savedMapTrees"
              :key="tree.id"
              type="button"
              class="map-search-history__item"
              @click="openSavedMapTree(tree)"
            >
              <v-icon size="20">mdi-tree</v-icon>
              <span><strong>{{ tree.name || tree.speciesName }}</strong><small>{{ tree.name ? `Espécie: ${tree.speciesName}` : tree.address || 'Árvore salva' }}</small></span>
              <v-icon size="18">mdi-chevron-right</v-icon>
            </button>
          </div>
          <div v-if="searchHistoryGroups.recent.length" class="map-search-history__group">
            <p>Últimos 3 dias ({{ searchHistoryGroups.recent.length }})</p>
            <button
              v-for="place in searchHistoryGroups.recent"
              :key="place.key"
              type="button"
              class="map-search-history__item"
              @click="openRecentMapPlace(place)"
            >
              <v-icon size="20">mdi-history</v-icon>
              <span><strong>{{ place.title }}</strong><small>{{ place.address }}</small></span>
              <v-icon size="18">mdi-arrow-top-left</v-icon>
            </button>
          </div>
          <div v-if="searchHistoryGroups.older.length" class="map-search-history__group">
            <p>Há mais de 3 dias ({{ searchHistoryGroups.older.length }})</p>
            <button
              v-for="place in searchHistoryGroups.older"
              :key="place.key"
              type="button"
              class="map-search-history__item"
              @click="openRecentMapPlace(place)"
            >
              <v-icon size="20">mdi-history</v-icon>
              <span><strong>{{ place.title }}</strong><small>{{ place.address }}</small></span>
              <v-icon size="18">mdi-arrow-top-left</v-icon>
            </button>
          </div>
        </v-card>
      </div>
    </div>

    <v-card
      v-if="selectedMapPlace"
      class="map-place-details"
      elevation="10"
      role="region"
      aria-label="Detalhes do local selecionado"
      data-testid="map-place-details"
    >
      <div class="map-place-details__header">
        <div class="map-place-details__title-icon"><v-icon>mdi-map-marker</v-icon></div>
        <div class="map-place-details__title-copy">
          <h2>{{ selectedMapPlace.title }}</h2>
          <span>{{ selectedMapPlace.category || 'Local no mapa' }}</span>
        </div>
        <v-btn icon variant="text" size="small" aria-label="Fechar detalhes do local" @click="clearSelectedMapPlace">
          <v-icon>mdi-close</v-icon>
        </v-btn>
      </div>
      <div class="map-place-details__preview" aria-label="Localização selecionada no mapa">
        <div class="map-place-details__road map-place-details__road--one" />
        <div class="map-place-details__road map-place-details__road--two" />
        <v-icon size="36">mdi-map-marker</v-icon>
        <span>Localização selecionada</span>
      </div>
      <p class="map-place-details__address">{{ selectedMapPlace.address }}</p>
      <div class="map-place-details__actions" aria-label="Ações do local">
        <v-btn
          stacked
          variant="text"
          :href="googleMapsDirectionsUrl(selectedMapPlace.latitude, selectedMapPlace.longitude)"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Abrir rotas para este local"
        ><v-icon>mdi-directions</v-icon><span>Rotas</span></v-btn>
        <v-btn
          stacked
          variant="text"
          :aria-pressed="isMapItemSaved(`place:${selectedMapPlace.key}`)"
          @click="toggleSavedMapItem(`place:${selectedMapPlace.key}`, 'Local', selectedMapPlace)"
        ><v-icon>{{ isMapItemSaved(`place:${selectedMapPlace.key}`) ? 'mdi-bookmark' : 'mdi-bookmark-outline' }}</v-icon><span>{{ isMapItemSaved(`place:${selectedMapPlace.key}`) ? 'Salvo' : 'Salvar' }}</span></v-btn>
        <v-btn
          stacked
          variant="text"
          :aria-expanded="showNearbyTrees"
          @click="showNearbyTrees = !showNearbyTrees"
        ><v-icon>mdi-tree</v-icon><span>Árvores ({{ nearbyTrees.length }})</span></v-btn>
        <v-btn
          stacked
          variant="text"
          aria-label="Compartilhar localização"
          @click="shareMapLocation(selectedMapPlace.title, selectedMapPlace.latitude, selectedMapPlace.longitude)"
        ><v-icon>mdi-share-variant</v-icon><span>Compartilhar</span></v-btn>
      </div>
      <div v-if="showNearbyTrees" class="map-place-details__nearby" data-testid="map-nearby-trees">
        <strong>Árvores em até 750 m</strong>
        <p v-if="!nearbyTrees.length">Nenhuma árvore cadastrada perto deste local.</p>
        <button v-for="tree in nearbyTrees" :key="tree.id" type="button" @click="openNearestTree(tree)">
          <span class="map-place-details__nearby-icon">
            <img :src="speciesMarkerAsset(tree.speciesName, tree.scientificName)" alt="" width="22" height="22" />
          </span>
          <span><strong>{{ tree.name || tree.speciesName }}</strong><small>{{ tree.name ? `Espécie: ${tree.speciesName}` : tree.address || 'Endereço não informado' }}</small></span>
          <v-icon size="18">mdi-chevron-right</v-icon>
        </button>
      </div>
      <div class="map-place-details__footer">
        <span>{{ selectedMapPlace.latitude.toFixed(5) }}, {{ selectedMapPlace.longitude.toFixed(5) }}</span>
        <v-btn
          size="small"
          variant="text"
          :href="googleMapsStreetViewUrl(selectedMapPlace.latitude, selectedMapPlace.longitude)"
          target="_blank"
          rel="noopener noreferrer"
          prepend-icon="mdi-open-in-new"
          aria-label="Abrir visualização da rua em nova guia"
        >Abrir visualização da rua</v-btn>
      </div>
    </v-card>

    <v-card
      class="map-area-banner"
      elevation="4"
      data-testid="map-area-banner"
      role="region"
      :class="{ 'map-area-banner--restore-error': selectionRestoreError }"
      :aria-label="quickTreeReadOnly ? 'Base MapTree, somente leitura' : 'Área autorizada para cadastro'"
    >
      <div class="map-area-banner__copy">
        <strong v-if="quickTreeReadOnly" data-testid="map-readonly-title">
          Base MapTree · Somente leitura
        </strong>
        <strong v-else>
          {{ quickTreeIsAdmin ? 'Base MapTree' : quickTreeOrganizationName || 'Empresa vinculada' }}
          <span aria-hidden="true">·</span>
          {{ quickTreeIsAdmin ? quickTreeMunicipalityName || 'Selecione o município IBGE no cadastro' : quickTreeMunicipalityName || (quickTreeBoundaryLoading ? 'Carregando município…' : 'Município não configurado') }}
        </strong>
        <span
          v-if="quickTreeReadOnly"
          class="map-area-banner__ready"
          role="status"
          data-testid="map-area-status"
        >Você pode consultar e abrir as árvores compartilhadas.</span>
        <span
          v-else
          :class="quickTreeBoundaryReady ? 'map-area-banner__ready' : 'map-area-banner__pending'"
          role="status"
          data-testid="map-area-status"
        >
          {{ quickTreeIsAdmin ? (quickTreeBoundaryReady ? 'Município IBGE validado' : 'Município IBGE obrigatório') : quickTreeBoundaryReady ? 'Área permitida para cadastro' : quickTreeBoundaryLoading ? 'Carregando limite oficial…' : quickTreeBoundaryError ? 'Limite indisponível' : 'Área de cadastro não configurada' }}
        </span>
        <span
          v-if="quickTreeBoundaryNeedsManager && !quickTreeCanConfigureMunicipality"
          class="map-area-banner__pending"
          data-testid="map-manager-guidance"
        >Peça ao gestor para configurar o município oficial.</span>
        <span
          v-else-if="quickTreeBoundaryNeedsManager && quickTreeCanConfigureMunicipality"
          class="map-area-banner__pending"
        >Configure o município antes de cadastrar árvores.</span>
        <span
          v-if="quickTreeIsAdmin && !quickTreeBoundaryReady"
          class="map-area-banner__tap-instruction"
          tabindex="-1"
          data-testid="admin-map-tap-guidance"
        >
          Clique no local aproximado para abrir o cadastro, selecione UF e município IBGE no painel e confira o ponto antes de salvar.
        </span>
        <span
          v-else-if="canCreateTreeInOrganization && quickTreeBoundaryReady"
          class="map-area-banner__tap-instruction"
          tabindex="-1"
          data-testid="map-tap-instruction"
        >
          Para cadastrar: toque no local da árvore, escolha a espécie e clique em Salvar árvore.
        </span>
      </div>
      <div class="map-area-banner__actions">
        <v-btn
          v-if="quickTreeRequiresMunicipalityBoundary"
          size="small"
          variant="tonal"
          prepend-icon="mdi-map-outline"
          :disabled="!quickTreeMunicipalityGeometry"
          data-testid="quick-tree-view-area"
          @click="showQuickTreeMunicipalityArea"
        >
          Ver área
        </v-btn>
        <v-btn
          v-if="canCreateTreeInOrganization"
          icon
          size="small"
          variant="text"
          aria-label="Como cadastrar"
          @click="openQuickTreeTutorial"
        >
          <v-icon icon="mdi-help-circle-outline" />
        </v-btn>
      </div>
      <v-alert
        v-if="selectionRestoreError"
        class="map-area-banner__restore-alert"
        density="compact"
        type="warning"
        variant="tonal"
        role="alert"
        data-testid="map-selection-restore-error"
      >
        <div class="map-area-banner__restore-content">
          <span>{{ selectionRestoreError }}</span>
          <v-btn
            class="map-area-banner__restore-retry"
            size="small"
            variant="text"
            data-testid="retry-map-selection-restore"
            @click="retryMapTreeSelectionRestore"
          >Tentar novamente</v-btn>
        </div>
      </v-alert>
      <v-btn
        v-if="quickTreeBoundaryNeedsManager && quickTreeCanConfigureMunicipality"
        class="map-area-banner__configure"
        size="small"
        variant="text"
        :to="{ name: 'ManagerMunicipality' }"
        target="_blank"
        rel="noopener"
        data-testid="map-configure-municipality"
      >
        Configurar município
      </v-btn>
    </v-card>

    <div class="main-filter-bar" aria-label="Filtros de árvores" data-testid="map-status-filters">
      <div class="tree-origin-filter" role="group" aria-label="Filtrar cadastros por origem" data-testid="map-origin-filters">
        <span class="tree-origin-filter__label"><v-icon size="14" aria-hidden="true">mdi-filter-variant</v-icon> Cadastros exibidos</span>
        <v-btn-toggle
          :model-value="treeOriginFilter"
          mandatory
          class="tree-origin-filter__toggle"
          @update:model-value="setTreeOriginFilter"
        >
          <v-btn value="ALL" size="small" aria-label="Mostrar todas as árvores" title="Todas as árvores">
            <v-icon start size="16" aria-hidden="true">mdi-map-marker-multiple-outline</v-icon>
            <span>Todas</span>
          </v-btn>
          <v-btn value="MAPTREE" size="small" aria-label="Mostrar somente a Base MapTree" title="Base MapTree">
            <img class="tree-origin-filter__badge" :src="BASE_MAPTREE_LOGO_SRC" alt="" aria-hidden="true" />
            <span class="tree-origin-filter__full-label">Base MapTree</span>
            <span class="tree-origin-filter__short-label">Base</span>
          </v-btn>
          <v-btn value="MINE" size="small" aria-label="Mostrar somente árvores cadastradas por mim" title="Cadastradas por mim">
            <v-icon start size="16" aria-hidden="true">mdi-account-tree-outline</v-icon>
            <span class="tree-origin-filter__full-label">Cadastradas por mim</span>
            <span class="tree-origin-filter__short-label">Minhas</span>
          </v-btn>
        </v-btn-toggle>
        <span class="tree-origin-filter__legend" aria-label="Logo MapTree identifica árvores da Base MapTree">
          <img class="tree-origin-filter__badge" :src="BASE_MAPTREE_LOGO_SRC" alt="" aria-hidden="true" />
          <span>= Base MapTree</span>
        </span>
      </div>
      <v-btn-toggle
        v-model="activeFilter"
        mandatory
        color="green-darken-2"
        rounded="pill"
        class="filter-toggle"
      >
        <v-btn value="CRITICAL" class="toggle-btn" :aria-pressed="activeFilter === 'CRITICAL'">
          <v-icon start color="red">mdi-alert-decagram</v-icon>
          Críticos ({{ criticalCount }})
        </v-btn>
        <v-btn value="TO_PRUNE" class="toggle-btn" :aria-pressed="activeFilter === 'TO_PRUNE'">
          <v-icon start color="orange-darken-2">mdi-content-cut</v-icon>
          Para podar ({{ toPruneCount }})
        </v-btn>
        <v-btn value="ALL" class="toggle-btn" :aria-pressed="activeFilter === 'ALL'">
          <v-icon start>mdi-tree</v-icon>
          Todos ({{ allFilterCount }})
        </v-btn>
      </v-btn-toggle>
    </div>

    <v-alert
      v-if="mapBaseUnavailable"
      class="map-base-unavailable"
      type="warning"
      density="compact"
      variant="tonal"
      role="alert"
      data-testid="map-base-unavailable"
    >
      <div class="map-base-unavailable__content">
        <span>Não foi possível carregar o mapa-base.</span>
        <v-btn size="small" variant="text" @click="retryMapBaseTiles">Tentar novamente</v-btn>
      </div>
    </v-alert>

    <v-alert
      v-if="partialBoundsView && !dailyRouteDate"
      class="bounds-limit-alert"
      type="info"
      density="compact"
      variant="tonal"
      role="status"
    >
      <div class="bounds-limit-content">
        <span>Esta área tem mais árvores do que o limite carregado. Aproxime o mapa para ver mais detalhes.</span>
        <v-btn size="small" variant="tonal" @click="zoomInToSeeMoreTrees">Aproximar</v-btn>
      </div>
    </v-alert>

    <v-alert
      v-if="!dailyRouteDate && !loadingTrees && !blockingMapLoading && (treeDataError || visibleTreeCount === 0)"
      class="map-filter-empty-card"
      type="info"
      variant="tonal"
      density="comfortable"
      role="status"
      data-testid="map-filter-empty-card"
    >
      <template v-if="treeDataError">
        {{ treeDataError }}
        <v-btn size="small" variant="text" @click="loadVisibleTiles()">
          Tentar novamente
        </v-btn>
      </template>
      <template v-else>Nenhuma árvore visível nesta área para estes filtros.</template>
    </v-alert>

    <v-alert
      v-if="canAccessSoilLayer && showSoilLayer && soilDataError"
      class="soil-data-unavailable"
      type="warning"
      density="compact"
      variant="tonal"
      role="alert"
      data-testid="soil-data-unavailable"
    >
      <div class="map-base-unavailable__content">
        <span>{{ soilDataError }}</span>
        <v-btn size="small" variant="text" :loading="loadingSoil" @click="fetchSoilData">
          Tentar novamente
        </v-btn>
      </div>
    </v-alert>

    <div
      v-if="quickTreeTutorialOpen"
      class="quick-tree-guided-tour"
      data-testid="quick-tree-tutorial"
      role="region"
      aria-label="Tutorial de cadastro pelo mapa"
      aria-live="polite"
    >
      <div
        v-if="quickTreeTutorialTargetRect"
        class="quick-tree-guided-tour__spotlight"
        :class="{ 'quick-tree-guided-tour__spotlight--circle': quickTreeTutorialStep < 2 }"
        :style="{
          left: `${quickTreeTutorialTargetRect.left - 7}px`,
          top: `${quickTreeTutorialTargetRect.top - 7}px`,
          width: `${quickTreeTutorialTargetRect.width + 14}px`,
          height: `${quickTreeTutorialTargetRect.height + 14}px`,
        }"
        aria-hidden="true"
      />
      <div
        v-if="quickTreeTutorialSecondaryRect"
        class="quick-tree-guided-tour__spotlight quick-tree-guided-tour__spotlight--secondary"
        :style="{
          left: `${quickTreeTutorialSecondaryRect.left - 7}px`,
          top: `${quickTreeTutorialSecondaryRect.top - 7}px`,
          width: `${quickTreeTutorialSecondaryRect.width + 14}px`,
          height: `${quickTreeTutorialSecondaryRect.height + 14}px`,
        }"
        aria-hidden="true"
      />
      <section
        class="quick-tree-guided-tour__popover"
        :class="{ 'quick-tree-guided-tour__popover--panel-header': quickTreeTutorialUsePanelHeader }"
        :style="quickTreeTutorialPopoverStyle"
        tabindex="0"
        @wheel.stop
        @touchmove.stop.passive
      >
        <header class="quick-tree-guided-tour__header">
          <span class="quick-tree-guided-tour__count">
            {{ quickTreeTutorialStep + 1 }} de {{ quickTreeTutorialSteps.length }}
          </span>
          <div class="quick-tree-guided-tour__progress" aria-hidden="true">
            <span
              v-for="(_, index) in quickTreeTutorialSteps"
              :key="index"
              :class="{ 'quick-tree-tutorial__progress-dot--active': index <= quickTreeTutorialStep }"
            />
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            aria-label="Fechar tutorial"
            @click="saveQuickTreeTutorialDismissal"
          />
        </header>
        <span
          v-if="quickTreeTutorialPlacement.arrowSide"
          class="quick-tree-guided-tour__arrow"
          :class="`quick-tree-guided-tour__arrow--${quickTreeTutorialPlacement.arrowSide}`"
          :style="quickTreeTutorialPlacement.arrowPosition"
          aria-hidden="true"
        />
        <div class="quick-tree-guided-tour__step-heading">
          <v-icon
            :icon="quickTreeTutorialSteps[quickTreeTutorialStep]?.icon"
            size="22"
            aria-hidden="true"
          />
          <h2>{{ quickTreeTutorialSteps[quickTreeTutorialStep]?.title }}</h2>
        </div>
        <p>{{ quickTreeTutorialSteps[quickTreeTutorialStep]?.detail }}</p>
        <div
          v-if="quickTreeTutorialStep === 0"
          class="quick-tree-guided-tour__practice-note"
          role="note"
          data-testid="quick-tree-tutorial-practice-note"
        >
          <v-icon size="18" aria-hidden="true">mdi-shield-check-outline</v-icon>
          <span>Treino seguro: salvar aqui é só demonstração. Nenhuma árvore real será enviada.</span>
        </div>
        <div v-if="quickTreeTutorialBlockedMessage" class="quick-tree-guided-tour__blocked" role="alert">
          <span>{{ quickTreeTutorialBlockedMessage }}</span>
          <v-btn
            v-if="quickTreeBoundaryNeedsManager && quickTreeCanConfigureMunicipality"
            size="small"
            variant="tonal"
            color="success"
            :to="{ name: 'ManagerMunicipality' }"
          >Configurar município</v-btn>
          <v-btn
            v-else-if="quickTreeBoundaryError"
            size="small"
            variant="text"
            :loading="quickTreeBoundaryLoading"
            @click="loadQuickTreeMunicipalityBoundary"
          >Recarregar limite</v-btn>
        </div>
        <p v-if="quickTreeTutorialStep === 3" class="quick-tree-guided-tour__hint">
          Toque em <strong>Salvar árvore</strong> para ver a confirmação de demonstração.
        </p>
        <p v-else-if="quickTreeTutorialStep === 4" class="quick-tree-guided-tour__hint">
          Toque em <strong>Concluir</strong> no painel ou feche este guia.
        </p>
        <footer class="quick-tree-guided-tour__actions">
          <button
            type="button"
            class="quick-tree-guided-tour__skip"
            @click="saveQuickTreeTutorialDismissal"
          >Pular tutorial</button>
          <v-btn
            v-if="quickTreeTutorialStep === 1"
            color="success"
            variant="flat"
            :disabled="!quickTreeTutorialCanAdvance"
            @click="advanceQuickTreeTutorial"
          >Continuar</v-btn>
        </footer>
      </section>
    </div>

    <div class="floating-actions-right" aria-label="Estilo do mapa" data-testid="floating-actions-right">
      <button
        type="button"
        class="map-style-preview"
        :aria-label="mapStyle === 'street' ? 'Mostrar satélite' : 'Mostrar mapa de ruas'"
        :aria-pressed="mapStyle === 'satellite'"
        data-testid="map-style-toggle"
        @click="toggleMapStyle"
      >
        <span
          class="map-style-preview__image"
          :style="{ backgroundImage: mapStylePreview.backgroundImage }"
          aria-hidden="true"
        />
        <span class="map-style-preview__attribution" aria-hidden="true">
          {{ mapStylePreview.attribution }}
        </span>
        <span class="map-style-preview__label">{{ mapStylePreview.label }}</span>
      </button>
    </div>

    <nav v-if="isMobile" class="map-mobile-bottom-nav" aria-label="Navegação do mapa">
      <v-btn
        class="map-mobile-bottom-nav__item"
        variant="text"
        :aria-pressed="!sidebarOpen"
        @click="sidebarOpen = false"
      >
        <v-icon>mdi-map-outline</v-icon>
        <span>Mapa</span>
      </v-btn>
      <v-btn
        class="map-mobile-bottom-nav__item"
        variant="text"
        :aria-pressed="sidebarOpen && activeTab === 'arvores'"
        @click="() => { activeTab = 'arvores'; sidebarOpen = true }"
      >
        <v-icon>mdi-tree-outline</v-icon>
        <span>Árvores</span>
      </v-btn>
      <v-btn
        class="map-mobile-bottom-nav__item"
        variant="text"
        :to="$route.path.startsWith('/admin') ? '/admin/routes/daily' : $route.path.startsWith('/manager') ? '/manager/routes/daily' : '/user/routes/daily'"
      >
        <v-icon>mdi-map-marker-path</v-icon>
        <span>Rotas</span>
      </v-btn>
      <v-btn
        class="map-mobile-bottom-nav__item"
        variant="text"
        :aria-pressed="sidebarOpen && activeTab === 'config'"
        @click="() => { activeTab = 'config'; sidebarOpen = true }"
      >
        <v-icon>mdi-layers-outline</v-icon>
        <span>Camadas</span>
      </v-btn>
    </nav>

    <!-- Navegação e ferramentas do mapa ficam na barra lateral esquerda. -->

    <!-- ============ BOTÃO TOGGLE SIDEBAR ============ -->
    <v-btn
      v-if="!sidebarOpen"
      class="sidebar-toggle-btn"
      data-testid="sidebar-toggle-btn"
      icon
      size="small"
      elevation="4"
      color="white"
      aria-label="Abrir menu do mapa"
      :aria-expanded="false"
      aria-controls="map-sidebar"
      @click="sidebarOpen = true"
    >
      <v-icon>mdi-menu</v-icon>
    </v-btn>

    <!-- ============ SIDEBAR COM ABAS ============ -->
    <Transition name="fade">
      <div v-if="sidebarOpen && isMobile" class="sidebar-backdrop" @click="sidebarOpen = false" />
    </Transition>

    <Transition name="slide">
      <div v-if="sidebarOpen" id="map-sidebar" class="map-sidebar map-sidebar--tabs" data-testid="map-sidebar">
        <!-- Header com título e contador -->
        <div class="sidebar-header pa-3">
          <div class="d-flex align-center justify-space-between">
            <div class="d-flex align-center">
              <v-icon size="22" color="green-darken-2" class="mr-2">mdi-leaf</v-icon>
              <span class="font-weight-bold text-subtitle-1">Árvores na área</span>
            </div>
            <div class="d-flex align-center ga-2">
              <v-chip size="small" color="green" variant="flat" class="font-weight-bold">
                {{ visibleTreeCount }} na área carregada
              </v-chip>
              <v-btn
                icon="mdi-close"
                size="small"
                variant="text"
                aria-label="Fechar painel do mapa"
                data-testid="map-sidebar-close"
                @click="sidebarOpen = false"
              />
            </div>
          </div>
          <div class="text-caption text-grey-darken-1 mt-1 d-flex justify-space-between">
            <span>{{ treeCount }} árvores correspondem aos filtros</span>
            <span v-if="cityStats" class="text-grey-darken-2">
              <v-icon size="12" color="blue" class="mr-1">mdi-city</v-icon>
              {{ cityStats.total }} na cidade
            </span>
          </div>
        </div>

        <div
          v-if="isMobile"
          class="mobile-map-actions"
          aria-label="Ferramentas do mapa"
          data-testid="mobile-map-actions"
        >
          <v-btn
            size="small"
            variant="text"
            prepend-icon="mdi-crosshairs-gps"
            :loading="locating"
            @click="goToUserLocation(true)"
          >Minha localização</v-btn>
          <v-btn
            size="small"
            variant="text"
            :prepend-icon="isSimulationMode ? 'mdi-map-marker-question' : 'mdi-map-marker-account'"
            @click="toggleSimulationMode"
          >{{ isSimulationMode ? 'Cancelar posição' : 'Definir posição' }}</v-btn>
          <v-btn
            size="small"
            variant="text"
            :prepend-icon="isExpanded ? 'mdi-fullscreen-exit' : 'mdi-fullscreen'"
            @click="toggleExpand"
          >{{ isExpanded ? 'Reduzir mapa' : 'Expandir mapa' }}</v-btn>
          <v-btn
            v-if="canAccessSoilLayer"
            size="small"
            variant="text"
            :prepend-icon="showSoilLayer ? 'mdi-layers' : 'mdi-layers-outline'"
            :loading="loadingSoil"
            @click="toggleSoilLayer"
          >{{ showSoilLayer ? 'Ocultar solo' : 'Camada de solo' }}</v-btn>
        </div>

        <!-- Abas de Navegação -->
        <v-tabs
          v-model="activeTab"
          color="green-darken-2"
          density="compact"
          grow
          class="sidebar-tabs"
        >
          <v-tab value="inventario"><span class="text-caption">Espécies</span></v-tab>
          <v-tab value="carregar">
            <span class="text-caption">Carregar</span>
          </v-tab>
          <v-tab value="arvores">
            <span class="text-caption">Árvores</span>
          </v-tab>
          <v-tab value="config">
            <span class="text-caption">Config</span>
          </v-tab>
        </v-tabs>

        <v-divider />

        <!-- Conteúdo das Abas -->
        <div class="sidebar-content">
          <div v-show="activeTab === 'inventario'" class="tab-panel inventory-panel">
            <div class="config-section mb-4">
              <div class="d-flex align-center justify-space-between mb-1">
                <p class="text-subtitle-2 font-weight-bold mb-0">
                  <v-icon size="16" class="mr-1">mdi-heat-wave</v-icon>
                  Mapa de calor
                </p>
                <v-switch
                  v-model="showTreeDensityLayer"
                  color="green-darken-2"
                  density="compact"
                  hide-details
                  inset
                  aria-label="Ativar mapa de concentração de árvores"
                />
              </div>

              <p class="text-caption font-weight-bold text-grey-darken-1 mb-1">
                <v-icon size="16" class="mr-1">mdi-leaf-maple</v-icon>
                Espécies no mapa
              </p>
              <div class="d-flex ga-2 mb-2">
                <v-chip size="small" color="green-darken-2" variant="tonal"
                  >{{ speciesDistribution.length }} espécies</v-chip
                >
                <v-chip size="small" color="blue-darken-2" variant="tonal"
                  >{{ filteredTrees.length }} árvores</v-chip
                >
                <v-chip
                  v-if="crownAreaEstimate.measuredTrees > 0"
                  size="small"
                  color="teal-darken-2"
                  variant="tonal"
                >
                  {{ crownAreaEstimate.areaM2.toFixed(0) }} m² de copa
                </v-chip>
              </div>
              <p v-if="!speciesDistribution.length" class="text-caption">
                {{
                  loadingTrees
                    ? 'Carregando árvores…'
                    : 'Sem árvores cadastradas na área carregada.'
                }}
              </p>
              <v-list density="compact" class="pa-0 species-count-list">
                <v-list-item
                  v-for="species in speciesDistribution"
                  :key="species.name"
                  class="px-1"
                  :class="{
                    'species-count-list__item--selected': selectedSpecies === species.name,
                  }"
                >
                  <template #prepend>
                    <img class="species-symbol" :src="speciesMarkerAsset(species.name)" alt="" width="22" height="22" />
                  </template>
                  <v-list-item-title class="text-body-2">{{ species.name }}</v-list-item-title>
                  <template #append>
                    <v-chip size="x-small" variant="outlined">{{ species.count }}</v-chip>
                    <v-checkbox-btn
                      :model-value="selectedSpecies === species.name"
                      density="compact"
                      color="green-darken-2"
                      :aria-label="`${selectedSpecies === species.name ? 'Limpar filtro de' : 'Filtrar por'} ${species.name}`"
                      @update:model-value="setSpeciesFilter(species.name)"
                    />
                  </template>
                </v-list-item>
              </v-list>
              <p class="text-caption text-grey mt-1 mb-0">
                Resumo dos registros que correspondem aos filtros ativos.
              </p>
              <p class="text-caption text-grey-darken-1 mt-2 mb-0">
                A cor indica onde há mais árvores da categoria selecionada.
              </p>
              <v-alert
                v-if="trees.length > 0 && densityTrees.length === 0"
                type="warning"
                variant="tonal"
                density="compact"
                class="mt-2 mb-0"
              >
                Os pontos de demonstração não entram neste inventário.
              </v-alert>
            </div>

            <!-- Concentração de árvores: calculada sobre os registros carregados no cliente -->
            <div class="config-section tree-density-controls mb-4">
              <v-select
                v-model="treeDensityDimension"
                :items="densityDimensionItems"
                item-title="title"
                item-value="value"
                label="Agrupar por"
                density="compact"
                variant="outlined"
                hide-details
                class="mb-2"
              />
              <v-select
                v-model="treeDensityCategory"
                :items="[
                  { title: 'Todas as categorias', value: 'all' },
                  ...treeDensityCategories.map((title: string) => ({ title, value: title })),
                ]"
                item-title="title"
                item-value="value"
                label="Categoria"
                @update:model-value="showTreeDensityLayer = true"
                density="compact"
                variant="outlined"
                hide-details
                class="mb-2"
              />
              <div class="density-heat-legend" aria-hidden="true">
                <span>Menor concentração</span><span class="density-heat-gradient" /><span
                  >Maior</span
                >
              </div>
              <p class="text-caption text-grey-darken-1 mt-2 mb-0">
                Árvores da categoria no mapa de calor: {{ treeDensityHeatPoints.length }}.
                <template v-if="topDensityCell">
                  Maior célula de referência (250 m):
                  <template v-if="treeDensityDimension === 'nests'"
                    >{{ topDensityCell.count }} ninho(s).</template
                  >
                  <template v-else-if="treeDensityDimension === 'canopy'"
                    >{{ topDensityCell.count.toFixed(1) }} m² estimados em
                    {{ topDensityCell.treeCount || 0 }} árvore(s).</template
                  >
                  <template v-else
                    >{{ topDensityCell.count }} árvore(s) ({{ topDensityCell.label }}).</template
                  >
                  <template v-if="treeDensityDimension === 'nests' && topDensityCell.treeCount">
                    Em {{ topDensityCell.treeCount }} árvore(s).
                    <template v-if="topDensityCell.averageNestAgeYears !== undefined">
                      Idade estimada média:
                      {{ topDensityCell.averageNestAgeYears.toFixed(1) }} anos.</template
                    >
                    <template v-if="topDensityCell.averageNestSizeCm !== undefined">
                      Tamanho médio: {{ topDensityCell.averageNestSizeCm.toFixed(0) }} cm.</template
                    >
                  </template>
                </template>
                <template v-else>
                  {{
                    treeDensityDimension === 'nests'
                      ? 'Não há vistorias de ninho registradas.'
                      : treeDensityDimension === 'canopy'
                        ? 'Não há medidas de copa válidas.'
                        : 'Não há árvores da categoria selecionada na área carregada.'
                  }}
                </template>
              </p>
              <v-alert
                v-if="
                  (treeDensityDimension === 'nests' || treeDensityDimension === 'canopy') &&
                  treeDensityCategories.length === 0
                "
                type="info"
                variant="tonal"
                density="compact"
                class="mt-2 mb-0"
              >
                {{
                  treeDensityDimension === 'nests'
                    ? 'Ainda não há vistorias de ninho nas árvores carregadas. Registre uma vistoria pela análise da árvore.'
                    : 'A estimativa usa as medidas de largura de copa que já existem; esta área não desconta sobreposição e não equivale à cobertura percentual do município.'
                }}
              </v-alert>
            </div>
          </div>

          <!-- === ABA 1: CARREGAR ÁRVORES === -->
          <div v-show="activeTab === 'carregar'" class="tab-panel">
            <!-- Info da Região -->
            <div v-if="selectedRegion" class="d-flex align-center mb-3">
              <v-icon size="16" color="green-darken-1" class="mr-2">mdi-map-marker</v-icon>
              <span class="text-caption text-grey-darken-1">
                Região: <strong>{{ selectedRegion.name }}</strong>
              </span>
            </div>

            <!-- Seleção de Região -->
            <v-select
              v-model="selectedRegion"
              :items="availableRegions"
              item-title="name"
              return-object
              label="Selecionar cidade/região"
              density="compact"
              variant="outlined"
              class="mb-3"
              clearable
              hide-details
              @update:model-value="(region: Region | null) => region && onRegionSelected(region)"
            />

            <!-- Estatísticas da Cidade -->
            <div v-if="selectedRegion && cityStats" class="city-stats-card mb-3">
              <div class="d-flex justify-space-between align-center">
                <span class="text-caption font-weight-bold">
                  <v-icon size="14" color="green" class="mr-1">mdi-tree</v-icon>
                  {{ cityStats.total }} árvores
                </span>
                <span v-if="cityStats.withRisk > 0" class="text-caption text-red-darken-2">
                  <v-icon size="14" color="red">mdi-alert</v-icon>
                  {{ cityStats.withRisk }}
                </span>
              </div>
              <v-progress-linear
                v-if="cityStats.total > 0"
                :model-value="(cityStats.withRisk / cityStats.total) * 100"
                color="red"
                height="3"
                class="mt-1"
              />
            </div>

            <!-- Botões de Ação -->
            <div class="action-buttons">
              <v-btn
                block
                size="small"
                variant="flat"
                color="blue-darken-1"
                prepend-icon="mdi-download"
                :loading="loadingRegion"
                :disabled="!selectedRegion"
                @click="selectedRegion && fetchTreesByRegion(selectedRegion, true)"
                class="mb-2"
              >
                Carregar Região
              </v-btn>

              <div class="d-flex gap-2 mb-2">
                <v-btn
                  size="small"
                  variant="flat"
                  color="teal-darken-1"
                  prepend-icon="mdi-crosshairs-gps"
                  @click="detectAndLoadRegion"
                  class="flex-grow-1"
                  density="comfortable"
                >
                  Minha Região
                </v-btn>
                <v-btn
                  size="small"
                  variant="tonal"
                  color="green-darken-1"
                  prepend-icon="mdi-refresh"
                  :loading="loadingTrees"
                  @click="fetchTreesNearby(true)"
                  density="comfortable"
                />
              </div>

              <v-btn
                v-if="hasMoreTrees"
                block
                size="small"
                variant="tonal"
                color="grey-darken-1"
                prepend-icon="mdi-map-marker-radius"
                :loading="loadingTrees"
                @click="loadMoreTrees"
                class="mb-2"
              >
                Expandir raio
              </v-btn>

              <v-btn
                block
                size="small"
                variant="text"
                color="grey-darken-1"
                prepend-icon="mdi-grid"
                :loading="loadingTrees"
                @click="loadVisibleTiles"
                class="mb-2"
              >
                Carregar Área Visível
              </v-btn>
            </div>

            <!-- Controles -->
            <v-divider class="my-3" />
            <div class="controls-section">
              <div class="d-flex align-center justify-space-between mb-2">
                <div class="d-flex align-center">
                  <v-icon size="14" class="mr-1">mdi-refresh-auto</v-icon>
                  <span class="text-caption text-grey-darken-1">Auto-carregar ao ampliar</span>
                  <v-tooltip location="bottom" max-width="250">
                    <template #activator="{ props }">
                      <v-icon v-bind="props" size="12" color="grey-lighten-1" class="ml-1"
                        >mdi-help-circle</v-icon
                      >
                    </template>
                    <span class="text-caption">
                      Quando ativado, o mapa carrega árvores automaticamente quando você dá zoom
                      (amplia) em uma área.<br /><br />
                      <strong>Como funciona:</strong><br />
                      • Detecta quando você para de mover o mapa<br />
                      • Se o zoom for suficiente (nível de rua/bairro)<br />
                      • Carrega as árvores da área visível<br /><br />
                      Isso evita carregar milhares de árvores de uma vez só.
                    </span>
                  </v-tooltip>
                </div>
                <v-switch v-model="autoLoadOnZoom" color="green" density="compact" hide-details />
              </div>
              <div class="follow-control">
                <div class="follow-control__text">
                  <span class="text-caption text-grey-darken-1 d-flex align-center">
                    <v-icon size="14" class="mr-1">mdi-crosshairs-gps</v-icon>
                    Seguir minha posição
                  </span>
                  <span class="follow-control__hint">
                    {{
                      followUserPosition
                        ? 'Ativo: o mapa acompanha seu GPS.'
                        : 'Ative para manter o mapa centralizado no seu GPS.'
                    }}
                  </span>
                </div>
                <v-switch
                  v-model="followUserPosition"
                  color="blue"
                  density="compact"
                  hide-details
                  @update:model-value="setFollowUserPosition"
                />
              </div>
            </div>

            <v-progress-linear
              v-if="loadingTrees"
              indeterminate
              color="green"
              class="mt-3"
              height="2"
            />
          </div>

          <!-- === ABA 2: LISTA DE ÁRVORES === -->
          <div v-show="activeTab === 'arvores'" class="tab-panel">
            <!-- Filtros Rápidos -->
            <div class="filter-section mb-3">
              <p class="text-caption font-weight-bold text-grey-darken-1 mb-2">
                Comece pelo que precisa de poda:
              </p>
              <div class="filter-chips-scroll">
                <v-chip
                  size="small"
                  :variant="activeFilter === 'CRITICAL' ? 'flat' : 'outlined'"
                  :color="activeFilter === 'CRITICAL' ? 'error' : 'grey'"
                  @click="activeFilter = 'CRITICAL'"
                  class="mr-1 mb-1"
                >
                  <v-icon start size="14">mdi-alert-decagram</v-icon>
                  Críticos ({{ criticalCount }})
                </v-chip>
                <v-chip
                  size="small"
                  :variant="activeFilter === 'TO_PRUNE' ? 'flat' : 'outlined'"
                  :color="activeFilter === 'TO_PRUNE' ? 'orange-darken-2' : 'grey'"
                  @click="activeFilter = 'TO_PRUNE'"
                  class="mr-1 mb-1"
                >
                  <v-icon start size="14">mdi-content-cut</v-icon>
                  Para podar ({{ toPruneCount }})
                </v-chip>
                <v-chip
                  size="small"
                  :variant="activeFilter === 'ALL' ? 'flat' : 'outlined'"
                  :color="activeFilter === 'ALL' ? 'green' : 'grey'"
                  @click="activeFilter = 'ALL'"
                  class="mr-1 mb-1"
                >
                  Todos ({{ allFilterCount }})
                </v-chip>
              </div>
            </div>

            <v-divider class="mb-2" />

            <!-- Lista de Árvores -->
            <div class="tree-list-header d-flex justify-space-between align-center mb-2">
              <span class="text-caption font-weight-bold">
                <v-icon size="14" class="mr-1">mdi-tree</v-icon>
                Árvores ({{ filteredTrees.length }})
              </span>
              <v-btn
                v-if="filteredTrees.length > 0"
                size="x-small"
                variant="text"
                color="primary"
                @click="activeFilter = 'ALL'"
              >
                Ver todas
              </v-btn>
            </div>

            <div v-if="filteredTrees.length === 0" class="text-caption text-center text-grey pa-4">
              Nenhuma árvore para estes filtros
            </div>

            <div class="tree-list-scroll-new">
              <v-list density="compact" class="pa-0">
                <v-list-item
                  v-for="tree in filteredTrees.slice(0, 50)"
                  :key="tree.id"
                  :active="selectedTree?.id === tree.id"
                  :color="STATUS_CONFIG[tree.status]?.color || 'green'"
                  @click="
                    () => {
                      flyToTree(tree)
                      openAiDrawer(tree)
                    }
                  "
                  class="tree-list-item-new"
                  two-line
                >
                  <template #prepend>
                    <v-avatar size="32" :color="STATUS_CONFIG[tree.status]?.bg || 'green'">
                      <img
                        class="tree-species-icon"
                        :src="speciesMarkerAsset(tree.speciesName, tree.scientificName)"
                        alt=""
                        width="24"
                        height="24"
                      />
                    </v-avatar>
                  </template>

                  <v-list-item-title class="text-body-2">
                    {{ tree.speciesName }}
                  </v-list-item-title>

                  <v-list-item-subtitle class="text-caption">
                    {{ STATUS_CONFIG[tree.status]?.label || treeStatusLabel(tree.status) }}
                    <span v-if="tree.nearPowerLine"> · Risco operacional</span>
                  </v-list-item-subtitle>
                  <span v-if="tree.pruningLabel" class="text-caption text-green-darken-3">
                    {{ tree.pruningLabel }}
                  </span>

                  <template #append>
                    <v-icon size="16" color="grey">mdi-chevron-right</v-icon>
                  </template>
                </v-list-item>
              </v-list>

              <div v-if="filteredTrees.length > 50" class="text-caption text-center text-grey pa-2">
                +{{ filteredTrees.length - 50 }} árvores (use filtros para refinar)
              </div>
            </div>
          </div>

          <!-- === ABA 3: CONFIGURAÇÕES === -->
          <div v-show="activeTab === 'config'" class="tab-panel">
            <div class="config-section mb-4" data-testid="tree-marker-size-control">
              <p class="text-caption font-weight-bold text-grey-darken-1 mb-2">
                <v-icon size="16" class="mr-1">mdi-tree-outline</v-icon>
                Marcadores de árvores
              </p>
              <v-select
                :model-value="treeMarkerSize"
                :items="treeMarkerSizeOptions"
                item-title="title"
                item-value="value"
                label="Tamanho dos ícones"
                aria-label="Tamanho dos ícones"
                data-testid="tree-marker-size"
                density="compact"
                variant="outlined"
                hide-details
                @update:model-value="setTreeMarkerSize"
              />
            </div>

            <!-- IA & Importação -->
            <div v-if="canImportTreeCsv" class="config-section mb-4">
              <p class="text-caption font-weight-bold text-grey-darken-1 mb-2">
                <v-icon size="16" class="mr-1">mdi-brain</v-icon>
                IA & Importação
              </p>
              <v-btn
                v-if="isAdminProfile"
                block
                size="small"
                variant="flat"
                color="deep-purple-darken-2"
                prepend-icon="mdi-sync"
                :loading="importingIA"
                @click="syncIA"
                class="mb-2"
              >
                Sincronizar IA (396+)
              </v-btn>
              <v-btn
                block
                size="small"
                variant="outlined"
                color="deep-purple-lighten-2"
                prepend-icon="mdi-file-delimited"
                @click="importCsvMode = true"
              >
                Importar árvores via CSV
              </v-btn>
            </div>

            <v-divider class="mb-4" />

            <!-- Legenda -->
            <div class="config-section mb-4">
              <p class="text-caption font-weight-bold text-grey-darken-1 mb-2">
                <v-icon size="16" class="mr-1">mdi-palette</v-icon>
                Legenda de Status
              </p>
              <div class="legend-grid">
                <div v-for="(cfg, key) in STATUS_CONFIG" :key="key" class="legend-item">
                  <span class="legend-dot-new" :style="{ background: cfg.bg }" />
                  <v-icon size="14" :color="cfg.color">{{ cfg.icon }}</v-icon>
                  <span class="text-caption">{{ cfg.label }}</span>
                </div>
                <div class="legend-item">
                  <span class="legend-line-new" />
                  <span class="text-caption">⚡ Rede elétrica</span>
                </div>
              </div>
            </div>

            <!-- Camada de Solo -->
            <div v-if="canAccessSoilLayer" class="config-section">
              <p class="text-caption font-weight-bold text-grey-darken-1 mb-2">
                <v-icon size="16" class="mr-1">mdi-layers</v-icon>
                Camada de Solo
              </p>
              <v-btn
                block
                size="small"
                variant="tonal"
                class="soil-layer-toggle mb-2"
                :class="{ 'soil-layer-toggle--active': showSoilLayer }"
                :color="showSoilLayer ? 'primary' : undefined"
                :loading="loadingSoil"
                :aria-pressed="showSoilLayer"
                data-testid="soil-layer-config-toggle"
                :prepend-icon="showSoilLayer ? 'mdi-layers' : 'mdi-layers-outline'"
                @click="toggleSoilLayer"
              >{{ showSoilLayer ? 'Ocultar camada de solo' : 'Mostrar camada de solo' }}</v-btn>
              <v-btn-toggle
                v-model="soilRenderMode"
                density="compact"
                variant="outlined"
                divided
                class="w-100 mb-2"
                @update:model-value="changeSoilRenderMode"
              >
                <v-btn value="circles" size="x-small">
                  <v-icon size="14">mdi-circle-outline</v-icon>
                </v-btn>
                <v-btn value="dots" size="x-small">
                  <v-icon size="14">mdi-circle-small</v-icon>
                </v-btn>
                <v-btn value="grid" size="x-small">
                  <v-icon size="14">mdi-grid</v-icon>
                </v-btn>
                <v-btn value="heatmap" size="x-small">
                  <v-icon size="14">mdi-heatmap</v-icon>
                </v-btn>
              </v-btn-toggle>
              <div class="text-caption text-center text-grey mb-2" style="font-size: 10px">
                {{
                  soilRenderMode === 'circles'
                    ? 'Círculos'
                    : soilRenderMode === 'dots'
                      ? 'Pontos'
                      : soilRenderMode === 'grid'
                        ? 'Grid'
                        : 'Heatmap'
                }}
              </div>

              <div v-if="showSoilLayer" class="soil-layer-state" data-testid="soil-layer-legend">
                <p class="text-caption mb-2">
                  A camada marca árvores que já têm análise de solo salva.
                </p>
                <div v-if="soilPointsWithDataCount" class="soil-legend-compact">
                  <div v-for="quality in soilQualityLegend" :key="quality.value" class="soil-item">
                    <span class="soil-dot" :style="{ background: quality.color }" />
                    <span class="text-caption">{{ quality.label }}</span>
                  </div>
                  <span class="soil-layer-count">{{ soilPointsWithDataCount }} árvores com dados</span>
                </div>
                <p v-else class="text-caption text-medium-emphasis mb-0" role="status">
                  {{ loadingSoil ? 'Carregando dados de solo…' : 'Nenhum dado de solo disponível nesta área.' }}
                </p>
              </div>
            </div>

          </div>
        </div>
      </div>
    </Transition>

    <!-- ============ ALERTA ERRO ============ -->
    <v-alert
      v-if="locationError"
      type="warning"
      density="compact"
      variant="tonal"
      closable
      class="location-error-alert"
      @click:close="locationError = ''"
    >
      <div class="location-error-content">
        <span>{{ locationError }}. A área do mapa continua disponível.</span>
        <v-btn size="small" variant="tonal" :loading="locating" @click.stop="goToUserLocation(true)"
          >Usar minha localização</v-btn
        >
      </div>
    </v-alert>

    <v-alert
      v-if="pendingMapMeasurement"
      class="map-measurement-recovery"
      type="warning"
      variant="tonal"
      density="comfortable"
      role="status"
      aria-live="polite"
      data-testid="map-measurement-recovery"
    >
      <div class="d-flex flex-column ga-2">
        <span>{{ pendingMapMeasurement.message }}</span>
        <div class="d-flex flex-wrap ga-2">
          <v-btn
            v-if="pendingMapMeasurement.state === 'uncertain' || pendingMapMeasurement.state === 'checking'"
            size="small"
            variant="tonal"
            :loading="pendingMapMeasurement.state === 'checking'"
            data-testid="check-measurement-history"
            @click="checkPendingMapMeasurement"
          >Conferir histórico</v-btn>
          <v-btn
            v-else-if="pendingMapMeasurement.state === 'ready'"
            size="small"
            variant="flat"
            color="success"
            data-testid="retry-map-measurement"
            @click="retryMapMeasurement"
          >Enviar medição</v-btn>
        </div>
      </div>
    </v-alert>

    <span class="map-registration-live-region" role="status" aria-live="polite" aria-atomic="true">
      {{ treeRegistrationAnnouncement }}
    </span>

    <!-- ============ SNACKBAR ============ -->
    <v-snackbar v-model="snackbar" :color="snackbarColor" timeout="3000" location="bottom right">
      {{ snackbarText }}
    </v-snackbar>

    <!-- ============ ANÁLISE DA ÁRVORE ============ -->
    <v-navigation-drawer
      v-if="aiDrawerOpen"
      v-model="aiDrawerOpen"
      location="right"
      temporary
      :width="isMobile ? 320 : 420"
      class="ai-drawer"
      :scrim="false"
    >
      <div class="ai-drawer-header">
        <div class="d-flex align-center">
          <div class="ai-drawer-icon">
            <v-icon size="22" color="white">mdi-tree</v-icon>
          </div>
          <div class="ml-3 ai-drawer-heading">
            <p class="ai-drawer-context">Análise da árvore</p>
            <span class="ai-drawer-common-label">{{ selectedTree?.name ? 'Nome da árvore' : 'Nome comum' }}</span>
            <h2 class="ai-drawer-title" data-testid="ai-drawer-tree-name">
              {{ selectedTree?.name || selectedTree?.speciesName || 'Árvore sem identificação' }}
            </h2>
            <p v-if="selectedTree?.name" class="ai-drawer-scientific-name" data-testid="ai-drawer-tree-species">
              <span>Espécie:</span>
              {{ selectedTree.speciesName }}
            </p>
            <p class="ai-drawer-scientific-name" data-testid="ai-drawer-scientific-name">
              <span>Nome científico:</span>
              <em>{{ selectedTree?.scientificName || 'Não informado' }}</em>
            </p>
            <p v-if="selectedTree" class="ai-drawer-subtitle">
              Identificação: #{{ selectedTree.id }}
            </p>
          </div>
        </div>
        <v-btn
          icon
          variant="text"
          size="small"
          aria-label="Fechar análise da árvore"
          @click="closeAiDrawer"
        >
          <v-icon>mdi-close</v-icon>
        </v-btn>
      </div>

      <v-divider />

      <div v-if="selectedTree" class="ai-drawer-body">
        <div class="tree-map-quick-actions" aria-label="Ações da árvore">
          <v-btn
            stacked
            variant="text"
            :href="googleMapsDirectionsUrl(selectedTree.latitude, selectedTree.longitude)"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Abrir rotas até a árvore"
          ><v-icon>mdi-directions</v-icon><span>Rotas</span></v-btn>
          <v-btn
            stacked
            variant="text"
            :aria-pressed="isMapItemSaved(`tree:${selectedTree.id}`)"
            @click="toggleSavedMapItem(`tree:${selectedTree.id}`, 'Árvore', selectedTree)"
          ><v-icon>{{ isMapItemSaved(`tree:${selectedTree.id}`) ? 'mdi-bookmark' : 'mdi-bookmark-outline' }}</v-icon><span>{{ isMapItemSaved(`tree:${selectedTree.id}`) ? 'Salva' : 'Salvar' }}</span></v-btn>
          <v-btn
            stacked
            variant="text"
            aria-label="Compartilhar localização da árvore"
            @click="shareMapLocation(selectedTree.name || selectedTree.speciesName, selectedTree.latitude, selectedTree.longitude)"
          ><v-icon>mdi-share-variant</v-icon><span>Compartilhar</span></v-btn>
          <v-btn
            stacked
            variant="text"
            :href="googleMapsStreetViewUrl(selectedTree.latitude, selectedTree.longitude)"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Abrir visualização da rua perto da árvore em nova guia"
          ><v-icon>mdi-open-in-new</v-icon><span>Visualização da rua</span></v-btn>
        </div>
        <v-alert
          v-if="selectedTree"
          class="mt-3"
          density="compact"
          variant="tonal"
          :type="selectedTree.source === 'MAPTREE' ? 'info' : 'success'"
          data-testid="tree-origin-card"
        >
          <strong>Origem:</strong>
          {{ selectedTree.source === 'MAPTREE' ? 'Base MapTree' : 'Cadastro de usuário' }}
          <span v-if="selectedTree.source === 'MAPTREE'">
            · {{ selectedTree.verificationStatus === 'CONFIRMED' ? 'Confirmado' : 'Pendente de conferência' }}
          </span>
        </v-alert>
        <v-btn
          v-if="canConfirmMunicipalityTree(selectedTree)"
          block
          class="mt-3"
          color="green-darken-3"
          variant="flat"
          prepend-icon="mdi-check-decagram-outline"
          :loading="confirmingMunicipalityTreeId === selectedTree.id"
          :disabled="Boolean(confirmingMunicipalityTreeId)"
          data-testid="confirm-map-tree-municipality"
          @click="confirmMunicipalityTree(selectedTree)"
        >Confirmar árvore neste ponto</v-btn>
        <v-alert
          v-else-if="selectedTree.source === 'MAPTREE' && isManager && (selectedTree.canConfirmMunicipality === undefined || selectedTree.canConfirmMunicipality === null) && ['PENDING', 'SUGGESTED', 'NEEDS_MANUAL_REVIEW'].includes(selectedTree.reviewState || selectedTree.verificationStatus || '')"
          class="mt-3"
          density="compact"
          type="info"
          variant="tonal"
          data-testid="tree-municipality-review-permission"
        >Atualize o mapa para carregar a permissão de confirmação.</v-alert>
        <v-alert
          v-if="municipalityReviewRefreshPendingTreeId === selectedTree.id"
          class="mt-3"
          density="compact"
          type="warning"
          variant="tonal"
          role="status"
        >
          A gravação pode ter sido concluída, mas o estado não foi relido.
          <v-btn size="small" variant="text" @click="refreshMunicipalityTreeState(selectedTree)">Atualizar estado</v-btn>
        </v-alert>
        <v-card
          v-if="treeIdentityEditOpen && treeIdentityEditingTreeId === selectedTree.id && hasActiveManagerOrganization"
          class="tree-identity-edit mt-3"
          variant="outlined"
          data-testid="map-tree-identity-editor"
        >
          <v-card-text class="py-4">
            <div class="mb-3">
              <h3 class="text-subtitle-1 font-weight-bold">Editar nome e espécie</h3>
              <p class="text-caption text-medium-emphasis">A alteração atualiza este cadastro no mapa e no inventário.</p>
            </div>
            <v-alert
              v-if="treeIdentityError"
              class="mb-3"
              density="compact"
              type="error"
              variant="tonal"
              role="alert"
            >
              {{ treeIdentityError }}
            </v-alert>
            <v-progress-linear
              v-if="treeIdentityLoading"
              class="mb-3"
              color="green-darken-2"
              indeterminate
              aria-label="Carregando dados da árvore e espécies"
            />
            <form class="tree-identity-edit__form" @submit.prevent="saveTreeIdentityEdit">
              <v-text-field
                v-model="treeIdentityName"
                label="Nome da árvore (opcional)"
                hint="Nome local ou identificação própria."
                persistent-hint
                maxlength="120"
                counter="120"
                variant="outlined"
                :disabled="treeIdentityLoading || treeIdentitySaving"
                data-testid="map-tree-identity-name"
              />
              <TreeSpeciesPicker
                :model-value="treeIdentitySpeciesId"
                :items="treeIdentitySpeciesOptions"
                :loading="treeIdentitySpeciesLoading"
                :disabled="treeIdentityLoading || treeIdentitySaving"
                label="Espécie"
                hint="Pesquise pelo nome popular ou científico."
                test-id="map-tree-identity-species"
                @update:model-value="treeIdentitySpeciesId = $event"
              />
              <div class="tree-identity-edit__actions">
                <v-btn
                  type="button"
                  variant="text"
                  :disabled="treeIdentitySaving"
                  @click="closeTreeIdentityEditor"
                >Cancelar</v-btn>
                <v-btn
                  type="submit"
                  color="green-darken-3"
                  variant="flat"
                  prepend-icon="mdi-content-save-outline"
                  :loading="treeIdentitySaving"
                  :disabled="treeIdentityLoading || treeIdentitySaving || !treeIdentityUpdatedAt"
                >Salvar alterações</v-btn>
              </div>
            </form>
          </v-card-text>
        </v-card>
        <v-btn
          v-else-if="canEditTree(selectedTree) && hasActiveManagerOrganization"
          block
          class="mt-3"
          color="primary"
          variant="outlined"
          prepend-icon="mdi-pencil"
          :disabled="treeIdentityLoading || treeIdentitySaving"
          @click="beginTreeIdentityEdit(selectedTree)"
        >Editar nome e espécie</v-btn>
        <TreeAiStats
          v-if="aiTreeData"
          :key="`tree-ai-${aiTreeData.id}`"
          :data="aiTreeData"
          :prediction-state="aiPredictionState"
          :error-message="aiDetailsError"
          @retry="retryAiAnalysis"
        />

        <v-card class="tree-analysis-location mt-4" variant="outlined">
          <v-card-text class="py-3">
            <p class="text-subtitle-2 font-weight-bold mb-2">Localização e solo</p>
            <p class="text-body-2 mb-1">{{ selectedTree.address || 'Endereço não informado' }}</p>
            <p class="text-caption text-medium-emphasis mb-2">
              {{ selectedTree.latitude.toFixed(5) }}, {{ selectedTree.longitude.toFixed(5) }}
            </p>
            <p class="text-body-2 mb-0">
              <strong>Solo:</strong>
              {{
                ['PENDING', 'PROCESSING'].includes(selectedTree.soilStatus || '')
                  ? 'Em processamento'
                  : selectedTree.soilQuality && selectedTree.soilQuality !== 'UNKNOWN'
                    ? getSoilQualityLabel(selectedTree.soilQuality)
                    : 'Não informado'
              }}
            </p>
          </v-card-text>
        </v-card>

        <v-btn
          v-if="selectedTree && (!isManager || hasActiveManagerOrganization)"
          block
          class="mt-4"
          color="primary"
          variant="tonal"
          prepend-icon="mdi-content-cut"
          @click="openTreePruning(selectedTree)"
        >
          Registrar poda desta árvore
        </v-btn>
        <v-btn
          v-if="canEditTree(selectedTree) && !isManager"
          block
          class="mt-2"
          color="primary"
          variant="outlined"
          prepend-icon="mdi-pencil"
          @click="openTreeEdit(selectedTree)"
        >
          Editar árvore
        </v-btn>
        <v-btn
          v-if="canEditTreeLocation(selectedTree)"
          block
          class="mt-2"
          color="primary"
          variant="outlined"
          prepend-icon="mdi-map-marker-move"
          @click="void openTreeLocationEdit(selectedTree)"
        >
          Editar localização
        </v-btn>
        <v-btn
          v-if="selectedTree && $route.path.startsWith('/manager') && hasActiveManagerOrganization"
          block
          class="mt-2"
          color="error"
          variant="outlined"
          prepend-icon="mdi-archive-arrow-down-outline"
          @click="beginTreeArchive(selectedTree)"
        >
          Excluir do inventário
        </v-btn>

        <v-btn
          v-if="selectedTree && (!isManager || hasActiveManagerOrganization)"
          block
          class="mt-2"
          color="green-darken-2"
          variant="tonal"
          @click="openNestObservationDialog"
        >
          <span class="nest-icon mr-2" aria-hidden="true">{{ NEST_ICON }}</span>
          Registrar vistoria de ninhos
        </v-btn>

        <TreeFieldMeasurement
          v-if="selectedTree && !selectedTree.isDemoData && (!isManager || hasActiveManagerOrganization)"
          :key="`tree-measurement-${selectedTree.id}`"
          :tree-id="selectedTree.id"
          :measurement="fieldMeasurement"
          :wire-height="fieldWireHeight"
          @saved="fieldMeasurementSaved"
        />
      </div>
    </v-navigation-drawer>

    <v-dialog v-model="nestObservationDialog" max-width="480">
      <v-card class="rounded-xl">
        <v-card-title class="d-flex align-center ga-2">
          <span class="nest-icon" aria-hidden="true">{{ NEST_ICON }}</span>
          Vistoria de ninhos
        </v-card-title>
        <v-card-subtitle>
          {{ selectedTree?.speciesName || 'Árvore' }} · {{ selectedTree?.latitude.toFixed(5) }},
          {{ selectedTree?.longitude.toFixed(5) }}
        </v-card-subtitle>
        <v-card-text>
          <v-alert type="info" variant="tonal" density="compact" class="mb-4">
            A localização é a coordenada da árvore. Informe zero se a vistoria confirmou que não há
            ninhos; deixe a vistoria sem salvar se não foi possível verificar.
          </v-alert>
          <v-text-field
            v-model="nestObservationForm.quantity"
            label="Quantidade de ninhos observados *"
            type="number"
            min="0"
            step="1"
            variant="outlined"
            prepend-inner-icon="mdi-counter"
          />
          <template v-if="Number(nestObservationForm.quantity) > 0">
            <v-text-field
              v-model="nestObservationForm.estimatedAgeYears"
              label="Idade estimada do ninho (anos, opcional)"
              type="number"
              min="0"
              step="0.1"
              variant="outlined"
              prepend-inner-icon="mdi-calendar-clock"
            />
            <v-text-field
              v-model="nestObservationForm.averageSizeCm"
              label="Tamanho médio do ninho (cm, opcional)"
              type="number"
              min="0.1"
              step="any"
              variant="outlined"
              prepend-inner-icon="mdi-ruler"
            />
          </template>
          <v-textarea
            v-model="nestObservationForm.notes"
            label="Observações (opcional)"
            rows="2"
            auto-grow
            variant="outlined"
          />
          <p class="text-caption text-medium-emphasis mb-0">
            Data da vistoria: {{ new Date().toLocaleDateString('pt-BR') }}
          </p>
        </v-card-text>
        <v-card-actions class="px-6 pb-4">
          <v-spacer />
          <v-btn
            variant="text"
            :disabled="savingNestObservation"
            @click="nestObservationDialog = false"
            >Cancelar</v-btn
          >
          <v-btn
            color="green-darken-2"
            variant="flat"
            :loading="savingNestObservation"
            @click="submitNestObservation"
            >Salvar vistoria</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- =====================================================
         SEÇÃO 5: DRAWER DE IA (Análise de Árvore)
         - Mostra dados de IA da árvore selecionada
         - Componente: TreeAiStats
         - Aberto via openAiDrawer()
         ===================================================== -->

    <!-- =====================================================
         SEÇÃO 6: DIALOG DE IMPORTAÇÃO CSV
         - Importa dados de arquivo CSV do MapTree
         - Caminho do arquivo no servidor
         ===================================================== -->
    <v-dialog v-model="importCsvMode" max-width="400">
      <v-card class="rounded-xl pa-4">
        <v-card-title class="headline d-flex align-center">
          <v-icon color="deep-purple" class="mr-2">mdi-file-delimited-outline</v-icon>
          Importar árvores via CSV
        </v-card-title>
        <v-card-text>
          <p class="text-body-2 mb-4">
            Selecione um CSV MapTree IA ou um CSV de coordenadas no formato X,Y,Z,Name (X = longitude, Y = latitude). Pontos do CSV de coordenadas entram sem espécie identificada. A importação não desenha limites, não tem prévia e aceita arquivos de até 10 MB.
            <template v-if="isManagerProfile">
              As árvores serão vinculadas à empresa da sua conta. Só entram pontos dentro do limite municipal configurado para ela.
            </template>
            <template v-else>
              Como ADMIN, as árvores serão importadas sem vínculo com uma empresa.
            </template>
          </p>
          <v-file-input
            :model-value="csvFile"
            label="Arquivo CSV *"
            accept=".csv,text/csv"
            show-size
            variant="outlined"
            density="compact"
            prepend-icon="mdi-file-delimited-outline"
            clearable
            @update:model-value="setCsvFile"
            hint="Formatos aceitos: MapTree IA ou X,Y,Z,Name."
            persistent-hint
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="closeCsvImport">Cancelar</v-btn>
          <v-btn
            color="deep-purple-darken-1"
            variant="flat"
            @click="syncCsvIA"
            :loading="importingIA"
            :disabled="!csvFile"
          >
            Iniciar Importação
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- =====================================================
         MODAL - Nota de nova marcação no mapa
         ===================================================== -->
    <v-dialog v-model="locationEditDialog" max-width="560" persistent scrollable>
      <v-card class="location-review-card rounded-xl">
        <v-card-title class="flex items-center gap-3 px-6 pt-5">
          <v-avatar color="green-darken-2" size="42">
            <v-icon color="white">mdi-map-marker-tree</v-icon>
          </v-avatar>
          <div class="min-w-0">
            <h2 class="text-h6 font-weight-bold m-0">Revisar nova localização</h2>
            <p class="text-body-2 text-medium-emphasis mb-0">
              {{ locationEditTree?.speciesName || 'Árvore' }}
            </p>
          </div>
        </v-card-title>
        <v-card-text class="location-review-content px-6 pt-4">
          <v-alert
            v-if="locationEditError"
            :type="locationEditConflict ? 'warning' : 'error'"
            variant="tonal"
            class="mb-4"
            role="alert"
          >
            {{ locationEditError }}
            <template v-if="locationEditConflict" #append>
              <v-btn
                variant="text"
                :loading="locationEditLoading"
                @click="reloadTreeAfterLocationConflict"
                >Recarregar versão atual</v-btn
              >
            </template>
          </v-alert>

          <div class="tw:grid tw:grid-cols-1 tw:gap-3 tw:sm:grid-cols-2">
            <div>
              <label for="location-latitude" class="mb-1 block text-sm font-semibold">Latitude</label>
              <v-text-field
                id="location-latitude"
                v-model="locationLatitudeInput"
                aria-label="Latitude"
                type="number"
                step="any"
                inputmode="decimal"
                variant="outlined"
                density="comfortable"
                hide-details="auto"
              />
            </div>
            <div>
              <label for="location-longitude" class="mb-1 block text-sm font-semibold">Longitude</label>
              <v-text-field
                id="location-longitude"
                v-model="locationLongitudeInput"
                aria-label="Longitude"
                type="number"
                step="any"
                inputmode="decimal"
                variant="outlined"
                density="comfortable"
                hide-details="auto"
              />
            </div>
          </div>

          <v-alert
            v-if="!locationInputsValid"
            type="warning"
            variant="tonal"
            density="compact"
            class="mt-1 mb-4"
          >
            Informe latitude entre −90 e 90 e longitude entre −180 e 180.
          </v-alert>

          <div class="mt-2">
            <label for="location-address" class="mb-1 block text-sm font-semibold">Endereço associado</label>
            <v-text-field
              id="location-address"
              v-model="locationAddressInput"
              aria-label="Endereço associado (revise)"
              maxlength="300"
              variant="outlined"
              density="comfortable"
              hide-details
            />
            <div class="mt-1 flex flex-col justify-between gap-1 text-xs text-medium-emphasis sm:flex-row">
              <span>Confira rua e número para a nova posição.</span>
              <span>{{ locationAddressInput.length }}/300 caracteres</span>
            </div>
          </div>

          <div class="mt-4 rounded-lg border px-3 py-2 text-sm text-medium-emphasis">
            <span class="font-semibold">Posição anterior</span>
            <span class="ml-1">
              {{ locationOriginalPosition?.latitude.toFixed(6) }},
              {{ locationOriginalPosition?.longitude.toFixed(6) }}
            </span>
          </div>
        </v-card-text>
        <v-card-actions class="location-review-actions px-6 pb-4 pt-3">
          <v-spacer />
          <v-btn :disabled="locationSaving" @click="cancelTreeLocationEdit">Cancelar</v-btn>
          <v-btn
            color="green-darken-2"
            variant="flat"
            :loading="locationSaving"
            :disabled="!canSaveLocation"
            @click="saveTreeLocation"
            >Salvar localização</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
/* ============ ROOT ============ */
.map-root {
  position: relative;
  height: 100%;
  width: 100%;
  overflow: hidden;
  background: var(--mt-canvas);
}

.map-root.map-expanded {
  position: fixed !important;
  top: 0;
  left: 0;
  width: 100vw !important;
  height: 100vh !important;
  z-index: 9999;
}

#pruning-map-container {
  width: 100%;
  height: 100%;
  z-index: 1;
  background: var(--mt-canvas);
}

:global(:root[data-theme='dark'] #pruning-map-container .leaflet-control-zoom a) {
  border-color: var(--mt-border) !important;
  background: var(--mt-surface) !important;
  color: var(--mt-ink) !important;
}

:global(:root[data-theme='dark'] #pruning-map-container .leaflet-control-attribution) {
  background: color-mix(in srgb, var(--mt-surface) 88%, transparent);
  color: var(--mt-text-muted);
}

:global(:root[data-theme='dark'] #pruning-map-container .leaflet-control-attribution a) {
  color: var(--mt-teal) !important;
}

.daily-route-map-card {
  position: absolute;
  top: 128px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 1100;
  width: min(360px, calc(100% - 32px));
  padding: 14px;
  border: 1px solid var(--mt-border);
  border-radius: 16px;
  background: var(--mt-surface);
  backdrop-filter: blur(12px);
}
.daily-route-next {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 10px;
  border-radius: 10px;
  background: var(--mt-surface-soft);
}
:global(.daily-route-stop-icon) {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 3px solid #fff;
  border-radius: 50% 50% 50% 0;
  transform: rotate(-45deg);
  background: #2e7d32;
  color: #fff;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
}
:global(.daily-route-stop-icon span) {
  transform: rotate(45deg);
  font-size: 13px;
  font-weight: 800;
}
:global(.daily-route-tooltip) {
  border: 0;
  border-radius: 8px;
  color: var(--mt-forest);
  font-weight: 700;
}

/* ============ BUSCA TOPO ============ */
.top-search-bar {
  position: absolute;
  top: 72px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 1100;
  width: min(620px, calc(100% - 120px));
}

.top-search-bar__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}

.search-input {
  min-width: 0;
}

.top-search-bar .search-input--centered :deep(.v-field__input) {
  text-align: center;
}

.top-search-bar .search-input--centered :deep(.v-field__input input::placeholder) {
  opacity: 1;
  text-align: center;
}

/* ============ BARRA DE FILTRO PRINCIPAL ============ */
.main-filter-bar {
  position: absolute;
  bottom: 30px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 1001;
  pointer-events: auto;
}

.map-filter-empty-card {
  position: absolute;
  z-index: 1002;
  bottom: 92px;
  left: 50%;
  width: fit-content;
  max-width: calc(100% - 24px);
  transform: translateX(-50%);
  box-shadow: 0 6px 24px rgba(15, 23, 42, 0.18);
}

.tree-registration-bar {
  position: absolute;
  z-index: 1100;
  top: 216px;
  left: 16px;
  width: min(360px, calc(100% - 32px));
  max-height: min(64vh, 540px);
  overflow-y: auto;
  padding: 0 16px 16px;
  border: 1px solid var(--mt-border);
  border-radius: 18px;
  background: var(--mt-surface);
  color: var(--mt-forest);
  box-shadow: 0 10px 30px rgba(24, 38, 29, 0.18);
  overscroll-behavior: contain;
}

.tree-registration-bar--route-active {
  top: 300px;
}

.tree-registration-bar__header {
  position: sticky;
  top: 0;
  z-index: 2;
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) 40px 40px auto;
  align-items: center;
  gap: 8px;
  min-height: 72px;
  padding: 12px 0;
  background: var(--mt-surface);
  border-bottom: 1px solid var(--mt-border);
}

.tree-registration-bar__avatar {
  flex: 0 0 auto;
  background: var(--mt-green);
  color: var(--mt-surface);
}

.tree-registration-bar__heading {
  flex: 1 1 auto;
  min-width: 0;
}

.tree-registration-bar__heading strong {
  display: block;
  overflow: hidden;
  color: var(--mt-forest);
  font-size: 1rem;
  font-weight: 700;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-registration-bar__area {
  display: block;
  overflow: hidden;
  margin: 3px 0 0;
  color: var(--mt-text-muted);
  font-size: 0.75rem;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-registration-bar__header > :deep(.v-btn) {
  width: 40px;
  height: 40px;
  color: var(--mt-forest);
}

.tree-registration-bar__header > :deep(.tree-registration-bar__exit) {
  grid-column: 5;
  justify-self: end;
  width: auto;
  min-width: 84px;
  height: 40px;
  padding-inline: 12px;
  border: 1px solid rgb(176 0 32 / 28%);
  border-radius: 999px;
  box-shadow: 0 2px 8px rgb(176 0 32 / 16%);
  font-weight: 700;
}

.tree-registration-bar__tutorial-hint {
  display: grid;
  grid-column: 1 / -1;
  width: 100%;
  gap: 3px;
  padding: 9px 11px;
  border: 1px solid var(--mt-border);
  border-inline-start: 4px solid var(--mt-focus);
  border-radius: 10px;
  background: var(--mt-surface-soft);
  color: var(--mt-forest);
}

.tree-registration-bar__tutorial-hint strong {
  font-size: 0.82rem;
  line-height: 1.3;
}

.tree-registration-bar__tutorial-hint span {
  color: var(--mt-text-muted);
  font-size: 0.75rem;
  line-height: 1.4;
}

.tree-registration-bar__handle {
  display: none;
}

.tree-registration-bar__body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 14px;
}

.tree-registration-point-summary {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 9px 10px;
  border-radius: 10px;
  background: var(--mt-surface-soft);
  color: var(--mt-forest);
  font-size: 0.8rem;
  line-height: 1.35;
}

.tree-registration-point-summary :deep(.v-icon) {
  flex: 0 0 auto;
  color: var(--mt-green);
}

.tree-registration-species-picker {
  width: 100%;
  min-width: 0;
}

.tree-registration-species-selection {
  display: flex;
  align-items: center;
  gap: 10px;
  overflow: hidden;
  color: var(--mt-forest);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-registration-species-dot {
  display: inline-block;
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--mt-green);
  box-shadow: 0 0 0 3px var(--mt-surface-soft);
}

.tree-registration-bar__status {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  overflow: hidden;
  padding: 12px 13px;
  border: 1px solid var(--mt-border);
  border-inline-start: 4px solid var(--mt-status-info);
  border-radius: 12px;
  background: color-mix(in srgb, var(--mt-status-info) 8%, var(--mt-surface));
  color: var(--mt-forest);
}

.tree-registration-bar__status-icon {
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--mt-status-info);
}

.tree-registration-bar__status-copy {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.tree-registration-bar__status-copy strong {
  color: var(--mt-forest);
  font-size: 0.875rem;
  font-weight: 700;
  line-height: 1.35;
}

.tree-registration-bar__status-copy span {
  color: var(--mt-text-muted);
  font-size: 0.75rem;
  line-height: 1.35;
}

.tree-registration-bar__status--success {
  border-inline-start-color: var(--mt-status-success);
  background: color-mix(in srgb, var(--mt-status-success) 9%, var(--mt-surface));
}

.tree-registration-bar__status--success .tree-registration-bar__status-icon {
  color: var(--mt-status-success);
}

.tree-registration-bar__status--warning {
  border-inline-start-color: var(--mt-status-warning);
  background: color-mix(in srgb, var(--mt-status-warning) 9%, var(--mt-surface));
}

.tree-registration-bar__status--warning .tree-registration-bar__status-icon {
  color: var(--mt-status-warning);
}

.tree-registration-bar__status--error {
  border-inline-start-color: var(--mt-status-error);
  background: color-mix(in srgb, var(--mt-status-error) 9%, var(--mt-surface));
}

.tree-registration-bar__status--error .tree-registration-bar__status-icon {
  color: var(--mt-status-error);
}

.tree-registration-bar__progress {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
}

.tree-registration-bar__actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.tree-registration-bar__actions :deep(.v-btn) {
  min-height: 48px;
  border-radius: 10px;
  color: var(--mt-forest);
  font-weight: 700;
  letter-spacing: 0;
  text-transform: none;
}

.tree-registration-bar__actions :deep(.v-btn--variant-outlined) {
  border-color: var(--mt-border);
}

.tree-registration-bar__actions :deep(.v-btn--variant-flat) {
  background: var(--mt-green);
  color: var(--mt-surface);
}

.tree-registration-bar__actions--draft :deep(.v-btn:first-child),
.tree-registration-bar__actions--draft :deep(.tree-registration-bar__center-action) {
  grid-column: 1 / -1;
}

.tree-registration-bar__actions--draft :deep(.v-btn--variant-text) {
  min-height: 44px;
}

.top-search-bar {
  top: 72px;
  box-sizing: border-box;
}

.map-area-banner {
  position: absolute;
  z-index: 1100;
  top: 128px;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 12px;
  width: min(620px, calc(100% - 120px));
  min-height: 60px;
  max-height: min(86px, 24dvh);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 8px 10px 8px 14px;
  transform: translateX(-50%);
  border: 1px solid var(--mt-border);
  border-radius: 14px;
  background: var(--mt-surface);
  color: var(--mt-forest);
  box-shadow: 0 5px 20px rgba(24, 38, 29, 0.14);
}

.map-area-banner--restore-error {
  flex-wrap: wrap;
}

.map-area-banner__copy {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.map-area-banner__restore-alert {
  box-sizing: border-box;
  flex: 1 0 100%;
  min-width: 0;
  width: 100%;
}

.map-area-banner__restore-alert :deep(.v-alert__content) {
  min-width: 0;
  width: 100%;
}

.map-area-banner__restore-content {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
  width: 100%;
}

.map-area-banner__restore-content > span {
  flex: 1 1 16rem;
  min-width: 0;
  overflow-wrap: anywhere;
  white-space: normal;
}

.map-area-banner__restore-retry {
  flex: 0 0 auto;
  min-height: 44px;
}

.map-area-banner__copy strong,
.map-area-banner__copy > span {
  overflow-wrap: anywhere;
  white-space: normal;
}

.map-area-banner__tap-instruction {
  color: var(--mt-forest) !important;
  font-weight: 700;
}

.map-area-banner__copy strong {
  font-size: 0.8rem;
  font-weight: 700;
}

.map-area-banner__copy > span {
  color: var(--mt-text-muted);
  font-size: 0.7rem;
}

.map-area-banner__ready::before,
.map-area-banner__pending::before {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 6px;
  border-radius: 50%;
  content: '';
}

.map-area-banner__ready::before {
  background: var(--mt-status-success);
}

.map-area-banner__pending::before {
  background: var(--mt-status-warning);
}

.map-area-banner__actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 2px;
}

.map-area-banner__actions :deep(.v-btn),
.map-area-banner__configure {
  min-height: 44px;
}

.map-area-banner__actions :deep(.v-btn) {
  min-width: 44px;
}

.map-area-banner__configure {
  flex: 0 0 auto;
}

.map-base-unavailable,
.soil-data-unavailable {
  position: absolute;
  z-index: 1110;
  top: 222px;
  left: 50%;
  width: min(620px, calc(100% - 120px));
  transform: translateX(-50%);
  pointer-events: none;
}

.map-base-unavailable__content {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.map-base-unavailable__content :deep(.v-btn) {
  pointer-events: auto;
}

.map-measurement-recovery {
  position: absolute;
  z-index: 1250;
  top: 76px;
  right: 16px;
  width: min(440px, calc(100% - 32px));
  box-shadow: 0 6px 24px rgba(15, 23, 42, 0.18);
}

.map-registration-live-region {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  clip-path: inset(50%);
}

.quick-tree-guided-tour {
  position: fixed;
  z-index: 3200;
  inset: 0;
  pointer-events: none;
}

.quick-tree-guided-tour__spotlight {
  position: fixed;
  z-index: 3200;
  border: 3px solid var(--mt-surface);
  border-radius: 18px;
  box-shadow:
    0 0 0 3px var(--mt-surface),
    0 0 0 6px var(--mt-green-bright),
    0 0 0 100vmax rgb(6 28 20 / 22%),
    0 0 20px color-mix(in srgb, var(--mt-green-bright) 58%, transparent);
  pointer-events: none;
  transition: left 200ms ease, top 200ms ease, width 200ms ease, height 200ms ease;
}

.quick-tree-guided-tour__spotlight--circle {
  border-radius: 50%;
}

.quick-tree-guided-tour__spotlight--secondary {
  border-radius: 14px;
  box-shadow:
    0 0 0 3px var(--mt-surface),
    0 0 0 6px var(--mt-green-bright),
    0 0 16px color-mix(in srgb, var(--mt-green-bright) 55%, transparent);
}

.quick-tree-guided-tour__popover {
  position: fixed;
  z-index: 3201;
  box-sizing: border-box;
  width: min(360px, calc(100vw - 24px));
  max-height: calc(100dvh - 24px);
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  touch-action: pan-y;
  padding: 16px 18px 6px;
  border: 1px solid var(--mt-border);
  border-radius: 20px;
  background: var(--mt-surface);
  color: var(--mt-forest);
  box-shadow: 0 18px 40px -10px rgb(0 0 0 / 45%), 0 0 0 1px rgb(0 0 0 / 6%);
  pointer-events: auto;
  transition: left 200ms ease, top 200ms ease;
}

.quick-tree-guided-tour__popover :deep(.v-btn),
.quick-tree-guided-tour__popover :deep(a) {
  pointer-events: auto;
}

.quick-tree-guided-tour__step-heading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 12px;
  text-align: center;
}

.quick-tree-guided-tour__step-heading :deep(.v-icon) {
  flex: 0 0 auto;
  color: var(--mt-green);
}

.quick-tree-guided-tour__step-heading h2 {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}

.quick-tree-guided-tour__popover--panel-header {
  border-color: var(--mt-focus);
}

.quick-tree-guided-tour__header,
.quick-tree-guided-tour__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.quick-tree-guided-tour__count {
  flex: 0 0 auto;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--mt-surface-soft);
  color: var(--mt-green);
  font-size: 0.75rem;
  font-weight: 800;
}

.quick-tree-guided-tour__header :deep(.v-btn) {
  flex: 0 0 auto;
  color: var(--mt-forest);
}

.quick-tree-guided-tour__progress {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}

.quick-tree-guided-tour__progress span {
  flex: 1;
  height: 5px;
  border-radius: 999px;
  background: var(--mt-border);
}

.quick-tree-guided-tour__progress .quick-tree-tutorial__progress-dot--active {
  background: var(--mt-green-bright);
}

.quick-tree-guided-tour__arrow {
  position: absolute;
  width: 16px;
  height: 16px;
  border-radius: 3px;
  background: var(--mt-surface);
  transform: translate(-50%, -50%) rotate(45deg);
}

.quick-tree-guided-tour__arrow--top { top: 100%; }
.quick-tree-guided-tour__arrow--bottom { top: 0; }
.quick-tree-guided-tour__arrow--left { left: 100%; }
.quick-tree-guided-tour__arrow--right { left: 0; }

.quick-tree-guided-tour__popover h2 {
  margin: 0;
  color: var(--mt-forest);
  font-size: 1.19rem;
  font-weight: 800;
  line-height: 1.2;
}

.quick-tree-guided-tour__popover p {
  margin: 6px 0 0;
  color: var(--mt-text-muted);
  font-size: 0.94rem;
  line-height: 1.5;
}

.quick-tree-guided-tour__blocked {
  display: grid;
  gap: 8px;
  margin-top: 10px;
  padding: 10px;
  border: 1px solid rgb(245 158 11 / 36%);
  border-radius: 12px;
  background: rgb(245 158 11 / 11%);
  color: var(--mt-text);
  font-size: 0.82rem;
  line-height: 1.45;
}

.quick-tree-guided-tour__popover .quick-tree-guided-tour__hint {
  margin: 4px 0 10px;
  padding: 10px;
  border-radius: 10px;
  background: var(--mt-surface-soft);
  color: var(--mt-text-muted);
  font-size: 0.82rem;
}

.quick-tree-guided-tour__practice-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 10px;
  padding: 9px 10px;
  border: 1px solid color-mix(in srgb, var(--mt-green) 28%, var(--mt-border));
  border-radius: 10px;
  background: color-mix(in srgb, var(--mt-green) 8%, var(--mt-surface));
  color: var(--mt-text);
  font-size: 0.8rem;
  font-weight: 600;
  line-height: 1.4;
}

.quick-tree-guided-tour__practice-note :deep(.v-icon) {
  flex: 0 0 auto;
  color: var(--mt-green);
}

.quick-tree-guided-tour__actions {
  justify-content: flex-end;
  margin-top: 4px;
  gap: 8px;
}

.quick-tree-guided-tour__skip {
  pointer-events: auto;
  min-height: 44px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--mt-text-muted);
  font: inherit;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
}

.quick-tree-guided-tour__popover :deep(.v-btn:focus-visible),
.quick-tree-guided-tour__skip:focus-visible {
  outline: 3px solid var(--mt-focus);
  outline-offset: 2px;
}

:global(.quick-tree-species-menu) {
  z-index: 3300 !important;
  overflow: hidden;
  border: 2px solid var(--mt-focus);
  border-radius: 12px;
  background: var(--mt-surface) !important;
  color: var(--mt-forest);
  box-shadow: 0 0 0 3px var(--mt-surface), 0 12px 30px rgb(5 22 14 / 26%);
}

:global(.quick-tree-species-menu .v-list) {
  background: var(--mt-surface);
  color: var(--mt-forest);
}

:global(.quick-tree-species-menu .v-list-item-title),
:global(.quick-tree-species-menu .v-list-item-subtitle) {
  color: var(--mt-forest);
}

@media (prefers-reduced-motion: reduce) {
  .quick-tree-guided-tour__spotlight,
  .quick-tree-guided-tour__popover {
    transition: none;
  }
}

@media (max-width: 600px) {
  .quick-tree-guided-tour__popover {
    padding: 14px 16px 6px;
  }
}

.quick-tree-tutorial__topline,
.quick-tree-tutorial__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 22px 0;
  color: var(--mt-text-muted);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.quick-tree-tutorial__illustration {
  position: relative;
  display: grid;
  width: 120px;
  height: 104px;
  place-items: center;
  margin: 24px auto 8px;
  border: 1px solid var(--mt-border);
  border-radius: 18px;
  background: var(--mt-surface-soft);
  color: var(--mt-green);
}

.quick-tree-tutorial__boundary {
  position: absolute;
  inset: 20px 16px;
  border: 2px dashed var(--mt-green);
  border-radius: 48% 38% 52% 42%;
}

.quick-tree-tutorial__pin {
  position: absolute;
  right: 25px;
  bottom: 18px;
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  border: 2px solid white;
  border-radius: 50% 50% 50% 0;
  background: var(--mt-green);
  color: white;
  font-weight: 800;
  transform: rotate(-45deg);
}

.quick-tree-tutorial__pin::first-letter {
  transform: rotate(45deg);
}

.quick-tree-tutorial__save {
  position: absolute;
  right: 8px;
  bottom: 9px;
  padding: 3px 7px;
  border-radius: 6px;
  background: var(--mt-green);
  color: white;
  font-size: 0.65rem;
  font-weight: 700;
}

.quick-tree-tutorial__title {
  justify-content: center;
  padding: 8px 24px 0;
  color: var(--mt-forest);
  font-size: 1.2rem;
  text-align: center;
  white-space: normal;
}

.quick-tree-tutorial__detail {
  max-width: 370px;
  margin: 0 auto;
  padding: 8px 24px 16px;
  color: var(--mt-text-muted);
  line-height: 1.55;
  text-align: center;
}

.quick-tree-tutorial__progress {
  display: flex;
  justify-content: center;
  gap: 7px;
  padding: 0 0 12px;
}

.quick-tree-tutorial__progress span {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--mt-border);
}

.quick-tree-tutorial__progress .quick-tree-tutorial__progress-dot--active {
  width: 20px;
  border-radius: 5px;
  background: var(--mt-green);
}

.quick-tree-tutorial__actions {
  padding: 8px 18px 18px;
  text-transform: none;
}

.tree-registration-bar :deep(.v-btn:focus-visible),
.map-tool-btn:focus-visible {
  outline: 3px solid var(--mt-focus) !important;
  outline-offset: 2px;
}

.tree-location-edit-card {
  position: absolute;
  z-index: 1101;
  top: 72px;
  left: 50%;
  width: min(420px, calc(100% - 24px));
  padding: 16px;
  transform: translateX(-50%);
  border: 1px solid #f59e0b;
  border-radius: 16px;
}

:global(.tree-registration-pin-shell) {
  background: transparent;
  border: 0;
}

:global(.tree-registration-pin) {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border: 3px solid #fff;
  border-radius: 50% 50% 50% 0;
  background: #16803c;
  color: #fff;
  font-size: 24px;
  font-weight: 800;
  box-shadow: 0 3px 12px rgba(15, 23, 42, 0.35);
  transform: rotate(-45deg);
}

:global(.tree-registration-pin--outside) {
  background: #b42318;
}

:global(.tree-registration-pin span) {
  transform: rotate(45deg);
}

.filter-toggle {
  background: rgb(255 255 255 / 96%) !important;
  backdrop-filter: blur(14px);
  border: 1px solid rgb(22 70 48 / 18%);
  border-radius: 16px !important;
  box-shadow: 0 6px 20px rgb(18 38 28 / 16%) !important;
  padding: 5px;
  height: auto !important;
}

.main-filter-bar {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.tree-origin-filter {
  display: flex;
  width: max-content;
  max-width: min(100vw - 24px, 460px);
  flex-direction: column;
  align-items: stretch;
  gap: 3px;
}

.tree-origin-filter__label {
  display: flex;
  align-items: center;
  gap: 4px;
  padding-inline: 8px;
  color: #426252;
  font-size: 0.62rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  line-height: 1.2;
  text-transform: uppercase;
}

.tree-origin-filter__legend {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 5px;
  padding-inline: 8px;
  color: #426252;
  font-size: 0.68rem;
  font-weight: 600;
}

.tree-origin-filter__badge {
  display: block;
  width: 18px;
  height: 18px;
  padding: 1px;
  border: 1px solid #fff;
  border-radius: 2px;
  background: #c1e328;
  box-shadow: 0 1px 2px rgb(0 0 0 / 32%);
  object-fit: cover;
}

.tree-origin-filter__toggle {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px;
  max-width: 100%;
  padding: 4px;
  overflow: hidden;
  border: 1px solid rgb(22 70 48 / 18%);
  border-radius: 15px !important;
  background: rgb(255 255 255 / 96%) !important;
  box-shadow: 0 6px 20px rgb(18 38 28 / 16%) !important;
  backdrop-filter: blur(14px);
}

.tree-origin-filter__toggle :deep(.v-btn) {
  min-width: 0;
  min-height: 38px;
  padding-inline: 9px;
  border-radius: 10px !important;
  color: #294c39;
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: none;
}

.tree-origin-filter__toggle :deep(.v-btn--active) {
  background: #176b45 !important;
  color: #fff !important;
  box-shadow: 0 2px 6px rgb(13 74 45 / 22%);
}

.tree-origin-filter__toggle :deep(.v-btn:not(.v-btn--active):hover) {
  background: #edf5ef !important;
}

.tree-origin-filter__toggle :deep(.v-btn:focus-visible) {
  outline: 2px solid #176b45;
  outline-offset: 2px;
}

.tree-origin-filter__short-label {
  display: none;
}

.toggle-btn {
  font-weight: 800 !important;
  font-size: 11px !important;
  letter-spacing: 0.5px !important;
  text-transform: uppercase !important;
  height: 40px !important;
  padding: 0 20px !important;
  border-radius: 20px !important;
}

.toggle-btn:not(.v-btn--active) {
  color: #294c39 !important;
}

.filter-toggle :deep(.v-btn--active) {
  border-radius: 10px !important;
  background: #176b45 !important;
  color: #fff !important;
}

@media (max-width: 768px) {
  .main-filter-bar {
    bottom: 20px;
    width: calc(100% - 40px);
  }
  .filter-toggle {
    width: 100%;
    display: flex;
  }
  .tree-origin-filter {
    width: min(100%, 420px);
    max-width: 100%;
  }
  .tree-origin-filter__toggle {
    width: 100%;
  }
  .tree-origin-filter__toggle :deep(.v-btn) {
    min-height: 38px;
    gap: 2px;
    padding-inline: 4px;
    font-size: clamp(0.62rem, 2.9vw, 0.7rem);
  }
  .tree-origin-filter__toggle :deep(.v-btn .v-icon) {
    margin-inline-end: 3px;
  }
  .tree-origin-filter__full-label {
    display: none;
  }
  .tree-origin-filter__short-label {
    display: inline;
  }
  .toggle-btn {
    flex: 1;
    padding: 0 8px !important;
    font-size: 10px !important;
  }
  .tree-registration-bar {
    max-height: min(42vh, 340px);
  }
  .tree-location-edit-card {
    top: 70px;
  }
  .map-filter-empty-card {
    bottom: 82px;
  }
}

/* ============ BOTÕES FLUTUANTES DIREITA ============ */
.floating-actions-right {
  position: absolute;
  top: 140px;
  right: 14px;
  z-index: 1001;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0;
}

/* Painel agrupado dos controles do mapa (estilo Google Maps/Mapbox) */
.map-tools-panel {
  width: 52px;
  background: var(--mt-surface);
  border-radius: 14px;
  border: 1px solid var(--mt-border);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 3px;
  overflow: visible;
}

:deep(.map-tools-panel .map-tool-btn .v-icon) {
  color: var(--mt-forest);
}

.map-tool-btn {
  width: 44px !important;
  min-width: 44px !important;
  height: 44px !important;
  min-height: 44px !important;
  border-radius: 10px !important;
}

.map-tool-btn:hover {
  background: var(--mt-surface-soft) !important;
}

/* Divisória sutil entre os botões */
.map-tool-divider {
  width: 22px;
  height: 1px;
  background: var(--mt-border);
  margin: 1px 0;
}

/* ============ SIDEBAR ============ */
.sidebar-toggle-btn {
  position: absolute;
  top: 80px;
  z-index: 1002;
  transition: left 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.map-sidebar {
  position: absolute;
  top: 88px;
  left: 14px;
  z-index: 1001;
  width: 296px;
  max-height: calc(100% - 104px);
  background: var(--mt-surface);
  border: 1px solid var(--mt-border);
  border-radius: 20px;
  box-shadow: 0 16px 44px rgba(22, 49, 32, 0.2);
  overflow-y: auto;
  overflow-x: hidden;
  transition: all 0.5s cubic-bezier(0.4, 0, 0.2, 1);
}

.map-sidebar:hover {
  box-shadow: 0 18px 48px rgba(22, 49, 32, 0.24);
}

.sidebar-backdrop {
  display: none !important; /* Removemos o backdrop escuro para desktop */
}

.sidebar-section {
  padding: 14px 16px;
}

.sidebar-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--mt-forest);
  display: flex;
  align-items: center;
  margin-bottom: 12px;
}

.sidebar-subtitle {
  font-size: 13px;
  font-weight: 600;
  color: var(--mt-forest);
  margin-bottom: 8px;
}

/* ============ STATS GRID ============ */
.stats-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.stat-card {
  background: var(--mt-surface);
  border-radius: 10px;
  padding: 10px;
  text-align: center;
  border: 2px solid var(--mt-border);
  cursor: pointer;
  transition: all 0.2s;
}

.stat-card:hover {
  border-color: var(--accent);
  transform: translateY(-1px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

.stat-number {
  font-size: 22px;
  font-weight: 800;
  color: var(--accent);
}

.stat-label {
  font-size: 11px;
  color: var(--mt-text-muted);
  font-weight: 500;
}

/* ============ FILTROS ============ */
.filter-chips {
  display: flex;
  flex-wrap: wrap;
}

/* ============ LISTA DE ÁRVORES ============ */
.tree-list-section {
  padding-bottom: 4px !important;
}

.tree-list-scroll {
  max-height: 250px;
  overflow-y: auto;
}

.tree-list-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  cursor: pointer;
  transition: background-color 0.15s;
}

.tree-list-item:hover {
  background: var(--mt-surface-soft);
}
.tree-list-item--active {
  background: var(--mt-surface-soft) !important;
}

.tree-list-item--danger {
  background: color-mix(in srgb, rgb(var(--v-theme-error)) 11%, var(--mt-surface));
}

.tree-list-icon {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  flex-shrink: 0;
}

.tree-list-info {
  flex: 1;
  min-width: 0;
}
.tree-list-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--mt-forest);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tree-list-meta {
  font-size: 11px;
  color: var(--mt-text-muted);
}
.soil-legend-scroll {
  max-height: 160px;
  overflow-y: auto;
  padding-right: 4px;
}
.soil-legend-scroll::-webkit-scrollbar {
  width: 3px;
}
.soil-legend-scroll::-webkit-scrollbar-thumb {
  background: #d7ccc8;
  border-radius: 10px;
}

/* ============ FLOATING SOIL LEGEND ============ */
.floating-soil-legend {
  position: absolute;
  top: 80px;
  left: 20px;
  z-index: 1000;
  width: 240px;
  color: var(--mt-forest);
  background: color-mix(in srgb, var(--mt-surface) 92%, transparent);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(121, 85, 72, 0.2);
  border-radius: 16px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.1);
  overflow: hidden;
  transition: all 0.3s ease;
}

.legend-header {
  background: var(--mt-surface-soft);
  padding: 10px 14px;
  font-size: 11px;
  font-weight: 800;
  color: var(--mt-forest);
  text-transform: uppercase;
  display: flex;
  align-items: center;
}

.legend-content {
  padding: 12px;
  max-height: 400px;
  overflow-y: auto;
}

.legend-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px solid rgba(0, 0, 0, 0.03);
}

.color-box {
  width: 14px;
  height: 14px;
  border-radius: 3px;
  flex-shrink: 0;
}

.item-text {
  display: flex;
  flex-direction: column;
}

.item-name {
  font-size: 11px;
  font-weight: 700;
  color: var(--mt-forest);
}

.item-impact {
  font-size: 9px;
  color: var(--mt-text-muted);
  font-weight: 600;
}

.legend-footer {
  padding: 8px;
  font-size: 9px;
  color: var(--mt-text-muted);
  text-align: center;
  background: var(--mt-surface-soft);
}

/* ============ LEGENDA ============ */
.legend-row {
  display: flex;
  align-items: center;
  margin-bottom: 4px;
}

.legend-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  margin-right: 8px;
  flex-shrink: 0;
}

.legend-line {
  width: 20px;
  border-top: 3px dashed #e53935;
  margin-right: 8px;
  flex-shrink: 0;
}

/* ============ ALERTA / BADGE ============ */
.bounds-limit-alert {
  position: absolute;
  top: 72px;
  left: 50%;
  z-index: 1001;
  width: min(620px, calc(100% - 24px));
  transform: translateX(-50%);
}

.bounds-limit-content,
.location-error-content {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.location-error-alert {
  position: absolute;
  /* Acima da barra de filtros (bottom 30px + ~48px de altura), sem sobrepor. */
  bottom: 92px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 1001;
  max-width: 360px;
  /* Fundo sólido: o tonal translúcido deixava o texto ilegível sobre o mapa. */
  background: rgb(var(--v-theme-surface)) !important;
  color: rgb(var(--v-theme-on-surface)) !important;
  border: 1px solid rgb(var(--v-theme-warning));
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
}

/* ============ ANIMAÇÕES ============ */
@keyframes pulse {
  0% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(255, 59, 59, 0.6);
  }
  50% {
    transform: scale(1.1);
    box-shadow: 0 0 14px 5px rgba(255, 59, 59, 0.25);
  }
  100% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(255, 59, 59, 0);
  }
}

@keyframes pulsePin {
  0% {
    transform: rotate(-45deg) scale(1);
    box-shadow: -2px 2px 0 0 rgba(255, 59, 59, 0.6);
  }
  50% {
    transform: rotate(-45deg) scale(1.15);
    box-shadow: -4px 4px 10px 4px rgba(255, 59, 59, 0.4);
  }
  100% {
    transform: rotate(-45deg) scale(1);
    box-shadow: -2px 2px 0 0 rgba(255, 59, 59, 0);
  }
}

@keyframes userPulse {
  0% {
    box-shadow: 0 0 0 0 rgba(25, 118, 210, 0.5);
  }
  50% {
    box-shadow: 0 0 20px 10px rgba(25, 118, 210, 0.12);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(25, 118, 210, 0);
  }
}

/* Transitions */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.slide-enter-active,
.slide-leave-active {
  transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}
.slide-enter-from,
.slide-leave-to {
  transform: translateX(-100%);
}

/* ============ OVERRIDES ============ */
:deep(.tree-icon-marker),
:deep(.user-icon-marker),
:deep(.tree-cluster-icon) {
  background: none !important;
  border: none !important;
}

:deep(.leaflet-popup-content-wrapper) {
  padding: 0 !important;
  overflow: hidden;
  border-radius: 12px !important;
  background: var(--mt-surface) !important;
  color: var(--mt-forest);
}

:deep(.leaflet-popup-content) {
  margin: 0 !important;
  width: auto !important;
}

:deep(.leaflet-popup-close-button) {
  color: var(--mt-forest) !important;
  font-size: 16px !important;
  padding: 10px 10px 0 0 !important;
}

:deep(.tree-popup .leaflet-popup-close-button) {
  color: #fff !important;
}

:deep(.tree-popup .leaflet-popup-content-wrapper) {
  border-radius: 12px;
  padding: 0;
  overflow: hidden;
}

:deep(.tree-popup .leaflet-popup-content) {
  margin: 20px;
}

:deep(.leaflet-control-zoom) {
  border: none !important;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15) !important;
  border-radius: 8px !important;
}
:deep(.leaflet-routing-container) {
  display: none !important;
}
:deep(.leaflet-control-zoom a) {
  border-radius: 0 !important;
}
:deep(.leaflet-control-zoom a:first-child) {
  border-radius: 8px 8px 0 0 !important;
}
:deep(.leaflet-control-zoom a:last-child) {
  border-radius: 0 0 8px 8px !important;
}

/* Responsive */
@media (max-width: 768px) {
  .map-sidebar {
    width: 280px;
    box-shadow: 6px 0 30px rgba(0, 0, 0, 0.2);
    top: 70px;
  }

  .top-search-bar {
    top: 124px;
    width: calc(100% - 72px);
    max-width: none;
    left: 8px;
    transform: none;
  }

  .map-area-banner {
    top: 178px;
    left: 8px;
    width: calc(100% - 72px);
    min-height: 64px;
    flex-wrap: wrap;
    gap: 0;
    padding: 8px;
    transform: none;
  }

  .map-area-banner__copy {
    flex: 1 1 100%;
    padding-right: 98px;
  }

  .map-area-banner__actions {
    position: absolute;
    top: 6px;
    right: 4px;
  }

  .map-area-banner__actions :deep(.v-btn) {
    min-width: 44px;
    padding-inline: 6px;
    font-size: 0.72rem;
  }

  .map-area-banner__configure {
    min-height: 36px;
    padding-left: 0;
    font-size: 0.7rem;
  }

  .map-base-unavailable,
  .soil-data-unavailable {
    top: 248px;
    left: 8px;
    width: calc(100% - 72px);
    transform: none;
  }

  .top-search-bar__row {
    grid-template-columns: minmax(0, 1fr);
  }

  .floating-actions-right {
    top: 130px;
    right: 8px;
  }

  .tree-registration-bar {
    position: fixed;
    inset: auto 0 0;
    width: 100vw;
    max-height: min(48vh, 430px);
    max-height: min(48dvh, 430px);
    padding: 0 16px calc(14px + env(safe-area-inset-bottom));
    transform: none;
    z-index: 1200;
    border-bottom: 0;
    border-radius: 20px 20px 0 0;
    box-shadow: 0 -8px 24px rgba(24, 38, 29, 0.18);
  }

  .tree-registration-bar--tutorial {
    max-height: min(80dvh, 560px);
  }

  .tree-registration-bar--route-active {
    top: auto;
  }

  .daily-route-map-card {
    top: 172px;
    left: 8px;
    width: calc(100% - 72px);
    padding: 10px;
    transform: none;
  }

  .tree-registration-bar__handle {
    position: sticky;
    top: 0;
    z-index: 3;
    display: grid;
    width: 100%;
    height: 24px;
    place-items: center;
    padding: 4px 0;
    border: 0;
    background: var(--mt-surface);
    cursor: pointer;
    touch-action: manipulation;
  }

  .tree-registration-bar__handle span {
    width: 40px;
    height: 4px;
    border-radius: 999px;
    background: var(--mt-border);
  }

  .tree-registration-bar__handle:focus-visible {
    outline: 3px solid var(--mt-focus);
    outline-offset: -2px;
  }

  .tree-registration-bar__header {
    top: 24px;
    grid-template-columns: 40px minmax(0, 1fr) 40px 44px;
    min-height: 64px;
    padding: 8px 0;
  }

  .tree-registration-bar__format,
  .tree-registration-bar__area {
    display: none;
  }

  .tree-registration-bar__header > :deep(.v-btn) {
    width: 48px;
    height: 48px;
  }

  .tree-registration-bar__body {
    padding-top: 12px;
  }

  .tree-registration-bar__actions :deep(.v-btn) {
    min-height: 48px;
    padding-inline: 8px;
    font-size: 0.875rem;
  }

  .tree-registration-bar--minimized {
    max-height: 100px;
    overflow: hidden;
  }

  .tree-registration-bar--minimized .tree-registration-bar__header {
    border-bottom: 0;
  }

  .sidebar-toggle-btn {
    top: 70px;
    left: 8px !important;
  }

  .location-error-alert {
    /* Barra de filtros no mobile fica em bottom 20px; o aviso sobe acima dela. */
    bottom: 78px;
    max-width: calc(100% - 24px);
  }

  .bounds-limit-alert {
    width: calc(100% - 24px);
    top: calc(env(safe-area-inset-top, 0px) + 64px);
  }

  .bounds-limit-content,
  .location-error-content {
    align-items: stretch;
    flex-direction: column;
  }

  .location-error-content .v-btn {
    align-self: flex-start;
  }

  .stats-grid {
    gap: 6px;
  }

  .stat-number {
    font-size: 18px;
  }

  .tree-list-scroll {
    max-height: 180px;
  }
}

@media (max-width: 400px) {
  .map-sidebar {
    width: 240px;
  }

  .sidebar-section {
    padding: 10px 12px;
  }

  .stat-card {
    padding: 8px 4px;
  }
}

/* Sidebar mobile backdrop */
.sidebar-backdrop {
  position: absolute;
  inset: 0;
  z-index: 1000;
  background: rgba(0, 0, 0, 0.35);
}

/* =====================================================
   ESTILOS DO NOVO MENU LATERAL v2
   Com Abas, Dashboard Flutuante e Mini Mapa
   ===================================================== */

/* ============ DASHBOARD FLUTUANTE ============ */
.floating-dashboard {
  position: absolute;
  top: 78px;
  left: 12px;
  z-index: 1001;
}

.dashboard-card {
  background: var(--mt-surface);
  border-radius: 16px;
  padding: 13px 14px;
  box-shadow: 0 12px 32px rgba(22, 49, 32, 0.2);
  border: 1px solid var(--mt-border);
  min-width: 226px;
}

.mini-stat {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 6px;
  background: rgba(var(--accent), 0.1);
  border: 1px solid rgba(var(--accent), 0.2);
  cursor: pointer;
  transition: all 0.2s ease;
}

.mini-stat:hover {
  background: rgba(var(--accent), 0.2);
  transform: translateY(-1px);
}

.mini-stat-number {
  font-size: 12px;
  font-weight: 700;
  color: var(--accent);
}

/* ============ DASHBOARD STATS ============ */
.stat-btn {
  min-width: 50px;
  height: 28px;
  padding: 0 8px !important;
  text-transform: none;
  letter-spacing: 0;
  border-radius: 6px;
}

/* ============ SIDEBAR COM ABAS ============ */
.map-sidebar--tabs {
  width: 336px;
  max-height: calc(100% - 104px);
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.sidebar-header {
  padding: 18px !important;
  color: #fff;
  background:
    radial-gradient(circle at 95% 0, rgba(197, 225, 31, 0.2), transparent 32%),
    linear-gradient(125deg, #173d2a, #2c6740);
  border-bottom: 1px solid rgba(255, 255, 255, 0.14);
}

.sidebar-header .text-grey-darken-1,
.sidebar-header .text-grey-darken-2 {
  color: rgba(255, 255, 255, 0.76) !important;
}

.sidebar-header :deep(.v-icon) {
  color: #d7ed63 !important;
}

.mobile-map-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--mt-border);
  background: var(--mt-surface);
}

.mobile-map-actions :deep(.v-btn) {
  min-width: 0;
  min-height: 48px;
  padding-inline: 4px;
  font-size: 0.68rem;
  white-space: normal;
}

.sidebar-tabs {
  background: var(--mt-surface);
}

.sidebar-tabs :deep(.v-tab) {
  text-transform: none;
  min-width: 0;
  min-height: 52px;
  padding: 8px 10px;
  font-weight: 650;
}

.sidebar-content {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  background: var(--mt-surface-soft);
  scrollbar-width: thin;
  scrollbar-color: var(--mt-border) transparent;
}

.tab-panel {
  animation: fadeIn 0.3s ease;
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* ============ CARDS E STATS ============ */
.city-stats-card {
  background: linear-gradient(135deg, var(--mt-surface), var(--mt-surface-soft));
  border-radius: 12px;
  padding: 12px;
  border: 1px solid var(--mt-border);
}

.action-buttons {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.controls-section {
  background: var(--mt-surface);
  border-radius: 12px;
  padding: 12px;
  border: 1px solid var(--mt-border);
}

.follow-control {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.follow-control__text {
  min-width: 0;
}

.follow-control__hint {
  display: block;
  margin-top: 2px;
  color: var(--mt-text-muted);
  font-size: 10px;
  line-height: 1.25;
}

/* ============ FILTROS ============ */
.filter-section {
  background: var(--mt-surface);
  border-radius: 12px;
  padding: 12px;
  border: 1px solid var(--mt-border);
}

.filter-chips-scroll {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

/* ============ LISTA DE ÁRVORES NOVA ============ */
.tree-list-header {
  padding: 8px 0;
}

.tree-list-scroll-new {
  max-height: 320px;
  overflow-y: auto;
  border-radius: 8px;
  background: var(--mt-surface);
  border: 1px solid var(--mt-border);
}

.tree-list-item-new {
  border-bottom: 1px solid var(--mt-border);
  cursor: pointer;
  transition: background 0.2s ease;
}

.tree-species-icon {
  width: 28px;
  height: 28px;
  padding: 2px;
  background: var(--mt-surface);
  border-radius: 50%;
}

.nest-icon {
  display: inline-block;
  font-size: 1.1rem;
  line-height: 1;
  vertical-align: -0.1em;
}

.tree-list-item-new:hover {
  background: var(--mt-surface-soft);
}

.tree-list-item-new:last-child {
  border-bottom: none;
}

/* ============ CONFIGURAÇÕES ============ */
.config-section {
  background: var(--mt-surface);
  border-radius: 8px;
  padding: 12px;
  border: 1px solid var(--mt-border);
}

.legend-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.legend-item {
  display: flex;
  align-items: center;
  gap: 8px;
}

.legend-dot-new {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
}

.legend-line-new {
  width: 16px;
  height: 2px;
  background: #ff3b3b;
  flex-shrink: 0;
}

.soil-legend-compact {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  margin-top: 8px;
}

.species-symbol {
  margin-right: 0.6rem;
}
.species-count-list {
  max-height: 11rem;
  overflow-y: auto;
}
.inventory-panel .config-section:first-child {
  border-top: 3px solid #247052;
}
.density-heat-legend {
  display: flex;
  align-items: center;
  gap: 7px;
  color: #647067;
  font-size: 10px;
}

.density-heat-gradient {
  flex: 1;
  height: 8px;
  border-radius: 999px;
  background: linear-gradient(90deg, #39a96b, #e5c93e, #db4242);
}

.soil-item {
  display: flex;
  align-items: center;
  gap: 6px;
}

.soil-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

/* ============ RESPONSIVO PARA NOVO MENU ============ */
@media (max-width: 768px) {
  .floating-dashboard {
    top: 180px;
    left: 8px;
  }

  .dashboard-card {
    min-width: 160px;
    padding: 8px 10px;
  }

  .stat-btn {
    min-width: 44px;
    height: 26px;
    padding: 0 6px !important;
  }

  .map-sidebar--tabs {
    width: auto;
    max-width: 420px;
    max-height: calc(100% - 142px);
    left: 8px;
    right: 8px;
    top: 70px;
    bottom: 72px;
    position: fixed;
    z-index: 1300;
  }

  .tree-registration-bar {
    max-height: min(40vh, 360px);
    max-height: min(40dvh, 360px);
  }

  .tree-registration-bar--tutorial {
    max-height: min(80vh, 560px);
    max-height: min(80dvh, 560px);
  }

  .sidebar-backdrop {
    display: block !important;
  }

  .sidebar-content {
    padding: 12px;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    max-height: none;
    min-height: 0;
    flex: 1 1 auto;
  }

  .map-sidebar--tabs {
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }

  .ai-drawer {
    width: 100vw !important;
    height: 100dvh !important;
  }

  .ai-drawer-body {
    height: auto;
    min-height: 0;
    flex: 1 1 auto;
    padding-bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  }

  .tree-list-scroll-new {
    max-height: 200px;
  }
}

@media (max-width: 400px) {
  .map-sidebar--tabs {
    width: calc(100% - 16px);
  }

  .mini-stat-number {
    font-size: 11px;
  }
}

/* ============ AI DRAWER ============ */
.ai-drawer {
  width: min(480px, 100vw) !important;
  max-width: 100vw !important;
  z-index: 2001 !important;
  background: var(--mt-surface) !important;
  color: var(--mt-ink);
}

.ai-drawer :deep(.v-navigation-drawer__content) {
  display: flex;
  min-height: 0;
  flex-direction: column;
}

.location-review-card {
  display: flex;
  max-height: min(760px, calc(100dvh - 24px));
  flex-direction: column;
  overflow: hidden;
  background: var(--mt-surface) !important;
  color: var(--mt-ink);
}

.location-review-content {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.location-review-actions {
  position: sticky;
  bottom: 0;
  flex: 0 0 auto;
  border-top: 1px solid var(--mt-border);
  background: var(--mt-surface);
  padding-bottom: max(16px, env(safe-area-inset-bottom, 0px));
}

.ai-drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  color: rgb(var(--v-theme-on-surface));
  background: rgb(var(--v-theme-surface));
}

.ai-drawer-header > .d-flex {
  min-width: 0;
  flex: 1 1 auto;
}

.ai-drawer-heading {
  min-width: 0;
  overflow-wrap: anywhere;
}

.ai-drawer-icon {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: linear-gradient(135deg, var(--mt-green), var(--mt-forest));
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.ai-drawer-title {
  font-size: clamp(20px, 5vw, 24px);
  font-weight: 800;
  color: rgb(var(--v-theme-on-surface));
  line-height: 1.15;
  margin: 0;
}

.ai-drawer-context,
.ai-drawer-common-label {
  margin: 0;
  color: var(--mt-text-muted);
  font-size: 10px;
  font-weight: 700;
  line-height: 1.25;
}

.ai-drawer-context {
  margin-bottom: 3px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.ai-drawer-scientific-name {
  display: flex;
  flex-wrap: wrap;
  gap: 3px 5px;
  margin: 3px 0 0;
  color: var(--mt-text-muted);
  font-size: 11px;
  line-height: 1.35;
}

.ai-drawer-scientific-name span {
  font-weight: 600;
}

.ai-drawer-scientific-name em {
  color: rgb(var(--v-theme-on-surface));
}

.ai-drawer-subtitle {
  font-size: 10px;
  color: var(--mt-text-muted);
  margin: 4px 0 0;
}

.ai-drawer-body {
  padding: 16px;
  overflow-y: auto;
  height: auto;
  min-height: 0;
  flex: 1 1 auto;
}

.tree-identity-edit {
  border-color: color-mix(in srgb, var(--mt-forest) 28%, var(--mt-border));
}

.tree-identity-edit__form {
  display: grid;
  gap: 12px;
}

.tree-identity-edit__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.ai-drawer-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 80px 20px;
}

.ai-drawer-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 80px 20px;
}
/* ===================================
   ESTILOS PREMIUM - SOLO
=================================== */

:deep(.soil-hex-marker) {
  position: relative;
  width: 22px;
  height: 22px;
  background: var(--marker-color);
  clip-path: polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.3);
  z-index: 2;
}

:deep(.soil-hex-inner) {
  width: 12px;
  height: 12px;
  background: white;
  opacity: 0.3;
  clip-path: polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%);
}

:deep(.soil-hex-pulse) {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: var(--marker-color);
  clip-path: polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%);
  opacity: 0.4;
  z-index: -1;
  animation: soilPulse 2s infinite;
}

@keyframes soilPulse {
  0% {
    transform: scale(1);
    opacity: 0.4;
  }
  100% {
    transform: scale(2.5);
    opacity: 0;
  }
}

:deep(.soil-glass-popup) .leaflet-popup-content-wrapper {
  background: color-mix(in srgb, var(--mt-surface) 95%, transparent);
  color: var(--mt-ink);
  backdrop-filter: blur(10px);
  border-radius: 16px;
  padding: 0;
  overflow: hidden;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.15);
}

:deep(.soil-glass-popup) .leaflet-popup-content {
  margin: 0;
}

:deep(.soil-intelligence-card) {
  padding: 0;
  font-family: 'Outfit', sans-serif;
}

:deep(.soil-card-header) {
  padding: 14px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

:deep(.species-tag) {
  font-weight: 800;
  font-size: 14px;
  color: var(--mt-ink);
}

:deep(.quality-badge) {
  font-size: 11px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 20px;
  text-transform: uppercase;
}

:deep(.soil-card-body) {
  padding: 16px;
}

:deep(.growth-prediction) {
  background: var(--mt-surface-soft);
  padding: 10px;
  border-radius: 10px;
  margin-bottom: 12px;
  display: flex;
  flex-direction: column;
}

:deep(.prediction-label) {
  font-size: 10px;
  font-weight: 600;
  color: var(--mt-text-muted);
  text-transform: uppercase;
}

:deep(.prediction-value) {
  font-size: 14px;
  font-weight: 800;
  margin-top: 2px;
}

:deep(.soil-definition) {
  font-size: 12px;
  color: var(--mt-text-muted);
  line-height: 1.5;
  margin-bottom: 16px;
}

:deep(.metrics-grid) {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 16px;
}

:deep(.metric-item) {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

:deep(.metric-header) {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 700;
  color: var(--mt-ink);
}

:deep(.metric-bar) {
  height: 6px;
  background: var(--mt-border);
  border-radius: 3px;
  overflow: hidden;
}

:deep(.bar-fill) {
  height: 100%;
  border-radius: 3px;
  transition: width 1s ease-out;
}

:deep(.footer-metrics) {
  display: flex;
  border-top: 1px solid var(--mt-border);
  padding-top: 12px;
  gap: 16px;
}

:deep(.footer-item) {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  color: var(--mt-text-muted);
}

:deep(.leaflet-popup-tip) {
  background: var(--mt-surface);
}

:deep(.leaflet-popup-content-wrapper) {
  background: var(--mt-surface);
  color: var(--mt-ink);
}

:deep(.leaflet-popup-content) {
  color: var(--mt-ink);
}

:deep(.tree-popup button:focus-visible) {
  outline: 3px solid var(--mt-focus);
  outline-offset: 2px;
}


/* Navegação cartográfica em tela ampla, com o inventário sob demanda. */
@media (min-width: 769px) {
  .map-navigation-rail {
    position: absolute;
    inset: 68px auto 0 0;
    z-index: 1205;
    display: flex;
    width: 92px;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 12px 6px;
    overflow-y: auto;
    scrollbar-width: none;
    border-right: 1px solid var(--mt-border);
    background: var(--mt-surface);
    box-shadow: 2px 0 12px rgb(20 38 29 / 8%);
  }

  .map-navigation-rail__button {
    display: flex;
    width: 78px;
    min-width: 78px;
    height: 62px;
    min-height: 62px;
    padding: 5px 3px;
    border-radius: 12px;
    color: var(--mt-forest);
    transition: background-color 160ms ease, color 160ms ease;
  }

  .map-navigation-rail__button :deep(.v-btn__content) {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    width: 100%;
    white-space: normal;
  }

  .map-navigation-rail__button :deep(.v-icon) {
    flex: 0 0 auto;
    font-size: 21px;
  }

  .map-navigation-rail .map-tool-btn {
    width: 78px !important;
    min-width: 78px !important;
    height: 62px !important;
    min-height: 62px !important;
  }

  .map-navigation-rail__label {
    display: block;
    width: 100%;
    color: inherit;
    font-size: 0.62rem;
    font-weight: 600;
    line-height: 1.05;
    overflow-wrap: anywhere;
    text-align: center;
    white-space: normal;
  }

  .map-navigation-rail__button:hover,
  .map-navigation-rail__button--active,
  .map-navigation-rail .map-tool-btn--active {
    background: var(--mt-surface-soft);
    color: var(--mt-green);
  }

  .map-navigation-rail__divider {
    width: 56px;
    margin: 2px 0 4px;
    border-color: var(--mt-border);
  }

  .map-navigation-rail__map-tools {
    display: flex;
    width: 100%;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }

  .top-search-bar {
    top: 72px;
    left: 108px;
    width: min(440px, calc(100% - 132px));
    transform: none;
    z-index: 1210;
  }

  .top-search-bar .search-input :deep(.v-field) {
    min-height: 56px;
    border: 1px solid var(--mt-border);
    border-radius: 999px;
    background: var(--mt-surface);
    box-shadow: 0 4px 16px rgb(17 33 25 / 16%);
  }

  .map-area-banner {
    top: 140px;
    left: 108px;
    width: min(440px, calc(100% - 132px));
    transform: none;
    border-radius: 16px;
    box-shadow: 0 4px 16px rgb(17 33 25 / 14%);
  }

  .map-left-panel-open .map-base-unavailable,
  .map-left-panel-open .soil-data-unavailable {
    top: 84px;
    left: calc(50% + 246px);
    width: min(620px, calc(100% - 512px));
    transform: translateX(-50%);
  }

  .map-sidebar--tabs {
    top: 236px;
    left: 108px;
    width: min(420px, calc(100% - 132px));
    max-height: calc(100% - 252px);
    border-radius: 16px;
    box-shadow: 0 8px 28px rgb(17 33 25 / 18%);
  }

  .tree-registration-bar {
    top: 236px;
    left: 108px;
    width: min(420px, calc(100% - 132px));
    max-height: min(calc(100% - 252px), 540px);
  }

  .tree-registration-bar--route-active {
    top: 300px;
  }

  .sidebar-header {
    padding: 14px 16px !important;
    border-bottom: 1px solid var(--mt-border);
    background: var(--mt-surface);
    color: var(--mt-forest);
  }

  .sidebar-header .text-grey-darken-1,
  .sidebar-header .text-grey-darken-2 {
    color: var(--mt-text-muted) !important;
  }

  .sidebar-header :deep(.v-icon) {
    color: var(--mt-green) !important;
  }

  .sidebar-tabs {
    display: none;
  }

  .sidebar-content {
    background: var(--mt-surface);
  }

  .sidebar-toggle-btn {
    display: none;
  }

  .floating-dashboard {
    top: 236px;
    left: 108px;
  }

  .dashboard-card {
    min-width: 300px;
    border-radius: 16px;
    box-shadow: 0 6px 20px rgb(17 33 25 / 16%);
  }

  .floating-actions-right {
    top: auto;
    right: 14px;
    bottom: 104px;
  }

  :deep(.leaflet-bottom.leaflet-left) {
    left: 100px;
  }
}

@media (max-width: 768px) {
  .map-navigation-rail {
    display: none;
  }

  .map-place-details {
    top: 332px;
    right: 8px;
    left: 8px;
    width: auto;
    max-height: calc(100% - 344px);
    border-radius: 18px;
  }

  .top-search-bar .search-input :deep(.v-field) {
    border: 1px solid var(--mt-border);
    border-radius: 999px;
    background: var(--mt-surface);
    box-shadow: 0 3px 12px rgb(17 33 25 / 14%);
  }

  .floating-dashboard {
    top: 270px;
  }
}

@media (max-width: 380px) {
  .map-area-banner__copy {
    padding-right: 96px;
  }

  .map-area-banner__copy .map-area-banner__tap-instruction {
    overflow: visible;
    text-overflow: clip;
    white-space: normal;
  }

  .map-area-banner__actions :deep(.v-btn:first-child) {
    width: 44px;
    min-width: 44px;
    padding-inline: 0;
  }

  .map-area-banner__actions :deep(.v-btn:first-child .v-btn__content) {
    font-size: 0;
  }

  .floating-dashboard {
    top: 284px;
  }
}

/* Controles de mapa e filtros alinhados à coluna de contexto. */
.top-search-bar__row {
  grid-template-columns: minmax(0, 1fr);
  width: 100%;
  min-width: 0;
}

.top-search-bar .search-input,
.top-search-bar .search-input :deep(.v-input__control),
.top-search-bar .search-input :deep(.v-field) {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
}

.main-filter-bar {
  top: 72px;
  right: auto;
  bottom: auto;
  left: 564px;
  width: max-content;
  max-width: calc(100% - 580px);
  transform: none;
  z-index: 1200;
}

.filter-toggle {
  display: flex;
  width: fit-content;
  max-width: 100%;
  padding: 3px;
  box-shadow: 0 4px 16px rgb(17 33 25 / 14%) !important;
}

.toggle-btn {
  min-width: 0;
  padding-inline: 12px !important;
}

.floating-actions-right {
  position: absolute;
  z-index: 1100;
}

.floating-actions-right {
  top: auto;
  right: 14px;
  bottom: 104px;
  gap: 0;
}

.map-style-preview {
  position: relative;
  display: block;
  width: 82px;
  height: 72px;
  padding: 0;
  overflow: hidden;
  border: 2px solid #fff;
  border-radius: 12px;
  background: var(--mt-surface-soft);
  color: #fff;
  box-shadow: 0 4px 16px rgb(0 0 0 / 24%);
  cursor: pointer;
  text-align: left;
}

.map-style-preview__image {
  position: absolute;
  inset: 0;
  background-position: center;
  background-size: cover;
  transition: transform 180ms ease;
}

.map-style-preview__label {
  position: absolute;
  bottom: 4px;
  left: 4px;
  z-index: 1;
  padding: 3px 5px;
  border-radius: 5px;
  background: rgb(12 20 15 / 76%);
  color: #fff;
  font-size: 0.68rem;
  font-weight: 700;
  line-height: 1;
}

.map-style-preview__attribution {
  position: absolute;
  top: 3px;
  right: 3px;
  z-index: 1;
  padding: 2px 3px;
  border-radius: 3px;
  background: rgb(12 20 15 / 58%);
  color: #fff;
  max-width: calc(100% - 8px);
  font-size: 0.38rem;
  line-height: 1.1;
  text-align: right;
}

.map-style-preview:hover .map-style-preview__image {
  transform: scale(1.06);
}

.map-style-preview:focus-visible {
  outline: 3px solid var(--mt-focus);
  outline-offset: 2px;
}

.map-sidebar--tabs {
  top: 236px;
  max-height: calc(100% - 252px);
}

.top-search-bar__row {
  position: relative;
}

.map-search-history {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  z-index: 1225;
  width: 100%;
  max-height: min(62vh, 520px);
  overflow: auto;
  border: 1px solid var(--mt-border);
  border-radius: 18px;
  background: var(--mt-surface);
  color: var(--mt-ink);
  box-shadow: 0 12px 32px rgb(17 33 25 / 20%);
}

.map-search-history__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--mt-border);
  font-size: 0.95rem;
}

.map-search-history__group {
  padding: 10px 0;
}

.map-search-history__group + .map-search-history__group {
  border-top: 1px solid var(--mt-border);
}

.map-search-history__group > p {
  margin: 0;
  padding: 4px 16px 8px;
  color: var(--mt-text-muted);
  font-size: 0.76rem;
  font-weight: 700;
}

.map-search-history__item {
  display: grid;
  width: 100%;
  min-height: 62px;
  grid-template-columns: 28px minmax(0, 1fr) 22px;
  align-items: center;
  gap: 10px;
  padding: 8px 16px;
  color: var(--mt-ink);
  text-align: left;
}

.map-search-history__item:hover,
.map-search-history__item:focus-visible {
  background: var(--mt-surface-soft);
}

.map-search-history__item:focus-visible {
  outline: 2px solid var(--mt-focus);
  outline-offset: -2px;
}

.map-search-history__item > span,
.map-place-details__nearby button > span:nth-child(2) {
  min-width: 0;
}

.map-search-history__item strong,
.map-search-history__item small,
.map-place-details__nearby button strong,
.map-place-details__nearby button small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.map-search-history__item strong,
.map-place-details__nearby button strong {
  font-size: 0.84rem;
  font-weight: 600;
}

.map-search-history__item small,
.map-place-details__nearby button small {
  margin-top: 2px;
  color: var(--mt-text-muted);
  font-size: 0.74rem;
}

.map-place-details {
  position: absolute;
  top: 140px;
  right: 16px;
  z-index: 1218;
  width: min(390px, calc(100% - 128px));
  max-height: calc(100% - 156px);
  overflow-y: auto;
  border: 1px solid var(--mt-border);
  border-radius: 20px;
  background: var(--mt-surface);
  color: var(--mt-ink);
  box-shadow: 0 16px 42px rgb(17 33 25 / 23%);
}

.map-place-details__header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 14px 12px 16px;
}

.map-place-details__title-icon {
  display: grid;
  width: 42px;
  height: 42px;
  flex: none;
  place-items: center;
  border-radius: 14px;
  background: color-mix(in srgb, var(--mt-green) 12%, var(--mt-surface));
  color: var(--mt-green);
}

.map-place-details__title-copy {
  min-width: 0;
  flex: 1;
}

.map-place-details__title-copy h2 {
  margin: 0;
  overflow-wrap: anywhere;
  color: var(--mt-forest);
  font-size: 1.05rem;
  line-height: 1.25;
}

.map-place-details__title-copy span {
  display: block;
  margin-top: 3px;
  color: var(--mt-text-muted);
  font-size: 0.78rem;
}

.map-place-details__preview {
  position: relative;
  display: flex;
  min-height: 112px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  overflow: hidden;
  background-color: color-mix(in srgb, var(--mt-green) 9%, var(--mt-surface));
  background-image: linear-gradient(32deg, transparent 46%, color-mix(in srgb, var(--mt-green) 16%, transparent) 47% 52%, transparent 53%), linear-gradient(138deg, transparent 46%, color-mix(in srgb, var(--mt-border) 80%, transparent) 47% 52%, transparent 53%);
  color: var(--mt-green);
}

.map-place-details__preview span {
  color: var(--mt-forest);
  font-size: 0.74rem;
  font-weight: 600;
}

.map-place-details__road {
  position: absolute;
  width: 150%;
  height: 8px;
  border-block: 1px solid var(--mt-border);
  background: var(--mt-surface);
  opacity: 0.8;
}

.map-place-details__road--one {
  transform: rotate(-15deg);
}

.map-place-details__road--two {
  transform: rotate(22deg);
}

.map-place-details__preview :deep(.v-icon),
.map-place-details__preview span {
  position: relative;
  z-index: 1;
}

.map-place-details__address {
  margin: 0;
  padding: 14px 16px;
  border-bottom: 1px solid var(--mt-border);
  color: var(--mt-ink);
  font-size: 0.84rem;
  line-height: 1.45;
}

.map-place-details__actions {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 2px;
  padding: 8px 6px;
  border-bottom: 1px solid var(--mt-border);
}

.map-place-details__actions :deep(.v-btn),
.tree-map-quick-actions :deep(.v-btn) {
  min-width: 0;
  min-height: 62px;
  padding: 5px 2px;
  color: var(--mt-forest);
  font-size: 0.67rem;
  text-transform: none;
}

.map-place-details__actions :deep(.v-btn__content),
.tree-map-quick-actions :deep(.v-btn__content) {
  gap: 4px;
  white-space: normal;
}

.map-place-details__actions :deep(.v-btn .v-icon),
.tree-map-quick-actions :deep(.v-btn .v-icon) {
  color: var(--mt-green);
}

.map-place-details__actions :deep(.v-btn:focus-visible),
.tree-map-quick-actions :deep(.v-btn:focus-visible) {
  outline: 2px solid var(--mt-focus);
  outline-offset: -2px;
}

.map-place-details__nearby {
  padding: 12px 16px;
  border-bottom: 1px solid var(--mt-border);
}

.map-place-details__nearby > strong {
  display: block;
  margin-bottom: 6px;
  color: var(--mt-forest);
  font-size: 0.82rem;
}

.map-place-details__nearby > p {
  margin: 6px 0 0;
  color: var(--mt-text-muted);
  font-size: 0.78rem;
}

.map-place-details__nearby button {
  display: grid;
  width: 100%;
  grid-template-columns: 30px minmax(0, 1fr) 20px;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  color: var(--mt-ink);
  text-align: left;
}

.map-place-details__nearby button + button {
  border-top: 1px solid var(--mt-border);
}

.map-place-details__nearby button:focus-visible {
  outline: 2px solid var(--mt-focus);
  outline-offset: -2px;
}

.map-place-details__nearby-icon {
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  border-radius: 50%;
  background: var(--mt-surface-soft);
  font-size: 1rem;
}

.map-place-details__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 12px 8px 16px;
  color: var(--mt-text-muted);
  font-size: 0.69rem;
  font-variant-numeric: tabular-nums;
}

.tree-map-quick-actions {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin-bottom: 12px;
  padding: 4px;
  border: 1px solid var(--mt-border);
  border-radius: 14px;
  background: var(--mt-surface);
}

:deep(.map-place-marker__pin) {
  display: grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border: 3px solid #fff;
  border-radius: 50% 50% 50% 0;
  background: var(--mt-green);
  box-shadow: 0 2px 8px rgb(0 0 0 / 34%);
  transform: rotate(-45deg);
}

:deep(.map-place-marker__pin span) {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #fff;
}

.tree-registration-bar {
  top: 236px;
}

.tree-registration-bar--route-active {
  top: 300px;
}

.soil-layer-state {
  padding: 10px;
  border: 1px solid var(--mt-border);
  border-radius: 10px;
  background: var(--mt-surface);
  color: var(--mt-text-muted);
}

.soil-layer-toggle {
  color: var(--mt-ink);
}

.soil-layer-toggle--active {
  border: 1px solid color-mix(in srgb, rgb(var(--v-theme-primary)) 70%, var(--mt-border));
  color: rgb(var(--v-theme-primary));
}

:deep(.leaflet-tooltip.soil-tooltip) {
  border: 1px solid var(--mt-border);
  border-radius: 8px;
  background: var(--mt-surface-soft);
  color: var(--mt-ink);
  font-weight: 700;
}

:deep(.soil-glass-popup) .leaflet-popup-tip {
  background: var(--mt-surface);
}

.soil-layer-count {
  grid-column: 1 / -1;
  padding-top: 4px;
  color: var(--mt-text-muted);
  font-size: 0.72rem;
}

@media (max-width: 768px) {
  .map-measurement-recovery {
    top: 132px;
    right: 8px;
    left: 8px;
    width: auto;
  }

  .tree-registration-bar {
    top: auto;
    bottom: 0;
  }

  .map-place-details {
    top: 332px;
    right: 8px;
    left: 8px;
    width: auto;
    max-height: calc(100% - 344px);
  }

  .tree-registration-bar--route-active {
    top: auto;
  }

  .tree-registration-bar__header {
    padding-right: 0;
    grid-template-columns: 40px minmax(0, 1fr) 48px auto;
  }

  .tree-registration-bar__header > :deep(.tree-registration-bar__exit) {
    grid-column: 4;
    min-width: 84px;
    height: 40px;
  }

  .map-base-unavailable,
  .soil-data-unavailable {
    top: 340px;
    left: 8px;
    width: calc(100% - 16px);
    transform: none;
  }

  .top-search-bar {
    top: 124px;
    left: 8px;
    width: calc(100% - 16px);
  }

  .map-area-banner {
    top: 242px;
    left: 8px;
    width: calc(100% - 16px);
  }

  .main-filter-bar {
    top: 186px;
    left: 8px;
    width: calc(100% - 16px);
    max-width: none;
  }

  .filter-toggle {
    width: 100%;
  }

  .main-filter-bar,
  .filter-toggle {
    max-width: 100%;
  }

  .toggle-btn {
    flex: 1 1 0;
    padding-inline: 4px !important;
    font-size: 0.62rem !important;
    letter-spacing: 0 !important;
    white-space: nowrap;
  }

  .toggle-btn :deep(.v-icon) {
    margin-inline-end: 3px !important;
  }

  .floating-actions-right {
    right: 8px;
    bottom: calc(96px + env(safe-area-inset-bottom, 0px));
  }
}

@media (max-width: 380px) {
  .map-area-banner {
    top: 248px;
  }
}

@media (min-width: 769px) and (max-width: 1100px) {
  .top-search-bar {
    width: min(340px, calc(100% - 132px));
  }

  .main-filter-bar {
    left: 460px;
    width: fit-content;
    max-width: calc(100% - 476px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .map-navigation-rail__button {
    transition: none;
  }
}

/* Quadro cartográfico inspirado na referência enviada, sem trocar marcadores. */
@media (min-width: 769px) {
  .map-root {
    border-radius: 0;
  }

  #pruning-map-container {
    border-radius: inherit;
  }

  .map-navigation-rail {
    inset: 190px auto auto 16px;
    width: 76px;
    max-height: calc(100% - 210px);
    gap: 2px;
    padding: 6px 4px;
    border: 1px solid var(--mt-border);
    border-radius: 17px;
    box-shadow: 0 5px 18px rgb(17 33 25 / 14%);
  }

  .map-navigation-rail__button,
  .map-navigation-rail .map-tool-btn {
    width: 64px !important;
    min-width: 64px !important;
    height: 48px !important;
    min-height: 48px !important;
    padding: 2px 1px;
  }

  .map-navigation-rail__button :deep(.v-icon) {
    font-size: 18px;
  }

  .map-navigation-rail__label {
    font-size: 0.56rem;
    line-height: 1;
  }

  .map-navigation-rail__map-tools {
    gap: 2px;
  }

  .map-navigation-rail__divider {
    width: 44px;
    margin: 0;
  }

  .map-navigation-rail [data-testid='map-import-csv'] {
    display: none;
  }

  .top-search-bar {
    top: 20px;
    left: 24px;
    width: min(320px, calc(100% - 420px));
  }

  .map-area-banner {
    top: 84px;
    left: 24px;
    width: min(320px, calc(100% - 48px));
  }

  .main-filter-bar {
    top: 20px;
    left: 360px;
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 8px;
    max-width: calc(100% - 380px);
  }

  .tree-origin-filter {
    flex-direction: row;
    align-items: center;
    gap: 6px;
  }

  .tree-origin-filter__label {
    display: none;
  }

  .map-sidebar--tabs {
    top: 154px;
    left: 104px;
    max-height: calc(100% - 170px);
    border-radius: 17px;
  }

  .floating-actions-right {
    right: 18px;
    bottom: 36px;
  }

  :deep(.leaflet-control-zoom) {
    margin-bottom: 112px !important;
  }
}

@media (min-width: 769px) and (max-width: 1100px) {
  .top-search-bar {
    width: min(250px, calc(100% - 330px));
  }

  .map-area-banner {
    width: min(250px, calc(100% - 48px));
  }

  .main-filter-bar {
    left: 292px;
    flex-wrap: wrap;
    max-width: calc(100% - 312px);
  }
}

@media (max-width: 768px) {
  .map-root {
    border-radius: 0;
  }

  .top-search-bar {
    top: 12px;
    left: 10px;
    width: calc(100% - 20px);
    transform: none;
  }

  .map-area-banner {
    top: 78px;
    left: 10px;
    width: calc(100% - 20px);
  }

  .main-filter-bar {
    top: 190px;
    left: 10px;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    width: calc(100% - 20px);
    max-width: none;
    transform: none;
  }

  .tree-origin-filter {
    width: 100%;
    max-width: 100%;
    gap: 3px;
  }

  .tree-origin-filter__label,
  .tree-origin-filter__legend {
    display: none;
  }

  .tree-origin-filter__toggle {
    width: 100%;
    padding: 3px;
  }

  .tree-origin-filter__toggle :deep(.v-btn),
  .filter-toggle :deep(.v-btn) {
    min-height: 36px;
  }

  .map-mobile-bottom-nav {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 1250;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    min-height: calc(70px + env(safe-area-inset-bottom, 0px));
    padding: 6px 8px calc(6px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--mt-border);
    background: color-mix(in srgb, var(--mt-surface) 96%, transparent);
    box-shadow: 0 -4px 18px rgb(17 33 25 / 10%);
    backdrop-filter: blur(12px);
  }

  .map-mobile-bottom-nav__item {
    display: flex;
    min-width: 0;
    min-height: 54px;
    flex-direction: column;
    gap: 3px;
    border-radius: 12px;
    color: var(--mt-text-muted);
    font-size: 0.68rem;
    font-weight: 600;
    line-height: 1.1;
    text-transform: none;
  }

  .map-mobile-bottom-nav__item :deep(.v-btn__content) {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .map-mobile-bottom-nav__item :deep(.v-icon) {
    font-size: 21px;
  }

  .map-mobile-bottom-nav__item[aria-pressed='true'] {
    color: var(--mt-green);
    background: var(--mt-surface-soft);
  }

  .floating-actions-right {
    top: auto;
    right: 12px;
    bottom: calc(84px + env(safe-area-inset-bottom, 0px));
  }

  :deep(.leaflet-control-zoom) {
    margin-bottom: 112px !important;
  }

  :deep(.leaflet-bottom.leaflet-right) {
    bottom: calc(78px + env(safe-area-inset-bottom, 0px));
    right: 8px;
  }

  :deep(.leaflet-bottom.leaflet-left) {
    bottom: calc(78px + env(safe-area-inset-bottom, 0px));
    left: 8px;
  }
}

/* Correções de encaixe e contraste identificadas na captura do mapa. */
.map-area-banner__copy strong,
.map-area-banner__copy > span {
  overflow: visible;
  overflow-wrap: break-word;
  text-overflow: clip;
  white-space: normal;
}

.map-area-banner__copy {
  min-width: 0;
}

.map-area-banner__actions {
  flex: 0 0 auto;
}

.tree-origin-filter {
  min-width: 0;
  max-width: none;
}

.tree-origin-filter__toggle {
  min-width: 0;
  border-color: var(--mt-border);
  background: var(--mt-surface) !important;
  box-shadow: 0 4px 16px rgb(17 33 25 / 14%);
}

.tree-origin-filter__toggle :deep(.v-btn) {
  color: var(--mt-forest) !important;
  white-space: nowrap;
}

.tree-origin-filter__toggle :deep(.v-btn--active) {
  background: var(--mt-status-success) !important;
  color: var(--mt-surface) !important;
}

.tree-origin-filter__toggle :deep(.v-btn:not(.v-btn--active):hover) {
  background: var(--mt-surface-soft) !important;
}

.filter-toggle {
  border-color: var(--mt-border);
  background: var(--mt-surface) !important;
}

.filter-toggle :deep(.v-btn:not(.v-btn--active)) {
  background: transparent !important;
  color: var(--mt-forest) !important;
}

.filter-toggle :deep(.v-btn--active) {
  background: var(--mt-status-success) !important;
  color: var(--mt-surface) !important;
}

@media (min-width: 769px) {
  .map-area-banner {
    width: min(390px, calc(100% - 48px));
    min-height: 64px;
    align-items: center;
    padding: 9px 10px 9px 14px;
  }

  .map-area-banner__tap-instruction {
    display: none;
  }

  .map-navigation-rail__label {
    width: auto;
    max-width: 100%;
    overflow-wrap: normal;
    letter-spacing: 0 !important;
    text-transform: none !important;
  }

  .tree-origin-filter__toggle {
    width: max-content;
    max-width: 100%;
    grid-template-columns: repeat(3, max-content);
    overflow: visible;
  }

  .tree-origin-filter__legend {
    display: none;
  }
}

@media (min-width: 769px) and (max-width: 1100px) {
  .map-area-banner {
    width: min(300px, calc(100% - 48px));
  }

  .tree-origin-filter__toggle {
    width: 100%;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    overflow: hidden;
  }
}

@media (max-width: 768px) {
  .map-area-banner__copy {
    overflow: visible;
  }

  .tree-origin-filter__toggle {
    width: 100%;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    overflow: hidden;
  }

  .filter-toggle {
    box-shadow: 0 4px 14px rgb(17 33 25 / 12%) !important;
  }
}

</style>

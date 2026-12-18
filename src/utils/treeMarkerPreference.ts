import { computed, onMounted, onUnmounted, ref, watch, type ComputedRef } from 'vue'
import { isTreeMarkerSize, type TreeMarkerSize } from '@/utils/speciesDisplay'

const STORAGE_PREFIX = 'maptree:tree-marker-size:v1:'
const SYNC_EVENT = 'maptree:tree-marker-size-change'
const DEFAULT_SIZE: TreeMarkerSize = 'medium'

interface SizeChangeDetail {
  scope: string
  size: TreeMarkerSize
}

function getScope(userId: string | null | undefined): string {
  return userId ? `user:${userId}` : 'session'
}

function readSize(userId: string | null | undefined): TreeMarkerSize {
  if (!userId || typeof window === 'undefined') return DEFAULT_SIZE
  try {
    const stored = window.localStorage.getItem(`${STORAGE_PREFIX}${encodeURIComponent(userId)}`)
    return isTreeMarkerSize(stored) ? stored : DEFAULT_SIZE
  } catch {
    return DEFAULT_SIZE
  }
}

export function useTreeMarkerPreference(userId: ComputedRef<string | null | undefined>) {
  const size = ref<TreeMarkerSize>(DEFAULT_SIZE)
  const scope = computed(() => getScope(userId.value))

  const restoreScope = () => {
    size.value = readSize(userId.value)
  }
  watch(scope, restoreScope, { immediate: true, flush: 'sync' })

  const syncChange = (event: Event) => {
    const detail = (event as CustomEvent<SizeChangeDetail>).detail
    if (detail?.scope === scope.value && isTreeMarkerSize(detail.size)) size.value = detail.size
  }
  const syncStorage = (event: StorageEvent) => {
    if (event.key === `${STORAGE_PREFIX}${encodeURIComponent(userId.value || '')}`) {
      restoreScope()
    }
  }

  onMounted(() => {
    window.addEventListener(SYNC_EVENT, syncChange)
    window.addEventListener('storage', syncStorage)
  })
  onUnmounted(() => {
    window.removeEventListener(SYNC_EVENT, syncChange)
    window.removeEventListener('storage', syncStorage)
  })

  const setSize = (value: unknown) => {
    const nextSize = isTreeMarkerSize(value) ? value : DEFAULT_SIZE
    size.value = nextSize
    if (userId.value && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          `${STORAGE_PREFIX}${encodeURIComponent(userId.value)}`,
          nextSize,
        )
      } catch {
        // A escolha em memória continua ativa enquanto o navegador bloquear o armazenamento.
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent<SizeChangeDetail>(SYNC_EVENT, {
        detail: { scope: scope.value, size: nextSize },
      }))
    }
  }

  return { size, setSize }
}

export function treeMarkerPreferenceStorageKey(userId: string): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(userId)}`
}

import { ref } from 'vue'

type TrackableRequest = object & { __mapTreeGlobalLoading?: boolean }

const SHOW_DELAY_MS = 350
const HIDE_DELAY_MS = 140

let activeRequests = 0
let showTimer: ReturnType<typeof setTimeout> | null = null
let hideTimer: ReturnType<typeof setTimeout> | null = null

export const isGlobalApiLoading = ref(false)

export function beginGlobalApiRequest(config: object): void {
  const request = config as TrackableRequest
  if (request.__mapTreeGlobalLoading) return

  request.__mapTreeGlobalLoading = true
  activeRequests += 1

  if (hideTimer) {
    clearTimeout(hideTimer)
    hideTimer = null
  }

  if (activeRequests === 1 && !isGlobalApiLoading.value) {
    showTimer = setTimeout(() => {
      showTimer = null
      if (activeRequests > 0) isGlobalApiLoading.value = true
    }, SHOW_DELAY_MS)
  }
}

export function finishGlobalApiRequest(config: unknown): void {
  if (!config || typeof config !== 'object') return

  const request = config as TrackableRequest
  if (!request.__mapTreeGlobalLoading) return

  delete request.__mapTreeGlobalLoading
  activeRequests = Math.max(0, activeRequests - 1)

  if (activeRequests > 0) return

  if (showTimer) {
    clearTimeout(showTimer)
    showTimer = null
  }

  if (!isGlobalApiLoading.value) return

  hideTimer = setTimeout(() => {
    hideTimer = null
    if (activeRequests === 0) isGlobalApiLoading.value = false
  }, HIDE_DELAY_MS)
}

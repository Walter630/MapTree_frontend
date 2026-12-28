<script setup lang="ts">
import { computed, provide, watch } from 'vue'
import { RouterView } from 'vue-router'
import { useAppStore } from '@/stores/app'
import {
  mapProfileRestoreKey,
  mapTreeSelectionRestoreKey,
  type MapTreeSelectionRestoreController,
  type MapTreeSelectionRestoreIntent,
} from '@/components/routing/mapTreeSelectionRestore'

const appStore = useAppStore()
const mapCacheKey = computed(() => {
  const user = appStore.user
  return `map:${user?.id || 'no-user'}`
})

let sessionVersion = 0
let nextIntentId = 0
let pendingIntent: MapTreeSelectionRestoreIntent | null = null

const isCurrentIntent = (intent: MapTreeSelectionRestoreIntent) =>
  pendingIntent?.id === intent.id &&
  intent.sessionVersion === sessionVersion &&
  appStore.user?.id === intent.userId &&
  mapProfileRestoreKey(appStore.user) === intent.targetProfileKey

const selectionRestoreController: MapTreeSelectionRestoreController = {
  capture: ({
    userId,
    treeId,
    targetProfileKey,
  }: {
    userId: string
    treeId: string
    targetProfileKey: string
  }) => {
    if (!userId || appStore.user?.id !== userId || !treeId) {
      pendingIntent = null
      return null
    }
    pendingIntent = {
      id: ++nextIntentId,
      sessionVersion,
      userId,
      treeId,
      targetProfileKey,
    }
    return pendingIntent
  },
  getPending: () => {
    if (!pendingIntent || !isCurrentIntent(pendingIntent)) {
      pendingIntent = null
      return null
    }
    return pendingIntent
  },
  isCurrent: isCurrentIntent,
  complete: (intent: MapTreeSelectionRestoreIntent) => {
    if (pendingIntent?.id === intent.id) pendingIntent = null
  },
  cancel: (intent?: MapTreeSelectionRestoreIntent) => {
    if (!intent || pendingIntent?.id === intent.id) pendingIntent = null
  },
}

provide(mapTreeSelectionRestoreKey, selectionRestoreController)

watch(
  () => appStore.user?.id,
  () => {
    sessionVersion += 1
    pendingIntent = null
  },
  { flush: 'sync' },
)

const isProfileMapRoute = (name: string | symbol | null | undefined) =>
  name === 'Map' || name === 'ManagerMap' || name === 'AdminMap'
</script>

<template>
  <RouterView v-slot="{ Component, route }">
    <KeepAlive :include="['MapPage']" :max="1">
      <component
        :is="Component"
        :key="isProfileMapRoute(route.name) ? mapCacheKey : `${String(route.name || route.path)}`"
      />
    </KeepAlive>
  </RouterView>
</template>

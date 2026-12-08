<script setup lang="ts">
import { computed } from 'vue'
import { RouterView } from 'vue-router'
import { useAppStore } from '@/stores/app'

const appStore = useAppStore()
const mapCacheKey = computed(() => {
  const user = appStore.user
  const organizationId = user?.organization?.id || user?.organizationId || 'no-organization'
  return `map:${user?.id || 'no-user'}:${organizationId}:${user?.role || 'no-profile'}`
})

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

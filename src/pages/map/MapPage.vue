<script lang="ts">
import { defineComponent } from 'vue'
import PruningMap from '@/components/functions/MapsView/PruningMap.vue'

export default defineComponent({
  name: 'MapPage',
  components: { PruningMap },
})
</script>

<template>
  <div class="full-map-page">
    <PruningMap />
  </div>
</template>

<style scoped>
.full-map-page {
  position: fixed;
  inset: 0 0 auto;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  padding: 0;
  margin: 0;
  overflow: hidden;
}

/* Remove padding do v-main para esta página */
:deep(.v-main) {
  padding-top: 0 !important;
  padding-bottom: 0 !important;
}
</style>

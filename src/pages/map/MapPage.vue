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
  inset: 68px 0 0;
  width: auto;
  height: auto;
  padding: 0;
  margin: 0;
  overflow: hidden;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

/* Remove padding do v-main para esta página */
:deep(.v-main) {
  padding-top: 0 !important;
  padding-bottom: 0 !important;
  background: var(--mt-surface-soft) !important;
}

@media (max-width: 768px) {
  .full-map-page {
    inset: 64px 0 0;
  }
}
</style>

<script lang="ts">
import { defineComponent } from 'vue'
import ProfileRouterOutlet from '@/components/routing/ProfileRouterOutlet.vue'

export default defineComponent({
  name: 'UserPage',
  components: { ProfileRouterOutlet },
})
</script>

<template>
  <ProfileRouterOutlet />
</template>

<style scoped></style>

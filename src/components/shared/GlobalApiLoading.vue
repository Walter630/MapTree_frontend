<template>
  <Transition name="global-api-loading">
    <div v-if="isGlobalApiLoading" class="global-api-loading" role="status" aria-live="polite">
      <span class="global-api-loading__track" aria-hidden="true">
        <span class="global-api-loading__indicator" />
      </span>
      <span class="global-api-loading__sr-only">Carregando dados da página…</span>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { isGlobalApiLoading } from '@/utils/globalApiLoading'
</script>

<style scoped>
.global-api-loading {
  position: fixed;
  inset: 0 0 auto;
  z-index: 10000;
  height: 4px;
  overflow: hidden;
  pointer-events: none;
  background: color-mix(in srgb, var(--mt-green) 16%, transparent);
}

.global-api-loading__track {
  position: absolute;
  inset: 0;
  overflow: hidden;
}

.global-api-loading__indicator {
  position: absolute;
  inset: 0 auto 0 0;
  width: 35%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--mt-green), var(--mt-lime));
  box-shadow: 0 0 10px color-mix(in srgb, var(--mt-green) 45%, transparent);
  animation: global-api-loading-progress 1.2s ease-in-out infinite;
}

.global-api-loading__sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.global-api-loading-enter-active,
.global-api-loading-leave-active {
  transition: opacity 140ms ease;
}

.global-api-loading-leave-to {
  opacity: 0;
}

@keyframes global-api-loading-progress {
  from {
    transform: translateX(-110%);
  }

  to {
    transform: translateX(320%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .global-api-loading-enter-active,
  .global-api-loading-leave-active {
    transition: none;
  }

  .global-api-loading__indicator {
    width: 100%;
    animation: none;
  }
}
</style>

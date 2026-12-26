<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { isMunicipalityGeometry, type MunicipalityGeometry } from '@/utils/municipalityGeometry'

interface StateOption {
  id: number
  sigla: string
  nome: string
}

interface MunicipalityOption {
  id: number
  nome: string
}

export interface AdminMunicipalitySelection {
  code: string
  name: string
  uf: string
  geometry: MunicipalityGeometry
}

const { compact } = withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
const emit = defineEmits<{
  'update:municipality': [value: AdminMunicipalitySelection | null]
}>()

const states = ref<StateOption[]>([])
const municipalities = ref<MunicipalityOption[]>([])
const stateCode = ref('')
const municipalityCode = ref('')
const loadingStates = ref(false)
const loadingMunicipalities = ref(false)
const loadingGeometry = ref(false)
const error = ref('')

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error('O serviço do IBGE não respondeu. Tente novamente.')
  return response.json() as Promise<T>
}

onMounted(async () => {
  loadingStates.value = true
  error.value = ''
  try {
    states.value = await fetchJson<StateOption[]>(
      'https://servicodados.ibge.gov.br/api/v1/localidades/estados?orderBy=nome',
    )
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Não foi possível carregar as UFs do IBGE.'
  } finally {
    loadingStates.value = false
  }
})

watch(stateCode, async (uf) => {
  municipalityCode.value = ''
  municipalities.value = []
  emit('update:municipality', null)
  if (!uf) return
  loadingMunicipalities.value = true
  error.value = ''
  try {
    municipalities.value = await fetchJson<MunicipalityOption[]>(
      `https://servicodados.ibge.gov.br/api/v1/localidades/estados/${encodeURIComponent(uf)}/municipios?orderBy=nome`,
    )
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Não foi possível carregar os municípios do IBGE.'
  } finally {
    loadingMunicipalities.value = false
  }
})

watch(municipalityCode, async (code) => {
  emit('update:municipality', null)
  const municipality = municipalities.value.find((item) => String(item.id) === code)
  if (!code || !municipality || !stateCode.value) return
  loadingGeometry.value = true
  error.value = ''
  try {
    const result = await fetchJson<{ features?: Array<{ geometry?: unknown; properties?: Record<string, unknown> }> }>(
      `https://servicodados.ibge.gov.br/api/v3/malhas/municipios/${encodeURIComponent(code)}?formato=application/vnd.geo+json&qualidade=maxima`,
    )
    const geometry = result.features?.[0]?.geometry
    if (!isMunicipalityGeometry(geometry)) {
      throw new Error('O IBGE não retornou um limite municipal válido para este código.')
    }
    emit('update:municipality', {
      code,
      name: municipality.nome,
      uf: stateCode.value,
      geometry,
    })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Não foi possível carregar o limite municipal do IBGE.'
  } finally {
    loadingGeometry.value = false
  }
})
</script>

<template>
  <section class="admin-municipality-picker" :class="{ 'admin-municipality-picker--compact': compact }" aria-label="Município da Base MapTree">
    <div class="admin-municipality-picker__fields">
      <v-select
        v-model="stateCode"
        :items="states.map(({ sigla, nome }) => ({ title: `${nome} / ${sigla}`, value: sigla }))"
        label="Estado (UF) *"
        variant="outlined"
        :density="compact ? 'compact' : 'comfortable'"
        :loading="loadingStates"
        :disabled="loadingStates || loadingGeometry"
        data-testid="admin-tree-municipality-uf"
        autocomplete="off"
      />
      <v-select
        v-model="municipalityCode"
        :items="municipalities.map(({ id, nome }) => ({ title: nome, value: String(id) }))"
        label="Município IBGE *"
        variant="outlined"
        :density="compact ? 'compact' : 'comfortable'"
        :loading="loadingMunicipalities || loadingGeometry"
        :disabled="!stateCode || loadingMunicipalities || loadingGeometry"
        data-testid="admin-tree-municipality-code"
        autocomplete="off"
      />
    </div>
    <p v-if="municipalityCode && !loadingGeometry && !error" class="admin-municipality-picker__code" role="status">
      Código IBGE: {{ municipalityCode }} · o ponto será validado dentro deste município.
    </p>
    <p v-if="loadingGeometry" class="admin-municipality-picker__message" role="status">Carregando limite oficial do IBGE…</p>
    <p v-if="error" class="admin-municipality-picker__error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.admin-municipality-picker { display: grid; gap: 4px; }
.admin-municipality-picker__fields { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr); gap: 12px; }
.admin-municipality-picker__code, .admin-municipality-picker__message, .admin-municipality-picker__error { margin: 0; font-size: 0.78rem; line-height: 1.45; }
.admin-municipality-picker__code, .admin-municipality-picker__message { color: rgb(var(--v-theme-on-surface-variant)); }
.admin-municipality-picker__error { color: rgb(var(--v-theme-error)); }
.admin-municipality-picker--compact .admin-municipality-picker__fields { gap: 6px; }
@media (max-width: 540px) {
  .admin-municipality-picker__fields { grid-template-columns: 1fr; gap: 2px; }
}
</style>

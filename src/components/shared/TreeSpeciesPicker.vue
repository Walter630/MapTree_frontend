<script setup lang="ts">
import { computed, ref } from 'vue'
import { apiConnect } from '@/plugins/apiConnect'
import { getApiErrorMessage } from '@/utils/apiError'

defineOptions({ name: 'TreeSpeciesPicker', inheritAttrs: false })

export interface TreeSpeciesOption {
  id: string
  commonName: string
  scientificName?: string
  family?: string
}

const props = withDefaults(defineProps<{
  modelValue: string
  items: TreeSpeciesOption[]
  menu?: boolean
  label?: string
  loading?: boolean
  disabled?: boolean
  canCreate?: boolean
  required?: boolean
  hint?: string
  noDataText?: string
  errorMessages?: string | string[]
  testId?: string
  menuProps?: Record<string, unknown>
}>(), {
  menu: undefined,
  label: 'Espécie *',
  loading: false,
  disabled: false,
  canCreate: false,
  required: true,
  hint: 'Pesquise pelo nome popular ou científico.',
  noDataText: 'Nenhuma espécie encontrada.',
  errorMessages: undefined,
  testId: 'tree-species-picker',
  menuProps: () => ({ maxHeight: 360 }),
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'update:menu': [value: boolean]
  'species-created': [species: TreeSpeciesOption]
}>()

const autocomplete = ref<{ blur?: () => void } | null>(null)
const menuControl = computed<Record<string, unknown>>(() => props.menu === undefined
  ? {}
  : {
      menu: props.menu,
      'onUpdate:menu': (value: boolean) => emit('update:menu', value),
    })
const dialog = ref(false)
const saving = ref(false)
const speciesError = ref('')
const speciesForm = ref<{ validate?: () => Promise<{ valid: boolean }> } | null>(null)
const newSpecies = ref({ commonName: '', scientificName: '', family: '' })

const normalize = (value: string) => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toLocaleLowerCase('pt-BR')

const filterSpecies = (_value: string, query: string, item?: { raw: TreeSpeciesOption }) => {
  const term = normalize(query)
  return [item?.raw.commonName, item?.raw.scientificName]
    .some((name) => normalize(name || '').includes(term))
}

function openCreateDialog() {
  if (!props.canCreate || props.disabled || props.loading) return
  if (props.menu === undefined) autocomplete.value?.blur?.()
  else emit('update:menu', false)
  speciesError.value = ''
  newSpecies.value = { commonName: '', scientificName: '', family: '' }
  dialog.value = true
}

defineExpose({ openCreateDialog })

async function saveSpecies() {
  if (!props.canCreate || saving.value) return
  const result = await speciesForm.value?.validate?.()
  if (result && !result.valid) return
  const payload = {
    commonName: newSpecies.value.commonName.trim(),
    scientificName: newSpecies.value.scientificName.trim(),
    family: newSpecies.value.family.trim(),
  }
  if (props.items.some((item) =>
    normalize(item.commonName) === normalize(payload.commonName) ||
    normalize(item.scientificName || '') === normalize(payload.scientificName),
  )) {
    speciesError.value = 'Esta espécie já está no catálogo. Selecione o registro existente.'
    return
  }
  saving.value = true
  speciesError.value = ''
  try {
    const { data } = await apiConnect.post<TreeSpeciesOption>('/species', payload)
    emit('species-created', data)
    emit('update:modelValue', data.id)
    dialog.value = false
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response?.status
    speciesError.value = status === 409
      ? 'Esta espécie já foi cadastrada. Atualize o catálogo e selecione o registro existente.'
      : getApiErrorMessage(error, 'Não foi possível cadastrar a espécie. Confira os dados e tente novamente.')
  } finally {
    saving.value = false
  }
}

const requiredRule = (value: unknown) =>
  !props.required || (value !== null && value !== undefined && String(value).trim().length > 0) || 'Campo obrigatório'
</script>

<template>
  <v-autocomplete
    ref="autocomplete"
    v-bind="{ ...$attrs, ...menuControl }"
    :model-value="modelValue"
    :menu-props="menuProps"
    :items="items"
    item-title="commonName"
    item-value="id"
    :label="label"
    prepend-inner-icon="mdi-leaf"
    :loading="loading"
    :disabled="disabled"
    :rules="required ? [requiredRule] : []"
    :error-messages="errorMessages"
    :no-data-text="noDataText"
    :hint="hint"
    persistent-hint
    variant="outlined"
    class="tree-species-picker"
    :custom-filter="filterSpecies"
    :data-testid="testId"
    @update:model-value="emit('update:modelValue', String($event || ''))"
  >
    <template v-if="canCreate" #prepend-item>
      <div class="pa-2">
        <v-btn
          block
          variant="tonal"
          color="green-darken-3"
          prepend-icon="mdi-plus"
          :disabled="loading || disabled"
          data-testid="create-species-option"
          @click="openCreateDialog"
        >Cadastrar espécie</v-btn>
      </div>
      <v-divider />
    </template>
    <template #item="{ props: itemProps, item }">
      <v-list-item v-bind="itemProps" :subtitle="item.raw.scientificName" />
    </template>
    <template #selection="{ item }">
      <span class="tree-registration-species-selection">
        <span class="tree-registration-species-dot" aria-hidden="true" />
        {{ item.raw.commonName }}
      </span>
    </template>
  </v-autocomplete>

  <v-dialog v-model="dialog" max-width="520" :persistent="saving">
    <v-card rounded="xl" title="Cadastrar espécie" data-testid="create-species-dialog">
      <v-form ref="speciesForm" @submit.prevent="saveSpecies">
        <v-card-text>
          <p class="text-body-2 mb-4">A espécie ficará disponível no catálogo para os próximos cadastros de árvores.</p>
          <v-alert v-if="speciesError" type="error" variant="tonal" class="mb-4">{{ speciesError }}</v-alert>
          <v-text-field
            v-model="newSpecies.commonName"
            label="Nome popular *"
            :rules="[requiredRule]"
            variant="outlined"
            :disabled="saving"
            data-testid="create-species-common-name"
          />
          <v-text-field
            v-model="newSpecies.scientificName"
            label="Nome científico *"
            :rules="[requiredRule]"
            variant="outlined"
            :disabled="saving"
            data-testid="create-species-scientific-name"
          />
          <v-text-field
            v-model="newSpecies.family"
            label="Família botânica *"
            :rules="[requiredRule]"
            variant="outlined"
            :disabled="saving"
            data-testid="create-species-family"
          />
        </v-card-text>
        <v-card-actions class="px-6 pb-5">
          <v-spacer />
          <v-btn :disabled="saving" @click="dialog = false">Cancelar</v-btn>
          <v-btn type="submit" color="green-darken-3" variant="flat" :loading="saving" :disabled="saving" data-testid="save-created-species">
            Salvar e selecionar
          </v-btn>
        </v-card-actions>
      </v-form>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.tree-species-picker {
  width: 100%;
  min-width: 0;
}
.tree-registration-species-selection { display: flex; align-items: center; gap: 10px; overflow: hidden; color: var(--mt-forest); text-overflow: ellipsis; white-space: nowrap; }
.tree-registration-species-dot { display: inline-block; width: 12px; height: 12px; flex: 0 0 auto; border-radius: 50%; background: var(--mt-green); box-shadow: 0 0 0 3px var(--mt-surface-soft); }
</style>

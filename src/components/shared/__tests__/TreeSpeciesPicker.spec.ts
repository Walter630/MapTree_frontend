import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { describe, expect, it } from 'vitest'
import TreeSpeciesPicker from '../TreeSpeciesPicker.vue'

const autocompleteStub = defineComponent({
  inheritAttrs: false,
  setup(_props, { attrs }) {
    return () => h('div', { ...attrs, 'data-stub': 'autocomplete' })
  },
})

describe('TreeSpeciesPicker', () => {
  it('deixa o autocomplete controlar o menu quando o pai não passa esse estado', () => {
    const wrapper = mount(TreeSpeciesPicker, {
      props: { modelValue: '', items: [] },
      global: {
        stubs: {
          'v-autocomplete': autocompleteStub,
          'v-dialog': true,
        },
        config: { warnHandler: () => {} },
      },
    })

    expect(wrapper.get('[data-stub="autocomplete"]').attributes('menu')).toBeUndefined()
    wrapper.unmount()
  })

  it('encaminha class e atributos ao autocomplete sem aviso de múltiplas raízes', () => {
    const warnings: string[] = []
    const wrapper = mount(TreeSpeciesPicker, {
      attrs: {
        class: 'registration-species-picker',
        'aria-label': 'Selecionar espécie da árvore',
      },
      global: {
        stubs: {
          'v-autocomplete': autocompleteStub,
          'v-dialog': true,
        },
        config: {
          warnHandler: (message) => warnings.push(message),
        },
      },
    })

    const autocomplete = wrapper.get('[data-stub="autocomplete"]')
    expect(autocomplete.classes()).toContain('tree-species-picker')
    expect(autocomplete.classes()).toContain('registration-species-picker')
    expect(autocomplete.attributes('aria-label')).toBe('Selecionar espécie da árvore')
    expect(warnings.some((message) => message.includes('Extraneous non-props attributes'))).toBe(false)

    wrapper.unmount()
  })
})

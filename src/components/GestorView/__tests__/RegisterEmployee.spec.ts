import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import { routerKey } from 'vue-router'
import { VAlert } from 'vuetify/components/VAlert'
import { VAvatar } from 'vuetify/components/VAvatar'
import { VBtn } from 'vuetify/components/VBtn'
import { VCard, VCardItem, VCardSubtitle, VCardTitle } from 'vuetify/components/VCard'
import { VContainer } from 'vuetify/components/VGrid'
import { VDivider } from 'vuetify/components/VDivider'
import { VForm } from 'vuetify/components/VForm'
import { VIcon } from 'vuetify/components/VIcon'
import { VProgressCircular } from 'vuetify/components/VProgressCircular'
import { VTextField } from 'vuetify/components/VTextField'
import RegisterEmployee from '../RegisterEmployee.vue'

globalThis.ResizeObserver =
  globalThis.ResizeObserver ||
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

const vuetify = createVuetify({
  components: {
    VAlert,
    VAvatar,
    VBtn,
    VCard,
    VCardItem,
    VCardSubtitle,
    VCardTitle,
    VContainer,
    VDivider,
    VForm,
    VIcon,
    VProgressCircular,
    VTextField,
  },
})

describe('RegisterEmployee', () => {
  const mountComponent = (post = vi.fn().mockResolvedValue({ data: { expiresAt: '2026-12-07T00:00:00.000Z' } })) => {
    const push = vi.fn()
    const wrapper = mount(RegisterEmployee, {
      global: {
        plugins: [vuetify],
        stubs: {
          PageHeader: true,
        },
        provide: {
          [routerKey as symbol]: { push, back: vi.fn() },
        },
        mocks: {
          $api: { post },
        },
      },
    })

    return { wrapper, post, push }
  }

  it('envia o e-mail normalizado pelo endpoint de convites e confirma o prazo', async () => {
    const { wrapper, post } = mountComponent()
    const input = wrapper.get('input[type="email"]')
    await input.setValue('  Funcionario@Example.COM  ')

    const vm = wrapper.vm as unknown as { registrar: () => Promise<void> }
    await vm.registrar()
    await nextTick()

    expect(post).toHaveBeenCalledWith('/organizations/invitations', {
      email: 'funcionario@example.com',
    })
    expect(wrapper.text()).toContain('Convite enviado para funcionario@example.com.')
    expect(wrapper.text()).toContain('O convite expira em')
    expect((input.element as HTMLInputElement).value).toBe('')
  })

  it('mantém o e-mail e mostra o erro quando a API não envia o convite', async () => {
    const post = vi.fn().mockRejectedValue({ response: { data: { message: 'Convite pendente.' } } })
    const { wrapper } = mountComponent(post)
    const input = wrapper.get('input[type="email"]')
    await input.setValue('pessoa@example.com')

    const vm = wrapper.vm as unknown as { registrar: () => Promise<void> }
    await vm.registrar()
    await nextTick()

    expect(wrapper.text()).toContain('Convite pendente.')
    expect((input.element as HTMLInputElement).value).toBe('pessoa@example.com')
  })

  it('cancela e volta para a lista de funcionários', () => {
    const { wrapper, push } = mountComponent()
    const vm = wrapper.vm as unknown as { cancelForm: () => void }

    vm.cancelForm()

    expect(push).toHaveBeenCalledWith('/manager/employees')
  })

  it('mantém o texto centralizado com o ícone e ignora submissões duplicadas enquanto envia', async () => {
    let finishRequest = () => {}
    const post = vi.fn().mockImplementation(
      () => new Promise<{ data: { expiresAt?: string } }>((resolve) => {
        finishRequest = () => resolve({ data: {} })
      }),
    )
    const { wrapper } = mountComponent(post)
    await wrapper.get('input[type="email"]').setValue('pessoa@example.com')
    const submit = wrapper.get('.invitation-submit')
    expect(submit.find('.v-btn__prepend').exists()).toBe(true)
    expect(submit.text()).toContain('Enviar convite')

    const vm = wrapper.vm as unknown as { registrar: () => Promise<void> }
    const request = vm.registrar()
    await vm.registrar()
    expect(post).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).not.toContain('Informe um e-mail válido para enviar o convite.')

    finishRequest()
    await request
  })
})

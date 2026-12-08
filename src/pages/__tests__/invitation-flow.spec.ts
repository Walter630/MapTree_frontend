import { mount, flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import { VAlert } from 'vuetify/components/VAlert'
import { VBtn } from 'vuetify/components/VBtn'
import { VIcon } from 'vuetify/components/VIcon'
import { VProgressCircular } from 'vuetify/components/VProgressCircular'
import { VTextField } from 'vuetify/components/VTextField'
import AcceptInvitationPage from '../AcceptInvitationPage.vue'
import EmailVerificationPage from '../EmailVerificationPage.vue'

globalThis.ResizeObserver =
  globalThis.ResizeObserver ||
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

const mocks = vi.hoisted(() => ({
  route: { query: {} as Record<string, string | string[]> },
  push: vi.fn(),
  get: vi.fn(),
  post: vi.fn(),
  isAuthenticated: vi.fn(),
  user: null as { id: string; role: string; email: string } | null,
  setUser: vi.fn(),
}))

vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ push: mocks.push }),
}))

vi.mock('@/plugins/apiConnect', () => ({
  apiConnect: {
    get: mocks.get,
    post: mocks.post,
    isAuthenticated: mocks.isAuthenticated,
  },
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ user: mocks.user, setUser: mocks.setUser }),
}))

const vuetify = createVuetify({ components: { VAlert, VBtn, VIcon, VProgressCircular, VTextField } })

function mountPage(component: typeof AcceptInvitationPage | typeof EmailVerificationPage) {
  return mount(component, { global: { plugins: [vuetify] } })
}

describe('fluxo de convite e confirmação de e-mail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    mocks.route.query = { token: 'invite-token-123' }
    mocks.user = { id: 'employee-1', role: 'USER', email: 'pessoa@example.com' }
    mocks.isAuthenticated.mockReturnValue(false)
  })

  it('consulta o convite e cria a conta usando os dados associados ao token', async () => {
    mocks.get.mockResolvedValue({
      data: {
        email: 'pessoa@example.com',
        companyName: 'Empresa de Teste',
        expiresAt: '2026-12-07T00:00:00.000Z',
      },
    })
    mocks.post.mockResolvedValue({ data: {} })
    const wrapper = mountPage(AcceptInvitationPage)
    await flushPromises()

    expect(mocks.get).toHaveBeenCalledWith('/organizations/invitations/preview', {
      params: { token: 'invite-token-123' },
    })
    expect(wrapper.text()).toContain('pessoa@example.com')
    expect(wrapper.text()).toContain('Empresa de Teste')

    const createButton = wrapper.findAll('button').find((button) => button.text().includes('Criar conta'))
    await createButton!.trigger('click')
    const inputs = wrapper.findAll('input')
    await inputs[0]!.setValue('Pessoa Funcionária')
    await inputs[1]!.setValue('123.456.789-00')
    await inputs[2]!.setValue('(85) 99999-0000')
    await inputs[3]!.setValue('senha-segura')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.post).toHaveBeenCalledWith('/organizations/invitations/register', {
      token: 'invite-token-123',
      name: 'Pessoa Funcionária',
      cpf: '12345678900',
      phone: '85999990000',
      password: 'senha-segura',
    })
    expect(wrapper.text()).toContain('Conta criada.')
    expect(sessionStorage.getItem('maptree:pending-invitation')).toBe('invite-token-123')
  })

  it('aceita o convite e atualiza a organização do funcionário na sessão', async () => {
    mocks.isAuthenticated.mockReturnValue(true)
    mocks.get.mockResolvedValue({
      data: {
        email: 'pessoa@example.com',
        companyName: 'Empresa de Teste',
        expiresAt: '2026-12-07T00:00:00.000Z',
      },
    })
    mocks.post.mockResolvedValue({ data: { accepted: true, organization: { id: 'org-1', name: 'Empresa de Teste' } } })
    const wrapper = mountPage(AcceptInvitationPage)
    await flushPromises()
    const acceptButton = wrapper.findAll('button').find((button) => button.text().includes('Aceitar convite'))

    await acceptButton!.trigger('click')
    await flushPromises()

    expect(mocks.post).toHaveBeenCalledWith('/organizations/invitations/accept', {
      token: 'invite-token-123',
    })
    expect(mocks.setUser).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', organization: { id: 'org-1', name: 'Empresa de Teste' } }),
    )
    expect(mocks.push).toHaveBeenCalledWith('/user')
    expect(sessionStorage.getItem('maptree:pending-invitation')).toBeNull()
  })

  it('confirma o e-mail e retoma o convite pendente', async () => {
    sessionStorage.setItem('maptree:pending-invitation', 'pending-invite-token')
    mocks.post.mockResolvedValue({ data: { verified: true, message: 'E-mail confirmado.' } })
    const wrapper = mountPage(EmailVerificationPage)
    await flushPromises()

    expect(mocks.post).toHaveBeenCalledWith('/auth/email-verification/confirm', {
      token: 'invite-token-123',
    })
    expect(wrapper.text()).toContain('E-mail confirmado')
    expect(mocks.push).toHaveBeenCalledWith('/accept-invitation?token=pending-invite-token')
  })
})

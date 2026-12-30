import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ManagerNotificationsView from '../ManagerNotificationsView.vue'

const notification = {
  id: 'schedule:schedule-1:occurrence-1',
  type: 'SCHEDULE',
  titulo: 'Tarefa Pendente',
  descricao: 'Poda agendada.',
  tempo: 'Agendamento ativo',
  prioridade: 'MEDIA',
  prioridadeCor: 'warning',
  icon: 'mdi-calendar-clock',
  iconColor: 'warning',
  botaoCor: 'warning',
  link: '/manager',
}

function mountView(get: ReturnType<typeof vi.fn>, patch: ReturnType<typeof vi.fn>) {
  return mount(ManagerNotificationsView, {
    global: {
      mocks: { $api: { get, patch }, $router: { push: vi.fn() } },
      stubs: {
        PageHeader: true,
        VContainer: { template: '<div><slot /></div>' },
        VTabs: true,
        VTab: true,
        VAlert: true,
        VBtn: true,
        VProgressCircular: true,
        VRow: { template: '<div><slot /></div>' },
        VCol: { template: '<div><slot /></div>' },
        VCard: { template: '<div><slot /></div>' },
        VAvatar: true,
        VIcon: true,
        VChip: { props: ['variant'], template: '<span v-bind="$attrs" :variant="variant"><slot /></span>' },
        VDivider: true,
      },
    },
  })
}

describe('ManagerNotificationsView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('carrega notificações persistidas e oculta uma ocorrência sem apagar seus dados', async () => {
    const get = vi.fn()
      .mockResolvedValueOnce({ data: { visible: [notification], hidden: [] } })
      .mockResolvedValueOnce({ data: { visible: [], hidden: [notification] } })
    const patch = vi.fn().mockResolvedValue({ data: { notificationId: notification.id, hidden: true } })
    const wrapper = mountView(get, patch)
    await flushPromises()

    const vm = wrapper.vm as unknown as {
      notificacoes: typeof notification[]
      hiddenNotifications: typeof notification[]
      markAsRead: (id: string) => Promise<void>
    }
    await vm.markAsRead(notification.id)

    expect(get).toHaveBeenCalledWith('/manager/notifications')
    expect(get).toHaveBeenCalledTimes(2)
    expect(patch).toHaveBeenCalledWith(`/manager/notifications/${encodeURIComponent(notification.id)}`, { hidden: true })
    expect(vm.notificacoes).toEqual([])
    expect(vm.hiddenNotifications).toEqual([notification])
  })

  it('evita duas gravações concorrentes e mantém a notificação quando a API falha', async () => {
    const get = vi.fn().mockResolvedValue({ data: { visible: [notification], hidden: [] } })
    let rejectRequest!: (reason: Error) => void
    const patch = vi.fn().mockImplementation(() => new Promise((_resolve, reject) => { rejectRequest = reject }))
    const wrapper = mountView(get, patch)
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      notificacoes: typeof notification[]
      markAsRead: (id: string) => Promise<void>
    }

    const firstRequest = vm.markAsRead(notification.id)
    await vm.markAsRead(notification.id)
    rejectRequest(new Error('API indisponível'))
    await firstRequest

    expect(patch).toHaveBeenCalledTimes(1)
    expect(vm.notificacoes).toEqual([notification])
    expect((vm as unknown as { errorMessage: string }).errorMessage).toContain(
      'Ela continua disponível para tentar novamente.',
    )
  })

  it('permite restaurar uma notificação e repetir o carregamento após falha', async () => {
    const get = vi.fn()
      .mockRejectedValueOnce(new Error('API indisponível'))
      .mockResolvedValueOnce({ data: { visible: [], hidden: [notification] } })
      .mockResolvedValueOnce({ data: { visible: [notification], hidden: [] } })
    const patch = vi.fn().mockResolvedValue({ data: { notificationId: notification.id, hidden: false } })
    const wrapper = mountView(get, patch)
    await flushPromises()

    const vm = wrapper.vm as unknown as {
      notificacoes: typeof notification[]
      hiddenNotifications: typeof notification[]
      errorMessage: string
      fetchAllData: () => Promise<void>
      restoreNotification: (id: string) => Promise<void>
      iconBackgroundColor: (color: string) => string
    }
    expect(vm.errorMessage).toContain('Não foi possível carregar as notificações.')
    await vm.fetchAllData()
    await vm.restoreNotification(notification.id)

    expect(vm.hiddenNotifications).toEqual([])
    expect(vm.notificacoes).toEqual([notification])
    expect(get).toHaveBeenCalledTimes(3)
    expect(patch).toHaveBeenCalledWith(`/manager/notifications/${encodeURIComponent(notification.id)}`, { hidden: false })
    expect(vm.iconBackgroundColor('error')).toContain('--v-theme-error')
    expect(vm.iconBackgroundColor('unexpected')).toContain('--v-theme-primary')
  })

  it('usa um chip preenchido para manter legível a prioridade ALTA no tema escuro', async () => {
    const urgentNotification = {
      ...notification,
      prioridade: 'ALTA',
      prioridadeCor: 'error',
    }
    const get = vi.fn().mockResolvedValue({ data: { visible: [urgentNotification], hidden: [] } })
    const patch = vi.fn()
    const wrapper = mountView(get, patch)
    await flushPromises()

    const priorityChip = wrapper.get('[data-testid="notification-priority"]')
    expect(priorityChip.attributes('variant')).toBe('flat')
    expect(priorityChip.text()).toContain('ALTA')
  })

  it('repete apenas a leitura se o PATCH foi salvo e a primeira confirmação GET falha', async () => {
    const get = vi.fn()
      .mockResolvedValueOnce({ data: { visible: [notification], hidden: [] } })
      .mockRejectedValueOnce(new Error('Leitura indisponível'))
      .mockRejectedValueOnce(new Error('Leitura ainda indisponível'))
    const patch = vi.fn().mockResolvedValue({ data: { notificationId: notification.id, hidden: true } })
    const wrapper = mountView(get, patch)
    await flushPromises()

    const vm = wrapper.vm as unknown as {
      notificacoes: typeof notification[]
      hiddenNotifications: typeof notification[]
      errorMessage: string
      markAsRead: (id: string) => Promise<void>
    }
    await vm.markAsRead(notification.id)

    expect(patch).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledTimes(3)
    expect(vm.notificacoes).toEqual([notification])
    expect(vm.hiddenNotifications).toEqual([])
    expect(vm.errorMessage).toContain('A alteração foi salva')
  })

  it('remove cartão obsoleto e relê a lista quando a API retorna 404 ao ocultar', async () => {
    const get = vi.fn()
      .mockResolvedValueOnce({ data: { visible: [notification], hidden: [] } })
      .mockResolvedValueOnce({ data: { visible: [], hidden: [] } })
    const patch = vi.fn().mockRejectedValue({ response: { status: 404 } })
    const wrapper = mountView(get, patch)
    await flushPromises()

    const vm = wrapper.vm as unknown as {
      notificacoes: typeof notification[]
      hiddenNotifications: typeof notification[]
      markAsRead: (id: string) => Promise<void>
    }
    await vm.markAsRead(notification.id)

    expect(patch).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledTimes(2)
    expect(vm.notificacoes).toEqual([])
    expect(vm.hiddenNotifications).toEqual([])
  })

  it('remove cartão oculto obsoleto e relê a lista quando a API retorna 404 ao restaurar', async () => {
    const get = vi.fn()
      .mockResolvedValueOnce({ data: { visible: [], hidden: [notification] } })
      .mockResolvedValueOnce({ data: { visible: [], hidden: [] } })
    const patch = vi.fn().mockRejectedValue({ response: { status: 404 } })
    const wrapper = mountView(get, patch)
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      notificacoes: typeof notification[]
      hiddenNotifications: typeof notification[]
      restoreNotification: (id: string) => Promise<void>
    }

    await vm.restoreNotification(notification.id)

    expect(patch).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledTimes(2)
    expect(vm.notificacoes).toEqual([])
    expect(vm.hiddenNotifications).toEqual([])
  })

  it('limpa os alertas quando a API revoga o acesso do gestor', async () => {
    const get = vi.fn()
      .mockResolvedValueOnce({ data: { visible: [notification], hidden: [] } })
      .mockRejectedValueOnce({ response: { status: 403 } })
    const wrapper = mountView(get, vi.fn())
    await flushPromises()

    const vm = wrapper.vm as unknown as {
      notificacoes: typeof notification[]
      hiddenNotifications: typeof notification[]
      errorMessage: string
      fetchAllData: () => Promise<void>
    }
    await vm.fetchAllData()

    expect(vm.notificacoes).toEqual([])
    expect(vm.hiddenNotifications).toEqual([])
    expect(vm.errorMessage).toContain('Seu acesso às notificações mudou')
  })

  it('descarta uma resposta de leitura que chegou depois da troca de sessão', async () => {
    localStorage.setItem('accessToken', 'manager-session-a')
    let resolveRead!: (value: { data: { visible: typeof notification[]; hidden: [] } }) => void
    const get = vi.fn().mockImplementation(() => new Promise((resolve) => { resolveRead = resolve }))
    const wrapper = mountView(get, vi.fn())
    expect(get).toHaveBeenCalledTimes(1)

    localStorage.setItem('accessToken', 'manager-session-b')
    resolveRead({ data: { visible: [notification], hidden: [] } })
    await flushPromises()

    const vm = wrapper.vm as unknown as {
      notificacoes: typeof notification[]
      hiddenNotifications: typeof notification[]
      errorMessage: string
    }
    expect(vm.notificacoes).toEqual([])
    expect(vm.hiddenNotifications).toEqual([])
    expect(vm.errorMessage).toContain('A sessão ou empresa mudou')
  })
})

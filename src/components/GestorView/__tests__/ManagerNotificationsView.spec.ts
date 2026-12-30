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
        VContainer: true,
        VTabs: true,
        VTab: true,
        VAlert: true,
        VBtn: true,
        VProgressCircular: true,
        VRow: true,
        VCol: true,
        VCard: true,
        VAvatar: true,
        VIcon: true,
        VChip: true,
        VDivider: true,
      },
    },
  })
}

describe('ManagerNotificationsView', () => {
  beforeEach(() => vi.clearAllMocks())

  it('carrega notificações persistidas e oculta uma ocorrência sem apagar seus dados', async () => {
    const get = vi.fn().mockResolvedValue({ data: { visible: [notification], hidden: [] } })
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
    expect(patch).toHaveBeenCalledWith(`/manager/notifications/${encodeURIComponent(notification.id)}`, { hidden: false })
    expect(vm.iconBackgroundColor('error')).toContain('--v-theme-error')
    expect(vm.iconBackgroundColor('unexpected')).toContain('--v-theme-primary')
  })
})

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

type State = { visible: (typeof notification)[]; hidden: (typeof notification)[] }
function deferredRead() {
  return deferred<{ data: State }>()
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}
type View = {
  loading: boolean
  pendingNotificationActions: string[]
  notificacoes: (typeof notification)[]
  hiddenNotifications: (typeof notification)[]
  errorMessage: string
  markAsRead: (id: string) => Promise<void>
  restoreNotification: (id: string) => Promise<void>
  fetchAllData: () => Promise<void>
}
const other = { ...notification, id: 'schedule:schedule-2:occurrence-2', titulo: 'Segundo aviso' }
describe('Concorrência e ciclo de vida das notificações', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('mantém ambas ocultas quando o primeiro GET chega por último', async () => {
    const stale = deferredRead()
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { visible: [notification, other], hidden: [] } })
      .mockImplementationOnce(() => stale.promise)
      .mockResolvedValueOnce({ data: { visible: [], hidden: [notification, other] } })
    const patch = vi.fn().mockResolvedValue({ data: { hidden: true } })
    const wrapper = mountView(get, patch)
    await flushPromises()
    const vm = wrapper.vm as unknown as View
    const first = vm.markAsRead(notification.id)
    await flushPromises()
    await vm.markAsRead(other.id)
    expect(vm.notificacoes).toEqual([])
    expect(vm.hiddenNotifications).toEqual([notification, other])
    stale.resolve({ data: { visible: [other], hidden: [notification] } })
    await first
    expect(patch).toHaveBeenCalledTimes(2)
    expect(vm.notificacoes).toEqual([])
    expect(vm.hiddenNotifications).toEqual([notification, other])
    wrapper.unmount()
  })

  it('não repovoa os avisos com um GET antigo após receber 403', async () => {
    localStorage.setItem('accessToken', 'same-jwt')
    const stale = deferredRead()
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { visible: [notification, other], hidden: [] } })
      .mockImplementationOnce(() => stale.promise)
    const patch = vi
      .fn()
      .mockResolvedValueOnce({ data: { hidden: true } })
      .mockRejectedValueOnce({ response: { status: 403 } })
    const wrapper = mountView(get, patch)
    await flushPromises()
    const vm = wrapper.vm as unknown as View
    const first = vm.markAsRead(notification.id)
    await flushPromises()
    await vm.markAsRead(other.id)
    expect(vm.notificacoes).toEqual([])
    expect(vm.hiddenNotifications).toEqual([])
    expect(vm.errorMessage).toContain('Seu acesso às notificações mudou')
    stale.resolve({ data: { visible: [other], hidden: [notification] } })
    await first
    expect(vm.notificacoes).toEqual([])
    expect(vm.hiddenNotifications).toEqual([])
    wrapper.unmount()
  })

  it('preserva a lista atual da sessão B quando a resposta da sessão A chega atrasada', async () => {
    localStorage.setItem('accessToken', 'session-a')
    const stale = deferredRead()
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { visible: [notification], hidden: [] } })
      .mockImplementationOnce(() => stale.promise)
      .mockResolvedValueOnce({ data: { visible: [other], hidden: [] } })
    const wrapper = mountView(get, vi.fn().mockResolvedValue({ data: { hidden: true } }))
    await flushPromises()
    const vm = wrapper.vm as unknown as View
    const oldAction = vm.markAsRead(notification.id)
    await flushPromises()
    localStorage.setItem('accessToken', 'session-b')
    await vm.fetchAllData()
    expect(vm.notificacoes).toEqual([other])
    stale.resolve({ data: { visible: [], hidden: [notification] } })
    await oldAction
    expect(vm.notificacoes).toEqual([other])
    expect(vm.hiddenNotifications).toEqual([])
    wrapper.unmount()
  })

  it('restaurar ocorrência encerrada respeita GET vazio e não reintroduz o cartão', async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { visible: [], hidden: [notification] } })
      .mockResolvedValueOnce({ data: { visible: [], hidden: [] } })
    const wrapper = mountView(get, vi.fn().mockResolvedValue({ data: { hidden: false } }))
    await flushPromises()
    const vm = wrapper.vm as unknown as View
    await vm.restoreNotification(notification.id)
    expect(get).toHaveBeenCalledTimes(2)
    expect(vm.notificacoes).toEqual([])
    expect(vm.hiddenNotifications).toEqual([])
    wrapper.unmount()
  })
})

describe('Invalidação das operações pendentes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('mantém duas restaurações quando o GET anterior chega por último', async () => {
    const stale = deferredRead()
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { visible: [], hidden: [notification, other] } })
      .mockImplementationOnce(() => stale.promise)
      .mockResolvedValueOnce({ data: { visible: [notification, other], hidden: [] } })
    const wrapper = mountView(get, vi.fn().mockResolvedValue({ data: { hidden: false } }))
    await flushPromises()
    const vm = wrapper.vm as unknown as View
    const first = vm.restoreNotification(notification.id)
    await flushPromises()
    await vm.restoreNotification(other.id)
    stale.resolve({ data: { visible: [notification], hidden: [other] } })
    await first
    expect(vm.notificacoes).toEqual([notification, other])
    expect(vm.hiddenNotifications).toEqual([])
    wrapper.unmount()
  })

  it('ignora erro transitório de GET obsoleto sem retry ou mensagem atrasada', async () => {
    const stale = deferredRead()
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { visible: [notification, other], hidden: [] } })
      .mockImplementationOnce(() => stale.promise)
      .mockResolvedValueOnce({ data: { visible: [], hidden: [notification, other] } })
    const wrapper = mountView(get, vi.fn().mockResolvedValue({ data: { hidden: true } }))
    await flushPromises()
    const vm = wrapper.vm as unknown as View
    const first = vm.markAsRead(notification.id)
    await flushPromises()
    await vm.markAsRead(other.id)
    stale.reject(new Error('GET antigo indisponível'))
    await first
    expect(get).toHaveBeenCalledTimes(3)
    expect(vm.errorMessage).toBe('')
    expect(vm.notificacoes).toEqual([])
    expect(vm.hiddenNotifications).toEqual([notification, other])
    wrapper.unmount()
  })

  it.each([401, 403])('revoga todo o contexto quando um GET anterior recebe %i', async (status) => {
    const stale = deferredRead()
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { visible: [notification, other], hidden: [] } })
      .mockImplementationOnce(() => stale.promise)
      .mockResolvedValueOnce({ data: { visible: [], hidden: [notification, other] } })
    const wrapper = mountView(get, vi.fn().mockResolvedValue({ data: { hidden: true } }))
    await flushPromises()
    const vm = wrapper.vm as unknown as View
    const first = vm.markAsRead(notification.id)
    await flushPromises()
    await vm.markAsRead(other.id)
    stale.reject({ response: { status } })
    await first
    expect(vm.notificacoes).toEqual([])
    expect(vm.hiddenNotifications).toEqual([])
    expect(vm.pendingNotificationActions).toEqual([])
    expect(vm.errorMessage).toContain('Seu acesso às notificações mudou')
    expect(get).toHaveBeenCalledTimes(3)
    wrapper.unmount()
  })

  it.each([401, 403])(
    'não inicia GET quando PATCH pendente termina após outro PATCH receber %i',
    async (status) => {
      const oldPatch = deferred<{ data: { hidden: boolean } }>()
      const get = vi
        .fn()
        .mockResolvedValue({ data: { visible: [notification, other], hidden: [] } })
      const patch = vi
        .fn()
        .mockImplementationOnce(() => oldPatch.promise)
        .mockRejectedValueOnce({ response: { status } })
      const wrapper = mountView(get, patch)
      await flushPromises()
      const vm = wrapper.vm as unknown as View
      const first = vm.markAsRead(notification.id)
      await vm.markAsRead(other.id)
      oldPatch.resolve({ data: { hidden: true } })
      await first
      expect(get).toHaveBeenCalledTimes(1)
      expect(vm.notificacoes).toEqual([])
      expect(vm.hiddenNotifications).toEqual([])
      expect(vm.errorMessage).toContain('Seu acesso às notificações mudou')
      wrapper.unmount()
    },
  )

  it.each([403, 404, 500])(
    'erro %i da sessão antiga preserva a lista e mensagem da sessão nova',
    async (status) => {
      localStorage.setItem('accessToken', 'session-a')
      const oldPatch = deferred<{ data: { hidden: boolean } }>()
      const get = vi
        .fn()
        .mockResolvedValueOnce({ data: { visible: [notification], hidden: [] } })
        .mockResolvedValueOnce({ data: { visible: [other], hidden: [] } })
      const wrapper = mountView(
        get,
        vi.fn().mockImplementation(() => oldPatch.promise),
      )
      await flushPromises()
      const vm = wrapper.vm as unknown as View
      const first = vm.markAsRead(notification.id)
      localStorage.setItem('accessToken', 'session-b')
      await vm.fetchAllData()
      oldPatch.reject({ response: { status } })
      await first
      expect(vm.notificacoes).toEqual([other])
      expect(vm.errorMessage).toBe('')
      expect(get).toHaveBeenCalledTimes(2)
      wrapper.unmount()
    },
  )

  it('resposta GET antiga com 403 não revoga a sessão nova', async () => {
    localStorage.setItem('accessToken', 'session-a')
    const stale = deferredRead()
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { visible: [notification], hidden: [] } })
      .mockImplementationOnce(() => stale.promise)
      .mockResolvedValueOnce({ data: { visible: [other], hidden: [] } })
    const wrapper = mountView(get, vi.fn().mockResolvedValue({ data: { hidden: true } }))
    await flushPromises()
    const vm = wrapper.vm as unknown as View
    const first = vm.markAsRead(notification.id)
    await flushPromises()
    localStorage.setItem('accessToken', 'session-b')
    await vm.fetchAllData()
    stale.reject({ response: { status: 403 } })
    await first
    expect(vm.notificacoes).toEqual([other])
    expect(vm.errorMessage).toBe('')
    wrapper.unmount()
  })

  it('finalização antiga não libera o mesmo ID ainda pendente na nova sessão', async () => {
    localStorage.setItem('accessToken', 'session-a')
    const oldPatch = deferred<{ data: { hidden: boolean } }>()
    const newPatch = deferred<{ data: { hidden: boolean } }>()
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { visible: [notification], hidden: [] } })
      .mockResolvedValueOnce({ data: { visible: [notification], hidden: [] } })
      .mockResolvedValueOnce({ data: { visible: [], hidden: [notification] } })
    const patch = vi
      .fn()
      .mockImplementationOnce(() => oldPatch.promise)
      .mockImplementationOnce(() => newPatch.promise)
    const wrapper = mountView(get, patch)
    await flushPromises()
    const vm = wrapper.vm as unknown as View
    const first = vm.markAsRead(notification.id)
    localStorage.setItem('accessToken', 'session-b')
    await vm.fetchAllData()
    const second = vm.markAsRead(notification.id)
    oldPatch.resolve({ data: { hidden: true } })
    await first
    expect(vm.pendingNotificationActions).toEqual([notification.id])
    await vm.markAsRead(notification.id)
    expect(patch).toHaveBeenCalledTimes(2)
    expect(get).toHaveBeenCalledTimes(2)
    newPatch.resolve({ data: { hidden: true } })
    await second
    expect(vm.pendingNotificationActions).toEqual([])
    expect(vm.hiddenNotifications).toEqual([notification])
    wrapper.unmount()
  })

  it('finalização da carga antiga não encerra loading da sessão nova', async () => {
    localStorage.setItem('accessToken', 'session-a')
    const oldRead = deferredRead()
    const newRead = deferredRead()
    const get = vi
      .fn()
      .mockImplementationOnce(() => oldRead.promise)
      .mockImplementationOnce(() => newRead.promise)
    const wrapper = mountView(get, vi.fn())
    const vm = wrapper.vm as unknown as View
    localStorage.setItem('accessToken', 'session-b')
    const current = vm.fetchAllData()
    oldRead.resolve({ data: { visible: [notification], hidden: [] } })
    await flushPromises()
    expect(vm.loading).toBe(true)
    expect(vm.notificacoes).toEqual([])
    newRead.resolve({ data: { visible: [other], hidden: [] } })
    await current
    expect(vm.loading).toBe(false)
    expect(vm.notificacoes).toEqual([other])
    wrapper.unmount()
  })

  it('retry explícito após 403 recupera o acesso sem aceitar GET do contexto revogado', async () => {
    const stale = deferredRead()
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { visible: [notification, other], hidden: [] } })
      .mockImplementationOnce(() => stale.promise)
      .mockResolvedValueOnce({ data: { visible: [other], hidden: [notification] } })
    const patch = vi
      .fn()
      .mockResolvedValueOnce({ data: { hidden: true } })
      .mockRejectedValueOnce({ response: { status: 403 } })
    const wrapper = mountView(get, patch)
    await flushPromises()
    const vm = wrapper.vm as unknown as View
    const first = vm.markAsRead(notification.id)
    await flushPromises()
    await vm.markAsRead(other.id)
    await vm.fetchAllData()
    expect(vm.errorMessage).toBe('')
    stale.resolve({ data: { visible: [notification, other], hidden: [] } })
    await first
    expect(vm.notificacoes).toEqual([other])
    expect(vm.hiddenNotifications).toEqual([notification])
    wrapper.unmount()
  })

  it('ignora GET e erro após desmontagem', async () => {
    const stale = deferredRead()
    const get = vi.fn().mockImplementation(() => stale.promise)
    const wrapper = mountView(get, vi.fn())
    const vm = wrapper.vm as unknown as View
    wrapper.unmount()
    stale.reject({ response: { status: 403 } })
    await flushPromises()
    expect(vm.notificacoes).toEqual([])
    expect(vm.errorMessage).toBe('')
    expect(vm.loading).toBe(true)
  })

  it('PATCH aceito após desmontagem não inicia GET de confirmação', async () => {
    const pending = deferred<{ data: { hidden: boolean } }>()
    const get = vi.fn().mockResolvedValue({ data: { visible: [notification], hidden: [] } })
    const wrapper = mountView(
      get,
      vi.fn().mockImplementation(() => pending.promise),
    )
    await flushPromises()
    const vm = wrapper.vm as unknown as View
    const first = vm.markAsRead(notification.id)
    wrapper.unmount()
    pending.resolve({ data: { hidden: true } })
    await first
    expect(get).toHaveBeenCalledTimes(1)
    expect(vm.notificacoes).toEqual([notification])
    expect(vm.pendingNotificationActions).toEqual([notification.id])
  })
})

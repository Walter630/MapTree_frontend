import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  replace: vi.fn(),
  push: vi.fn(),
  route: { path: '/manager/trees', query: {} as Record<string, string | string[]> },
}))

vi.mock('@/plugins/apiConnect', () => ({
  apiConnect: { get: mocks.get, post: mocks.post, patch: mocks.patch },
}))

vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ replace: mocks.replace, push: mocks.push }),
}))

import ManagerTreesPage from '../ManagerTreesPage.vue'

const tree = {
  id: 'tree-101',
  createdById: 'manager-1',
  isMine: true,
  updatedAt: '2026-12-02T12:00:00.000Z',
  latitude: -4.83333,
  longitude: -38.05,
  address: 'Rua das Árvores, 10',
  status: 'NORMAL',
  inspectionPending: false,
  species: { commonName: 'Ipê-amarelo', scientificName: 'Handroanthus albus' },
}

const listResponse = { data: { items: [tree], total: 1, page: 1, limit: 50 } }
const preview = { data: { tree, pendingServicesCount: 2, updatedAt: tree.updatedAt } }
const pendingBaseTree = {
  ...tree,
  source: 'MAPTREE',
  municipalityCode: '2304400',
  reviewState: 'PENDING',
  verificationStatus: 'PENDING',
  canConfirmMunicipality: true,
}
const baseListResponse = {
  data: { items: [pendingBaseTree], total: 1, page: 1, limit: 50 },
}

function mountPage() {
  return mount(ManagerTreesPage)
}

function buttonByName(wrapper: ReturnType<typeof mountPage>, name: string) {
  const button = wrapper.findAll('button').find((candidate) => candidate.text().trim() === name)
  if (!button) throw new Error(`Botão "${name}" não encontrado`)
  return button
}

describe('ManagerTreesPage', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    window.sessionStorage.clear()
    mocks.route.query = {}
    mocks.route.path = '/manager/trees'
    mocks.get.mockResolvedValue(listResponse)
  })

  it('revisa os serviços antes de arquivar e envia a versão, a contagem e o motivo', async () => {
    mocks.get.mockResolvedValueOnce(listResponse).mockResolvedValueOnce(preview).mockResolvedValueOnce(listResponse)
    mocks.post.mockResolvedValue({ data: {} })
    const wrapper = mountPage()
    await flushPromises()

    await buttonByName(wrapper, 'Excluir do inventário').trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(wrapper.find('textarea').exists()).toBe(true))
    expect(wrapper.text()).toContain('Serviços pendentes que serão cancelados')
    expect(wrapper.text()).toContain('2')

    await wrapper.get('textarea').setValue('Cadastro duplicado')
    await wrapper.get('dialog[aria-labelledby="archive-dialog-title"] form').trigger('submit')
    await flushPromises()

    expect(mocks.post).toHaveBeenCalledWith('/trees/tree-101/archive', {
      expectedUpdatedAt: tree.updatedAt,
      expectedPendingServicesCount: 2,
      reason: 'Cadastro duplicado',
    })
    expect(window.sessionStorage.getItem('maptree:tree-map-mutations')).toContain('ARCHIVED')
    expect(wrapper.text()).toContain('pode restaurá-la')
  })

  it('separa a Base MapTree dos cadastros da empresa', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(mocks.get).toHaveBeenCalledWith('/trees/inventory/manage', expect.objectContaining({
      params: expect.objectContaining({ scope: 'COMPANY' }),
    }))

    await buttonByName(wrapper, 'Base MapTree').trigger('click')
    await flushPromises()
    expect(mocks.get).toHaveBeenLastCalledWith('/trees/inventory/manage', expect.objectContaining({
      params: expect.objectContaining({ scope: 'MAPTREE' }),
    }))
  })

  it('mostra falha do histórico removido e permite repetir somente a consulta', async () => {
    let historyRequests = 0
    mocks.get.mockImplementation((path: string) =>
      path === '/tree-governance/removed'
        ? (++historyRequests === 1
            ? Promise.reject({ response: { status: 503 } })
            : Promise.resolve({ data: { localRemovals: [] } }))
        : Promise.resolve(listResponse),
    )
    const wrapper = mountPage()
    await flushPromises()

    await buttonByName(wrapper, 'Base MapTree').trigger('click')
    await flushPromises()
    await buttonByName(wrapper, 'Histórico de remoções locais').trigger('click')
    await flushPromises()

    expect(wrapper.get('[aria-label="Histórico de remoções locais"]').get('[role="alert"]').text()).toContain(
      'Não foi possível carregar o histórico municipal.',
    )
    expect(mocks.post).not.toHaveBeenCalled()

    await buttonByName(wrapper, 'Tentar novamente').trigger('click')
    await flushPromises()
    expect(wrapper.get('[aria-label="Histórico de remoções locais"]').text()).toContain(
      'Nenhuma remoção local registrada.',
    )
    expect(historyRequests).toBe(2)
  })

  it('preserva sucesso da restauração quando uma atualização posterior do histórico falha', async () => {
    const entry = {
      id: 'removal-1',
      reason: 'Cadastro duplicado',
      createdAt: '2026-12-02T12:00:00.000Z',
      snapshot: { treeId: 'tree-101', species: { commonName: 'Ipê-amarelo' } },
    }
    let historyRequests = 0
    mocks.get.mockImplementation((path: string) => {
      if (path === '/tree-governance/removed') {
        historyRequests += 1
        if (historyRequests > 1) return Promise.reject({ response: { status: 503 } })
        return Promise.resolve({ data: { localRemovals: [entry] } })
      }
      return Promise.resolve(listResponse)
    })
    mocks.post.mockResolvedValue({ data: {} })
    const wrapper = mountPage()
    await flushPromises()
    await buttonByName(wrapper, 'Base MapTree').trigger('click')
    await flushPromises()
    await buttonByName(wrapper, 'Histórico de remoções locais').trigger('click')
    await flushPromises()
    await buttonByName(wrapper, 'Restaurar para a empresa').trigger('click')
    await flushPromises()

    expect(mocks.post).toHaveBeenCalledWith('/tree-governance/removals/removal-1/restore')
    expect(wrapper.text()).toContain('Árvore restaurada para a visibilidade da empresa.')
    expect(wrapper.get('[aria-label="Histórico de remoções locais"]').get('[role="alert"]').text()).toContain(
      'Não foi possível carregar o histórico municipal.',
    )
    expect(mocks.post).toHaveBeenCalledTimes(1)
  })

  it('permite corrigir nome e espécie apenas da árvore cadastrada pelo gestor', async () => {
    const wrapper = mountPage()
    await flushPromises()
    await buttonByName(wrapper, 'Editar nome e espécie').trigger('click')

    expect(mocks.push).toHaveBeenCalledWith({
      name: 'ManagerTreeEdit',
      params: { treeId: tree.id },
    })

    mocks.get.mockResolvedValueOnce({
      data: { ...listResponse.data, items: [{ ...tree, isMine: false }] },
    })
    const otherManagerTree = mountPage()
    await flushPromises()
    expect(otherManagerTree.findAll('button').some((button) => button.text().trim() === 'Editar nome e espécie')).toBe(false)
  })

  it('atualiza a prévia e exige nova revisão após conflito de versão', async () => {
    const newerPreview = { data: { ...preview.data, pendingServicesCount: 3 } }
    mocks.get
      .mockResolvedValueOnce(listResponse)
      .mockResolvedValueOnce(preview)
      .mockResolvedValueOnce(newerPreview)
    mocks.post.mockRejectedValue({ response: { status: 409 } })
    const wrapper = mountPage()
    await flushPromises()

    await buttonByName(wrapper, 'Excluir do inventário').trigger('click')
    await flushPromises()
    await wrapper.get('textarea').setValue('Localização incorreta')
    await wrapper.get('dialog[aria-labelledby="archive-dialog-title"] form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('Confira a prévia atualizada')
    expect(wrapper.text()).toContain('3')
  })

  it('abre a revisão do mapa pelo ID do marcador, sem consultar o detalhe em separado', async () => {
    mocks.route.query = { archiveTreeId: tree.id }
    mocks.get
      .mockResolvedValueOnce({ data: { ...listResponse.data, items: [], total: 0 } })
      .mockResolvedValueOnce(preview)
    const wrapper = mountPage()
    await flushPromises()

    expect(mocks.get.mock.calls.map(([path]) => path)).toEqual([
      '/trees/inventory/manage',
      '/trees/tree-101/archive-preview',
    ])
    expect(wrapper.get('dialog[aria-labelledby="archive-dialog-title"]').attributes('open')).toBeDefined()
    expect(wrapper.find('textarea').exists()).toBe(true)
    expect(mocks.replace).toHaveBeenCalledWith({ name: 'ManagerTrees' })
    expect(mocks.post).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each([404, 409])('agenda atualização do mapa, sem marcar árvore arquivada, após HTTP %s da prévia', async (status) => {
    mocks.route.query = { archiveTreeId: tree.id }
    mocks.get.mockResolvedValueOnce(listResponse).mockRejectedValueOnce({ response: { status } })
    const wrapper = mountPage()
    await flushPromises()

    const dialog = wrapper.get('dialog[aria-labelledby="archive-dialog-title"]')
    expect(dialog.text()).toContain('Esta árvore não está mais disponível para arquivamento')
    expect(dialog.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    expect(mocks.post).not.toHaveBeenCalled()
    expect(JSON.parse(window.sessionStorage.getItem('maptree:tree-map-mutations') ?? '[]')).toEqual([
      { treeId: tree.id, action: 'REFRESH' },
    ])
    wrapper.unmount()
  })

  it('mantém a mensagem de permissão e não agenda atualização quando a prévia retorna 403', async () => {
    mocks.route.query = { archiveTreeId: tree.id }
    mocks.get.mockResolvedValueOnce(listResponse).mockRejectedValueOnce({
      response: { status: 403, data: { message: 'Empresa inativa ou inacessível.' } },
    })
    const wrapper = mountPage()
    await flushPromises()

    const dialog = wrapper.get('dialog[aria-labelledby="archive-dialog-title"]')
    expect(dialog.text()).toContain('Empresa inativa ou inacessível.')
    expect(dialog.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    expect(mocks.post).not.toHaveBeenCalled()
    expect(window.sessionStorage.getItem('maptree:tree-map-mutations')).toBeNull()
    wrapper.unmount()
  })

  it('restaura o mesmo registro com as coordenadas revisadas', async () => {
    const archivedTree = { ...tree, archivedAt: '2026-12-01T10:00:00.000Z' }
    mocks.get.mockResolvedValue({ data: { items: [archivedTree], total: 1, page: 1, limit: 50 } })
    mocks.post.mockResolvedValue({ data: {} })
    const wrapper = mountPage()
    await flushPromises()

    const restoreButton = wrapper.findAll('button').find((button) => button.text().trim() === 'Restaurar')
    await restoreButton!.trigger('click')
    await wrapper.get('dialog[aria-labelledby="restore-dialog-title"] form').trigger('submit')
    await flushPromises()

    expect(mocks.post).toHaveBeenCalledWith('/trees/tree-101/restore', {
      expectedUpdatedAt: tree.updatedAt,
      latitude: -4.83333,
      longitude: -38.05,
    })
    expect(window.sessionStorage.getItem('maptree:tree-map-mutations')).toContain('RESTORED')
    expect(wrapper.text()).toContain('Árvore tree-101 restaurada')
  })

  it('corrige a localização pela rota existente e atualiza a versão exibida', async () => {
    const updatedTree = { ...tree, latitude: -4.84, longitude: -38.06, address: 'Praça Central' }
    mocks.patch.mockResolvedValue({ data: updatedTree })
    const wrapper = mountPage()
    await flushPromises()

    const editButton = wrapper.findAll('button').find((button) => button.text().trim() === 'Editar localização')
    await editButton!.trigger('click')
    const dialog = wrapper.get('dialog[aria-labelledby="location-dialog-title"]')
    const inputs = dialog.findAll('input')
    await inputs[0]!.setValue('-4,84')
    await inputs[1]!.setValue('-38,06')
    await inputs[2]!.setValue('Praça Central')
    await dialog.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.patch).toHaveBeenCalledWith('/trees/tree-101/location', {
      latitude: -4.84,
      longitude: -38.06,
      address: 'Praça Central',
      expectedUpdatedAt: tree.updatedAt,
    })
    expect(wrapper.text()).toContain('Localização da árvore tree-101 atualizada')
  })

  it('confirma uma associação existente pela rota normal e recarrega o resultado persistido', async () => {
    mocks.get
      .mockResolvedValueOnce(listResponse)
      .mockResolvedValueOnce(baseListResponse)
      .mockResolvedValueOnce({
        data: { ...baseListResponse.data, items: [{
          ...pendingBaseTree,
          reviewState: 'CONFIRMED',
          verificationStatus: 'CONFIRMED',
          canConfirmMunicipality: false,
          reviewedAt: '2026-12-22T20:00:00.000Z',
          reviewedById: 'manager-a',
        }] },
      })
    mocks.patch.mockResolvedValue({ data: {} })
    const wrapper = mountPage()
    await flushPromises()

    await buttonByName(wrapper, 'Base MapTree').trigger('click')
    await flushPromises()
    await buttonByName(wrapper, 'Confirmar árvore neste ponto').trigger('click')
    await flushPromises()

    expect(mocks.patch).toHaveBeenCalledTimes(1)
    expect(mocks.patch).toHaveBeenCalledWith(
      '/tree-governance/municipality-review/tree-101/confirm',
      { municipalityCode: '2304400' },
    )
    expect(mocks.get).toHaveBeenLastCalledWith('/trees/inventory/manage', expect.objectContaining({
      params: expect.objectContaining({ scope: 'MAPTREE' }),
    }))
    expect(wrapper.text()).toContain('estado persistido')
    expect(wrapper.findAll('button').some((button) => button.text().trim() === 'Confirmar árvore neste ponto')).toBe(false)
  })

  it('does not expose confirmation to a manager without API permission', async () => {
    mocks.get
      .mockResolvedValueOnce(listResponse)
      .mockResolvedValueOnce({
        data: { ...baseListResponse.data, items: [{ ...pendingBaseTree, canConfirmMunicipality: false }] },
      })
    const wrapper = mountPage()
    await flushPromises()

    await buttonByName(wrapper, 'Base MapTree').trigger('click')
    await flushPromises()

    expect(wrapper.findAll('button').some((button) => button.text().trim() === 'Confirmar árvore neste ponto')).toBe(false)
    expect(mocks.patch).not.toHaveBeenCalled()
  })

  it('uses the ADMIN assignment route for an unassociated legacy review', async () => {
    const legacyEntry = {
      treeId: 'legacy-tree',
      status: 'SUGGESTED',
      suggestedCode: '2304400',
      matchedCodes: ['2304400'],
      tree: { ...tree, id: 'legacy-tree', organizationId: null },
    }
    mocks.route.path = '/admin/trees'
    mocks.get.mockImplementation((path: string) => {
      if (path === '/tree-governance/admin/municipality-review') return Promise.resolve({ data: [legacyEntry] })
      return Promise.resolve(listResponse)
    })
    mocks.post.mockResolvedValue({ data: {} })
    mocks.patch.mockResolvedValue({ data: {} })
    const wrapper = mountPage()
    await flushPromises()

    await buttonByName(wrapper, 'Atribuir município').trigger('click')
    await flushPromises()

    expect(mocks.patch).toHaveBeenCalledTimes(1)
    expect(mocks.patch).toHaveBeenCalledWith(
      '/tree-governance/admin/municipality-review/legacy-tree/assign',
      { municipalityCode: '2304400' },
    )
    expect(wrapper.text()).toContain('revisão recarregada do estado persistido')
  })

  it('sends only one confirmation while the first request is still in flight', async () => {
    let finishConfirmation!: (response: { data: Record<string, never> }) => void
    mocks.get
      .mockResolvedValueOnce(listResponse)
      .mockResolvedValueOnce(baseListResponse)
      .mockResolvedValueOnce(baseListResponse)
    mocks.patch.mockReturnValueOnce(new Promise((resolve) => { finishConfirmation = resolve }))
    const wrapper = mountPage()
    await flushPromises()

    await buttonByName(wrapper, 'Base MapTree').trigger('click')
    await flushPromises()
    const confirmButton = buttonByName(wrapper, 'Confirmar árvore neste ponto')
    await confirmButton.trigger('click')
    await confirmButton.trigger('click')

    expect(mocks.patch).toHaveBeenCalledTimes(1)
    finishConfirmation({ data: {} })
    await flushPromises()
  })

  it('refreshes permission after a conflict without retrying the confirmation', async () => {
    mocks.get
      .mockResolvedValueOnce(listResponse)
      .mockResolvedValueOnce(baseListResponse)
      .mockResolvedValueOnce({
        data: { ...baseListResponse.data, items: [{ ...pendingBaseTree, canConfirmMunicipality: false }] },
      })
    mocks.patch.mockRejectedValue({ response: { status: 409, data: { message: 'A revisão já mudou.' } } })
    const wrapper = mountPage()
    await flushPromises()

    await buttonByName(wrapper, 'Base MapTree').trigger('click')
    await flushPromises()
    await buttonByName(wrapper, 'Confirmar árvore neste ponto').trigger('click')
    await flushPromises()

    expect(mocks.patch).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('A revisão já mudou.')
    expect(wrapper.findAll('button').some((button) => button.text().trim() === 'Confirmar árvore neste ponto')).toBe(false)
  })
})

import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  replace: vi.fn(),
  route: { query: {} as Record<string, string | string[]> },
}))

vi.mock('@/plugins/apiConnect', () => ({
  apiConnect: { get: mocks.get, post: mocks.post, patch: mocks.patch },
}))

vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ replace: mocks.replace }),
}))

import ManagerTreesPage from '../ManagerTreesPage.vue'

const tree = {
  id: 'tree-101',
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
})

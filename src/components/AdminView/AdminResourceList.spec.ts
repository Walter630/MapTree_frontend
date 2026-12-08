import { flushPromises, shallowMount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AdminResourceList from './AdminResourceList.vue'

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/plugins/apiConnect', () => ({
  apiConnect: {
    get: mocks.get,
    patch: mocks.patch,
    delete: mocks.delete,
  },
}))

const managerOne = {
  id: 'manager-1',
  name: 'Gestora Um',
  email: 'um@example.test',
  cpf: '11111111111',
  phone: '85999990001',
  isActive: true,
  organizationId: 'company-1',
}
const managerTwo = {
  id: 'manager-2',
  name: 'Gestor Dois',
  email: 'dois@example.test',
  cpf: '22222222222',
  phone: '85999990002',
  isActive: true,
  organizationId: 'company-1',
}
const managerThree = {
  id: 'manager-3',
  name: 'Gestor Disponível',
  email: 'disponivel@example.test',
  cpf: '33333333333',
  phone: '85999990003',
  isActive: true,
  organizationId: null,
}
const company = {
  id: 'company-1',
  name: 'Empresa Teste',
  taxId: '12345678000190',
  isOutsourced: false,
  managerId: 'manager-1',
  manager: managerOne,
  managers: [managerOne, managerTwo],
  managerIds: ['manager-1', 'manager-2'],
  isActive: true,
}

type ResourceListVm = {
  fields: { name: string; taxId: string; managerIds: string[]; isActive: boolean }
  editForm: { validate: () => Promise<{ valid: boolean }> } | null
  openEdit: (record: unknown) => void
  saveEdit: () => Promise<void>
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.get.mockImplementation(async (url: string) => ({
    data: url === '/organizations' ? [company] : [managerOne, managerTwo, managerThree],
  }))
})

describe('lista administrativa de empresas', () => {
  it('edita os gestores vinculados à empresa pela API administrativa', async () => {
    mocks.patch.mockResolvedValue({ data: company })
    const wrapper = shallowMount(AdminResourceList, {
      props: { kind: 'companies' },
      global: {
        stubs: Object.fromEntries(
          [
            'PageHeader',
            'v-alert',
            'v-autocomplete',
            'v-avatar',
            'v-btn',
            'v-card',
            'v-card-actions',
            'v-card-text',
            'v-chip',
            'v-container',
            'v-data-table',
            'v-dialog',
            'v-form',
            'v-icon',
            'v-select',
            'v-snackbar',
            'v-spacer',
            'v-text-field',
          ].map((name) => [name, true]),
        ),
      },
    })
    await flushPromises()
    const vm = wrapper.vm as unknown as ResourceListVm
    vm.editForm = { validate: async () => ({ valid: true }) }
    vm.openEdit({ ...company, relatedName: 'Gestora Um, Gestor Dois' })
    vm.fields.managerIds = ['manager-1', 'manager-3']

    await vm.saveEdit()

    expect(mocks.patch).toHaveBeenCalledWith('/organizations/company-1', {
      name: 'Empresa Teste',
      taxId: '12345678000190',
      managerIds: ['manager-1', 'manager-3'],
      isActive: true,
    })
    expect(mocks.get).toHaveBeenCalledWith('/users', { params: { role: 'MANAGER' } })
    wrapper.unmount()
  })
})

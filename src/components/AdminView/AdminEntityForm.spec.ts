import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { routerKey } from 'vue-router'
import AdminEntityForm from './AdminEntityForm.vue'
const post = vi.fn()
const get = vi.fn()
vi.mock('@/plugins/apiConnect', () => ({
  apiConnect: {
    post: (...args: unknown[]) => post(...args),
    get: (...args: unknown[]) => get(...args),
  },
}))
globalThis.ResizeObserver ||= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}
const vuetify = createVuetify({ components, directives })
function mountForm(kind: 'company' | 'manager' = 'manager') {
  const push = vi.fn()
  const wrapper = mount(AdminEntityForm, {
    props: { kind },
    global: {
      plugins: [vuetify],
      provide: { [routerKey as symbol]: { push } },
      stubs: { PageHeader: true },
    },
  })
  return { wrapper, push }
}
type FormVm = {
  fields: {
    name: string
    taxId: string
    managerIds: string[]
    email: string
    cpf: string
    phone: string
    password: string
    organizationId: string | null
    isOutsourced: boolean
    isActive: boolean
  }
  save: () => Promise<void>
}
async function fill(wrapper: ReturnType<typeof mountForm>['wrapper']) {
  const vm = wrapper.vm as unknown as FormVm
  Object.assign(vm.fields, {
    name: 'Teste de cadastro',
    email: 'test@example.test',
    cpf: '529.982.247-25',
    phone: '(85) 99999-0000',
    password: 'valid-test-password',
  })
  await nextTick()
  return vm
}
beforeEach(() => {
  post.mockReset()
  get.mockReset().mockResolvedValue({ data: [] })
})
describe('Cadastro administrativo de gestor', () => {
  it('usa o endpoint administrativo e envia o perfil MANAGER, sem cadastro público', async () => {
    post.mockResolvedValue({ data: { id: 'manager' } })
    const { wrapper, push } = mountForm()
    const vm = await fill(wrapper)
    await vm.save()
    await flushPromises()
    expect(post).toHaveBeenCalledWith(
      '/users',
      expect.objectContaining({ role: 'MANAGER', cpf: '52998224725', phone: '85999990000' }),
    )
    expect(push).toHaveBeenCalledWith('/admin/managers')
    wrapper.unmount()
  })
  it('mantém os campos quando a API rejeita o cadastro e não navega', async () => {
    post.mockRejectedValue({
      isAxiosError: true,
      response: { status: 409, data: { message: 'E-mail já cadastrado.' } },
    })
    const { wrapper, push } = mountForm()
    const vm = await fill(wrapper)
    await vm.save()
    expect(wrapper.text()).toContain('E-mail já cadastrado.')
    expect(vm.fields.name).toBe('Teste de cadastro')
    expect(push).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('cria uma empresa com vários gestores vinculados', async () => {
    get.mockResolvedValue({
      data: [
        { id: 'manager-1', name: 'Gestor Um', isActive: true, organizationId: null },
        { id: 'manager-2', name: 'Gestor Dois', isActive: true, organizationId: null },
      ],
    })
    post.mockResolvedValue({ data: { id: 'company-1' } })
    const { wrapper, push } = mountForm('company')
    await flushPromises()
    const vm = wrapper.vm as unknown as FormVm
    Object.assign(vm.fields, {
      name: 'Empresa Teste',
      taxId: '12.345.678/0001-90',
      managerIds: ['manager-1', 'manager-2'],
      isActive: true,
    })
    await nextTick()
    await vm.save()
    await flushPromises()

    expect(post).toHaveBeenCalledWith('/organizations', expect.objectContaining({
      managerId: 'manager-1',
      managerIds: ['manager-1', 'manager-2'],
    }))
    expect(push).toHaveBeenCalledWith('/admin/companies')
    wrapper.unmount()
  })

  it('vincula um novo gestor à empresa selecionada no cadastro', async () => {
    get.mockResolvedValue({ data: [{ id: 'company-1', name: 'Empresa Teste', isActive: true }] })
    post.mockResolvedValue({ data: { id: 'manager-1' } })
    const { wrapper } = mountForm('manager')
    await flushPromises()
    const vm = await fill(wrapper)
    vm.fields.organizationId = 'company-1'
    await vm.save()

    expect(post).toHaveBeenCalledWith('/users', expect.objectContaining({
      role: 'MANAGER',
      organizationId: 'company-1',
    }))
    wrapper.unmount()
  })
})

import { computed, defineComponent, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { treeMarkerPreferenceStorageKey, useTreeMarkerPreference } from './treeMarkerPreference'

const Harness = defineComponent({
  setup() {
    const userId = ref<string | null>('user-a')
    const preference = useTreeMarkerPreference(computed(() => userId.value))
    return { userId, preference }
  },
  template: '<div><span data-testid="size">{{ preference.size }}</span></div>',
})

beforeEach(() => {
  window.localStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
})

it('persists the selected size per account and restores it after a session reload', async () => {
  window.localStorage.setItem(treeMarkerPreferenceStorageKey('user-a'), 'large')
  const wrapper = mount(Harness)
  expect(wrapper.get('[data-testid="size"]').text()).toBe('large')
  wrapper.vm.preference.setSize('small')
  expect(window.localStorage.getItem(treeMarkerPreferenceStorageKey('user-a'))).toBe('small')
  wrapper.unmount()

  const restored = mount(Harness)
  expect(restored.get('[data-testid="size"]').text()).toBe('small')
  restored.unmount()
})

it('restores the new account preference on session change and rejects corrupted values', async () => {
  window.localStorage.setItem(treeMarkerPreferenceStorageKey('user-a'), 'broken')
  window.localStorage.setItem(treeMarkerPreferenceStorageKey('user-b'), 'large')
  const wrapper = mount(Harness)
  expect(wrapper.get('[data-testid="size"]').text()).toBe('medium')

  wrapper.vm.userId = 'user-b'
  await flushPromises()
  expect(wrapper.get('[data-testid="size"]').text()).toBe('large')
  wrapper.vm.userId = 'user-a'
  await flushPromises()
  expect(wrapper.get('[data-testid="size"]').text()).toBe('medium')
  wrapper.unmount()
})

it('mantém a escolha na sessão quando o localStorage está bloqueado', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError')
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError')
  })
  const wrapper = mount(Harness)
  expect(wrapper.get('[data-testid="size"]').text()).toBe('medium')
  wrapper.vm.preference.setSize('large')
  await flushPromises()
  expect(wrapper.get('[data-testid="size"]').text()).toBe('large')
  wrapper.unmount()
})

it('sincroniza a escolha entre os mapas abertos para a mesma conta', async () => {
  const first = mount(Harness)
  const second = mount(Harness)
  first.vm.preference.setSize('small')
  await flushPromises()
  expect(second.get('[data-testid="size"]').text()).toBe('small')
  first.unmount()
  second.unmount()
})

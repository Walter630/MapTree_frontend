import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import type { PruningApiRecord } from '@/types/treeApi'
import ManagerReportsView from '../ManagerReportsView.vue'

const get = vi.fn()
const DataTableStub = defineComponent({
  name: 'VDataTable',
  props: ['headers', 'items', 'search', 'loading', 'itemsPerPage', 'itemsPerPageOptions', 'itemsPerPageText'],
  setup(props, { slots }) {
    return () => h('div', {
      'data-testid': 'reports-table',
      'data-items-per-page': props.itemsPerPage,
      'data-items-per-page-options': (props.itemsPerPageOptions as unknown[] | undefined)?.join(','),
      'data-items-per-page-text': props.itemsPerPageText,
    }, (props.items as unknown[] | undefined)?.length ? [] : slots['no-data']?.())
  },
})

function mountPage() {
  return mount(ManagerReportsView, {
    global: {
      plugins: [createVuetify({ components, directives })],
      mocks: {
        $api: { get: (...args: unknown[]) => get(...args) },
        $router: { push: vi.fn() },
      },
      stubs: { PageHeader: true, VDataTable: DataTableStub },
    },
  })
}

describe('ManagerReportsView', () => {
  beforeEach(() => {
    get.mockReset()
    const date = new Date().toISOString()
    const pruningTypes = ['LIGHT', 'MODERATE', 'HEAVY'] as const
    const prunings: PruningApiRecord[] = Array.from({ length: 9 }, (_, index) => ({
      id: `pruning-${index}`,
      idTree: `tree-${index}`,
      date,
      type: pruningTypes[index % pruningTypes.length] ?? 'LIGHT',
    }))
    get.mockImplementation((path: string) =>
      Promise.resolve({ data: path === '/pruning' ? prunings : [] }),
    )
  })

  it('uses API pruning rows for the monthly chart and keeps total/type statistics', async () => {
    const wrapper = mountPage()
    await flushPromises()

    const vm = wrapper.vm as unknown as {
      prunings: PruningApiRecord[]
      chartData: Array<{ count: number; percent: number }>
      pruningStats: Array<{ value: number }>
    }
    expect(vm.prunings).toHaveLength(9)
    expect(vm.chartData.at(-1)).toMatchObject({ count: 9, percent: 100 })
    expect(vm.pruningStats.map(({ value }) => value)).toEqual([33, 33, 33])
    expect(get).toHaveBeenCalledWith('/pruning')
  })

  it('keeps Portuguese pruning labels, page-size choices and an explicit empty state', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as { getPruningTypeLabel: (type: string) => string }
    expect(vm.getPruningTypeLabel('HEAVY')).toContain('Pesada')
    expect(vm.getPruningTypeLabel('MODERATE')).toContain('Moderada')
    expect(vm.getPruningTypeLabel('LIGHT')).toContain('Leve')
    expect(wrapper.get('[data-testid="reports-table"]').attributes()).toMatchObject({
      'data-items-per-page': '10',
      'data-items-per-page-options': '10,25,50',
      'data-items-per-page-text': 'Itens por página:',
    })

    get.mockResolvedValue({ data: [] })
    const empty = mountPage()
    await flushPromises()
    expect(empty.get('[data-testid="reports-table"]').text()).toContain('Nenhum dado disponível')
  })
})

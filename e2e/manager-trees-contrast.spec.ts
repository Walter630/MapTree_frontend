import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const tree = {
  id: 'tree-101',
  updatedAt: '2026-12-02T12:00:00.000Z',
  latitude: -4.83333,
  longitude: -38.05,
  address: 'Rua das Árvores, 10',
  status: 'NORMAL',
  inspectionPending: false,
  species: { commonName: 'Ipê-Amarelo', scientificName: 'Handroanthus albus' },
}
const archivedTree = { ...tree, archivedAt: '2026-12-01T10:00:00.000Z' }

async function openInventory(page: Page, theme: 'light' | 'dark', width: number, height: number) {
  const base = test.info().project.use.baseURL as string
  const uiOrigin = new URL(base).origin
  let previewCount = 0
  let archiveAttempts = 0
  let isArchived = false

  await page.setViewportSize({ width, height })
  await page.addInitScript((preference) => {
    localStorage.setItem('accessToken', 'playwright-test-token')
    localStorage.setItem('maptree:theme-preference', preference)
  }, theme)
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === uiOrigin ? route.continue() : route.abort(),
  )
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname === '/api/users/me/profile') {
      return route.fulfill({
        status: 200,
        json: {
          id: 'manager-1',
          name: 'Gestor de teste',
          email: 'manager@example.test',
          role: 'MANAGER',
          isActive: true,
          organization: { id: 'company-1', name: 'Empresa de teste' },
        },
      })
    }
    if (url.pathname === '/api/trees/inventory/manage' && request.method() === 'GET') {
      const showArchived = url.searchParams.get('status') === 'ARCHIVED'
      const records = isArchived === showArchived ? [isArchived ? archivedTree : tree] : []
      return route.fulfill({
        status: 200,
        json: { items: records, total: records.length, page: 1, limit: 50 },
      })
    }
    if (url.pathname === `/api/trees/${tree.id}/archive-preview` && request.method() === 'GET') {
      previewCount += 1
      return route.fulfill({
        status: 200,
        json: {
          tree,
          pendingServicesCount: previewCount > 1 ? 3 : 2,
          updatedAt: tree.updatedAt,
        },
      })
    }
    if (url.pathname === `/api/trees/${tree.id}` && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: tree })
    }
    if (url.pathname === `/api/trees/${tree.id}/archive` && request.method() === 'POST') {
      archiveAttempts += 1
      if (archiveAttempts === 1) return route.fulfill({ status: 409, json: { message: 'Versão alterada' } })
      isArchived = true
      return route.fulfill({ status: 201, json: { tree: archivedTree } })
    }
    if (url.pathname === `/api/trees/${tree.id}/restore` && request.method() === 'POST') {
      isArchived = false
      return route.fulfill({ status: 201, json: { tree } })
    }
    if (url.pathname === `/api/trees/${tree.id}/location` && request.method() === 'PATCH') {
      return route.fulfill({ status: 200, json: tree })
    }
    return route.fulfill({ status: 200, json: [] })
  })

  await page.goto('/manager/trees')
  await expect(page.getByRole('heading', { name: 'Gerenciar árvores' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Ipê-Amarelo' })).toBeVisible()
}

async function contrastMetrics(page: Page) {
  return page.evaluate(() => {
    const luminance = (color: string) => {
      const modernSrgb = color.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/)
      const values = modernSrgb
        ? modernSrgb.slice(1).map((value) => Number(value) * 255)
        : color.match(/[\d.]+/g)?.slice(0, 3).map(Number)
      if (!values || values.length < 3) throw new Error(`Cor não reconhecida: ${color}`)
      const channels = values.map((value) => {
        const normalized = value / 255
        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!
    }
    const ratio = (foreground: string, background: string) => {
      const first = luminance(foreground)
      const second = luminance(background)
      return Number(((Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)).toFixed(2))
    }
    const color = (selector: string, pseudo?: string) => {
      const element = document.querySelector<HTMLElement>(selector)
      if (!element) throw new Error(`Elemento não encontrado: ${selector}`)
      return getComputedStyle(element, pseudo).color
    }
    const background = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector)
      if (!element) throw new Error(`Elemento não encontrado: ${selector}`)
      return getComputedStyle(element).backgroundColor
    }

    const surface = background('.manager-trees-page > section > div')
    const dialogSurface = background('.archive-dialog')
    const fieldSurface = background('textarea[placeholder]')
    const submitSurface = background('.archive-submit')
    const outlineElement = document.activeElement as HTMLElement

    return {
      species: ratio(color('li h2'), surface),
      dialogTitle: ratio(color('#archive-dialog-title'), dialogSurface),
      typedReason: ratio(color('textarea[placeholder]'), fieldSurface),
      placeholder: ratio(color('textarea[placeholder]', '::placeholder'), fieldSurface),
      archiveAction: ratio(color('.archive-action'), surface),
      submitAction: ratio(color('.archive-submit'), submitSurface),
      cancelAction: ratio(color('.dialog-footer button[type="button"]'), dialogSurface),
      activeFilter: ratio(
        color('[role="group"] button[aria-pressed="true"]'),
        background('[role="group"] button[aria-pressed="true"]'),
      ),
      activeBadge: ratio(color('.inventory-tag--success'), background('.inventory-tag--success')),
      searchBorder: ratio(
        getComputedStyle(document.querySelector<HTMLInputElement>('input[type="search"]')!).borderTopColor,
        surface,
      ),
      reasonBorder: ratio(
        getComputedStyle(document.querySelector<HTMLTextAreaElement>('textarea[placeholder]')!).borderTopColor,
        fieldSurface,
      ),
      focus: ratio(getComputedStyle(outlineElement).outlineColor, dialogSurface),
      focusWidth: Number.parseFloat(getComputedStyle(outlineElement).outlineWidth),
      focusStyle: getComputedStyle(outlineElement).outlineStyle,
      focusedTag: outlineElement.tagName.toLowerCase(),
      theme: document.documentElement.dataset.theme,
    }
  })
}

async function dialogMetrics(page: Page, dialogSelector: string, titleSelector: string) {
  return page.evaluate(({ dialogSelector, titleSelector }) => {
    const luminance = (color: string) => {
      const modernSrgb = color.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/)
      const values = modernSrgb
        ? modernSrgb.slice(1).map((value) => Number(value) * 255)
        : color.match(/[\d.]+/g)?.slice(0, 3).map(Number)
      if (!values || values.length < 3) throw new Error(`Cor não reconhecida: ${color}`)
      const channels = values.map((value) => {
        const normalized = value / 255
        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!
    }
    const ratio = (foreground: string, background: string) => {
      const first = luminance(foreground)
      const second = luminance(background)
      return Number(((Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)).toFixed(2))
    }
    const dialog = document.querySelector<HTMLElement>(dialogSelector)
    const title = document.querySelector<HTMLElement>(titleSelector)
    if (!dialog || !title) throw new Error('Diálogo ou título não encontrado')
    const dialogBackground = getComputedStyle(dialog).backgroundColor
    const fields = [...dialog.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')]
    const buttons = [...dialog.querySelectorAll<HTMLButtonElement>('button')]
    const activeElement = document.activeElement as HTMLElement
    return {
      title: ratio(getComputedStyle(title).color, dialogBackground),
      fields: fields.map((field) => ({
        text: ratio(getComputedStyle(field).color, getComputedStyle(field).backgroundColor),
        border: ratio(getComputedStyle(field).borderTopColor, getComputedStyle(field).backgroundColor),
      })),
      buttons: buttons.map((button) => {
        const style = getComputedStyle(button)
        const background = style.backgroundColor === 'rgba(0, 0, 0, 0)' ? dialogBackground : style.backgroundColor
        return ratio(style.color, background)
      }),
      focus: ratio(getComputedStyle(activeElement).outlineColor, dialogBackground),
      focusWidth: Number.parseFloat(getComputedStyle(activeElement).outlineWidth),
      focusStyle: getComputedStyle(activeElement).outlineStyle,
    }
  }, { dialogSelector, titleSelector })
}

async function saveDarkDesktopEvidence(page: Page, theme: 'light' | 'dark', viewport: string, kind: 'inventory' | 'archive') {
  if (theme !== 'dark' || viewport !== 'desktop') return
  const evidenceDirectory = resolve('design-evidence/tree-archive-panel')
  mkdirSync(evidenceDirectory, { recursive: true })
  const filename = kind === 'inventory'
    ? 'manager-trees-dark-inventory-1440x900.png'
    : 'manager-trees-dark-archive-dialog-1440x900.png'
  await page.screenshot({ path: resolve(evidenceDirectory, filename), fullPage: true })
}

for (const theme of ['light', 'dark'] as const) {
  for (const viewport of [
    { label: 'desktop', width: 1440, height: 900 },
    { label: 'celular', width: 390, height: 844 },
  ]) {
    test(`${theme}: contraste e arquivamento em ${viewport.label}`, async ({ page }) => {
      await openInventory(page, theme, viewport.width, viewport.height)
      await expect(page.locator('.manager-trees-page')).toHaveCSS(
        'background-color',
        theme === 'dark' ? 'rgb(16, 18, 20)' : 'rgb(246, 246, 246)',
      )

      await saveDarkDesktopEvidence(page, theme, viewport.label, 'inventory')

      await page.getByRole('button', { name: 'Editar localização' }).click()
      const locationDialog = page.getByRole('dialog', { name: 'Editar localização' })
      await expect(locationDialog).toBeVisible()
      const locationFields = locationDialog.locator('input')
      await locationFields.first().focus()
      await page.keyboard.press('Tab')
      const locationMetrics = await dialogMetrics(page, 'dialog[aria-labelledby="location-dialog-title"]', '#location-dialog-title')
      expect(locationMetrics.title).toBeGreaterThanOrEqual(4.5)
      expect(locationMetrics.fields).toHaveLength(3)
      for (const field of locationMetrics.fields) {
        expect(field.text).toBeGreaterThanOrEqual(4.5)
        expect(field.border).toBeGreaterThanOrEqual(3)
      }
      expect(locationMetrics.buttons.every((ratio) => ratio >= 4.5)).toBe(true)
      expect(locationMetrics.focus).toBeGreaterThanOrEqual(3)
      expect(locationMetrics.focusWidth).toBeGreaterThanOrEqual(2)
      expect(locationMetrics.focusStyle).toBe('solid')
      await locationDialog.getByRole('button', { name: 'Cancelar' }).click()
      await expect(locationDialog).toBeHidden()

      await page.getByRole('button', { name: 'Excluir do inventário' }).click()
      const dialog = page.getByRole('dialog', { name: 'Excluir do inventário' })
      await expect(dialog).toBeVisible()
      const reason = page.getByLabel(/Motivo do arquivamento/)
      await expect(reason).toBeFocused()
      await reason.fill('Cadastro duplicado')
      await page.keyboard.press('Tab')

      const metrics = await contrastMetrics(page)
      expect(metrics.theme).toBe(theme)
      expect(metrics.species).toBeGreaterThanOrEqual(4.5)
      expect(metrics.dialogTitle).toBeGreaterThanOrEqual(4.5)
      expect(metrics.typedReason).toBeGreaterThanOrEqual(4.5)
      expect(metrics.placeholder).toBeGreaterThanOrEqual(4.5)
      expect(metrics.archiveAction).toBeGreaterThanOrEqual(4.5)
      expect(metrics.submitAction).toBeGreaterThanOrEqual(4.5)
      expect(metrics.cancelAction).toBeGreaterThanOrEqual(4.5)
      expect(metrics.activeFilter).toBeGreaterThanOrEqual(4.5)
      expect(metrics.activeBadge).toBeGreaterThanOrEqual(4.5)
      expect(metrics.searchBorder).toBeGreaterThanOrEqual(3)
      expect(metrics.reasonBorder).toBeGreaterThanOrEqual(3)
      expect(metrics.focus).toBeGreaterThanOrEqual(3)
      expect(metrics.focusWidth).toBeGreaterThanOrEqual(2)
      expect(metrics.focusStyle).toBe('solid')

      await saveDarkDesktopEvidence(page, theme, viewport.label, 'archive')

      await page.getByRole('button', { name: 'Cancelar' }).click()
      await expect(dialog).toBeHidden()

      await page.getByRole('button', { name: 'Excluir do inventário' }).click()
      await page.getByLabel(/Motivo do arquivamento/).fill('Localização incorreta')
      await page.getByRole('button', { name: 'Arquivar árvore' }).click()
      await expect(page.getByRole('alert')).toContainText('Confira a prévia atualizada')
      await expect(dialog).toContainText('3')
      const errorMetrics = await page.getByRole('alert').evaluate((element) => {
        const style = getComputedStyle(element)
        return { color: style.color, background: style.backgroundColor }
      })
      expect(contrastRatio(errorMetrics.color, errorMetrics.background)).toBeGreaterThanOrEqual(4.5)
      await page.getByRole('button', { name: 'Arquivar árvore' }).click()
      await expect(page.locator('.manager-message--success')).toContainText('tree-101 arquivada')
      const successColors = await page.locator('.manager-message--success').evaluate((element) => {
        const style = getComputedStyle(element)
        return { color: style.color, background: style.backgroundColor }
      })
      expect(contrastRatio(successColors.color, successColors.background)).toBeGreaterThanOrEqual(4.5)
      await page.getByRole('button', { name: 'Arquivadas' }).click()
      await expect(page.getByRole('heading', { name: 'Ipê-Amarelo' })).toBeVisible()
      await page.getByRole('button', { name: 'Restaurar', exact: true }).click()
      const restoreDialog = page.getByRole('dialog', { name: 'Restaurar árvore' })
      await expect(restoreDialog).toBeVisible()
      const restoreFields = restoreDialog.locator('input')
      await restoreFields.first().focus()
      await page.keyboard.press('Tab')
      const restoreMetrics = await dialogMetrics(page, 'dialog[aria-labelledby="restore-dialog-title"]', '#restore-dialog-title')
      expect(restoreMetrics.title).toBeGreaterThanOrEqual(4.5)
      expect(restoreMetrics.fields).toHaveLength(2)
      for (const field of restoreMetrics.fields) {
        expect(field.text).toBeGreaterThanOrEqual(4.5)
        expect(field.border).toBeGreaterThanOrEqual(3)
      }
      expect(restoreMetrics.buttons.every((ratio) => ratio >= 4.5)).toBe(true)
      expect(restoreMetrics.focus).toBeGreaterThanOrEqual(3)
      expect(restoreMetrics.focusWidth).toBeGreaterThanOrEqual(2)
      expect(restoreMetrics.focusStyle).toBe('solid')
      await restoreDialog.getByRole('button', { name: 'Restaurar árvore' }).click()
      await expect(restoreDialog).toBeHidden()
      await expect(page.locator('.manager-message--success')).toContainText('tree-101 restaurada')

      await page.goto('/manager/map')
      await page.goto(`/manager/trees?archiveTreeId=${tree.id}`)
      await expect(page.getByRole('dialog', { name: 'Excluir do inventário' })).toBeVisible()
      await page.getByRole('button', { name: 'Cancelar' }).click()
    })
  }
}

function contrastRatio(foreground: string, background: string) {
  const luminance = (color: string) => {
    const modernSrgb = color.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/)
    const values = modernSrgb
      ? modernSrgb.slice(1).map((value) => Number(value) * 255)
      : color.match(/[\d.]+/g)?.slice(0, 3).map(Number)
    if (!values || values.length < 3) throw new Error(`Cor não reconhecida: ${color}`)
    const channels = values.map((value) => {
      const normalized = value / 255
      return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!
  }
  const first = luminance(foreground)
  const second = luminance(background)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

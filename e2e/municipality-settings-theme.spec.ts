import { expect, test } from '@playwright/test'

const organizationId = '507f1f77bcf86cd799439011'
const originalGeometry = {
  type: 'Polygon',
  coordinates: [[[-38.6, -3.8], [-38.5, -3.8], [-38.5, -3.7], [-38.6, -3.8]]],
}
const previewGeometry = {
  type: 'Polygon',
  coordinates: [[[-38.7, -3.9], [-38.6, -3.9], [-38.6, -3.8], [-38.7, -3.9]]],
}

for (const theme of ['light', 'dark'] as const) {
  test(`configuração municipal preserva contraste, prévia e mensagens no tema ${theme}`, async ({ page }) => {
    let patchAttempts = 0
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem('accessToken', 'playwright-test-token')
      localStorage.setItem('maptree:theme-preference', selectedTheme)
    }, theme)
    await page.route('**/api/users/me/profile', (route) => route.fulfill({
      status: 200,
      json: {
        id: 'manager-1',
        name: 'Gestor de teste',
        email: 'manager@example.test',
        role: 'MANAGER',
        isActive: true,
        organizationId,
        organization: { id: organizationId, name: 'Equipe de campo' },
      },
    }))
    await page.route(`**/api/organizations/${organizationId}`, (route) => route.fulfill({
      status: 200,
      json: {
        id: organizationId,
        name: 'Equipe de campo',
        municipalityCode: '2304400',
        municipalityUf: 'CE',
        municipalityName: 'Fortaleza',
        municipalityGeometry: originalGeometry,
        municipalityGeometryRetrievedAt: '2026-12-28T12:00:00.000Z',
      },
    }))
    await page.route(`**/api/organizations/${organizationId}/municipality`, async (route) => {
      patchAttempts += 1
      if (patchAttempts === 1) {
        return route.fulfill({ status: 503, json: { message: 'Falha temporária para regressão.' } })
      }
      return route.fulfill({
        status: 200,
        json: {
          id: organizationId,
          name: 'Equipe de campo',
          municipalityCode: '2304401',
          municipalityUf: 'CE',
          municipalityName: 'Limoeiro do Norte',
          municipalityGeometry: previewGeometry,
        },
      })
    })
    await page.route('https://servicodados.ibge.gov.br/**', async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path.includes('/malhas/municipios/2304401')) {
        return route.fulfill({
          status: 200,
          json: {
            type: 'FeatureCollection',
            features: [{
              type: 'Feature',
              properties: { codarea: '2304401' },
              geometry: previewGeometry,
            }],
          },
        })
      }
      return route.fulfill({
        status: 200,
        json: [
          { id: 2304400, nome: 'Fortaleza' },
          { id: 2304401, nome: 'Limoeiro do Norte' },
        ],
      })
    })

    await page.goto('/manager/municipality')
    await expect(page.getByRole('heading', { name: 'Município e limite oficial' })).toBeVisible()
    const preview = page.getByRole('complementary', { name: 'Prévia do limite municipal' })
    await expect(preview.locator('.municipality-settings-page__boundary')).toBeVisible()

    const contrastRatio = await page.evaluate(() => {
      const luminance = (color: string) => {
        if (!CSS.supports('color', color)) throw new Error(`Cor inválida: ${color}`)
        const canvas = document.createElement('canvas')
        canvas.width = 1
        canvas.height = 1
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) throw new Error('Canvas indisponível para converter a cor computada.')
        context.fillStyle = color
        context.fillRect(0, 0, 1, 1)
        const channels = Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3).map((value) => {
          const normalized = value / 255
          return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
        })
        return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722
      }
      const ratio = (foreground: string, background: string) => {
        const pair = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
        return (pair[0]! + 0.05) / (pair[1]! + 0.05)
      }
      const page = document.querySelector<HTMLElement>('.municipality-settings-page')!
      const field = page.querySelector<HTMLSelectElement>('#municipality-uf')!
      const fieldStyle = getComputedStyle(field)
      return {
        page: ratio(getComputedStyle(page).color, getComputedStyle(page).backgroundColor),
        field: ratio(fieldStyle.color, fieldStyle.backgroundColor),
        fieldColors: { foreground: fieldStyle.color, background: fieldStyle.backgroundColor },
      }
    })
    expect(contrastRatio.page).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio.field, `Contraste do campo UF: ${JSON.stringify(contrastRatio.fieldColors)}`)
      .toBeGreaterThanOrEqual(4.5)

    await page.getByLabel('Município').selectOption('2304401')
    await page.getByRole('button', { name: 'Pré-visualizar limite oficial' }).click()
    await expect(preview.locator('.municipality-settings-page__boundary')).toBeVisible()
    const confirm = page.getByLabel(/Confirmo a alteração do município/)
    await confirm.check()
    const save = page.getByRole('button', { name: 'Salvar configuração oficial' })
    await save.click()
    await expect(page.getByRole('alert')).toContainText('Falha temporária para regressão.')
    await save.click()
    await expect(page.getByRole('status')).toContainText('Limite oficial salvo para Limoeiro do Norte / CE.')
    await expect.poll(() => page.locator('body').evaluate((element) => element.scrollWidth))
      .toBeLessThanOrEqual(390)
  })
}

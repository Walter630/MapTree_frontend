import { expect, test } from '@playwright/test'

test('convite de funcionário carrega, registra e se adapta a três larguras', async ({ page }) => {
  const base = test.info().project.use.baseURL as string
  const uiOrigin = new URL(base).origin
  const registrationCalls: Array<Record<string, unknown>> = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))

  await page.route('**/*', async (route) => {
    const requestUrl = new URL(route.request().url())
    if (requestUrl.origin === uiOrigin) return route.continue()
    if (requestUrl.pathname.endsWith('/organizations/invitations/preview')) {
      return route.fulfill({
        status: 200,
        json: {
          email: 'pessoa@example.test',
          companyName: 'Empresa de Teste',
          expiresAt: '2026-12-07T00:00:00.000Z',
        },
      })
    }
    if (requestUrl.pathname.endsWith('/organizations/invitations/register')) {
      registrationCalls.push(route.request().postDataJSON() as Record<string, unknown>)
      return route.fulfill({ status: 201, json: { id: 'employee-test' } })
    }
    return route.abort()
  })

  await page.goto('/accept-invitation?token=invite-token-for-browser-test')
  await expect(page.getByRole('heading', { name: 'Entre para Empresa de Teste' })).toBeVisible()
  await expect(page.getByText('pessoa@example.test', { exact: true }).first()).toBeVisible()
  await page.addStyleTag({ content: '#__vue-devtools-container__ { display: none !important; }' })

  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'MapTree' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeFocused()

  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: width < 500 ? 812 : 900 })
    await expect(page.locator('.invitation-panel')).toBeVisible()
    await expect.poll(() => page.locator('body').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({
      path: test.info().outputPath(`invitation-${width}.png`),
      animations: 'disabled',
    })
  }

  await page.getByRole('button', { name: 'Criar conta' }).click()
  await page.getByLabel('Nome completo').fill('Pessoa de Teste')
  await page.getByLabel('CPF').fill('123.456.789-00')
  await page.getByLabel('Telefone').fill('(85) 99999-0000')
  await page.getByLabel('Senha').fill('senha-segura')
  await page.getByRole('button', { name: 'Criar conta', exact: true }).last().click()
  await expect(page.getByRole('status')).toContainText('Conta criada.')
  expect(registrationCalls).toEqual([
    {
      token: 'invite-token-for-browser-test',
      name: 'Pessoa de Teste',
      cpf: '12345678900',
      phone: '85999990000',
      password: 'senha-segura',
    },
  ])
  expect(pageErrors).toEqual([])
})

test('gestor envia convite pelo endpoint da organização sem criar usuário diretamente', async ({ page }) => {
  const base = test.info().project.use.baseURL as string
  const uiOrigin = new URL(base).origin
  const requests: Array<{ method: string; path: string; body?: Record<string, unknown> }> = []
  await page.addInitScript(() => localStorage.setItem('accessToken', 'manager-browser-test-token'))
  await page.route('**/*', async (route) => {
    const request = route.request()
    const requestUrl = new URL(request.url())
    if (requestUrl.origin === uiOrigin) return route.continue()
    const path = requestUrl.pathname
    if (path.endsWith('/users/me/profile')) {
      return route.fulfill({
        status: 200,
        json: {
          id: 'manager-test',
          name: 'Gestora de Teste',
          email: 'gestora@example.test',
          role: 'MANAGER',
          isActive: true,
          organizationId: 'organization-test',
          organization: { id: 'organization-test', name: 'Empresa de Teste' },
        },
      })
    }
    if (path.endsWith('/organizations/invitations') && request.method() === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown>
      requests.push({ method: request.method(), path, body })
      return route.fulfill({ status: 201, json: { email: body.email, expiresAt: '2026-12-07T00:00:00.000Z' } })
    }
    requests.push({ method: request.method(), path })
    return route.fulfill({ status: 200, json: [] })
  })

  await page.goto('/manager/register-employee')
  await expect(page.getByText('Convide alguém para sua empresa')).toBeVisible()
  await page.locator('input[type="email"]').fill('  Pessoa@Example.TEST  ')
  await page.getByRole('button', { name: 'Enviar convite' }).click()
  await expect(page.getByRole('status')).toContainText('Convite enviado para pessoa@example.test.')

  expect(requests).toContainEqual({
    method: 'POST',
    path: '/api/organizations/invitations',
    body: { email: 'pessoa@example.test' },
  })
  expect(requests.some((request) => request.method === 'POST' && request.path.endsWith('/users'))).toBe(false)
})

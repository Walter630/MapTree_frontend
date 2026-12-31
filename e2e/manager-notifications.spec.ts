import { expect, test, type Page } from '@playwright/test'

const first = {
  id: 'risk:tree-a:measurement-a',
  type: 'RISK',
  titulo: 'Risco A',
  descricao: 'Aviso de teste A',
  tempo: 'Agora',
  prioridade: 'ALTA',
  prioridadeCor: 'error',
  icon: 'mdi-alert',
  iconColor: 'error',
}
const second = {
  ...first,
  id: 'schedule:schedule-b:occurrence-b',
  type: 'SCHEDULE',
  titulo: 'Agenda B',
}

async function prepareNotifications(page: Page) {
  const hidden = new Set<string>()
  let holdNextRead = false
  let accessRevoked = false
  let release!: () => void
  let captured!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const held = new Promise<void>((resolve) => {
    captured = resolve
  })
  await page.addInitScript(() => localStorage.setItem('accessToken', 'manager-test-session'))
  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.pathname === '/api/users/me/profile') {
      return route.fulfill({
        status: 200,
        json: {
          id: 'manager-a',
          name: 'Gestor de teste',
          email: 'manager@example.test',
          role: 'MANAGER',
          isActive: true,
          organizationId: 'company-a',
          organization: { id: 'company-a', name: 'Equipe A' },
        },
      })
    }
    if (url.pathname.startsWith('/api/manager/notifications/')) {
      if (accessRevoked)
        return route.fulfill({ status: 403, json: { message: 'Vínculo revogado' } })
      const id = decodeURIComponent(url.pathname.slice('/api/manager/notifications/'.length))
      if (req.postDataJSON().hidden) hidden.add(id)
      else hidden.delete(id)
      return route.fulfill({ status: 200, json: { notificationId: id, hidden: hidden.has(id) } })
    }
    if (url.pathname === '/api/manager/notifications') {
      if (accessRevoked)
        return route.fulfill({ status: 403, json: { message: 'Vínculo revogado' } })
      const json = {
        visible: [first, second].filter((item) => !hidden.has(item.id)),
        hidden: [first, second].filter((item) => hidden.has(item.id)),
      }
      if (holdNextRead) {
        holdNextRead = false
        captured()
        await gate
      }
      return route.fulfill({ status: 200, json })
    }
    return route.fulfill({ status: 200, json: [] })
  })
  await page.goto('/manager/notifications')
  await expect(page.locator('.notification-card')).toHaveCount(2)
  return {
    hidden,
    holdRead: () => {
      holdNextRead = true
    },
    held,
    release,
    revoke: () => {
      accessRevoked = true
    },
  }
}

test('duas ocultações conservam cartões e contadores após GET fora de ordem e reload', async ({
  page,
}) => {
  const fixture = await prepareNotifications(page)
  const cardA = page.locator('.notification-card').filter({ hasText: 'Risco A' })
  const cardB = page.locator('.notification-card').filter({ hasText: 'Agenda B' })
  try {
    fixture.holdRead()
    await cardA.getByRole('button', { name: 'Ocultar', exact: true }).click()
    await fixture.held
    await cardB.getByRole('button', { name: 'Ocultar', exact: true }).click()
    await expect(page.locator('.notification-card')).toHaveCount(0)
    await page.getByRole('tab', { name: 'Ocultas (2)', exact: true }).click()
    await expect(cardA.getByRole('button', { name: 'Restaurando…', exact: true })).toBeDisabled()
    fixture.release()
    await expect(cardA.getByRole('button', { name: 'Restaurar', exact: true })).toBeEnabled()
    await expect(page.getByRole('tab', { name: 'Ocultas (2)', exact: true })).toBeVisible()
    await expect(page.locator('.notification-card')).toHaveCount(2)
    expect([...fixture.hidden].sort()).toEqual([first.id, second.id].sort())
    await page.reload()
    await expect(page.locator('.notification-card')).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'Ocultas (2)', exact: true })).toBeVisible()
  } finally {
    fixture.release()
  }
})

test('403 invalida o GET capturado antes da revogação e mantém as listas vazias', async ({
  page,
}) => {
  const fixture = await prepareNotifications(page)
  try {
    fixture.holdRead()
    await page
      .locator('.notification-card')
      .filter({ hasText: 'Risco A' })
      .getByRole('button', { name: 'Ocultar', exact: true })
      .click()
    await fixture.held
    fixture.revoke()
    await page
      .locator('.notification-card')
      .filter({ hasText: 'Agenda B' })
      .getByRole('button', { name: 'Ocultar', exact: true })
      .click()
    await expect(page.getByRole('alert')).toContainText('Seu acesso às notificações mudou')
    const oldResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/manager/notifications' &&
        response.status() === 200,
    )
    fixture.release()
    await (await oldResponse).finished()
    // Aguarda o processamento da resposta e a próxima renderização do Vue.
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    )
    await expect(page.locator('.notification-card')).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'Ocultas', exact: true })).toBeVisible()
    await expect(page.getByRole('alert')).toContainText('Seu acesso às notificações mudou')
  } finally {
    fixture.release()
  }
})

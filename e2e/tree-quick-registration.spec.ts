import { expect, test, type Page } from '@playwright/test'

const userId = '507f1f77bcf86cd799439001'
const organizationId = '507f1f77bcf86cd799439011'
const speciesId = '507f1f77bcf86cd799439010'
const species = {
  id: speciesId,
  commonName: 'Ipê',
  scientificName: 'Handroanthus',
  family: 'Bignoniaceae',
}

const localVisualMunicipalityGeometry = {
  type: 'Polygon',
  coordinates: [[
    [-38.17, -5.22],
    [-38.08, -5.22],
    [-38.08, -5.14],
    [-38.17, -5.14],
    [-38.17, -5.22],
  ]],
}

interface MapFixtureOptions {
  municipalityGeometry?: unknown
  role?: 'USER' | 'MANAGER' | 'ADMIN'
  path?: string
  viewport?: { width: number; height: number }
  boundaryRequestGate?: Promise<void>
  municipalityName?: string
  showTutorial?: boolean
  treesUnavailable?: boolean
  failBoundsAfterFirst?: boolean
  loadedTrees?: Array<{ id: string; latitude: number; longitude: number; [field: string]: unknown }>
  initialProfile?: Record<string, unknown>
  treeDetails?: Record<string, unknown>
  treeDetailsById?: Record<string, Record<string, unknown> | null>
  speciesList?: typeof species[]
  allowOpenStreetMapTiles?: boolean
}

async function prepareMap(page: Page, options: MapFixtureOptions = {}) {
  const municipalityGeometry = options.municipalityGeometry ?? localVisualMunicipalityGeometry
  const base = test.info().project.use.baseURL as string
  const uiOrigin = new URL(base).origin
  await page.setViewportSize(options.viewport ?? { width: 390, height: 844 })
  await page.addInitScript(
    ({ storageUserId, storageOrganizationId, showTutorial }) => {
      localStorage.setItem('accessToken', 'playwright-test-token')
      if (!showTutorial) {
        localStorage.setItem(
          'map-registration-tutorial:v2:' + storageUserId + ':' + storageOrganizationId,
          'completed',
        )
      }
    },
    {
      storageUserId: userId,
      storageOrganizationId: organizationId,
      showTutorial: options.showTutorial ?? false,
    },
  )
  await page.route('**/*', (route) => {
    const requestUrl = new URL(route.request().url())
    const isOpenStreetMapTile = requestUrl.hostname.endsWith('.tile.openstreetmap.org')
    return requestUrl.origin === uiOrigin || (options.allowOpenStreetMapTiles && isOpenStreetMapTile)
      ? route.continue()
      : route.abort()
  })
  let boundsRequestCount = 0
  const boundsQueries: string[] = []
  const treeDetailRequestIds: string[] = []
  let profileRequestCount = 0
  let currentProfileOverride = options.initialProfile
  let currentLoadedTrees = options.loadedTrees ?? []
  const currentTreeDetailsById: Record<string, Record<string, unknown> | null> = {
    ...options.treeDetailsById,
  }
  let resolveInitialBounds!: () => void
  const initialBoundsReady = new Promise<void>((resolve) => { resolveInitialBounds = resolve })
  let initialBoundsResolved = false
  let pageLoadCount = 0
  page.on('load', () => { pageLoadCount += 1 })
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname === '/api/users/me/profile') {
      profileRequestCount += 1
      if (currentProfileOverride) {
        return route.fulfill({ status: 200, json: currentProfileOverride })
      }
      const role = options.role === 'ADMIN'
        ? 'ADMIN'
        : new URL(page.url()).pathname.startsWith('/manager/')
          ? 'MANAGER'
          : 'USER'
      return route.fulfill({
        status: 200,
        json: {
          id: userId,
          name: 'Operadora de teste',
          email: 'operator@example.test',
          role,
          isActive: true,
          organizationId,
          organization: { id: organizationId, name: 'Equipe de campo' },
        },
      })
    }
    if (url.pathname === '/api/organizations/' + organizationId) {
      await options.boundaryRequestGate
      return route.fulfill({
        status: 200,
        json: {
          name: 'Equipe de campo',
          municipalityName: options.municipalityName ?? 'Município de teste',
          municipalityUf: 'CE',
          municipalityGeometry,
        },
      })
    }
    if (url.pathname === '/api/species' && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: options.speciesList ?? [species] })
    }
    if (url.pathname === '/api/trees/nearby' || url.pathname === '/api/trees/bounds') {
      if (url.pathname === '/api/trees/bounds') {
        boundsRequestCount += 1
        boundsQueries.push(url.search)
        if (options.failBoundsAfterFirst && boundsRequestCount > 1) {
          const response = await route.fulfill({ status: 503, json: { message: 'temporary failure' } })
          if (!initialBoundsResolved) {
            initialBoundsResolved = true
            resolveInitialBounds()
          }
          return response
        }
      }
      if (options.treesUnavailable) {
        const response = await route.fulfill({ status: 503, json: { message: 'temporary failure' } })
        if (url.pathname === '/api/trees/bounds' && !initialBoundsResolved) {
          initialBoundsResolved = true
          resolveInitialBounds()
        }
        return response
      }
      const response = await route.fulfill({ status: 200, json: currentLoadedTrees })
      if (url.pathname === '/api/trees/bounds' && !initialBoundsResolved) {
        initialBoundsResolved = true
        resolveInitialBounds()
      }
      return response
    }
    if (request.method() === 'GET' && /^\/api\/trees\/[^/]+$/.test(url.pathname)) {
      const treeId = decodeURIComponent(url.pathname.slice('/api/trees/'.length))
      treeDetailRequestIds.push(treeId)
      if (Object.prototype.hasOwnProperty.call(currentTreeDetailsById, treeId)) {
        const detail = currentTreeDetailsById[treeId]
        return detail
          ? route.fulfill({ status: 200, json: detail })
          : route.fulfill({ status: 404, json: { message: 'tree not found' } })
      }
      if (options.treeDetails && (!options.treeDetails.id || String(options.treeDetails.id) === treeId)) {
        return route.fulfill({ status: 200, json: options.treeDetails })
      }
      if (options.treeDetails || Object.keys(currentTreeDetailsById).length > 0) {
        return route.fulfill({ status: 404, json: { message: 'tree not found' } })
      }
      return route.fulfill({ status: 200, json: [] })
    }
    if (url.pathname === '/api/regions' || url.pathname === '/api/trees/cities') {
      return route.fulfill({ status: 200, json: [] })
    }
    return route.fulfill({ status: 200, json: [] })
  })
  await page.goto(options.path ?? '/user/mapUser')
  await expect(page.getByTestId('map-area-banner')).toBeVisible()
  return {
    setProfile: (profile: Record<string, unknown>) => { currentProfileOverride = profile },
    setLoadedTrees: (trees: MapFixtureOptions['loadedTrees']) => { currentLoadedTrees = trees ?? [] },
    setTreeDetails: (id: string, detail: Record<string, unknown> | null) => { currentTreeDetailsById[id] = detail },
    getTreeDetailRequestIds: () => [...treeDetailRequestIds],
    getBoundsQueries: () => [...boundsQueries],
    waitForInitialBounds: () => initialBoundsReady,
    getPageLoadCount: () => pageLoadCount,
    getBoundsRequestCount: () => boundsRequestCount,
    getProfileRequestCount: () => profileRequestCount,
  }
}

async function prepareMapTreeRestoreAfterTransientFailure(page: Page) {
  const baseTree = {
    id: 'base-tree',
    name: 'Ipê compartilhado',
    createdById: 'admin-owner',
    source: 'MAPTREE',
    municipalityCode: '2304400',
    verificationStatus: 'PENDING',
    reviewState: 'PENDING',
    canConfirmMunicipality: true,
    latitude: -5.18,
    longitude: -38.12,
    status: 'NORMAL',
    species: { commonName: 'Ipê', scientificName: 'Handroanthus' },
  }
  const privateTree = {
    id: 'private-tree',
    name: 'Árvore privada',
    createdById: userId,
    source: 'USER',
    isMine: true,
    latitude: -5.179,
    longitude: -38.121,
    status: 'NORMAL',
    species: { commonName: 'Oiti', scientificName: 'Licania tomentosa' },
  }
  const updatedBaseTree = {
    ...baseTree,
    name: 'Ipê compartilhado atualizado',
    canConfirmMunicipality: false,
  }
  const fixture = await prepareMap(page, {
    role: 'MANAGER',
    path: '/manager/map?treeMapLat=-5.18&treeMapLng=-38.12&treeMapZoom=17',
    viewport: { width: 1280, height: 900 },
    loadedTrees: [baseTree, privateTree],
    treeDetailsById: {
      'base-tree': baseTree,
      'private-tree': null,
    },
  })
  let baseTreeDetailRequests = 0
  let nextDetailFailure = 503
  let shouldFailNextDetail = false
  let detailFailures = 0
  await page.route('**/api/trees/base-tree', async (route) => {
    if (route.request().method() === 'GET') {
      baseTreeDetailRequests += 1
      if (shouldFailNextDetail) {
        shouldFailNextDetail = false
        detailFailures += 1
        return route.fulfill({ status: nextDetailFailure, json: { message: 'temporary failure' } })
      }
    }
    return route.fallback()
  })

  await fixture.waitForInitialBounds()
  const marker = page.getByRole('button', { name: /identificação base-tree/i })
  await expect(marker).toBeVisible()
  await expect(page.getByRole('button', { name: /identificação private-tree/i })).toBeVisible()
  await marker.click()
  await expect(page.locator('.ai-drawer')).toBeVisible()
  await expect(page.getByTestId('confirm-map-tree-municipality')).toBeVisible()
  await expect(page.getByTestId('ai-drawer-tree-name')).toHaveText('Ipê compartilhado')
  expect(baseTreeDetailRequests).toBe(1)

  await page.locator('#pruning-map-container').evaluate((element) => {
    element.setAttribute('data-e2e-map-instance', 'before-unlink')
  })
  const boundsBeforeUnlink = fixture.getBoundsRequestCount()
  const boundsQueryBeforeUnlink = fixture.getBoundsQueries().at(-1)
  const urlBeforeUnlink = page.url()
  const accessTokenBeforeUnlink = await page.evaluate(() => localStorage.getItem('accessToken'))

  fixture.setLoadedTrees([updatedBaseTree])
  fixture.setTreeDetails('base-tree', updatedBaseTree)
  fixture.setProfile({
    id: userId,
    name: 'Gestor sem vínculo',
    email: 'manager@example.test',
    role: 'MANAGER',
    isActive: true,
    organizationId: null,
    organization: null,
  })
  shouldFailNextDetail = true
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByTestId('map-selection-restore-error')).toBeVisible()

  return {
    baseTree,
    privateTree,
    updatedBaseTree,
    fixture,
    marker,
    boundsBeforeUnlink,
    boundsQueryBeforeUnlink,
    urlBeforeUnlink,
    accessTokenBeforeUnlink,
    getBaseTreeDetailRequests: () => baseTreeDetailRequests,
    getDetailFailures: () => detailFailures,
    failNextDetailWith: (status: number) => {
      nextDetailFailure = status
      shouldFailNextDetail = true
    },
  }
}

async function activateQuickRegistration(page: Page, selectSpecies = true) {
  await expect(page.getByTestId('map-tap-instruction')).toContainText(
    'Para cadastrar: toque no local da árvore, escolha a espécie e clique em Salvar árvore.',
  )
  if (selectSpecies) {
    await clickMap(page)
    await expect(page.getByTestId('tree-registration-bar')).toBeVisible()
    await expect(page.getByTestId('quick-tree-boundary-status')).toContainText('Município de teste / CE')
    await chooseSpecies(page)
  }
}

async function chooseSpecies(page: Page) {
  const speciesPicker = page.getByRole('combobox', { name: 'Espécie da árvore' })
  await expect(speciesPicker).toBeEnabled()
  await speciesPicker.fill('Ipê')
  await page.getByRole('option', { name: /Ipê/ }).click()
  await expect(page.locator('.tree-registration-species-selection')).toHaveText('Ipê')
}

async function mapPosition(page: Page, xOffset = 0) {
  const map = page.locator('#pruning-map-container')
  const bounds = (await map.boundingBox()) ?? { width: 0, height: 0 }
  expect(bounds.width).toBeGreaterThan(0)
  expect(bounds.height).toBeGreaterThan(0)
  return { x: Math.round(bounds.width / 2) + xOffset, y: Math.round(bounds.height / 2) }
}

async function clickMap(page: Page, xOffset = 0, clickCount = 1) {
  await expect(page.locator('.locating-overlay')).toHaveCount(0)
  await page.locator('#pruning-map-container').click({
    position: await mapPosition(page, xOffset),
    clickCount,
    delay: 40,
  })
}

async function expectMapLayoutAtViewport(
  page: Page,
  viewport: { width: number; height: number },
) {
  await page.setViewportSize(viewport)
  const search = await page.locator('.top-search-bar').boundingBox()
  const area = await page.getByTestId('map-area-banner').boundingBox()
  const registration = await page.getByTestId('tree-registration-bar').boundingBox()
  const pin = await page.locator('.tree-registration-pin').boundingBox()
  expect(search).not.toBeNull()
  expect(area).not.toBeNull()
  expect(registration).not.toBeNull()
  expect(pin).not.toBeNull()
  const searchBox = search as NonNullable<typeof search>
  const areaBox = area as NonNullable<typeof area>
  const registrationBox = registration as NonNullable<typeof registration>
  const pinBox = pin as NonNullable<typeof pin>
  expect(areaBox.y).toBeGreaterThanOrEqual(searchBox.y + searchBox.height - 1)
  const bodyWidth = await page.locator('body').evaluate((element) => element.scrollWidth)
  expect(bodyWidth).toBeLessThanOrEqual(viewport.width)
  await expect(page.getByRole('region', { name: 'Cadastro de árvores pelo mapa' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Espécie da árvore' })).toBeVisible()
  const saveButton = await page.getByTestId('quick-tree-save').boundingBox()
  expect(saveButton?.height ?? 0).toBeGreaterThanOrEqual(44)
  expect(registrationBox.x).toBeGreaterThanOrEqual(0)
  expect(registrationBox.y).toBeGreaterThanOrEqual(0)
  expect(registrationBox.x + registrationBox.width).toBeLessThanOrEqual(viewport.width + 1)
  expect(registrationBox.y + registrationBox.height).toBeLessThanOrEqual(viewport.height + 1)
  for (const [name, control] of [
    ['app bar', page.locator('.v-app-bar')],
    ['search', page.locator('.top-search-bar')],
    ['area banner', page.getByTestId('map-area-banner')],
    ['filters', page.getByTestId('map-status-filters')],
    ['map style', page.getByTestId('floating-actions-right')],
  ]) {
    const controlBox = await control.boundingBox()
    if (!controlBox) continue
    const overlaps =
      registrationBox.x < controlBox.x + controlBox.width &&
      registrationBox.x + registrationBox.width > controlBox.x &&
      registrationBox.y < controlBox.y + controlBox.height &&
      registrationBox.y + registrationBox.height > controlBox.y
    expect(
      overlaps,
      `${name}: o cartão deve deixar os controles principais do mapa acessíveis ${JSON.stringify({ registrationBox, controlBox })}`,
    ).toBe(false)
  }
  const horizontalGap = Math.max(
    pinBox.x - (registrationBox.x + registrationBox.width),
    registrationBox.x - (pinBox.x + pinBox.width),
    0,
  )
  const verticalGap = Math.max(
    pinBox.y - (registrationBox.y + registrationBox.height),
    registrationBox.y - (pinBox.y + pinBox.height),
    0,
  )
  expect(horizontalGap < 96 || verticalGap < 96).toBe(true)
  await expect(page.getByTestId('tree-registration-bar')).not.toHaveClass(/bottom-sheet/)
}

test('funcionário com vínculo ativo cadastra somente dentro do município da empresa', async ({ page }) => {
  const treeRequests: Array<{ payload: Record<string, unknown>; idempotencyKey: string }> = []
  const fixture = await prepareMap(page)
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    treeRequests.push({
      payload: route.request().postDataJSON() as Record<string, unknown>,
      idempotencyKey: route.request().headers()['idempotency-key'] || '',
    })
    return route.fulfill({
      status: 201,
      json: { id: 'employee-tree-1', createdById: userId, source: 'USER', soilStatus: 'PENDING' },
    })
  })

  await clickMap(page)
  await chooseSpecies(page)
  await page.getByTestId('quick-tree-save').click()
  await expect(page.locator('.map-registration-live-region')).toHaveText('Árvore cadastrada')
  await expect(page.getByRole('button', { name: /identificação employee-tree-1/i })).toBeVisible()
  expect(treeRequests).toHaveLength(1)
  expect(treeRequests[0]?.idempotencyKey).not.toBe('')
  expect(treeRequests[0]?.payload).toMatchObject({ idSpecies: speciesId, status: 'NORMAL', vigor: 'GOOD' })
  expect(treeRequests[0]?.payload).not.toHaveProperty('sharedMunicipalityCode')
  expect(fixture.getProfileRequestCount()).toBeGreaterThan(0)
})

test('gestor sem vínculo vê a Base MapTree somente para leitura e não abre o tutorial', async ({ page }) => {
  await prepareMap(page, {
    role: 'MANAGER',
    path: '/manager/map',
    showTutorial: true,
    initialProfile: {
      id: userId,
      name: 'Gestor sem vínculo',
      email: 'manager@example.test',
      role: 'MANAGER',
      isActive: true,
      organizationId: null,
      organization: null,
    },
  })

  await expect(page.getByTestId('map-readonly-title')).toHaveText('Base MapTree · Somente leitura')
  await expect(page.getByTestId('map-tap-instruction')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Como cadastrar' })).toHaveCount(0)
  await expect(page.getByTestId('quick-tree-tutorial')).toHaveCount(0)
  await clickMap(page)
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
})

test('gestor de empresa inativa também recebe somente leitura', async ({ page }) => {
  await prepareMap(page, {
    role: 'MANAGER',
    path: '/manager/map',
    showTutorial: true,
    initialProfile: {
      id: userId,
      name: 'Gestor de empresa inativa',
      email: 'manager@example.test',
      role: 'MANAGER',
      isActive: true,
      organizationId,
      organization: { id: organizationId, name: 'Equipe de campo', isActive: false },
    },
  })

  await expect(page.getByTestId('map-readonly-title')).toBeVisible()
  await expect(page.getByTestId('quick-tree-tutorial')).toHaveCount(0)
  await expect(page.getByTestId('map-tap-instruction')).toHaveCount(0)
})

test('recusa de gravação revalida o vínculo e encerra o rascunho sem recarregar', async ({ page }) => {
  const fixture = await prepareMap(page, {
    role: 'MANAGER',
    path: '/manager/map',
  })
  let createAttempts = 0
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    createAttempts += 1
    return route.fulfill({ status: 404, json: { message: 'organization link inactive' } })
  })

  await clickMap(page)
  await chooseSpecies(page)
  const urlBeforeSave = page.url()
  fixture.setProfile({
    id: userId,
    name: 'Gestor sem vínculo',
    email: 'manager@example.test',
    role: 'MANAGER',
    isActive: true,
    organizationId: null,
    organization: null,
  })
  await page.getByTestId('quick-tree-save').click()

  await expect(page.getByTestId('map-readonly-title')).toBeVisible()
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  expect(createAttempts).toBe(1)
  expect(fixture.getProfileRequestCount()).toBeGreaterThan(1)
  expect(page.url()).toBe(urlBeforeSave)
  expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBe('playwright-test-token')
})

test('gestor perde o vínculo com a árvore MapTree aberta e restaura detalhes atuais sem recarregar', async ({ page }) => {
  const baseTree = {
    id: 'base-tree',
    name: 'Ipê compartilhado',
    createdById: 'admin-owner',
    source: 'MAPTREE',
    municipalityCode: '2304400',
    verificationStatus: 'PENDING',
    reviewState: 'PENDING',
    canConfirmMunicipality: true,
    latitude: -5.18,
    longitude: -38.12,
    status: 'NORMAL',
    species: { commonName: 'Ipê', scientificName: 'Handroanthus' },
  }
  const privateTree = {
    id: 'private-tree',
    name: 'Árvore privada',
    createdById: userId,
    source: 'USER',
    isMine: true,
    latitude: -5.179,
    longitude: -38.121,
    status: 'NORMAL',
    species: { commonName: 'Oiti', scientificName: 'Licania tomentosa' },
  }
  const updatedBaseTree = {
    ...baseTree,
    name: 'Ipê compartilhado atualizado',
    canConfirmMunicipality: false,
  }
  const fixture = await prepareMap(page, {
    role: 'MANAGER',
    path: '/manager/map?treeMapLat=-5.18&treeMapLng=-38.12&treeMapZoom=17',
    viewport: { width: 1280, height: 900 },
    loadedTrees: [baseTree, privateTree],
    treeDetailsById: {
      'base-tree': baseTree,
      'private-tree': null,
    },
  })
  await fixture.waitForInitialBounds()
  const marker = page.getByRole('button', { name: /identificação base-tree/i })
  await expect(marker).toBeVisible()
  await expect(page.getByRole('button', { name: /identificação private-tree/i })).toBeVisible()
  await marker.click()
  await expect(page.locator('.ai-drawer')).toBeVisible()
  await expect(page.getByTestId('confirm-map-tree-municipality')).toBeVisible()
  await expect(page.getByTestId('ai-drawer-tree-name')).toHaveText('Ipê compartilhado')
  const initialTreeDetailReads = fixture.getTreeDetailRequestIds().filter((id) => id === 'base-tree').length
  expect(initialTreeDetailReads).toBe(1)
  await page.locator('#pruning-map-container').evaluate((element) => {
    element.setAttribute('data-e2e-map-instance', 'before-unlink')
  })
  const boundsBeforeUnlink = fixture.getBoundsRequestCount()
  const boundsQueryBeforeUnlink = fixture.getBoundsQueries().at(-1)
  const urlBeforeUnlink = page.url()
  const accessTokenBeforeUnlink = await page.evaluate(() => localStorage.getItem('accessToken'))

  fixture.setLoadedTrees([updatedBaseTree])
  fixture.setTreeDetails('base-tree', updatedBaseTree)
  fixture.setProfile({
    id: userId,
    name: 'Gestor sem vínculo',
    email: 'manager@example.test',
    role: 'MANAGER',
    isActive: true,
    organizationId: null,
    organization: null,
  })
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

  await expect(page.getByTestId('map-readonly-title')).toBeVisible()
  await expect(page.getByTestId('map-tap-instruction')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Como cadastrar' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /identificação base-tree/i })).toBeVisible()
  await expect(page.getByRole('button', { name: /identificação private-tree/i })).toHaveCount(0)
  await expect(page.locator('.ai-drawer')).toBeVisible()
  await expect(page.getByTestId('ai-drawer-tree-name')).toHaveText('Ipê compartilhado atualizado')
  await expect(page.getByTestId('confirm-map-tree-municipality')).toHaveCount(0)
  expect(fixture.getProfileRequestCount()).toBeGreaterThan(1)
  expect(fixture.getBoundsRequestCount()).toBe(boundsBeforeUnlink + 1)
  expect(fixture.getBoundsQueries().at(-1)).toBe(boundsQueryBeforeUnlink)
  expect(fixture.getTreeDetailRequestIds().filter((id) => id === 'base-tree')).toHaveLength(2)
  expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBe(accessTokenBeforeUnlink)
  expect(page.url()).toBe(urlBeforeUnlink)
  expect(fixture.getPageLoadCount()).toBe(1)
  await expect(page.locator('#pruning-map-container')).toHaveAttribute(
    'data-e2e-map-instance',
    'before-unlink',
  )
  expect(await page.evaluate(async () => (await fetch('/api/trees/private-tree')).status)).toBe(404)
})

test('503 transitório mantém a recuperação ao voltar para a mesma aba', async ({ page }) => {
  const scenario = await prepareMapTreeRestoreAfterTransientFailure(page)

  expect(scenario.getBaseTreeDetailRequests()).toBe(2)
  expect(scenario.getDetailFailures()).toBe(1)
  expect(scenario.fixture.getBoundsRequestCount()).toBe(scenario.boundsBeforeUnlink + 1)
  expect(scenario.fixture.getBoundsQueries().at(-1)).toBe(scenario.boundsQueryBeforeUnlink)
  await expect(page.getByTestId('retry-map-selection-restore')).toBeVisible()
  await expect(page.locator('.ai-drawer')).toHaveCount(0)

  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

  await expect(page.locator('.ai-drawer')).toBeVisible()
  await expect(page.getByTestId('ai-drawer-tree-name')).toHaveText('Ipê compartilhado atualizado')
  await expect(page.getByTestId('map-selection-restore-error')).toHaveCount(0)
  await expect(page.getByTestId('confirm-map-tree-municipality')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /identificação base-tree/i })).toBeVisible()
  await expect(page.getByRole('button', { name: /identificação private-tree/i })).toHaveCount(0)
  expect(scenario.getBaseTreeDetailRequests()).toBe(3)
  expect(scenario.getDetailFailures()).toBe(1)
  expect(scenario.fixture.getBoundsRequestCount()).toBe(scenario.boundsBeforeUnlink + 2)
  expect(scenario.fixture.getBoundsQueries().at(-1)).toBe(scenario.boundsQueryBeforeUnlink)
  expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBe(
    scenario.accessTokenBeforeUnlink,
  )
  expect(page.url()).toBe(scenario.urlBeforeUnlink)
  expect(scenario.fixture.getPageLoadCount()).toBe(1)
  await expect(page.locator('#pruning-map-container')).toHaveAttribute(
    'data-e2e-map-instance',
    'before-unlink',
  )
})

test('botão repete a consulta sem duplicar requisições e permite nova tentativa após outro 503', async ({ page }) => {
  const scenario = await prepareMapTreeRestoreAfterTransientFailure(page)
  scenario.failNextDetailWith(503)

  let releaseDetail!: () => void
  let signalHeldDetail!: () => void
  const heldDetail = new Promise<void>((resolve) => { releaseDetail = resolve })
  const heldRequestStarted = new Promise<void>((resolve) => { signalHeldDetail = resolve })
  let heldDetailRequests = 0
  await page.route('**/api/trees/base-tree', async (route) => {
    if (route.request().method() === 'GET') {
      heldDetailRequests += 1
      signalHeldDetail()
      await heldDetail
    }
    return route.fallback()
  })

  try {
    await page.getByTestId('retry-map-selection-restore').dblclick()
    await heldRequestStarted
    expect(scenario.getBaseTreeDetailRequests()).toBe(2)
  } finally {
    releaseDetail()
  }

  await expect(page.getByTestId('map-selection-restore-error')).toBeVisible()
  expect(heldDetailRequests).toBe(1)
  expect(scenario.getBaseTreeDetailRequests()).toBe(3)
  expect(scenario.getDetailFailures()).toBe(2)

  await page.getByTestId('retry-map-selection-restore').click()

  await expect(page.locator('.ai-drawer')).toBeVisible()
  await expect(page.getByTestId('ai-drawer-tree-name')).toHaveText('Ipê compartilhado atualizado')
  expect(scenario.getBaseTreeDetailRequests()).toBe(4)
  expect(scenario.getDetailFailures()).toBe(2)
})

for (const status of [403, 404]) {
  test(`recusa HTTP ${status} descarta a restauração pendente`, async ({ page }) => {
    const scenario = await prepareMapTreeRestoreAfterTransientFailure(page)
    scenario.failNextDetailWith(status)

    await page.getByTestId('retry-map-selection-restore').click()

    await expect(page.locator('.ai-drawer')).toHaveCount(0)
    await expect(page.getByTestId('map-selection-restore-error')).toHaveCount(0)
    const detailRequestsAfterRefusal = scenario.getBaseTreeDetailRequests()
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect.poll(() => scenario.getBaseTreeDetailRequests()).toBe(detailRequestsAfterRefusal)
  })
}

for (const invalidDetails of [
  { label: 'origem privada', patch: { source: 'USER' } },
  { label: 'ID incompatível', patch: { id: 'different-tree' } },
]) {
  test(`${invalidDetails.label} não reabre dados após 503`, async ({ page }) => {
    const scenario = await prepareMapTreeRestoreAfterTransientFailure(page)
    scenario.fixture.setTreeDetails('base-tree', {
      ...scenario.updatedBaseTree,
      ...invalidDetails.patch,
    })

    await page.getByTestId('retry-map-selection-restore').click()

    await expect(page.locator('.ai-drawer')).toHaveCount(0)
    await expect(page.getByTestId('map-selection-restore-error')).toHaveCount(0)
    expect(scenario.getBaseTreeDetailRequests()).toBe(3)
  })
}

test('mudança de perfil invalida a intenção de outra área de acesso', async ({ page }) => {
  const scenario = await prepareMapTreeRestoreAfterTransientFailure(page)
  scenario.fixture.setProfile({
    id: userId,
    name: 'Gestor sem vínculo',
    email: 'manager@example.test',
    role: 'USER',
    isActive: true,
    organizationId: null,
    organization: null,
  })

  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

  await expect(page.getByTestId('map-selection-restore-error')).toHaveCount(0)
  await expect(page.locator('.ai-drawer')).toHaveCount(0)
  expect(scenario.getBaseTreeDetailRequests()).toBe(2)
})

test('alerta e botão de restauração cabem em desktop, largura intermediária e celular', async ({ page }) => {
  await prepareMapTreeRestoreAfterTransientFailure(page)
  const banner = page.getByTestId('map-area-banner')
  const title = page.getByTestId('map-readonly-title')
  const alert = page.getByTestId('map-selection-restore-error')
  const retry = page.getByTestId('retry-map-selection-restore')

  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 900, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport)
    await expect(title).toHaveText('Base MapTree · Somente leitura')
    await expect(title).toBeVisible()
    await expect(retry).toBeVisible()
    const bannerBox = await banner.boundingBox()
    const titleBox = await title.boundingBox()
    const alertBox = await alert.boundingBox()
    const retryBox = await retry.boundingBox()
    expect(bannerBox).not.toBeNull()
    expect(titleBox).not.toBeNull()
    expect(alertBox).not.toBeNull()
    expect(retryBox).not.toBeNull()
    const bannerBounds = bannerBox as NonNullable<typeof bannerBox>
    const titleBounds = titleBox as NonNullable<typeof titleBox>
    const alertBounds = alertBox as NonNullable<typeof alertBox>
    const retryBounds = retryBox as NonNullable<typeof retryBox>
    expect(alertBounds.width).toBeGreaterThanOrEqual(bannerBounds.width - 30)
    expect(alertBounds.height).toBeGreaterThan(32)
    expect(alertBounds.y).toBeGreaterThanOrEqual(titleBounds.y + titleBounds.height - 1)
    expect(retryBounds.x).toBeGreaterThanOrEqual(alertBounds.x - 1)
    expect(retryBounds.x + retryBounds.width).toBeLessThanOrEqual(
      alertBounds.x + alertBounds.width + 1,
    )
    expect(retryBounds.y + retryBounds.height).toBeLessThanOrEqual(
      alertBounds.y + alertBounds.height + 1,
    )
    expect(retryBounds.height).toBeGreaterThanOrEqual(44)
    expect(await page.locator('body').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
      viewport.width,
    )
  }
})

test('nova tentativa do alerta funciona com Tab e Enter', async ({ page }) => {
  const scenario = await prepareMapTreeRestoreAfterTransientFailure(page)
  const retry = page.getByTestId('retry-map-selection-restore')
  await page.getByRole('button', { name: 'Buscar endereço' }).focus()
  await page.keyboard.press('Tab')
  await expect(retry).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(page.locator('.ai-drawer')).toBeVisible()
  await expect(page.getByTestId('ai-drawer-tree-name')).toHaveText('Ipê compartilhado atualizado')
  expect(scenario.getBaseTreeDetailRequests()).toBe(3)
})

test('nova tentativa do alerta responde a toque', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  try {
    const page = await context.newPage()
    const scenario = await prepareMapTreeRestoreAfterTransientFailure(page)
    await page.getByTestId('retry-map-selection-restore').tap()

    await expect(page.locator('.ai-drawer')).toBeVisible()
    await expect(page.getByTestId('ai-drawer-tree-name')).toHaveText('Ipê compartilhado atualizado')
    expect(scenario.getBaseTreeDetailRequests()).toBe(3)
  } finally {
    await context.close()
  }
})

test('seleção B continua aberta quando os detalhes atrasados de A retornam', async ({ page }) => {
  const treeA = {
    id: 'base-tree',
    name: 'Ipê compartilhado',
    createdById: 'admin-owner',
    source: 'MAPTREE',
    latitude: -5.18,
    longitude: -38.12,
    status: 'NORMAL',
    species: { commonName: 'Ipê', scientificName: 'Handroanthus' },
  }
  const treeB = {
    id: 'base-tree-b',
    name: 'Oiti compartilhado',
    createdById: 'admin-owner',
    source: 'MAPTREE',
    latitude: -5.1825,
    longitude: -38.116,
    status: 'NORMAL',
    species: { commonName: 'Oiti', scientificName: 'Licania tomentosa' },
  }
  const updatedTreeA = { ...treeA, name: 'Ipê compartilhado atualizado' }
  const fixture = await prepareMap(page, {
    role: 'MANAGER',
    path: '/manager/map?treeMapLat=-5.18&treeMapLng=-38.12&treeMapZoom=17',
    viewport: { width: 1280, height: 900 },
    loadedTrees: [treeA, treeB],
    treeDetailsById: { 'base-tree': treeA, 'base-tree-b': treeB },
  })
  let holdRestoreA = false
  let signalRestoreA!: () => void
  let signalRestoreACompleted!: () => void
  let releaseRestoreA!: () => void
  const restoreAHeld = new Promise<void>((resolve) => { signalRestoreA = resolve })
  const restoreAReleased = new Promise<void>((resolve) => { releaseRestoreA = resolve })
  const restoreACompleted = new Promise<void>((resolve) => { signalRestoreACompleted = resolve })
  await page.route('**/api/trees/base-tree', async (route) => {
    if (route.request().method() === 'GET' && holdRestoreA) {
      holdRestoreA = false
      signalRestoreA()
      await restoreAReleased
      await route.fallback()
      signalRestoreACompleted()
      return
    }
    return route.fallback()
  })

  await fixture.waitForInitialBounds()
  await page.getByRole('button', {
    name: 'Analisar Ipê compartilhado, espécie Ipê, identificação base-tree, Base MapTree',
  }).click()
  await expect(page.getByTestId('ai-drawer-tree-name')).toHaveText('Ipê compartilhado')
  fixture.setLoadedTrees([updatedTreeA, treeB])
  fixture.setTreeDetails('base-tree', updatedTreeA)
  fixture.setProfile({
    id: userId,
    name: 'Gestor sem vínculo',
    email: 'manager@example.test',
    role: 'MANAGER',
    isActive: true,
    organizationId: null,
    organization: null,
  })
  holdRestoreA = true
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  try {
    await restoreAHeld
    await page.getByRole('button', {
      name: 'Analisar Oiti compartilhado, espécie Oiti, identificação base-tree-b, Base MapTree',
    }).click()
    await expect(page.getByTestId('ai-drawer-tree-name')).toHaveText('Oiti compartilhado')
  } finally {
    releaseRestoreA()
  }
  await restoreACompleted
  await expect(page.locator('.ai-drawer')).toBeVisible()
  await expect(page.getByTestId('ai-drawer-tree-name')).toHaveText('Oiti compartilhado')
})

test('perda de vínculo encerra a prática do tutorial no retorno à aba', async ({ page }) => {
  const fixture = await prepareMap(page, {
    role: 'MANAGER',
    path: '/manager/map',
    showTutorial: true,
  })
  await expect(page.getByTestId('quick-tree-tutorial')).toBeVisible()
  fixture.setProfile({
    id: userId,
    name: 'Gestor sem vínculo',
    email: 'manager@example.test',
    role: 'MANAGER',
    isActive: true,
    organizationId: null,
    organization: null,
  })

  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

  await expect(page.getByTestId('map-readonly-title')).toBeVisible()
  await expect(page.getByTestId('quick-tree-tutorial')).toHaveCount(0)
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  await expect(page.getByTestId('map-tap-instruction')).toHaveCount(0)
})

test('repete uma vez bounds com os novos limites após movimento durante a resposta', async ({ page }) => {
  const baseTree = {
    id: 'base-tree',
    createdById: 'admin-owner',
    source: 'MAPTREE',
    latitude: -5.18,
    longitude: -38.12,
    status: 'NORMAL',
    species: { commonName: 'Ipê', scientificName: 'Handroanthus' },
  }
  const fixture = await prepareMap(page, {
    role: 'MANAGER',
    path: '/manager/map?treeMapLat=-5.18&treeMapLng=-38.12&treeMapZoom=17',
    viewport: { width: 1280, height: 900 },
    loadedTrees: [baseTree],
  })
  await fixture.waitForInitialBounds()
  const marker = page.getByRole('button', { name: /identificação base-tree/i })
  await expect(marker).toHaveCount(1)
  let releaseBounds!: () => void
  let signalHeldRequest!: () => void
  const heldBounds = new Promise<void>((resolve) => { releaseBounds = resolve })
  const heldRequestStarted = new Promise<void>((resolve) => { signalHeldRequest = resolve })
  const revalidationBoundsQueries: string[] = []
  let holdNextBoundsRequest = true
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname !== '/api/trees/bounds') return route.fallback()
    revalidationBoundsQueries.push(url.search)
    if (!holdNextBoundsRequest) return route.fallback()
    holdNextBoundsRequest = false
    signalHeldRequest()
    await heldBounds
    return route.fulfill({ status: 200, json: [baseTree] })
  })

  fixture.setProfile({
    id: userId,
    name: 'Gestor sem vínculo',
    email: 'manager@example.test',
    role: 'MANAGER',
    isActive: true,
    organizationId: null,
    organization: null,
  })
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  try {
    await heldRequestStarted
    const map = page.locator('#pruning-map-container')
    const mapPane = page.locator('.leaflet-map-pane')
    const mapBox = (await map.boundingBox())!
    expect(mapBox.width).toBeGreaterThan(0)
    expect(mapBox.height).toBeGreaterThan(0)
    const paneStyleBeforeMove = await mapPane.getAttribute('style')
    await page.mouse.move(mapBox.x + mapBox.width - 90, mapBox.y + mapBox.height - 110)
    await page.mouse.down()
    await page.mouse.move(mapBox.x + mapBox.width - 240, mapBox.y + mapBox.height - 110, { steps: 5 })
    await page.mouse.up()
    await expect.poll(() => mapPane.getAttribute('style')).not.toBe(paneStyleBeforeMove)
  } finally {
    releaseBounds()
  }

  await expect(page.getByTestId('map-readonly-title')).toBeVisible()
  await expect.poll(() => revalidationBoundsQueries.length).toBe(2)
  expect(revalidationBoundsQueries).toHaveLength(2)
  expect(revalidationBoundsQueries[1]).not.toBe(revalidationBoundsQueries[0])
  await expect(marker).toHaveCount(1)
})

test('estados de carregamento do limite e catálogo vazio ficam claros', async ({ page }) => {
  let releaseBoundary!: () => void
  const boundaryRequestGate = new Promise<void>((resolve) => {
    releaseBoundary = resolve
  })
  await prepareMap(page, { boundaryRequestGate })
  await expect(page.getByTestId('map-area-banner')).toContainText('Carregando limite oficial')
  await clickMap(page)
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  releaseBoundary()
  await expect(page.getByTestId('map-tap-instruction')).toBeVisible()
  await expect(page.getByTestId('map-tap-instruction')).toContainText(
    'Para cadastrar: toque no local da árvore, escolha a espécie e clique em Salvar árvore.',
  )
  await clickMap(page)
  await expect(page.getByTestId('quick-tree-boundary-status')).toContainText('Município de teste / CE')
  await expect(page.getByTestId('quick-tree-point-summary')).toContainText(
    'Ponto marcado. A árvore ainda não foi salva.',
  )
  await chooseSpecies(page)
  await expect(page.getByTestId('quick-tree-notice')).toContainText(
    'Arraste o pino ou toque em outro ponto para ajustar.',
  )

  await page.goto('/user/mapUser')
  await prepareMap(page, { speciesList: [] })
  await clickMap(page)
  await expect(page.getByTestId('quick-tree-notice')).toContainText('Nenhuma espécie disponível')
  await expect(page.getByTestId('quick-tree-notice')).toContainText('Peça ao gestor para cadastrar')
  await expect(page.getByTestId('quick-tree-save')).toBeDisabled()

  await prepareMap(page, { role: 'MANAGER', path: '/manager/map', speciesList: [] })
  await clickMap(page)
  await expect(page.getByTestId('quick-tree-notice')).toContainText('Cadastrar espécie')
  await page.getByTestId('quick-tree-species').locator('input').click()
  await expect(page.getByTestId('create-species-option')).toHaveText('Cadastrar espécie')
})

test('rascunho só é enviado ao salvar; retry preserva chave e o próximo toque reaproveita espécie', async ({
  page,
}) => {
  let treeAttempts = 0
  const idempotencyKeys: string[] = []
  const payloads: Array<Record<string, unknown>> = []

  await prepareMap(page)
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    treeAttempts += 1
    idempotencyKeys.push(route.request().headers()['idempotency-key'] || '')
    payloads.push(route.request().postDataJSON() as Record<string, unknown>)
    if (treeAttempts === 1) {
      return route.fulfill({ status: 503, json: { message: 'temporary failure' } })
    }
    return route.fulfill({
      status: 201,
      json: { id: '507f1f77bcf86cd79943909' + treeAttempts, soilStatus: 'PENDING' },
    })
  })

  await activateQuickRegistration(page, false)
  await clickMap(page)
  await expect(page.getByTestId('quick-tree-point-summary')).toBeVisible()
  expect(treeAttempts).toBe(0)
  await chooseSpecies(page)
  await clickMap(page, -48)
  expect(treeAttempts).toBe(0)
  await page.getByTestId('quick-tree-save').click()

  await expect(page.getByTestId('quick-tree-save-error')).toContainText(
    'Não foi possível confirmar o cadastro',
  )
  await expect(
    page.getByTestId('quick-tree-save-error').getByRole('button', { name: 'Tentar novamente' }),
  ).toBeEnabled()
  expect(treeAttempts).toBe(1)
  const firstPayload = payloads[0]
  const firstKey = idempotencyKeys[0]
  await page
    .getByTestId('quick-tree-save-error')
    .getByRole('button', { name: 'Tentar novamente' })
    .click()
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  await expect(page.locator('.map-registration-live-region')).toHaveText('Árvore cadastrada')
  expect(treeAttempts).toBe(2)
  expect(idempotencyKeys[1]).toBe(firstKey)
  expect(payloads[1]).toEqual(firstPayload)
  await expect(page.locator('.tree-registration-pin')).toHaveCount(0)

  await clickMap(page, -72)
  await expect(page.getByTestId('tree-registration-bar')).toBeVisible()
  await expect(page.locator('.tree-registration-species-selection')).toHaveText('Ipê')
  expect(treeAttempts).toBe(2)
  await page.getByTestId('quick-tree-save').click()
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  expect(treeAttempts).toBe(3)
  expect(idempotencyKeys[2]).not.toBe(firstKey)
  expect(payloads[2]).toMatchObject({ idSpecies: speciesId, status: 'NORMAL', vigor: 'GOOD' })
  expect(payloads[2]?.longitude).not.toBe(firstPayload?.longitude)
})

test('atualiza os dados de solo da árvore após o enriquecimento assíncrono', async ({ page }) => {
  const createdTreeId = 'soil-enriched-tree'
  let createdPosition: { latitude: number; longitude: number } | null = null
  let soilPolls = 0

  await prepareMap(page)
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    const payload = route.request().postDataJSON() as { latitude: number; longitude: number }
    createdPosition = { latitude: payload.latitude, longitude: payload.longitude }
    return route.fulfill({ status: 201, json: { id: createdTreeId, soilStatus: 'PENDING' } })
  })
  await page.route('**/api/trees/nearby**', async (route) => {
    const url = new URL(route.request().url())
    if (!createdPosition || !url.searchParams.has('radius')) return route.fallback()
    soilPolls += 1
    return route.fulfill({
      status: 200,
      json: [{
        id: createdTreeId,
        ...createdPosition,
        status: 'NORMAL',
        species,
        solo: [{
          id: 'soil-record-1',
          idTree: createdTreeId,
          quality: 'GOOD',
          depth: 1.2,
          inclination: 0,
          coverage: 0.9,
          clay: 28,
          sand: 42,
          ph: 6.4,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }],
      }],
    })
  })
  await page.route(`**/api/trees/${createdTreeId}`, async (route) => route.fulfill({
    status: 200,
    json: {
      id: createdTreeId,
      ...createdPosition,
      status: 'NORMAL',
      species,
      aiPrediction: {
        soil: {
          id: 'soil-record-1',
          idTree: createdTreeId,
          quality: 'GOOD',
          depth: 1.2,
          inclination: 0,
          coverage: 0.9,
          clay: 28,
          sand: 42,
          ph: 6.4,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      },
    },
  }))

  await activateQuickRegistration(page, false)
  await clickMap(page)
  await chooseSpecies(page)
  await page.getByTestId('quick-tree-save').click()
  await expect.poll(() => soilPolls, { timeout: 10_000 }).toBeGreaterThan(0)
  const enrichedMarker = page.getByRole('button', {
    name: `Analisar Ipê, identificação ${createdTreeId}`,
  })
  await expect(enrichedMarker).toBeVisible()
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  await enrichedMarker.click()
  await expect(page.locator('.tree-analysis-location')).toContainText('Qualidade boa')
})

test('resposta definitiva mantém os dados e libera um novo envio corrigido', async ({ page }) => {
  let treeAttempts = 0
  const idempotencyKeys: string[] = []
  await prepareMap(page)
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    treeAttempts += 1
    idempotencyKeys.push(route.request().headers()['idempotency-key'] || '')
    if (treeAttempts === 1) {
      return route.fulfill({ status: 409, json: { message: 'Já existe uma árvore neste local.' } })
    }
    return route.fulfill({
      status: 201,
      json: { id: '507f1f77bcf86cd799439099', soilStatus: 'PENDING' },
    })
  })

  await activateQuickRegistration(page)
  await clickMap(page)
  await page.getByTestId('quick-tree-save').click()
  await expect(page.getByTestId('quick-tree-notice')).toContainText(
    'Já existe uma árvore neste local.',
  )
  await expect(page.getByTestId('quick-tree-point-summary')).toBeVisible()
  await expect(page.locator('.tree-registration-species-selection')).toHaveText('Ipê')
  await expect(page.getByTestId('quick-tree-save')).toBeEnabled()

  await clickMap(page, 20)
  await page.getByTestId('quick-tree-save').click()
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  expect(treeAttempts).toBe(2)
  expect(idempotencyKeys[1]).not.toBe(idempotencyKeys[0])
})

test('ponto pode vir antes da espécie, ser reposicionado, cancelado ou escolhido pelo teclado', async ({
  page,
}) => {
  let treeAttempts = 0
  await prepareMap(page)
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() === 'POST') treeAttempts += 1
    return route.fallback()
  })

  await activateQuickRegistration(page, false)
  await page.evaluate(() => {
    const map = document.getElementById('pruning-map-container')
    const browserWindow = window as Window & { __mapTapStartedAt?: number; __mapTapToPinMs?: number }
    if (!map) return
    const observer = new MutationObserver(() => {
      if (!document.querySelector('.tree-registration-pin')) return
      if (browserWindow.__mapTapStartedAt === undefined) return
      browserWindow.__mapTapToPinMs = performance.now() - browserWindow.__mapTapStartedAt
      observer.disconnect()
    })
    observer.observe(document.body, { childList: true, subtree: true })
    map.addEventListener('click', () => {
      browserWindow.__mapTapStartedAt = performance.now()
    }, { capture: true, once: true })
  })
  await clickMap(page)
  await expect(page.getByTestId('quick-tree-point-summary')).toBeVisible()
  const tapToPinMs = await page.evaluate(() =>
    (window as Window & { __mapTapToPinMs?: number }).__mapTapToPinMs ?? Number.POSITIVE_INFINITY,
  )
  expect(tapToPinMs).toBeLessThan(200)
  await expect(page.getByTestId('quick-tree-notice')).toContainText(
    'Escolha uma espécie para continuar',
  )
  await clickMap(page, -4)
  await clickMap(page, -40)
  await expect(page.locator('.tree-registration-pin')).toHaveCount(1)
  await page.getByRole('button', { name: 'Cancelar cadastro' }).click()
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  await expect(page.getByTestId('quick-tree-point-summary')).toHaveCount(0)
  await expect(page.locator('.tree-registration-pin')).toHaveCount(0)
  expect(treeAttempts).toBe(0)

  const map = page.locator('#pruning-map-container')
  await map.focus()
  await map.press('Enter')
  await expect(page.getByTestId('tree-registration-bar')).toBeVisible()
  await expect(page.getByTestId('quick-tree-point-summary')).toBeVisible()
  await expect(page.locator('.tree-registration-pin')).toHaveCount(1)
  await chooseSpecies(page)
  expect(treeAttempts).toBe(0)
})

test('formato é escolhido no cartão, persiste e salva árvore antes da medição', async ({ page }) => {
  let treePayload: Record<string, unknown> | null = null
  let measurementPayload: Record<string, unknown> | null = null
  let treeAttempts = 0
  let measurementAttempts = 0
  await prepareMap(page, { viewport: { width: 1280, height: 900 } })
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    treeAttempts += 1
    treePayload = route.request().postDataJSON() as Record<string, unknown>
    return route.fulfill({ status: 201, json: { id: 'complete-tree-1', soilStatus: 'PENDING' } })
  })
  await page.route('**/api/measurements', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    measurementAttempts += 1
    measurementPayload = route.request().postDataJSON() as Record<string, unknown>
    return route.fulfill({ status: 201, json: { id: 'measurement-1', ...measurementPayload } })
  })

  await clickMap(page)
  await expect(page.getByTestId('tree-registration-bar')).toBeVisible()
  await expect(page.getByTestId('tree-registration-format-card')).toBeVisible()
  await expect(page.getByTestId('tree-format-quick')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('tree-format-complete').click()
  await expect(page.getByTestId('tree-format-complete')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('complete-tree-status')).toBeVisible()
  await page.getByRole('button', { name: 'Cancelar cadastro' }).click()

  await page.reload()
  await clickMap(page)
  await expect(page.getByTestId('tree-registration-format-card')).toBeVisible()
  await expect(page.getByTestId('tree-format-complete')).toHaveAttribute('aria-pressed', 'true')

  await expect(page.getByTestId('tree-registration-bar')).toBeVisible()
  await expect(page.getByTestId('complete-tree-status')).toBeVisible()
  await page.getByTestId('complete-tree-species').locator('input').fill('Ipê')
  await page.getByRole('option', { name: /Ipê/ }).click()
  const latitudeInput = page.getByTestId('complete-tree-latitude').locator('input')
  const selectedLatitude = await latitudeInput.inputValue()
  await latitudeInput.fill('')
  await expect(page.getByTestId('quick-tree-notice')).toContainText(
    'Informe latitude e longitude válidas',
  )
  await expect(page.getByTestId('quick-tree-save')).toBeDisabled()
  expect(treeAttempts).toBe(0)
  await latitudeInput.fill(selectedLatitude)
  await page.getByTestId('initial-height').locator('input').fill('5,2')
  await page.getByTestId('initial-canopy-width').locator('input').fill('2,4')
  await page.getByTestId('complete-tree-planting-year').locator('input').fill('2020')
  await expect(page.getByTestId('quick-tree-save')).toBeEnabled()
  await page.getByTestId('quick-tree-save').click()

  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  await expect(page.locator('.map-registration-live-region')).toHaveText('Árvore cadastrada')
  await expect.poll(() => measurementAttempts).toBe(1)
  expect(treeAttempts).toBe(1)
  expect(treePayload).toMatchObject({ idSpecies: speciesId, status: 'NORMAL', vigor: 'GOOD' })
  expect((treePayload?.age as string) || '').toMatch(/^2020-01-01/)
  expect(measurementPayload).toMatchObject({
    treeId: 'complete-tree-1',
    height: 5.2,
    canopyWidth: 2.4,
  })
})

test('formulário completo no celular mantém o pino visível e recupera só a medição incerta', async ({ page }) => {
  const treeId = 'measurement-recovery-tree'
  const measurementPayloads: Array<Record<string, unknown>> = []
  let treeAttempts = 0
  let measurementAttempts = 0
  let historyReads = 0
  await prepareMap(page, { viewport: { width: 390, height: 844 } })
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    treeAttempts += 1
    return route.fulfill({ status: 201, json: { id: treeId, createdById: userId } })
  })
  await page.route(`**/api/trees/${treeId}`, async (route) => {
    historyReads += 1
    return route.fulfill({ status: 200, json: { id: treeId, measurements: [] } })
  })
  await page.route('**/api/measurements', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    measurementAttempts += 1
    measurementPayloads.push(route.request().postDataJSON() as Record<string, unknown>)
    return measurementAttempts === 1
      ? route.fulfill({ status: 503, json: { message: 'temporary measurement failure' } })
      : route.fulfill({
          status: 201,
          json: { id: 'measurement-recovery-1', ...measurementPayloads[1] },
        })
  })

  await clickMap(page)
  const card = page.getByTestId('tree-registration-bar')
  await expect(page.getByTestId('tree-registration-format-card')).toBeVisible()
  await page.getByTestId('tree-format-complete').click()
  await expect(page.getByTestId('complete-tree-status')).toBeVisible()
  await expect(card).toHaveClass(/tree-registration-bar--bottom-sheet/)
  const pinBox = await page.locator('.tree-registration-pin').boundingBox()
  const cardBox = await card.boundingBox()
  expect(pinBox).not.toBeNull()
  expect(cardBox).not.toBeNull()
  expect((pinBox as NonNullable<typeof pinBox>).y + (pinBox as NonNullable<typeof pinBox>).height)
    .toBeLessThan((cardBox as NonNullable<typeof cardBox>).y)
  await expect(page.getByTestId('quick-tree-save')).toBeVisible()
  await page.getByTestId('complete-tree-species').locator('input').fill('Ipê')
  await page.getByRole('option', { name: /Ipê/ }).click()
  await page.getByTestId('initial-height').locator('input').fill('5,2')
  await page.getByTestId('initial-canopy-width').locator('input').fill('2,4')
  await expect(page.getByTestId('quick-tree-save')).toBeEnabled()
  await page.getByTestId('initial-height').locator('input').focus()
  await page.setViewportSize({ width: 390, height: 500 })
  await expect(page.getByTestId('exit-tree-registration')).toBeInViewport()
  await expect(page.getByRole('combobox', { name: 'Espécie da árvore' })).toBeInViewport()
  await expect(page.getByTestId('quick-tree-save')).toBeInViewport()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByTestId('quick-tree-save')).toBeVisible()
  await page.addStyleTag({ content: '#__vue-devtools-container__ { display: none !important; }' })
  await page.screenshot({
    path: test.info().outputPath('complete-bottom-sheet-390x844.png'),
    animations: 'disabled',
  })
  await page.getByTestId('quick-tree-save').click()
  await expect.poll(() => treeAttempts).toBe(1)

  await expect(card).toHaveCount(0)
  await expect(page.locator('.map-registration-live-region')).toHaveText('Árvore cadastrada')
  await expect(page.getByTestId('map-measurement-recovery')).toContainText('A árvore foi salva')
  await page.getByTestId('check-measurement-history').click()
  await expect(page.getByTestId('map-measurement-recovery')).toContainText('não consta no histórico')
  await page.getByTestId('retry-map-measurement').click()
  await expect(page.getByTestId('map-measurement-recovery')).toHaveCount(0)
  await expect(page.getByRole('button', { name: `Analisar Ipê, identificação ${treeId}` })).toBeVisible()
  expect(treeAttempts).toBe(1)
  expect(historyReads).toBe(1)
  expect(measurementAttempts).toBe(2)
  expect(measurementPayloads[0]).toEqual(measurementPayloads[1])
  expect(measurementPayloads[1]).toMatchObject({ treeId, height: 5.2, canopyWidth: 2.4 })
})

test('KeepAlive preserva mapa e rascunho ao abrir o formulário pelo menu', async ({ page }) => {
  let treeAttempts = 0
  let boundsReads = 0
  await prepareMap(page, { viewport: { width: 1280, height: 900 } })
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/trees/bounds') boundsReads += 1
  })
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    treeAttempts += 1
    return route.fulfill({ status: 201, json: { id: 'saved-tree-1' } })
  })
  await expect(page.getByTestId('map-filter-empty-card')).toBeVisible()
  await activateQuickRegistration(page, false)
  await clickMap(page)
  await chooseSpecies(page)
  const baselineReads = boundsReads

  await page.getByRole('button', { name: 'Cadastrar árvore' }).click()
  await expect(page).toHaveURL(/\/user\/trees\/new/)
  await expect(page.getByRole('heading', { name: 'Cadastrar árvore' }).first()).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/user\/mapUser(?:\?|$)/)
  await expect(page.getByTestId('tree-registration-bar')).toBeVisible()
  await expect(page.getByTestId('quick-tree-point-summary')).toBeVisible()
  await expect(page.locator('.tree-registration-species-selection')).toHaveText('Ipê')
  await page.waitForTimeout(500) // eslint-disable-line playwright/no-wait-for-timeout
  expect(boundsReads).toBe(baselineReads)

  await page.getByTestId('quick-tree-save').click()
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Analisar Ipê, identificação saved-tree-1' })).toBeVisible()
  expect(treeAttempts).toBe(1)
  expect(boundsReads).toBe(baselineReads)
})

test('tutorial abre no primeiro acesso, registra conclusão e reabre pela ajuda', async ({
  page,
}) => {
  let treeAttempts = 0
  let formNavigations = 0
  const treePayloads: Array<Record<string, unknown>> = []
  await prepareMap(page, { showTutorial: true })
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() === 'POST') {
      treeAttempts += 1
      treePayloads.push(route.request().postDataJSON() as Record<string, unknown>)
      return route.fulfill({
        status: 201,
        json: { id: 'tutorial-save-after-close', createdById: userId, soilStatus: 'PENDING' },
      })
    }
    return route.fallback()
  })
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame() && new URL(frame.url()).pathname.endsWith('/trees/new')) {
      formNavigations += 1
    }
  })
  const tutorial = page.getByTestId('quick-tree-tutorial')
  await expect(tutorial).toBeVisible()
  await expect(tutorial).toContainText('1 de 5')
  await expect(tutorial).toContainText('Vamos praticar: marque o local')
  await expect(page.getByTestId('quick-tree-tutorial-practice-note')).toContainText(
    'Nenhuma árvore real será enviada',
  )
  const tutorialClose = tutorial.getByRole('button', { name: 'Fechar tutorial' })
  await tutorial.getByRole('button', { name: 'Pular tutorial' }).focus()
  await page.keyboard.press('Shift+Tab')
  await expect(tutorialClose).toBeFocused()
  expect(await tutorialClose.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
  await expect(tutorial.locator('.quick-tree-guided-tour__spotlight')).toHaveCSS('border-radius', '50%')
  await page.screenshot({ path: test.info().outputPath('tutorial-first-step-mobile.png'), animations: 'disabled' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(tutorial).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('tutorial-first-step-desktop.png'), animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 })
  await clickMap(page)
  await expect(page.getByTestId('quick-tree-point-summary')).toBeVisible()
  await expect(tutorial).toContainText('2 de 5')
  await expect(tutorial.locator('.quick-tree-guided-tour__spotlight')).toHaveCount(2)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(tutorial).toContainText('3 de 5')
  const speciesPicker = page.getByRole('combobox', { name: 'Espécie da árvore' })
  await speciesPicker.focus()
  await speciesPicker.press('ArrowDown')
  const speciesMenu = page.locator('.quick-tree-species-menu')
  await expect(speciesMenu).toBeVisible()
  await expect(tutorial).toContainText('3 de 5')
  await speciesPicker.fill('Ipê')
  await expect(tutorial).toContainText('3 de 5')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.setViewportSize({ width: 390, height: 620 })
  await expect.poll(async () => {
    const popupBox = await tutorial.locator('.quick-tree-guided-tour__popover').boundingBox()
    const menuBox = await speciesMenu.boundingBox()
    if (!popupBox || !menuBox) return false
    return (
      popupBox.x + popupBox.width <= menuBox.x ||
      menuBox.x + menuBox.width <= popupBox.x ||
      popupBox.y + popupBox.height <= menuBox.y ||
      menuBox.y + menuBox.height <= popupBox.y
    )
  }).toBe(true)
  await page.getByRole('option', { name: /Ipê/ }).click()
  await expect(page.locator('.tree-registration-species-selection')).toHaveText('Ipê')
  await expect(tutorial).toContainText('4 de 5')
  await expect(page.getByTestId('quick-tree-more-details')).toHaveCount(0)
  await page.getByTestId('quick-tree-save').click()
  await expect(page.getByTestId('tree-registration-bar')).toContainText('Prática concluída')
  await expect(tutorial).toContainText('5 de 5')
  expect(treeAttempts).toBe(0)
  expect(formNavigations).toBe(0)
  await expect(page).toHaveURL(/\/user\/mapUser(?:\?|$)/)
  expect(await page.evaluate(() => localStorage.getItem('maptree:tree-create-attempt'))).toBeNull()
  await page.getByTestId('quick-tree-complete').click()
  await expect(tutorial).toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  expect(
    await page.evaluate(
      ([storedUserId, storedOrganizationId]) =>
        localStorage.getItem(
          'map-registration-tutorial:v2:' + storedUserId + ':' + storedOrganizationId,
        ),
      [userId, organizationId],
    ),
  ).toBe('completed')

  await clickMap(page)
  await chooseSpecies(page)
  const beforePoint = await page.getByTestId('quick-tree-point-summary').textContent()
  await page.getByTestId('tree-registration-bar').getByRole('button', { name: 'Como cadastrar' }).click()
  await expect(tutorial).toBeVisible()
  await expect(page.getByTestId('quick-tree-more-details')).toHaveCount(0)
  await page.getByRole('button', { name: 'Pular tutorial' }).click()
  await expect(tutorial).toBeHidden()
  await expect(page.getByTestId('quick-tree-point-summary')).toHaveText(beforePoint || '')
  await expect(page.locator('.tree-registration-species-selection')).toHaveText('Ipê')
  expect(treeAttempts).toBe(0)
  expect(formNavigations).toBe(0)
  await page.getByTestId('quick-tree-save').click()
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  await expect(page.locator('.map-registration-live-region')).toHaveText('Árvore cadastrada')
  await expect(page.getByRole('button', { name: 'Analisar Ipê, identificação tutorial-save-after-close' })).toBeVisible()
  expect(treeAttempts).toBe(1)
  expect(treePayloads).toHaveLength(1)
  expect(treePayloads[0]).toMatchObject({ idSpecies: speciesId, status: 'NORMAL', vigor: 'GOOD' })
  expect(formNavigations).toBe(0)
})

test('tutorial aproxima um ponto distante das árvores carregadas e usa o layout compacto', async ({
  page,
}) => {
  const municipalityGeometry = {
    type: 'Polygon',
    coordinates: [[
      [-38.55, -3.78],
      [-38.51, -3.78],
      [-38.51, -3.68],
      [-38.55, -3.68],
      [-38.55, -3.78],
    ]],
  }
  const existingTree = { id: 'existing-tree-1', latitude: -3.73, longitude: -38.53 }
  await prepareMap(page, {
    municipalityGeometry,
    showTutorial: true,
    loadedTrees: [existingTree],
  })

  const tutorial = page.getByTestId('quick-tree-tutorial')
  const map = page.locator('#pruning-map-container')
  await expect(tutorial).toBeVisible()
  await expect(tutorial.locator('.quick-tree-guided-tour__count')).toHaveText('1 de 5')
  await expect(tutorial.locator('.quick-tree-guided-tour__progress span')).toHaveCount(5)
  await expect(tutorial.getByRole('button', { name: 'Pular tutorial' })).toBeVisible()
  await expect.poll(async () => Number(await map.getAttribute('data-map-zoom'))).toBe(15)
  await expect.poll(async () => {
    const focus = await map.evaluate((element) => ({
      lat: Number(element.getAttribute('data-tutorial-focus-lat')),
      lng: Number(element.getAttribute('data-tutorial-focus-lng')),
    }))
    if (!Number.isFinite(focus.lat) || !Number.isFinite(focus.lng)) return false
    const distanceMeters = await page.evaluate(({ point, tree }) => {
      const toRadians = (degrees: number) => degrees * Math.PI / 180
      const latDifference = toRadians(point.lat - tree.latitude)
      const lngDifference = toRadians(point.lng - tree.longitude)
      const haversine = Math.sin(latDifference / 2) ** 2 +
        Math.cos(toRadians(point.lat)) * Math.cos(toRadians(tree.latitude)) *
        Math.sin(lngDifference / 2) ** 2
      return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
    }, { point: focus, tree: existingTree })
    return distanceMeters > 250
  }).toBe(true)
  const popoverWidth = (await tutorial.locator('.quick-tree-guided-tour__popover').boundingBox())?.width ?? 0
  expect(popoverWidth).toBeLessThanOrEqual(360)
})

test('painel do tutorial rola com teclado e roda sem deslocar o mapa', async ({ page }) => {
  let treePosts = 0
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/trees') treePosts += 1
  })
  await prepareMap(page, { viewport: { width: 390, height: 844 }, showTutorial: true })
  const tutorial = page.getByTestId('quick-tree-tutorial')
  const popover = tutorial.locator('.quick-tree-guided-tour__popover')
  const map = page.locator('#pruning-map-container')
  await expect(popover).toBeVisible()
  await expect(popover.locator('.quick-tree-guided-tour__step-heading')).toContainText(
    'Vamos praticar: marque o local',
  )
  await expect(popover.locator('.quick-tree-guided-tour__step-heading .v-icon')).toBeVisible()

  await popover.evaluate((element) => {
    element.style.maxHeight = '72px'
    element.focus()
  })
  await expect.poll(() => popover.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  const zoomBefore = await map.getAttribute('data-map-zoom')
  await popover.hover()
  await page.mouse.wheel(0, 180)
  await expect.poll(() => popover.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await expect(map).toHaveAttribute('data-map-zoom', zoomBefore ?? '')

  await page.keyboard.press('End')
  await expect(tutorial.getByRole('button', { name: 'Pular tutorial' })).toBeVisible()
  await tutorial.getByRole('button', { name: 'Pular tutorial' }).focus()
  await page.keyboard.press('Enter')
  await expect(tutorial).toBeHidden()
  expect(treePosts).toBe(0)
})

test('análise da árvore destaca o nome comum e identifica a espécie científica', async ({ page }) => {
  await prepareMap(page, {
    viewport: { width: 1440, height: 900 },
    loadedTrees: [
      {
        id: 'tree-species-identity',
        latitude: -5.18,
        longitude: -38.12,
        species: { commonName: 'Ipê-Amarelo', scientificName: 'Handroanthus albus' },
        status: 'NORMAL',
      },
    ],
  })

  await page.getByRole('button', {
    name: 'Analisar Ipê-Amarelo, identificação tree-species-identity',
  }).click()

  const drawer = page.locator('.ai-drawer')
  const commonName = drawer.getByTestId('ai-drawer-tree-name')
  const scientificName = drawer.getByTestId('ai-drawer-scientific-name')
  await expect(commonName).toHaveText('Ipê-Amarelo')
  await expect(scientificName).toContainText('Espécie científica:')
  await expect(scientificName).toContainText('Handroanthus albus')
  await page.screenshot({ path: test.info().outputPath('tree-analysis-desktop.png'), animations: 'disabled' })

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(commonName).toBeVisible()
  await expect(scientificName).toBeVisible()
  const titleBounds = await commonName.boundingBox()
  const closeBounds = await drawer.getByRole('button', { name: 'Fechar análise da árvore' }).boundingBox()
  expect(titleBounds).not.toBeNull()
  expect(closeBounds).not.toBeNull()
  expect((titleBounds?.x ?? 0) + (titleBounds?.width ?? 0)).toBeLessThan(closeBounds?.x ?? 0)
  await page.screenshot({ path: test.info().outputPath('tree-analysis-mobile.png'), animations: 'disabled' })
})

test('análise da árvore informa quando o nome científico não está cadastrado', async ({ page }) => {
  await prepareMap(page, {
    viewport: { width: 1440, height: 900 },
    loadedTrees: [
      {
        id: 'tree-without-scientific-name',
        latitude: -5.18,
        longitude: -38.12,
        species: { commonName: 'Oiticica' },
        status: 'NORMAL',
      },
    ],
  })

  await page.getByRole('button', {
    name: 'Analisar Oiticica, identificação tree-without-scientific-name',
  }).click()

  const drawer = page.locator('.ai-drawer')
  await expect(drawer.getByTestId('ai-drawer-tree-name')).toHaveText('Oiticica')
  await expect(drawer.getByTestId('ai-drawer-scientific-name')).toContainText('Não informada')
})

test('pular o tutorial restaura o centro e o zoom anteriores do mapa', async ({ page }) => {
  await prepareMap(page)
  await expect(page.getByTestId('map-tap-instruction')).toBeVisible()
  await clickMap(page)
  const map = page.locator('#pruning-map-container')
  const originalCamera = await map.evaluate((element) => ({
    lat: Number(element.getAttribute('data-map-center-lat')),
    lng: Number(element.getAttribute('data-map-center-lng')),
    zoom: Number(element.getAttribute('data-map-zoom')),
  }))

  await page.getByTestId('quick-tree-panel-header').getByRole('button', { name: 'Como cadastrar' }).click()
  const tutorial = page.getByTestId('quick-tree-tutorial')
  await expect(tutorial).toBeVisible()
  await expect.poll(async () => Number(await map.getAttribute('data-map-zoom'))).toBeGreaterThanOrEqual(15)
  await expect.poll(async () => Number(await map.getAttribute('data-map-zoom'))).toBeLessThanOrEqual(16)
  await tutorial.getByRole('button', { name: 'Pular tutorial' }).click()
  await expect(tutorial).toBeHidden()
  await expect.poll(() => map.evaluate((element) => ({
    lat: Number(element.getAttribute('data-map-center-lat')),
    lng: Number(element.getAttribute('data-map-center-lng')),
    zoom: Number(element.getAttribute('data-map-zoom')),
  }))).toEqual(originalCamera)
})

test('tutorial mantém contraste por tema e elimina transição com movimento reduzido', async ({
  page,
}) => {
  await prepareMap(page, { showTutorial: true })
  const tutorial = page.getByTestId('quick-tree-tutorial')
  await expect(tutorial).toBeVisible()
  const lightTokens = await page.evaluate(() => ({
    focus: getComputedStyle(document.documentElement).getPropertyValue('--mt-focus').trim(),
    surface: getComputedStyle(document.documentElement).getPropertyValue('--mt-surface').trim(),
  }))
  await page.locator('html').evaluate((element) => element.setAttribute('data-theme', 'dark'))
  const darkTokens = await page.evaluate(() => ({
    focus: getComputedStyle(document.documentElement).getPropertyValue('--mt-focus').trim(),
    surface: getComputedStyle(document.documentElement).getPropertyValue('--mt-surface').trim(),
  }))
  expect(darkTokens.focus).not.toBe(lightTokens.focus)
  expect(darkTokens.surface).not.toBe(lightTokens.surface)
  const contrastRatios = await page.evaluate(() => {
    const rgb = (color: string) => {
      if (color.startsWith('#')) {
        const value = color.slice(1)
        const expanded = value.length === 3 ? value.split('').map((part) => part + part).join('') : value
        return [0, 2, 4].map((index) => Number.parseInt(expanded.slice(index, index + 2), 16))
      }
      return (color.match(/[\d.]+/g) || []).slice(0, 3).map(Number)
    }
    const luminance = (color: string) => {
      const channels = rgb(color).map((channel) => {
        const value = channel / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })
      return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722
    }
    const contrast = (foreground: string, background: string) => {
      const values = [luminance(foreground), luminance(background)].sort((left, right) => right - left)
      return (values[0]! + 0.05) / (values[1]! + 0.05)
    }
    const popover = document.querySelector<HTMLElement>('.quick-tree-guided-tour__popover')!
    const detail = popover.querySelector('p')!
    const styles = getComputedStyle(popover)
    return {
      detail: contrast(getComputedStyle(detail).color, styles.backgroundColor),
      focus: contrast(
        getComputedStyle(document.documentElement).getPropertyValue('--mt-focus').trim(),
        styles.backgroundColor,
      ),
    }
  })
  expect(contrastRatios.detail).toBeGreaterThanOrEqual(4.5)
  expect(contrastRatios.focus).toBeGreaterThanOrEqual(3)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(tutorial.locator('.quick-tree-guided-tour__spotlight')).toHaveCSS('transition-duration', '0s')
})

test('trocar de rota interrompe a prática sem concluir e reabre ao voltar ao mapa em cache', async ({
  page,
}) => {
  let treeAttempts = 0
  await prepareMap(page, { showTutorial: true })
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() === 'POST') treeAttempts += 1
    return route.fallback()
  })
  const tutorial = page.getByTestId('quick-tree-tutorial')
  const tutorialKey = `map-registration-tutorial:v2:${userId}:${organizationId}`
  await expect(tutorial).toBeVisible()
  await clickMap(page)
  await expect(tutorial).toContainText('2 de 5')

  await page.evaluate(() => {
    window.history.pushState({}, '', '/user/reports')
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  })
  await expect(page).toHaveURL(/\/user\/reports$/)
  await expect(tutorial).toHaveCount(0)
  expect(await page.evaluate((key) => localStorage.getItem(key), tutorialKey)).toBeNull()

  await page.goBack()
  await expect(page).toHaveURL(/\/user\/mapUser$/)
  await expect(tutorial).toBeVisible()
  await expect(tutorial).toContainText('1 de 5')
  expect(await page.evaluate((key) => localStorage.getItem(key), tutorialKey)).toBeNull()
  expect(treeAttempts).toBe(0)
})

test('limite desenhado bloqueia ponto externo e permite salvar depois de reposicionar', async ({
  page,
}) => {
  let treeAttempts = 0
  const municipalityGeometry = {
    type: 'Polygon',
    coordinates: [[
      [-38.55, -3.78],
      [-38.51, -3.78],
      [-38.51, -3.68],
      [-38.55, -3.68],
      [-38.55, -3.78],
    ]],
  }
  await prepareMap(page, { municipalityGeometry })
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() === 'POST') {
      treeAttempts += 1
      return route.fulfill({ status: 201, json: { id: '507f1f77bcf86cd799439099' } })
    }
    return route.fallback()
  })
  await expect(page.getByTestId('quick-tree-view-area')).toBeEnabled()
  await expect(page.getByTestId('municipality-boundary-layer')).toBeAttached()
  await page.getByTestId('quick-tree-view-area').click()
  await activateQuickRegistration(page, false)
  await clickMap(page)
  await chooseSpecies(page)
  await clickMap(page, 120)
  await expect(page.getByTestId('quick-tree-outside-boundary')).toContainText(
    'Este ponto está fora da área de cadastro de Município de teste / CE',
  )
  await expect(page.getByTestId('quick-tree-save')).toBeDisabled()
  expect(treeAttempts).toBe(0)
  await clickMap(page)
  await page.getByTestId('quick-tree-save').click()
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  expect(treeAttempts).toBe(1)
})

test('gestor vê Configurar município e funcionário recebe orientação quando falta o limite', async ({
  page,
}) => {
  await prepareMap(page, {
    role: 'MANAGER',
    path: '/manager/map',
    municipalityGeometry: { type: 'LineString', coordinates: [] },
  })
  await expect(page.getByTestId('map-configure-municipality')).toBeVisible()
  await expect(page.getByTestId('map-area-banner')).toContainText('Configure o município antes de cadastrar árvores')

  await page.goto('/user/mapUser')
  await expect(page.getByTestId('map-area-banner')).toBeVisible()
  await expect(page.getByTestId('map-manager-guidance')).toContainText('Peça ao gestor')
  await expect(page.getByRole('button', { name: 'Configurar município' })).toHaveCount(0)
})

test('falha ao carregar inventário mostra indisponibilidade sem gerar árvores de demonstração', async ({
  page,
}) => {
  await prepareMap(page, { treesUnavailable: true })
  await expect(page.getByTestId('map-filter-empty-card')).toContainText(
    'Não foi possível carregar as árvores desta área.',
  )
  await expect(page.locator('.tree-registration-pin, .tree-cluster-icon')).toHaveCount(0)
  await expect(
    page.getByTestId('map-filter-empty-card').getByRole('button', { name: 'Tentar novamente' }),
  ).toBeVisible()
})

test('árvores carregadas continuam visíveis quando uma área adjacente não tem registros', async ({ page }) => {
  const retainedTree = {
    id: 'retained-tree',
    latitude: -5.18,
    longitude: -38.12,
    species: { commonName: 'Ipê', scientificName: 'Handroanthus' },
    status: 'NORMAL',
  }
  await prepareMap(page, {
    viewport: { width: 1440, height: 900 },
    loadedTrees: [retainedTree],
  })

  const treeMarker = page.getByRole('button', {
    name: 'Analisar Ipê, identificação retained-tree',
  })
  await expect(treeMarker).toBeVisible()

  let boundsRequests = 0
  const map = page.locator('#pruning-map-container')
  const initialZoom = Number(await map.getAttribute('data-map-zoom'))
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/trees/bounds') boundsRequests += 1
  })
  await page.route('**/api/trees/bounds', async (route) => {
    return route.fulfill({ status: 200, json: [] })
  })
  const zoomOut = page.getByRole('button', { name: 'Zoom out' })
  const zoomOutSteps = Math.max(1, Math.ceil(initialZoom - 11))
  for (let zoomStep = 0; zoomStep < zoomOutSteps; zoomStep += 1) await zoomOut.click()
  await expect.poll(async () => Number(await map.getAttribute('data-map-zoom'))).toBeLessThan(initialZoom)
  await expect.poll(() => boundsRequests).toBeGreaterThan(0)

  await expect(treeMarker).toBeVisible()
  await expect(page.getByTestId('map-filter-empty-card')).toHaveCount(0)
})

test('falha ao mudar de área preserva árvores carregadas e mostra recuperação', async ({ page }) => {
  const retainedTree = {
    id: 'retained-tree-after-error',
    latitude: -5.18,
    longitude: -38.12,
    species: { commonName: 'Ipê', scientificName: 'Handroanthus' },
    status: 'NORMAL',
  }
  await prepareMap(page, {
    viewport: { width: 1440, height: 900 },
    loadedTrees: [retainedTree],
    failBoundsAfterFirst: true,
  })

  const treeMarker = page.getByRole('button', {
    name: 'Analisar Ipê, identificação retained-tree-after-error',
  })
  await expect(treeMarker).toBeVisible()

  const map = page.locator('#pruning-map-container')
  await page.waitForTimeout(500) // eslint-disable-line playwright/no-wait-for-timeout
  const initialZoom = Number(await map.getAttribute('data-map-zoom'))
  const zoomOut = page.getByRole('button', { name: 'Zoom out' })
  const zoomOutSteps = Math.max(1, Math.ceil(initialZoom - 11))
  for (let zoomStep = 0; zoomStep < zoomOutSteps; zoomStep += 1) await zoomOut.click()
  await expect.poll(async () => Number(await map.getAttribute('data-map-zoom'))).toBeLessThan(initialZoom)

  await expect(treeMarker).toBeVisible()
  await expect(page.getByTestId('map-filter-empty-card')).toContainText(
    'Não foi possível carregar as árvores desta área.',
  )
  await expect(
    page.getByTestId('map-filter-empty-card').getByRole('button', { name: 'Tentar novamente' }),
  ).toBeVisible()
})

test('ADMIN também confirma explicitamente e não precisa do limite municipal', async ({ page }) => {
  let treeAttempts = 0
  let organizationRequests = 0
  await prepareMap(page, { role: 'ADMIN', path: '/admin/map', municipalityGeometry: null })
  await page.route('**/api/organizations/**', async (route) => {
    organizationRequests += 1
    return route.fallback()
  })
  await page.route('**/api/trees', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    treeAttempts += 1
    return route.fulfill({
      status: 201,
      json: { id: '507f1f77bcf86cd799439099', soilStatus: 'PENDING' },
    })
  })

  await clickMap(page)
  await expect(page.getByTestId('tree-registration-bar')).toBeVisible()
  await expect(page.getByTestId('map-area-status')).toContainText('Cadastro sem recorte municipal')
  await clickMap(page)
  await chooseSpecies(page)
  expect(treeAttempts).toBe(0)
  await page.getByTestId('quick-tree-save').click()
  await expect(page.getByTestId('tree-registration-bar')).toHaveCount(0)
  expect(treeAttempts).toBe(1)
  expect(organizationRequests).toBe(0)
})

test('cartão rápido acompanha o ponto em celular, tablet e desktop', async ({ page }) => {
  await prepareMap(page, {
    viewport: { width: 1440, height: 900 },
    allowOpenStreetMapTiles: true,
    municipalityGeometry: localVisualMunicipalityGeometry,
  })
  await activateQuickRegistration(page, false)
  await clickMap(page)
  await chooseSpecies(page)
  await clickMap(page)
  await expect(page.getByTestId('quick-tree-point-summary')).toBeVisible()
  await expect(page.locator('.tree-registration-bar__status')).toBeVisible()
  await expect(page.locator('.v-snackbar')).toBeHidden()
  await page.addStyleTag({ content: '#__vue-devtools-container__ { display: none !important; }' })

  const viewports = [
    { width: 360, height: 844 },
    { width: 390, height: 844 },
    { width: 768, height: 900 },
    { width: 1440, height: 900 },
  ]
  for (const viewport of viewports) {
    await expectMapLayoutAtViewport(page, viewport)
    await page.screenshot({
      path: test.info().outputPath(`map-registration-${viewport.width}x${viewport.height}.png`),
      animations: 'disabled',
    })
  }
  expect(viewports).toHaveLength(4)
  await expect(page.getByTestId('map-area-banner')).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Ativar tema escuro' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByTestId('quick-tree-save')).toBeVisible()
  await page.screenshot({
    path: test.info().outputPath('map-registration-dark-390x844.png'),
    animations: 'disabled',
  })
})

test('botão X para cancelar fica visível e acionável no topo do cartão', async ({ page }) => {
  await prepareMap(page, { viewport: { width: 390, height: 844 } })
  await expect(page.getByTestId('map-tap-instruction')).toBeVisible()
  await clickMap(page)

  const exit = page.getByTestId('exit-tree-registration')
  const header = page.getByTestId('quick-tree-panel-header')
  const help = header.getByRole('button', { name: 'Como cadastrar' })
  await expect(exit).toBeVisible()
  await expect(exit).toHaveAttribute('aria-label', 'Cancelar cadastro')

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 820, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport)
    await expect.poll(async () => {
      const exitBox = await exit.boundingBox()
      const headerBox = await header.boundingBox()
      const helpBox = await help.boundingBox()
      return exitBox && headerBox && exitBox.y >= headerBox.y &&
        exitBox.y + exitBox.height <= headerBox.y + headerBox.height + 1 &&
        exitBox.x + exitBox.width <= headerBox.x + headerBox.width &&
        Math.round(exitBox.width) >= 44 && Math.round(exitBox.height) >= 44 &&
        helpBox &&
        exitBox.x >= helpBox.x + helpBox.width - 1 &&
        Math.abs(exitBox.y - helpBox.y) <= 8
    }).toBe(true)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({
    path: test.info().outputPath('quick-tree-exit-mobile.png'),
    animations: 'disabled',
  })
})

test('navegação cartográfica abre o inventário sem cobrir busca e área', async ({ page }) => {
  await prepareMap(page, {
    viewport: { width: 1440, height: 900 },
    path: '/manager/map',
    allowOpenStreetMapTiles: true,
    municipalityGeometry: localVisualMunicipalityGeometry,
  })

  const rail = page.getByTestId('map-navigation-rail')
  const search = await page.locator('.top-search-bar').boundingBox()
  const searchField = await page.locator('.top-search-bar .v-field').boundingBox()
  const area = await page.getByTestId('map-area-banner').boundingBox()
  const filters = await page.getByTestId('map-status-filters').boundingBox()
  const filterToggle = await page.locator('.filter-toggle').boundingBox()
  const railBox = await rail.boundingBox()
  const leftTools = await page.getByTestId('map-navigation-tools').boundingBox()

  await expect(rail).toBeVisible()
  await expect(rail).toContainText('Menu')
  await expect(rail).toContainText('Densidade')
  await expect(rail).toContainText('Região')
  await expect(rail).toContainText('Árvores')
  expect((await rail.boundingBox())?.width).toBe(92)
  await expect(rail.getByRole('button', { name: 'Minha localização' })).toBeVisible()
  await expect(rail.getByRole('button', { name: 'Definir minha posição' })).toBeVisible()
  await expect(rail.getByRole('button', { name: 'Camada de solo' })).toBeVisible()
  await expect(rail.getByRole('button', { name: 'Expandir mapa' })).toBeVisible()
  await expect(page.getByTestId('map-sidebar')).toHaveCount(0)
  expect(search).not.toBeNull()
  expect(searchField).not.toBeNull()
  expect(area).not.toBeNull()
  expect(filters).not.toBeNull()
  expect(filterToggle).not.toBeNull()
  expect(leftTools).not.toBeNull()
  expect(railBox).not.toBeNull()
  expect((search as NonNullable<typeof search>).x).toBeGreaterThanOrEqual(
    (railBox as NonNullable<typeof railBox>).x + (railBox as NonNullable<typeof railBox>).width,
  )
  expect((area as NonNullable<typeof area>).x).toBe((search as NonNullable<typeof search>).x)
  expect(Math.abs((searchField as NonNullable<typeof searchField>).x - (search as NonNullable<typeof search>).x))
    .toBeLessThanOrEqual(1)
  expect(Math.abs((searchField as NonNullable<typeof searchField>).width - (search as NonNullable<typeof search>).width))
    .toBeLessThanOrEqual(2)
  expect(Math.abs((filters as NonNullable<typeof filters>).width - (filterToggle as NonNullable<typeof filterToggle>).width))
    .toBeLessThanOrEqual(2)
  expect((filters as NonNullable<typeof filters>).x).toBeGreaterThanOrEqual(
    (search as NonNullable<typeof search>).x + (search as NonNullable<typeof search>).width,
  )
  expect(Math.abs((filters as NonNullable<typeof filters>).y - (search as NonNullable<typeof search>).y))
    .toBeLessThanOrEqual(2)
  expect((filters as NonNullable<typeof filters>).y + (filters as NonNullable<typeof filters>).height)
    .toBeLessThanOrEqual((area as NonNullable<typeof area>).y)
  expect(await page.getByTestId('map-navigation-tools').evaluate((element) =>
    element.closest('[data-testid="map-navigation-rail"]') !== null,
  )).toBe(true)
  expect((leftTools as NonNullable<typeof leftTools>).x).toBeGreaterThanOrEqual(
    (railBox as NonNullable<typeof railBox>).x,
  )
  expect((leftTools as NonNullable<typeof leftTools>).x + (leftTools as NonNullable<typeof leftTools>).width)
    .toBeLessThanOrEqual((railBox as NonNullable<typeof railBox>).x + (railBox as NonNullable<typeof railBox>).width)
  await expect(page.locator('.floating-actions-left')).toHaveCount(0)
  await expect(page.getByTestId('floating-actions-right').locator('button')).toHaveCount(1)
  await expect(page.getByTestId('map-style-toggle')).toBeVisible()
  await expect(page.locator('.floating-dashboard')).toHaveCount(0)

  const treesButton = page.getByRole('button', { name: 'Lista de árvores' })
  expect((await treesButton.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
  await treesButton.focus()
  await page.keyboard.press('Enter')
  const panel = page.getByTestId('map-sidebar')
  await expect(panel).toBeVisible()
  await expect(treesButton).toHaveAttribute('aria-pressed', 'true')
  await expect(panel).toContainText('Árvores na área')
  await expect.poll(async () => (await panel.boundingBox())?.x ?? -1).toBe(
    (search as NonNullable<typeof search>).x,
  )
  const panelBox = await panel.boundingBox()
  expect(panelBox).not.toBeNull()
  expect((panelBox as NonNullable<typeof panelBox>).x).toBe((search as NonNullable<typeof search>).x)
  expect((panelBox as NonNullable<typeof panelBox>).y).toBeGreaterThanOrEqual(
    (area as NonNullable<typeof area>).y + (area as NonNullable<typeof area>).height,
  )
  await page.screenshot({
    path: test.info().outputPath('map-navigation-desktop.png'),
    animations: 'disabled',
  })

  await page.getByTestId('map-sidebar-close').click()
  await expect(panel).toHaveCount(0)
  await page.getByTestId('map-navigation-toggle').click()
  await expect(panel).toBeVisible()
  await page.getByTestId('map-navigation-toggle').click()
  await expect(panel).toBeVisible()
  await page.getByTestId('map-sidebar-close').click()

  await page.setViewportSize({ width: 360, height: 844 })
  await expect(page.getByTestId('map-navigation-rail')).toHaveCount(0)
  const narrowArea = await page.getByTestId('map-area-banner').boundingBox()
  const narrowSearch = await page.locator('.top-search-bar').boundingBox()
  const narrowSearchField = await page.locator('.top-search-bar .v-field').boundingBox()
  const narrowFilters = await page.getByTestId('map-status-filters').boundingBox()
  expect(narrowArea).not.toBeNull()
  expect(narrowSearch).not.toBeNull()
  expect(narrowSearchField).not.toBeNull()
  expect(narrowFilters).not.toBeNull()
  expect((narrowFilters as NonNullable<typeof narrowFilters>).y).toBeGreaterThanOrEqual(
    (narrowSearch as NonNullable<typeof narrowSearch>).y +
      (narrowSearch as NonNullable<typeof narrowSearch>).height,
  )
  expect(Math.abs((narrowSearchField as NonNullable<typeof narrowSearchField>).x - (narrowSearch as NonNullable<typeof narrowSearch>).x))
    .toBeLessThanOrEqual(1)
  expect(Math.abs((narrowSearchField as NonNullable<typeof narrowSearchField>).width - (narrowSearch as NonNullable<typeof narrowSearch>).width))
    .toBeLessThanOrEqual(2)
  expect((narrowArea as NonNullable<typeof narrowArea>).y).toBeGreaterThanOrEqual(
    (narrowFilters as NonNullable<typeof narrowFilters>).y +
      (narrowFilters as NonNullable<typeof narrowFilters>).height,
  )
  await expect(page.getByTestId('sidebar-toggle-btn')).toBeVisible()
  await page.getByTestId('sidebar-toggle-btn').click()
  await expect(panel).toBeVisible()
  const mobileTools = page.getByTestId('mobile-map-actions')
  await expect(mobileTools).toBeVisible()
  await expect(mobileTools.getByRole('button', { name: 'Minha localização' })).toBeVisible()
  await expect(mobileTools.getByRole('button', { name: 'Definir posição' })).toBeVisible()
  await expect(mobileTools.getByRole('button', { name: 'Expandir mapa' })).toBeVisible()
  await expect(mobileTools.getByRole('button', { name: 'Camada de solo' })).toBeVisible()
  await page.screenshot({
    path: test.info().outputPath('map-navigation-mobile-menu-360.png'),
    animations: 'disabled',
  })
  await page.getByTestId('map-sidebar-close').click()
  expect(await page.locator('body').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(360)
  await expect(page.locator('.v-snackbar')).toBeHidden()
  await page.screenshot({
    path: test.info().outputPath('map-navigation-mobile-360.png'),
    animations: 'disabled',
  })

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByTestId('map-navigation-rail')).toHaveCount(0)
  expect(await page.locator('body').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(390)
  await expect(page.locator('.v-snackbar')).toBeHidden()
  await page.screenshot({
    path: test.info().outputPath('map-navigation-mobile.png'),
    animations: 'disabled',
  })
})

test('busca mostra detalhes e recentes sem criar árvore e oferece ações de mapa', async ({ page }) => {
  let treePosts = 0
  await prepareMap(page, {
    viewport: { width: 1440, height: 900 },
    loadedTrees: [
      {
        id: 'nearby-tree',
        latitude: -3.73,
        longitude: -38.53,
        species: { commonName: 'Oiticica', scientificName: 'Licania rigida' },
        status: 'NORMAL',
        address: 'Praça de teste',
      },
    ],
  })
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/trees') treePosts += 1
  })
  await page.route(/nominatim\.openstreetmap\.org\/search\?/, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      json: [
        {
          lat: '-3.73000',
          lon: '-38.53000',
          name: 'Praça de teste',
          display_name: 'Praça de teste, Centro, Fortaleza, Ceará',
          type: 'park',
        },
      ],
    }),
  )

  const search = page.locator('.top-search-bar input')
  await search.fill('Praça de teste')
  await search.press('Enter')
  const details = page.getByTestId('map-place-details')
  await expect(details).toBeVisible()
  await expect(details).toContainText('Praça de teste')
  await expect(details).toContainText('Centro, Fortaleza, Ceará')
  await expect(page.locator('.map-place-marker')).toHaveCount(1)
  await expect(details.getByRole('link', { name: 'Abrir Street View em nova guia' })).toHaveAttribute(
    'href',
    /map_action=pano&viewpoint=/,
  )
  await page.screenshot({
    path: test.info().outputPath('map-place-details-desktop.png'),
    animations: 'disabled',
  })

  await details.getByRole('button', { name: /Árvores \(1\)/ }).click()
  const nearby = page.getByTestId('map-nearby-trees')
  await expect(nearby).toContainText('Oiticica')
  await details.getByRole('button', { name: /Salvar/ }).click()
  await expect(details.getByRole('button', { name: /Salvo/ })).toHaveAttribute('aria-pressed', 'true')
  expect(treePosts).toBe(0)

  await search.click()
  const history = page.getByTestId('map-search-history')
  await expect(history).toContainText('Últimos 3 dias (1)')
  await expect(history).toContainText('Salvos (1)')
  await history.locator('.map-search-history__group').nth(1)
    .getByRole('button', { name: /Praça de teste/ })
    .click()
  await expect(history).toHaveCount(0)
  await expect(details).toBeVisible()
  await expect(page.locator('.map-place-marker')).toHaveCount(1)
  await details.getByRole('button', { name: 'Fechar detalhes do local' }).click()
  await expect(page.locator('.map-place-marker')).toHaveCount(0)
  expect(treePosts).toBe(0)

  await page.setViewportSize({ width: 390, height: 844 })
  await search.click()
  await expect(history).toBeVisible()
  await history.locator('.map-search-history__group').nth(1)
    .getByRole('button', { name: /Praça de teste/ })
    .click()
  await expect(details).toBeVisible()
  const mobileDetails = await details.boundingBox()
  const mobileArea = await page.getByTestId('map-area-banner').boundingBox()
  expect(mobileDetails).not.toBeNull()
  expect(mobileArea).not.toBeNull()
  expect((mobileDetails as NonNullable<typeof mobileDetails>).x).toBeGreaterThanOrEqual(8)
  expect((mobileDetails as NonNullable<typeof mobileDetails>).x + mobileDetails!.width)
    .toBeLessThanOrEqual(382)
  expect((mobileDetails as NonNullable<typeof mobileDetails>).y).toBeGreaterThanOrEqual(
    (mobileArea as NonNullable<typeof mobileArea>).y + mobileArea!.height,
  )
  expect((mobileDetails as NonNullable<typeof mobileDetails>).height).toBeLessThanOrEqual(540)
  expect(await page.locator('body').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({
    path: test.info().outputPath('map-place-details-mobile.png'),
    animations: 'disabled',
  })
})

test('aviso de mapa-base indisponível ocupa a área livre ao lado do inventário', async ({ page }) => {
  await prepareMap(page, {
    viewport: { width: 1440, height: 900 },
    municipalityGeometry: localVisualMunicipalityGeometry,
  })
  const mapError = page.getByTestId('map-base-unavailable')
  await expect(mapError).toBeVisible()
  await expect(mapError).toContainText('Não foi possível carregar o mapa-base')

  await page.getByRole('button', { name: 'Lista de árvores' }).click()
  const panel = page.getByTestId('map-sidebar')
  await expect(panel).toBeVisible()
  await expect.poll(async () => (await panel.boundingBox())?.x ?? -1).toBe(108)
  const panelBox = await panel.boundingBox()
  expect(panelBox).not.toBeNull()
  await expect.poll(async () => {
    const errorBox = await mapError.boundingBox()
    return errorBox ? errorBox.x - ((panelBox as NonNullable<typeof panelBox>).x + panelBox.width) : -1
  }).toBeGreaterThanOrEqual(0)
  const errorBox = await mapError.boundingBox()
  expect(errorBox).not.toBeNull()
  expect((errorBox as NonNullable<typeof errorBox>).x + (errorBox as NonNullable<typeof errorBox>).width)
    .toBeLessThanOrEqual(1440)
  await page.screenshot({
    path: test.info().outputPath('map-layout-base-error.png'),
    animations: 'disabled',
  })
})

test('legenda de solo fica no menu e explica quando não há dados mapeados', async ({ page }) => {
  const soilRequests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/soil/map')) soilRequests.push(request.url())
  })
  await prepareMap(page, { viewport: { width: 1440, height: 900 }, path: '/manager/map' })
  await page.getByRole('button', { name: 'Camada de solo' }).click()
  await expect(page.getByTestId('soil-layer-toggle')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('soil-layer-toggle')).toHaveClass(/map-tool-btn--active/)

  const panel = page.getByTestId('map-sidebar')
  const soilLegend = page.getByTestId('soil-layer-legend')
  await expect(panel).toBeVisible()
  await expect(soilLegend).toBeVisible()
  await expect(soilLegend).toContainText('Nenhum dado de solo disponível')
  await expect(page.locator('.floating-soil-legend')).toHaveCount(0)
  await expect.poll(() => soilRequests.length).toBe(1)
  await page.getByTestId('map-sidebar-close').click()
  await expect(panel).toHaveCount(0)
})

test('busca e faixa da área mantêm alinhamento, texto rolável e ações acessíveis em larguras críticas', async ({ page }) => {
  await prepareMap(page, {
    viewport: { width: 390, height: 844 },
    path: '/manager/map',
    municipalityName: 'Limoeiro do Norte com um nome ampliado para verificar a quebra de linha',
  })

  const search = page.getByTestId('map-address-search')
  const banner = page.getByTestId('map-area-banner')
  await expect(search).toBeVisible()
  await expect(banner).toContainText('Limoeiro do Norte')
  await expect(page.getByTestId('quick-tree-view-area')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Como cadastrar' })).toBeVisible()
  await expect(search.locator('input')).toHaveCSS('text-align', 'center')

  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await expect(search).toBeVisible()
    await expect(banner).toBeVisible()
    const searchBox = await search.boundingBox()
    const bannerBox = await banner.boundingBox()
    expect(searchBox).not.toBeNull()
    expect(bannerBox).not.toBeNull()
    expect((searchBox as NonNullable<typeof searchBox>).x).toBeGreaterThanOrEqual(0)
    expect((searchBox as NonNullable<typeof searchBox>).x + (searchBox as NonNullable<typeof searchBox>).width)
      .toBeLessThanOrEqual(width)
    expect((bannerBox as NonNullable<typeof bannerBox>).x).toBeGreaterThanOrEqual(0)
    expect((bannerBox as NonNullable<typeof bannerBox>).x + (bannerBox as NonNullable<typeof bannerBox>).width)
      .toBeLessThanOrEqual(width)
    expect((bannerBox as NonNullable<typeof bannerBox>).height).toBeLessThanOrEqual(88)
  }
})

test('ferramentas do mapa anunciam estado e exibem um único tooltip acessível nos dois temas', async ({ page }) => {
  await prepareMap(page, { viewport: { width: 1280, height: 900 }, path: '/manager/map' })
  const controls = [
    ['Minha localização', 'Minha localização'],
    ['Definir minha posição', 'Definir minha posição'],
    ['Camada de solo', 'Camada de solo'],
    ['Expandir mapa', 'Expandir mapa'],
  ] as const

  for (const [name, tooltip] of controls) {
    const control = page.getByTestId(name === 'Definir minha posição'
      ? 'define-position-toggle'
      : name === 'Camada de solo'
        ? 'soil-layer-toggle'
        : 'map-navigation-tools').getByRole('button', { name })
    await expect(control).toBeVisible()
    await expect(control).not.toHaveAttribute('title', /.+/)
    await control.focus()
    await control.hover()
    await expect(page.locator('.v-tooltip > .v-overlay__content:visible')).toHaveCount(1)
    await expect(page.locator('.v-tooltip > .v-overlay__content:visible')).toContainText(tooltip)
  }

  const definePosition = page.getByTestId('define-position-toggle')
  await definePosition.click()
  await expect(definePosition).toHaveAttribute('aria-pressed', 'true')
  await expect(definePosition).toHaveClass(/map-tool-btn--active/)
  await page.getByRole('button', { name: 'Ativar tema escuro' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await definePosition.focus()
  await expect(page.locator('.v-tooltip > .v-overlay__content:visible')).toHaveCount(1)
  const tooltipColors = await page.locator('.v-tooltip > .v-overlay__content:visible').evaluate((element) => ({
    foreground: getComputedStyle(element).color,
    background: getComputedStyle(element).backgroundColor,
  }))
  expect(tooltipColors.foreground).not.toBe(tooltipColors.background)
})

test('funcionário não vê nem solicita a camada de solo no mapa', async ({ page }) => {
  const soilRequests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/soil/map')) soilRequests.push(request.url())
  })
  await prepareMap(page, { viewport: { width: 1440, height: 900 }, path: '/user/mapUser' })

  await expect(page.getByRole('button', { name: 'Camada de solo' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /solo/i })).toHaveCount(0)

  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByTestId('sidebar-toggle-btn').click()
  await expect(page.getByTestId('mobile-map-actions').getByRole('button', { name: /solo/i })).toHaveCount(0)
  await expect.poll(() => soilRequests.length).toBe(0)
})

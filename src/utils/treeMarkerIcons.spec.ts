import { expect, it } from 'vitest'
import type * as L from 'leaflet'
import {
  BASE_MAPTREE_LOGO_SRC,
  createTreeClusterIcon,
  createTreeSpeciesMarkerIcon,
} from './treeMarkerIcons'

function htmlOf(icon: L.DivIcon): string {
  if (typeof icon.options.html !== 'string') throw new Error('Marcador sem conteúdo HTML')
  return icon.options.html
}

it('cria marcador de espécie com área tátil de 44 px e sem texto externo na marcação', () => {
  const icon = createTreeSpeciesMarkerIcon({
    commonName: '<img src=x onerror=alert(1)>',
    scientificName: 'unknown <script>alert(1)</script>',
    statusColor: '#b71c1c',
    size: 'small',
  })

  expect(icon.options.iconSize).toEqual([44, 44])
  expect(icon.options.iconAnchor).toEqual([22, 44])
  expect(htmlOf(icon)).toMatch(/src="data:image\/svg\+xml/)
  expect(htmlOf(icon)).toContain('width="16" height="16"')
  expect(htmlOf(icon)).not.toContain('<script>')
  expect(htmlOf(icon)).not.toContain('onerror')
  expect(htmlOf(icon)).toContain('drop-shadow(0 0 1.2px #b71c1c)')
  expect(htmlOf(icon)).not.toContain('border-radius')
})

it('mostra árvores e contagem em agrupamentos sem bolha circular', () => {
  const icon = createTreeClusterIcon(125, 'large')
  expect(htmlOf(icon)).toContain('125 árvores agrupadas')
  expect(htmlOf(icon).match(/<img /g)).toHaveLength(3)
  expect(htmlOf(icon)).toContain('font:800 13px')
  expect(htmlOf(icon)).not.toContain('border-radius')
  const size = icon.options.iconSize!
  expect(Array.isArray(size) ? size[0] : size.x).toBeGreaterThan(44)
})

it('marca a origem Base MapTree sem mudar o contorno de estado', () => {
  const baseTree = createTreeSpeciesMarkerIcon({
    commonName: 'Ipê-amarelo',
    scientificName: 'Handroanthus albus',
    source: 'MAPTREE',
    statusColor: '#b71c1c',
    size: 'medium',
  })
  const userTree = createTreeSpeciesMarkerIcon({
    commonName: 'Ipê-amarelo',
    scientificName: 'Handroanthus albus',
    source: 'USER',
    statusColor: '#b71c1c',
    size: 'medium',
  })
  const baseHtml = htmlOf(baseTree)
  expect(baseHtml).toContain('class="tree-map-origin-badge"')
  expect(baseHtml).toContain(`src="${BASE_MAPTREE_LOGO_SRC}"`)
  expect(baseHtml).not.toContain('#6b217e')
  expect(baseHtml).toContain('class="tree-species-glyph"')
  expect(baseHtml.indexOf('class="tree-species-glyph"')).toBeLessThan(
    baseHtml.indexOf('class="tree-map-origin-badge"'),
  )
  expect(baseHtml).toContain('drop-shadow(0 0 1.2px #b71c1c)')
  expect(htmlOf(userTree)).not.toContain('tree-map-origin-badge')

  const cluster = htmlOf(createTreeClusterIcon(3, 'medium', true))
  expect(cluster).toContain('3 árvores agrupadas, inclui Base MapTree')
  expect(cluster).toContain('class="tree-map-origin-badge"')
  expect(cluster).toContain(`src="${BASE_MAPTREE_LOGO_SRC}"`)
})

it('não expõe contagem inválida como marcação', () => {
  const icon = createTreeClusterIcon(Number.POSITIVE_INFINITY, 'medium')
  expect(htmlOf(icon)).toContain('1 árvore agrupada')
  expect(htmlOf(icon)).not.toContain('Infinity')
})

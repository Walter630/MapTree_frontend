import { expect, it } from 'vitest'
import {
  catalogCount,
  NEST_ICON,
  speciesIcon,
  speciesMarkerAsset,
  treeMarkerSizePixels,
} from './speciesDisplay'

it('distingue as espécies do seed e aceita nomes científicos e variações de grafia', () => {
  expect(speciesIcon('Oiticica')).not.toBe(speciesIcon('Ipê-Amarelo'))
  expect(speciesIcon('Licania rigida')).toBe(speciesIcon('Oiticica'))
  expect(speciesIcon('Handroanthus albus')).toBe(speciesIcon(' IPE amarelo '))
  expect(speciesIcon()).toBe('🌿')
})

it('usa o símbolo próprio e colorido para ninhos', () => {
  expect(NEST_ICON).toBe('🪺')
})

it('mapeia assets vetoriais locais por nome científico e popular e usa o genérico sem correspondência', () => {
  const ipe = speciesMarkerAsset('Ipê-Amarelo', 'Handroanthus albus')
  expect(ipe).toMatch(/^data:image\/svg\+xml/)
  expect(speciesMarkerAsset('', 'Handroanthus albus')).toBe(ipe)
  expect(speciesMarkerAsset('Oitizeiro')).toBe(speciesMarkerAsset('Oiticica'))
  expect(speciesMarkerAsset('Mangueira', 'Licania rigida')).toBe(speciesMarkerAsset('Oiticica'))
  expect(speciesMarkerAsset('Mangueira', 'nome científico sem associação')).toBe(
    speciesMarkerAsset('Mangueira'),
  )
  expect(speciesMarkerAsset('<img src=x onerror=alert(1)>', '<script>alert(1)</script>')).not.toBe(
    ipe,
  )
})

it('aceita apenas os três tamanhos visuais e usa 22 px para valores inválidos', () => {
  expect(treeMarkerSizePixels('small')).toBe(16)
  expect(treeMarkerSizePixels('medium')).toBe(22)
  expect(treeMarkerSizePixels('large')).toBe(28)
  expect(treeMarkerSizePixels('huge')).toBe(22)
})

it('distingue zero de contagem ausente e exibe a quantidade da API', () => {
  expect(catalogCount({ _count: { Tree: 0 } })).toBe(0)
  expect(catalogCount({ _count: { Tree: 6 } })).toBe(6)
  expect(catalogCount({})).toBeUndefined()
})

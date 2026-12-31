import genericTreeMarker from '@/assets/tree-markers/generic.svg'
import coniferTreeMarker from '@/assets/tree-markers/conifer.svg'
import palmTreeMarker from '@/assets/tree-markers/palm.svg'
import ipeTreeMarker from '@/assets/tree-markers/ipe-amarelo.svg'
import mangoTreeMarker from '@/assets/tree-markers/mangueira.svg'
import oiticicaTreeMarker from '@/assets/tree-markers/oiticica.svg'

export interface CatalogSpecies {
  id: string
  commonName: string
  scientificName?: string
  _count?: { Tree?: number; trees?: number }
}

export const NEST_ICON = '🪺'

export const TREE_MARKER_SIZE_OPTIONS = [
  { title: 'Pequeno', value: 'small', pixels: 16 },
  { title: 'Médio', value: 'medium', pixels: 22 },
  { title: 'Grande', value: 'large', pixels: 28 },
] as const

export type TreeMarkerSize = (typeof TREE_MARKER_SIZE_OPTIONS)[number]['value']

const TREE_MARKER_BY_SCIENTIFIC_NAME: Readonly<Record<string, string>> = {
  'handroanthus albus': ipeTreeMarker,
  'licania rigida': oiticicaTreeMarker,
  'cocos nucifera': palmTreeMarker,
  'pinus elliottii': coniferTreeMarker,
  'pinus taeda': coniferTreeMarker,
  'mangifera indica': mangoTreeMarker,
}

const TREE_MARKER_BY_COMMON_NAME: Readonly<Record<string, string>> = {
  'ipe amarelo': ipeTreeMarker,
  oiticica: oiticicaTreeMarker,
  oitizeiro: oiticicaTreeMarker,
  coqueiro: palmTreeMarker,
  pinheiro: coniferTreeMarker,
  mangueira: mangoTreeMarker,
}

/** Retorna somente assets locais predefinidos; a árvore genérica cobre nomes não reconhecidos. */
export function speciesMarkerAsset(commonName = '', scientificName = ''): string {
  const scientificKey = normalizeSpeciesName(scientificName)
  const scientificAsset = TREE_MARKER_BY_SCIENTIFIC_NAME[scientificKey]
  if (scientificAsset) return scientificAsset

  const commonKey = normalizeSpeciesName(commonName)
  return TREE_MARKER_BY_COMMON_NAME[commonKey] || genericTreeMarker
}

export function treeMarkerSizePixels(size: unknown): number {
  return TREE_MARKER_SIZE_OPTIONS.find((option) => option.value === size)?.pixels ?? 22
}

export function isTreeMarkerSize(value: unknown): value is TreeMarkerSize {
  return TREE_MARKER_SIZE_OPTIONS.some((option) => option.value === value)
}

// Símbolos de identificação visual usados no catálogo e nos marcadores.
export function speciesIcon(name = ''): string {
  const key = normalizeSpeciesName(name)
  switch (key) {
    case 'ipe amarelo':
    case 'handroanthus albus':
      return '🌼'
    case 'oiticica':
    case 'licania rigida':
      return '🌳'
    case 'mangueira':
      return '🥭'
    case 'coqueiro':
      return '🌴'
    default:
      return '🌿'
  }
}

export function normalizeSpeciesName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[-\s]+/g, ' ')
    .trim()
}

export function catalogCount(species: {
  _count?: { Tree?: number; trees?: number }
}): number | undefined {
  return species._count?.Tree ?? species._count?.trees
}

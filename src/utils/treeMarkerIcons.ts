import * as L from 'leaflet'
import genericTreeMarker from '@/assets/tree-markers/generic.svg'
import { speciesMarkerAsset, treeMarkerSizePixels, type TreeMarkerSize } from '@/utils/speciesDisplay'

export interface TreeMarkerIconInput {
  commonName?: string
  scientificName?: string
  source?: string | null
  statusColor: string
  size: TreeMarkerSize
}

const HIT_AREA_PX = 44
const BASE_MAPTREE_GROUP_BADGE =
  '<span class="tree-map-origin-badge" aria-hidden="true" style="position:absolute;top:0;right:0;width:14px;height:14px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border:1px solid #fff;background:#6b217e;color:#fff;font:800 8px/1 system-ui,sans-serif;box-shadow:0 1px 2px rgba(0,0,0,.45)">M</span>'

export function createTreeSpeciesMarkerIcon(input: TreeMarkerIconInput): L.DivIcon {
  const src = speciesMarkerAsset(input.commonName, input.scientificName)
  const pixels = treeMarkerSizePixels(input.size)
  // statusColor vem da tabela local de status do mapa, nunca de uma resposta da API.
  const color = /^#[\da-f]{3,8}$/i.test(input.statusColor) ? input.statusColor : '#2e7d32'
  const badgeSize = Math.max(9, Math.round(pixels * 0.5))
  const badgeFontSize = Math.max(6, Math.round(badgeSize * 0.57))
  const originBadge = input.source === 'MAPTREE'
    ? `<span class="tree-map-origin-badge" aria-hidden="true" style="position:absolute;top:0;right:0;width:${badgeSize}px;height:${badgeSize}px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border:1px solid #fff;background:#6b217e;color:#fff;font:800 ${badgeFontSize}px/1 system-ui,sans-serif;box-shadow:0 1px 2px rgba(0,0,0,.45)">M</span>`
    : ''
  return L.divIcon({
    html: `<span aria-hidden="true" style="position:relative;display:flex;align-items:flex-end;justify-content:center;width:${HIT_AREA_PX}px;height:${HIT_AREA_PX}px;pointer-events:auto"><span class="tree-species-glyph" style="position:relative;display:block;width:${pixels}px;height:${pixels}px;flex:0 0 ${pixels}px"><img src="${src}" alt="" width="${pixels}" height="${pixels}" style="position:absolute;inset:0;display:block;width:${pixels}px;height:${pixels}px;object-fit:contain;filter:drop-shadow(0 0 1.2px ${color}) drop-shadow(0 0 1px ${color}) drop-shadow(0 1px 1px rgba(0,0,0,.45)" />${originBadge}</span></span>`,
    iconSize: [HIT_AREA_PX, HIT_AREA_PX],
    iconAnchor: [HIT_AREA_PX / 2, HIT_AREA_PX],
    popupAnchor: [0, -HIT_AREA_PX],
    className: 'tree-icon-marker tree-species-marker',
  })
}

export function createTreeClusterIcon(
  count: number,
  size: TreeMarkerSize,
  hasBaseMapTree = false,
): L.DivIcon {
  const pixels = treeMarkerSizePixels(size)
  const treePixels = Math.max(12, Math.round(pixels * 0.78))
  const width = treePixels * 3 + 38
  const validCount = Number.isSafeInteger(count) && count > 0 ? count : 1
  const countLabel = validCount === 1 ? '1 árvore agrupada' : `${validCount} árvores agrupadas`
  const accessibleLabel = hasBaseMapTree
    ? `${countLabel}, inclui Base MapTree`
    : countLabel
  const trees = Array.from({ length: 3 }, () =>
    `<img src="${genericTreeMarker}" alt="" width="${treePixels}" height="${treePixels}" style="display:block;width:${treePixels}px;height:${treePixels}px;object-fit:contain;filter:drop-shadow(0 0 1px #347451)" />`,
  ).join('')

  return L.divIcon({
    html: `<span role="img" aria-label="${accessibleLabel}" style="position:relative;display:flex;align-items:flex-end;justify-content:center;gap:1px;width:${width}px;height:44px;white-space:nowrap"><span aria-hidden="true" style="display:flex;align-items:flex-end">${trees}</span><b aria-hidden="true" style="align-self:center;color:#163d2b;font:800 13px/1 system-ui,sans-serif;-webkit-text-stroke:2px white;paint-order:stroke fill;text-shadow:0 1px 2px #fff">${validCount}</b>${hasBaseMapTree ? BASE_MAPTREE_GROUP_BADGE : ''}</span>`,
    className: 'tree-cluster-icon',
    iconSize: [width, 44],
    iconAnchor: [width / 2, 22],
  })
}

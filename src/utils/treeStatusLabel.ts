const TREE_STATUS_LABELS: Record<string, string> = {
  NORMAL: 'Normal',
  TO_PRUNE: 'Precisa de poda',
  UNDER_OBSERVATION: 'Em observação',
  PRUNED: 'Podada',
  CRITICAL: 'Crítico',
  DANGER: 'Risco',
  ACTIVE: 'Ativa',
  INACTIVE: 'Inativa',
  ARCHIVED: 'Arquivada',
  INSPECTION_PENDING: 'Vistoria pendente',
  REMOVED_LOCALLY: 'Removida da empresa',
}

export function treeStatusLabel(status?: string | null): string {
  const normalized = status?.trim().toUpperCase()
  if (!normalized) return 'Sem situação informada'
  return TREE_STATUS_LABELS[normalized] ?? 'Situação não identificada'
}

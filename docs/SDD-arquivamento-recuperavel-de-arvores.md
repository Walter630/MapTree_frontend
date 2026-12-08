# SDD — Arquivamento recuperável de árvores

## Objetivo e escopo

Permitir que gestores encontrem árvores da própria empresa, revisem os efeitos de arquivá-las, cancelem serviços pendentes de modo atômico e restaurem o mesmo registro quando necessário. A tela ficará em `/manager/trees`, e o cartão de uma árvore no mapa também poderá iniciar o arquivamento.

Este é o primeiro incremento do plano de exclusão recuperável, importação e cadastro rápido. Importação de arquivos e localização por GPS ficam para incrementos posteriores. A correção de localização existente continuará disponível para gestores.

## Regras de negócio

- Somente um usuário `MANAGER` associado a uma organização ativa pode consultar e alterar o inventário de gestão.
- Todas as operações restringem árvores à organização da sessão. IDs de outra organização retornam `404`.
- `archivedAt` nulo ou ausente significa árvore ativa, preservando documentos MongoDB anteriores à mudança.
- A lista de gestão pesquisa por ID, espécie ou endereço, incluindo árvores fora do limite municipal, e filtra por ativas, arquivadas ou vistoria pendente.
- A prévia informa identidade, coordenadas atuais, versão (`updatedAt`) e serviços `PENDING`. A confirmação envia a versão, a contagem exibida e um motivo obrigatório.
- O arquivamento compara versão e contagem e, na mesma transação, define `archivedAt`, cancela serviços pendentes e registra gestor, organização, data, motivo e IDs afetados. Divergência retorna `409` para nova revisão.
- Histórico de podas concluídas, medições, vistorias e identificador da árvore são preservados. Serviços cancelados não são reativados na restauração.
- Restaurar requer a versão atual do registro arquivado. Se as coordenadas estiverem fora do polígono municipal, o gestor informa uma posição válida antes de confirmar; a correção gera auditoria de localização.
- Consultas operacionais usam apenas árvores ativas. Consultas administrativas de arquivamento usam escopo explícito de organização e podem incluir ambas as situações.
- A criação de serviços e o arquivamento escrevem o mesmo documento da árvore dentro de suas transações, para serializar a disputa por serviços pendentes.

## Contratos HTTP

- `GET /trees/inventory/manage?status=ACTIVE|ARCHIVED|INSPECTION_PENDING&query=&page=1&limit=50` retorna `{ items, total, page, limit }` com `updatedAt` em cada árvore.
- `GET /trees/:id/archive-preview` retorna a árvore, `pendingServicesCount` e `updatedAt`.
- `POST /trees/:id/archive` recebe `{ expectedUpdatedAt, expectedPendingServicesCount, reason }`.
- `POST /trees/:id/restore` recebe `{ expectedUpdatedAt, latitude?, longitude? }`.
- Falhas de versão ou contagem retornam `409`; árvore inexistente ou de outra organização retorna `404`; perfil sem autorização retorna `403`.

## Interface

- `/manager/trees` oferece busca, filtros, estado de carregamento, lista vazia, erro com nova tentativa e paginação.
- Cada linha mostra espécie ou “Espécie não identificada”, ID, endereço, coordenadas, estado de vistoria e ações de localização, arquivamento ou restauração.
- O diálogo de arquivamento mostra árvore, posição atual, quantidade de serviços que serão cancelados, destino para restauração e campo de motivo. Uma resposta `409` exige atualizar a prévia antes de permitir confirmar novamente.
- O diálogo de restauração permite editar latitude e longitude quando necessário e preserva o ID do registro.
- A ação de arquivamento também está disponível no painel da árvore no mapa para gestores.
- A interface usa Vue, Tailwind com prefixo `tw:`, foco visível, rótulos associados e mensagens `role=alert/status`; deve funcionar em telas estreitas e com teclado.

## Etapa planejada — Correção de contraste em Gerenciar árvores

As capturas mostram falhas de contraste na tela `/manager/trees`: nomes de espécies e título do diálogo ficam verde-claro sobre branco; no diálogo, o título mede 1,13:1. O campo de motivo também quase não mostra o texto digitado. A causa visual observada é o tema escuro aplicado aos títulos, enquanto o painel e os campos forçam fundo branco. Consulte [captura do diálogo](/home/josewalter/Imagens/Screenshots/Screenshot_2026-12-03_14-23-13.png), [captura da lista](/home/josewalter/Imagens/Screenshots/Screenshot_2026-12-03_14-23-25.png) e [ManagerTreesPage.vue](/home/josewalter/Downloads/Maptree_frontend/MapTree_frontend/src/pages/ManagerTreesPage.vue:348).

1. **Inventário:** usar `tw:bg-mt-canvas` no fundo da página e `tw:bg-mt-surface` no painel; aplicar `tw:text-mt-forest` aos títulos e nomes de espécies, `tw:text-mt-ink` ao texto principal e `tw:text-mt-text-muted` aos detalhes. Busca, filtros, selos e ações devem ajustar texto e fundo como pares conforme o tema selecionado.
2. **Arquivamento, restauração e localização:** usar a superfície do tema no diálogo, campo de motivo e rodapé. Definir cor legível para texto digitado e placeholder. Usar a cor de erro MapTree no aviso e no botão **Arquivar árvore**, garantindo contraste do rótulo. Corrigir os pares de superfície e texto também nos diálogos **Restaurar árvore** e **Editar localização**.
3. **Tailwind e teclado:** reutilizar os tokens MapTree e corrigir variantes de foco para a sintaxe do prefixo Tailwind CSS 4, por exemplo `tw:focus-visible:outline-2`. Garantir foco visível no motivo, filtros e ações dos diálogos. Referências: [prefixo no Tailwind CSS 4](https://tailwindcss.com/docs/upgrade-guide#using-a-prefix), [WCAG 2.2 — contraste de texto](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) e [WCAG 2.2 — contraste não textual](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).

**Aceite desta etapa:** em Playwright, verificar tema claro e escuro, celular e desktop. Exigir contraste mínimo de 4,5:1 para os nomes, título, motivo digitado, placeholder e rótulos de botões; exigir 3:1 para bordas que identificam campos e foco visível. Regressão: abrir a revisão pelo inventário e pelo mapa, digitar motivo, cancelar, confirmar em fluxo simulado e conferir erro de versão. Atualizar seletores de testes para localizar ações pelo nome em vez da cor do botão. Registrar novas capturas da lista e dos diálogos no tema escuro com dados de teste.

**Implementação aplicada:** inventário e diálogos usam as superfícies e os textos do tema MapTree; o selo de árvore ativa e mensagens de sucesso usam texto com contraste legível. Campos, botões e filtros têm foco visível na sintaxe do Tailwind CSS 4. Ações dos testes localizam os botões por nome.

## Critérios de aceite e verificação

| Cenário | Resultado esperado | Verificação |
| --- | --- | --- |
| Acesso sem sessão, funcionário ou administrador | `401` sem sessão; `403` para perfis sem acesso | Testes do controller/guard e navegação autenticada |
| Gestor consulta organização alheia | `404`, sem revelar a árvore | Teste de serviço e integração |
| Documento antigo sem `archivedAt` | Continua ativo em mapas, listas e inventário | Teste de consulta Prisma/serviço |
| Prévia e arquivamento sem concorrência | Exibe posição e contagem; cancela apenas serviços pendentes e registra auditoria atomicamente | Testes unitário e de integração com MongoDB replica set |
| Árvore ou serviços mudam após a prévia | `409`; a interface atualiza a prévia e pede nova revisão | Testes de serviço e componente |
| Falha durante arquivamento | Nenhuma gravação parcial | Teste de transação em MongoDB replica set |
| Serviço é criado ao mesmo tempo que arquivamento | Ou fica pendente antes da confirmação revisada, ou a criação é rejeitada após arquivamento | Teste concorrente de integração |
| Restauração dentro/fora do município | Restaura o mesmo ID; ponto inválido exige correção municipal | Testes de serviço e interface |
| Ação no mapa | Arquiva e remove o ponto após confirmação bem-sucedida | Teste de componente ou navegador |
| Layout e acessibilidade | Teclado, foco, celular e anúncios de estado funcionam | Vitest e Playwright conforme ambiente disponível |
| Contraste de Gerenciar árvores | Texto principal e nomes atingem 4,5:1; bordas e foco atingem 3:1 nos dois temas e tamanhos de tela | Playwright, leitura das cores calculadas e capturas de regressão |

## Resultado da etapa de contraste

- `npm run test:unit -- --run src/pages/__tests__/ManagerTreesPage.spec.ts`: 4 testes passaram.
- `npm run test:e2e -- e2e/manager-trees-contrast.spec.ts --project=chromium`: 4 cenários passaram em tema claro e escuro, desktop e celular. O navegador calculou as cores e validou os limites de contraste, bordas e foco; também percorreu localização, cancelamento, conflito de versão, arquivamento, restauração e a abertura da revisão pela rota usada pelo mapa.
- As respostas da API foram simuladas no Playwright. A validação confirma a interface e seus fluxos no navegador, sem gravar dados no backend.
- Capturas em tema escuro: [inventário](../design-evidence/tree-archive-panel/manager-trees-dark-inventory-1440x900.png) e [diálogo de arquivamento](../design-evidence/tree-archive-panel/manager-trees-dark-archive-dialog-1440x900.png).
- `npm run lint:check`, `npm run type-check` e `npm run build` passaram.

## Decisões e pendências

- A versão de conflito é `updatedAt`, que já é usada pelo endpoint existente de atualização de localização.
- Serviços pendentes são registros de `MaintenanceSchedule` com `status = PENDING`; o cancelamento preserva cada registro e seus vínculos históricos.
- O cliente envia somente o nome da organização inferido da sessão; autorização e escopo são sempre impostos no servidor.
- A transação MongoDB exige replica set. Sem esse ambiente, testes de concorrência e rollback ficam pendentes e não serão declarados validados.

# SDD — Identificação e tamanho dos ícones de árvores

## Objetivo e escopo

Usar silhuetas SVG locais para identificar espécies nos marcadores individuais do mapa principal (`PruningMap.vue`) e dos minimapas (`MiniMap.vue`). O seletor de tamanho fica somente no mapa principal. O minimapa compartilha a preferência da mesma conta autenticada, começa em 22 px e acompanha as mudanças para 28 px e 16 px, mantendo a área de toque de 44 × 44 px. Manter os marcadores temporários de cadastro, localização e edição de coordenadas existentes.

Não alterar filtros, permissões, contratos da API, dados persistidos no servidor, agrupamento espacial, classificação de risco ou outras telas além dos controles dos minimapas.

## Regras e decisões

- Tamanhos aceitos: pequeno 16 px, médio 22 px e grande 28 px. Qualquer valor ausente ou inválido volta a médio.
- O ponto inferior central da silhueta coincide com a coordenada do registro. A área de toque permanece com pelo menos 44 × 44 px.
- Cada SVG é um asset local fixo; nomes externos são texto de identificação e nunca são inseridos como HTML/SVG. Nome científico é a chave prioritária; nome popular só é usado para correspondências inequívocas. Identificações sem chave segura usam a silhueta genérica.
- O status colore um contorno ao redor da silhueta. Árvores da Base MapTree recebem uma etiqueta quadrada roxa com `M` sobre o canto superior direito da silhueta, ancorada ao SVG e dimensionada junto com ele; árvores de usuário não recebem a etiqueta. O código `M` é explicado junto ao filtro de origem. Este sinal não altera a cor do estado nem a silhueta da espécie.
- Agrupamentos mostram silhuetas locais e quantidade, sem fundo circular. Se ao menos uma árvore do grupo for da Base MapTree, o grupo também mostra a etiqueta `M` e a descrição acessível informa a origem. O clique mantém o zoom atual do grupo.
- A preferência é gravada apenas como `small`, `medium` ou `large`, sob uma chave associada ao ID da conta. Sem conta ou com `localStorage` indisponível, a escolha vale durante a sessão. Na troca de conta, o estado em memória é substituído pela preferência do novo escopo.
- Redimensionar atualiza os ícones existentes sem buscar dados ou reposicionar/reenquadrar o mapa, alterar filtros ou fechar a árvore selecionada.

## Catálogo e cobertura

Critério de cobertura: cada espécie ativa do catálogo de produção tem nome popular e científico registrados e um SVG específico associado; duplicatas e variações de escrita são documentadas. A rota de leitura paginada de produção (`GET /api/species?page=1&limit=100`) respondeu `401 Unauthorized` em sessão sem autenticação nesta execução. Não se contornará o controle de acesso. A lista autorizada ainda precisa ser consultada para confirmar o conjunto completo; até lá, os ícones conhecidos no checkout terão desenhos próprios e espécies sem associação usarão a árvore genérica. Esta etapa permanece pendente, portanto não se declara cobertura de 100%.

## Falhas e segurança

- SVGs são assets estáticos versionados, selecionados por uma tabela fechada no frontend; nenhum conteúdo do catálogo é interpretado como marcação.
- Coordenadas continuam validadas pelos fluxos atuais antes da criação dos marcadores.
- `localStorage` pode lançar erro por política do navegador; tratar leitura e escrita com fallback em memória.
- Preferência adulterada não deve afetar valores de CSS além dos três tamanhos definidos.
- Trocar a conta não pode reaproveitar a preferência anterior em memória.
- Reutilizar os marcadores Leaflet por ID e atualizar somente seus ícones quando o tamanho mudar.

## Critérios de aceite e verificação

| Cenário | Resultado esperado | Verificação |
|---|---|---|
| Mapa principal e minimapa com conta autenticada | Só o mapa principal oferece 16, 22 e 28 px. O minimapa não tem seletor próprio, começa em 22 px e acompanha 22 → 28 → 16 px mantendo área de toque de 44 × 44 px | Teste unitário da preferência compartilhada; E2E do mapa principal verifica seleção e zoom |
| Selecionar outro tamanho | Marcadores mudam de tamanho sem alterar centro, zoom, filtro ou seleção | Teste do composable e inspeção do mapa |
| Recarregar / trocar conta | Preferência da mesma conta restaura; conta diferente recebe seu próprio valor | Testes isolados de armazenamento e sessão |
| Valor corrompido ou armazenamento bloqueado | Médio é o fallback inicial; seleção continua funcional na sessão | Testes unitários |
| Espécie conhecida / desconhecida / nome malicioso | Ícone local correspondente ou genérico; nunca interpreta o nome como HTML | Testes unitários e teste do DOM do marcador |
| Status e Base MapTree | Contorno corresponde ao status; só a origem Base MapTree recebe etiqueta `M` | Teste de renderização e inspeção visual |
| Grupo de árvores | Silhuetas e quantidade visíveis, sem círculo; etiqueta `M` aparece se houver árvore Base MapTree; clique mantém zoom do cluster | Teste e inspeção visual |
| Temporários de cadastro/localização/edição | Permanecem visualmente iguais | Revisão do diff e inspeção visual |
| Catálogo de produção | 100% das espécies têm relação científica/popular e asset específico | Exportar/consultar todas as páginas em sessão autorizada e conferir a tabela |

## Estado de execução

Especificação registrada antes da implementação. A interface dos dois mapas e a preferência por conta foram implementadas. O seletor fica somente no mapa principal; o minimapa inicia em 22 px e acompanha 28 px e 16 px pela mesma preferência da conta. A atualização preserva a área de toque de 44 × 44 px, a árvore selecionada, o centro e o zoom. A tabela inicial cobre ipê-amarelo (`Handroanthus albus`), oiticica (`Licania rigida`), coqueiro (`Cocos nucifera`), pinheiros (`Pinus elliottii` e `Pinus taeda`) e mangueira (`Mangifera indica`), além de aliases populares seguros; as demais espécies usam o asset genérico.

Verificações concluídas: `npm run test:unit -- --run` (52 arquivos, 233 testes aprovados), `npm run type-check`, `npm run lint:check` e `npm run build`. O E2E Chromium focado em redimensionar o marcador com a árvore selecionada passou (1 teste). A suíte E2E Chromium completa não passou: 39 aprovados e 45 falhos; os casos falhos abrangem expectativas existentes de texto, seletores, mocks de API e permissões, por isso o resultado completo permanece pendente de triagem. `git diff --check` passou.

A leitura do catálogo de produção (`GET /api/species?page=1&limit=100`) respondeu `401 Unauthorized` na sessão atual. A lista autorizada ainda precisa ser consultada para confirmar o conjunto completo; até lá, não se declara cobertura de 100%. A conferência visual completa dos mapas e a compatibilidade de todos os temporários continuam pendentes.

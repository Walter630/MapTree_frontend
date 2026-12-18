# SDD — Base MapTree, visibilidade e conferência municipal

## Objetivo

Publicar árvores da Base MapTree para qualquer usuário autenticado, mantendo as árvores da empresa no escopo atual. A origem deve ser explícita no cadastro, no mapa e no inventário. O município define quem pode conferir a base ou pedir remoção local; não restringe sua leitura.

## Regras e contrato

- O servidor identifica a origem (`MAPTREE` ou `USER`), valida o código IBGE e o ponto dentro do município informado e grava autoria. O navegador não pode promover um registro à base por conta própria.
- Leituras de mapa incluem árvores ativas da Base MapTree em qualquer município e árvores da empresa permitidas ao perfil. Isso se aplica a bounds, proximidade, cidade, risco e detalhe por ID, inclusive respostas compactas. Filtros de origem e autoria são aplicados no servidor antes do limite.
- `isMine` é calculado com o usuário autenticado. Estados de conferência e origem são retornados em todas as formas de resposta.
- O nome próprio da árvore é opcional e separado da espécie. O gestor pode corrigir nome e espécie apenas nos registros da empresa que ele cadastrou; o servidor valida a autoria. O CSV exportado contém nome da árvore, espécie comum e nome científico.
- A Base MapTree começa pendente. Admin ou qualquer perfil gestor pode confirmar e gravar autor/data. A confirmação valida que o ponto pertence ao município informado; para registros já associados, o gestor deve confirmar o município dessa associação. Mudança de ponto ou município reabre a conferência.
- A permissão de confirmar é separada da permissão de solicitar remoção local: gestor pode conferir a Base MapTree, mas remoção local continua limitada à empresa aprovada no município.
- Remoção por gestor cria uma ocultação local com motivo, autoria, data e coordenadas exatas. A empresa pode restaurar o mesmo registro. Arquivamento global é administrativo e recuperável; exclusão definitiva continua limitada a admin e registros sem dependências.
- Cadastros antigos de admin só entram na base depois de município revisado. Correspondências incertas ficam fora do mapa e na fila administrativa.
- Em `Gerenciar árvores`, a Base MapTree e os cadastros da empresa são abas separadas para admin e gestor. Os controles de edição, conferência, remoção, serviços e restauração continuam autorizados no servidor.

## Interfaces

- Cadastro completo e rápido de admin enviam o `sharedMunicipalityCode` IBGE junto com coordenadas. A validação final de geometria é do servidor.
- O primeiro toque do admin no mapa pode abrir um rascunho mesmo sem município escolhido; o formulário pede UF/município IBGE e só libera o salvamento depois de carregar o limite e validar o ponto.
- Consultas do mapa recebem filtro de origem (`ALL`, `MAPTREE`, `MINE`); `MINE` significa autoria igual ao usuário da sessão.
- Respostas de árvores incluem `source`, `isMine`, `municipalityCode` e o estado e metadados da conferência, inclusive no formato compacto.
- Endpoints administrativos expõem fila de cadastros legados sem município e decisões de conferência/arquivamento. Endpoints municipais registram remoção local e restauração do mesmo ID.

## Telas

- O mapa inicia em `Todas`, com filtro independente dos filtros de risco/espécie. A origem selecionada filtra marcadores, clusters, densidade e contagens.
- `Base MapTree` usa a logo oficial no centro do marcador e mantém a borda da cor de risco. `USER` conserva o marcador de espécie. O cartão da árvore identifica a origem e a conferência.
- A tela de inventário oferece abas `Base MapTree` e `Cadastros da empresa`; ações aparecem conforme a autorização retornada pela API.
- No detalhe do mapa, `Confirmar árvore neste ponto` aparece para admin ou qualquer gestor autorizado pela API, inclusive sem empresa aprovada no município. A ação não concede permissão de remoção local.
- No inventário da empresa, o gestor vê `Editar nome e espécie` apenas nas árvores cadastradas por ele. O formulário permite manter ou limpar o nome próprio sem alterar o nome do catálogo da espécie.
- No detalhe de uma árvore no mapa, o mesmo gestor autor abre a edição inline de nome e espécie sem sair do mapa; a espécie usa o catálogo pesquisável e a gravação envia a versão atual do registro. O controle não aparece para árvores de outro autor nem para a Base MapTree.
- Controles novos mantêm foco visível, rótulos acessíveis, estados de carregamento/erro/vazio e uso em celular.

## Dados legados e falhas

- Não inferir município apenas do município da sessão quando isso puder publicar um ponto errado. Resolver cadastros antigos por autoria/vínculos e ponto; casos sem correspondência municipal única exigem revisão administrativa.
- Falha ao obter ou validar geometria impede o cadastro MapTree e preserva os dados digitados.
- Reenvio de cadastro conserva idempotência. Decisões concorrentes usam versão/estado atual e não podem sobrescrever conferência ou arquivamento mais recente.
- Ocultação local e arquivamento global são estados recuperáveis; operações não apagam medições, serviços ou histórico.

## Critérios de aceite e verificação

| Cenário | Resultado esperado | Verificação |
| --- | --- | --- |
| Admin cria árvore MapTree com código IBGE | Ponto validado no servidor; origem MapTree e conferência pendente persistidas | Teste de integração de criação e validação de ponto |
| Usuários autenticados do mesmo município, de outro município e sem empresa consultam uma árvore ativa publicada | Registro aparece em bounds, proximidade, cidade, risco e detalhe | Testes de serviço/controller com os três perfis |
| Filtros `Todas`, `Base MapTree` e `Cadastradas por mim` | Marcadores, clusters e contagens coincidem; origem/autoria são filtradas antes do limite | Testes de seleção/API e navegador em desktop/celular |
| Admin ou qualquer gestor confirma; usuário sem autorização tenta confirmar | Confirmação global com autoria/data após validar o ponto; tentativa de perfil não gestor recusada | Testes de autorização e persistência |
| Gestor remove e restaura localmente; admin arquiva/restaura globalmente | Ocultação só na empresa; mesma árvore recuperada; arquivada some para todos | Testes de integração por organização e perfil |
| Gestor corrige nome e espécie de árvore própria; exporta inventário | Apenas o autor gestor altera a identificação; CSV contém nome próprio, espécie comum e científica | Testes de autorização, gravação e conteúdo CSV |
| Cadastro legado tem município único, múltiplo ou ausente | Só município revisado é publicado; demais permanecem na fila | Testes de conciliação com dados sintéticos e conferência da fila |

## Escopo de verificação local

- Frontend: testes unitários relevantes, `npm run type-check`, lint e `npm run build`; navegador desktop/celular para filtros e cadastro.
- Backend: testes de regra e integração dos escopos, validação municipal, revisão, remoção e restauração; build e validação do Prisma.
- Acesso a ambiente/banco real não está implícito. Relatar separadamente cenários simulados e verificações que dependem de API ou banco conectado.

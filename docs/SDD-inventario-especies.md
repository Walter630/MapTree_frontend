# Inventário por espécie e consulta de concentração

No painel, cada espécie deve mostrar sua quantidade cadastrada conforme a contagem de árvores retornada por /species. Zero é um valor válido. Uma resposta sem contagem deve indicar indisponibilidade.

No mapa, o inventário deve estar na primeira aba. Cada linha representa os pontos reais carregados da espécie e permite filtrar a camada de calor. Os símbolos da Oiticica e do Ipê-Amarelo do seed de exemplo devem coincidir no painel e nos mapas. A cor do marcador continua indicando a situação da árvore.

No cadastro, um atalho abre o mapa de calor em outra aba para preservar o formulário em andamento. O destino depende do perfil e deve abrir a camada já ligada. Os dados de exemplo servem de referência para os testes.

## Seleção de espécie no cadastro de árvore

A seção Identificação carrega todas as páginas de /species e oferece busca por nome popular e científico. O diálogo de cadastro usa POST /species, exige os três campos previstos no backend e seleciona a resposta ao salvar. Erros preservam os campos e o cadastro da árvore. Registros duplicados no catálogo são indicados antes do envio. A base atual não associa espécies a regiões, portanto o seletor identifica os dados como catálogo disponível.

A seleção fica em um card. Ao abrir as opções, a lista oferece cadastro de nova espécie, busca por nome e rolagem com altura limitada a 360 px. O diálogo fecha a lista antes de abrir para evitar sobreposição de menus.

### Inclusão pelo gestor

- `POST /api/species` exige sessão validada e permite `MANAGER` e `ADMIN`. O catálogo permanece compartilhado por todas as empresas; espécies não recebem vínculo de organização.
- `PATCH /api/species/:id` e `DELETE /api/species/:id` permanecem exclusivos de `ADMIN`.
- O formulário só fecha e só seleciona a espécie depois da resposta persistida da API. Erro conserva os três campos e o cadastro de árvore; duplicata retorna `409 Conflict` e orienta a selecionar a espécie já existente.
- Criar uma espécie não depende de a empresa ter configurado município. A exigência de limite oficial se aplica à gravação de árvores, não à manutenção do catálogo.
- O seletor do cadastro rápido carrega todas as páginas de `/species`, sem truncar o catálogo em 100 opções. As chamadas sequenciais preservam a ordenação e o último sucesso visível enquanto a página seguinte carrega.

### Critérios de aceite

| Cenário | Resultado esperado | Verificação |
|---|---|---|
| `MANAGER` e `ADMIN` criam espécie com sessão válida | A resposta contém o registro persistido, que é selecionado no formulário | Testes de serviço/controlador e fluxo de navegador |
| `USER` ou sessão anônima enviam `POST /species` | API responde `403` ou `401`, sem inserir registro | Testes HTTP de autorização |
| Nome popular ou científico já existe | API responde `409`; formulário mantém os campos e permite escolher o registro existente | Teste de integração com banco descartável e teste do formulário |
| Gestor cria espécie sem município configurado | Espécie é gravada e selecionada; cadastro de árvore continua bloqueado até configurar o limite | Testes de API e fluxo gestor |
| Catálogo rápido possui mais de 100 espécies | A paginação carrega e permite selecionar registros além da primeira página | Teste de API paginada e Playwright |
| Gestor tenta editar/excluir espécie | Operação é recusada; ADMIN continua autorizado | Testes HTTP por perfil |

## Catálogo no dashboard

O catálogo volta ao painel inferior, em lista compacta com cinco linhas por página, contagem, nome e nome científico. A busca fica sempre disponível e filtra todo o catálogo carregado. Links levam ao mapa de calor da espécie. A paginação mantém a quantidade de elementos renderizados limitada mesmo com mil espécies. O painel se adapta à largura disponível e empilha no celular.

## Mapa operacional no dashboard

O mapa recebe o mesmo inventário e os mesmos IDs prioritários da lista ao lado. Não consulta a API novamente. O modo Prioridades mostra a quantidade georreferenciada e setores de referência de 250 m. A concentração considera todas as árvores com coordenadas válidas. Clicar em um marcador ou agrupamento filtra as prioridades da lista, com ação de limpar. O zoom se ajusta aos dados e ResizeObserver corrige o tamanho quando o layout muda. A legenda corresponde aos estados exibidos. Rede elétrica simulada deixa de ser usada para classificar risco no dashboard. Superfícies em verde/cinza se limitam aos dashboards.

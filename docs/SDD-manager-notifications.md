# SDD: persistência das notificações do gestor

## Objetivo

Manter preferências de ocultar e restaurar notificações entre recargas e dispositivos, sem misturar dados de usuários ou empresas e sem remover o registro que originou o alerta.

## Contrato HTTP

- `GET /api/manager/notifications` retorna `{ visible, hidden }`.
- `PATCH /api/manager/notifications/:notificationId` recebe `{ "hidden": boolean }` e grava ou remove a preferência.
- Os dois endpoints exigem sessão ativa de `MANAGER` vinculada à organização atual. O serviço confirma novamente a associação atual no banco antes de consultar ou alterar preferências.
- O banco usa uma chave única por `{ userId, organizationId, notificationId }`. Repetir uma operação é seguro.

## Identidade e ciclo de vida

- Risco: `risk:<treeId>:<measurementId inicial do episódio>`. Medições consecutivas acima de 80% do limite de fiação mantêm a identidade; uma leitura abaixo do limite encerra o episódio e uma nova travessia cria outra identidade.
- Agendamento: `schedule:<scheduleId>:<notificationOccurrenceId>`. O identificador é criado para cada agendamento novo e renovado quando um agendamento concluído ou cancelado volta a `PENDING`.
- Poda: `pruning:<pruningId>`, portanto cada relatório conserva identidade própria.
- A preferência guarda um snapshot para manter relatórios ocultos acessíveis depois que saem da janela das notificações recentes. Ao listar, o serviço volta a validar que a árvore, agenda ou poda ainda pertence ao escopo acessível antes de devolver o snapshot.

## Privacidade e erros

As consultas usam os escopos de árvore, agendamento e histórico de poda já aplicados pelo backend. Preferências são lidas pelo usuário e organização autenticados; IDs enviados pelo cliente não ampliam o acesso. O cliente mantém o cartão disponível quando ocultar/restaurar falha e oferece nova tentativa para falha de leitura.

### Escopo dos alertas de risco e confirmação no cliente

- Um gestor com vínculo ativo pode ver alertas de risco das árvores da Base MapTree que estejam no escopo de leitura autorizado, mesmo quando a árvore é de outro município, e alertas das árvores da própria empresa já autorizadas.
- A lista `visible` e `hidden` deve formar uma partição dos mesmos riscos ativos e autorizados: cada ID aparece exatamente uma vez. Uma preferência antiga inválida não pode ocultar um risco ativo. Depois que o acesso à árvore ou o vínculo do gestor for revogado, nenhuma lista deve devolver a notificação nem seu snapshot.
- Para riscos, a releitura e a validação da preferência usam o mesmo escopo de leitura autorizado da lista ativa. O escopo de agendas e podas permanece inalterado.
- Depois de ocultar ou restaurar, o frontend busca novamente `{ visible, hidden }` e atualiza cartões e contadores com essa resposta persistida. Se a leitura falhar depois de um PATCH aceito, só a leitura pode ser repetida; o PATCH não é reenviado automaticamente.
- Se o PATCH retorna 404 porque a notificação perdeu acesso ou deixou de existir, o frontend limpa o cartão em cache e relê a lista atual sem repetir o PATCH.
- Cada leitura possui uma sequência; somente a leitura mais recente do contexto ativo pode aplicar listas ou mensagens de falha. A confirmação após um PATCH aceito inicia uma nova leitura e torna obsoletas as anteriores. Ações em IDs diferentes continuam permitidas; o mesmo ID permanece bloqueado até terminar.
- O contexto é renovado ao detectar outro token, receber 401/403 ou desmontar a tela. Todas as operações anteriores ficam invalidadas, inclusive PATCHs ainda pendentes, erros e blocos de finalização. Uma resposta antiga nunca pode apagar os dados já carregados por uma sessão nova.
- Em 401/403 do contexto vigente, o cliente limpa cartões visíveis e ocultos, invalida leituras e gravações pendentes e informa a mudança de acesso. Mesmo uma leitura antiga desse contexto que receba 401/403 revoga o contexto; uma resposta bem-sucedida pendente não pode repovoar as listas. Uma nova tentativa explícita pode revalidar o acesso em um novo contexto.
- Nenhuma resposta modifica o estado após a desmontagem. Preferências existentes e contratos do backend permanecem inalterados; não há migração de dados.

## Critérios de regressão

| Cenário | Resultado esperado | Verificação |
| --- | --- | --- |
| Gestor ativo oculta/restaura risco compartilhado de outro município | O mesmo ID muda entre `visible` e `hidden` sem duplicar nem desaparecer | E2E Nest/MongoDB no backend e Chromium com recarga no frontend |
| PATCH confirma, mas a primeira releitura falha | O frontend tenta GET novamente sem reenviar PATCH | Teste unitário e E2E com resposta GET transitória |
| Dois IDs são ocultados/restaurados, GET anterior chega por último | Listas e contadores conservam a resposta mais recente do servidor | Unitário com promises controladas e Chromium |
| PATCH/GET retorna 401/403 com GET ou PATCH anterior pendente | Listas permanecem vazias; operação antiga não inicia outra leitura nem altera erro/pending | Unitários de revogação concorrente |
| Sessão B carrega antes do sucesso/erro da sessão A | Dados, carregamento e ações de B são preservados | Unitários de troca de token |
| Retry explícito após 403, com resposta anterior ainda pendente | Novo contexto pode recuperar acesso; resposta antiga é ignorada | Unitário com promises controladas |
| Leitura obsoleta falha transitoriamente | Não inicia retry nem sobrescreve resultado/erro vigente | Unitário de erro fora de ordem |
| Componente desmontado durante GET/PATCH | Nenhuma resposta altera estado ou inicia GET posterior | Unitários de desmontagem |
| Ocorrência encerrada é restaurada | Confirmação vazia não reintroduz cartão | Unitário e integração com MongoDB |

## Validação

As regressões unitárias cobrem estabilidade e renovação dos IDs, isolamento de preferências e revogação de associação. O teste HTTP `test/manager-notifications.mongo.e2e-spec.ts` cobre ocultar, restaurar e isolamento entre gestores contra MongoDB isolado.

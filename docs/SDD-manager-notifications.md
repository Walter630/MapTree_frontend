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

## Validação

As regressões unitárias cobrem estabilidade e renovação dos IDs, isolamento de preferências e revogação de associação. O teste HTTP `test/manager-notifications.mongo.e2e-spec.ts` cobre ocultar, restaurar e isolamento entre gestores contra MongoDB isolado.

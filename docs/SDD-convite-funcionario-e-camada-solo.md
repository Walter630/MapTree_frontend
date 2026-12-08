# SDD — Convite de funcionário e camada de solo

## Objetivo

Alinhar o frontend às permissões atuais da API: gestores convidam funcionários por e-mail, e somente ADMIN/MANAGER acessam a camada de solo do mapa.

## Contratos existentes

- `POST /organizations/invitations` recebe `{ email }` e envia um convite válido por sete dias.
- `GET /organizations/invitations/preview?token=...` apresenta empresa e e-mail do convite.
- `POST /organizations/invitations/register` recebe `{ token, name, cpf, phone, password }`; o e-mail é obtido do convite e a conta começa sem vínculo e sem e-mail confirmado.
- `POST /auth/email-verification` envia a confirmação para a conta autenticada.
- `POST /auth/email-verification/confirm` confirma o token recebido por e-mail.
- `POST /organizations/invitations/accept` vincula a conta USER verificada e consome o convite.
- `GET /soil/map` aceita somente ADMIN e MANAGER.

## Comportamento

- A tela de gestão coleta somente o e-mail e chama o endpoint de convite. Erros da API, incluindo convite duplicado, ficam visíveis; o sucesso informa a validade do convite.
- O link público de convite permite consultar o convite, entrar com conta existente ou criar a conta com os dados exigidos pelo backend. A conta criada solicita a confirmação de e-mail; depois da confirmação, o navegador retoma o convite e permite aceitá-lo.
- O token de convite permanece em `sessionStorage` durante o retorno do login e a confirmação. O login só aceita redirecionamentos internos para as telas de convite/verificação.
- Usuários USER não veem controles de solo e nenhum caminho do mapa pode chamar `GET /soil/map` para esse perfil. ADMIN/MANAGER mantêm a camada.

## Critérios de aceite

| Cenário | Resultado esperado | Verificação |
| --- | --- | --- |
| Gestor envia e-mail válido | `POST /organizations/invitations` envia somente `{ email }` normalizado; sucesso e falha aparecem na tela | Teste de componente com API simulada |
| Convite válido aberto | Prévia apresenta empresa/e-mail; cadastro usa o token, sem permitir editar o e-mail | Teste de página com API simulada |
| Conta nova confirma e aceita | Confirmação preserva o convite; aceite atualiza a organização da sessão e abre `/user` | Teste de páginas com API simulada |
| Funcionário abre o mapa | Controles de solo ausentes e nenhuma chamada a `/soil/map` | Playwright com USER e API simulada |
| Gestor abre o mapa | Camada permanece disponível e chama `/soil/map` quando ativada | Playwright com MANAGER e API simulada |

## Escopo de validação

Não alterar contratos ou permissões no backend. Testes do frontend simulam as respostas da API e não enviam e-mails nem criam convites/contas em banco real.

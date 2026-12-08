# SDD — Vários gestores por empresa

## Objetivo

Permitir que uma empresa tenha vários usuários com perfil `MANAGER` e que o administrador crie gestores e associe ou desassocie gestores de uma empresa.

## Regra de negócio e dados

- O vínculo organizacional existente em `User.organizationId` é a associação de cada gestor à empresa. Vários usuários `MANAGER` podem apontar para o mesmo `Organization`.
- `Organization.managerId` permanece como gestor principal por compatibilidade com dados e clientes existentes. Ao editar a lista, o primeiro gestor selecionado fica como principal.
- Um gestor pertence a no máximo uma empresa. A API recusa associação se o usuário estiver vinculado a outra organização ou for gestor principal de outra organização.
- A lista enviada em `managerIds` é autoritativa: gestores removidos perdem o vínculo; os selecionados recebem o vínculo da empresa. As gravações ocorrem em transação.
- Nenhuma migração de banco é necessária; usam-se as relações MongoDB já existentes.

## Fluxos e contrato

- Na tela administrativa de cadastro de gestor, a associação a uma empresa ativa é opcional.
- No cadastro de empresa, o administrador pode selecionar um ou mais gestores sem vínculo.
- Na edição de empresa, o administrador pode revisar a lista completa de gestores vinculados, adicionar gestores disponíveis e remover vínculos.
- `POST /organizations` aceita `managerId` (gestor principal) e `managerIds` (lista completa opcional, incluindo o principal).
- `PATCH /organizations/:orgId` aceita `managerIds` como lista completa. O endpoint segue restrito ao ADMIN para esse campo.
- `POST /users` com `role=MANAGER` e `organizationId` associa o novo gestor sem substituir o gestor principal existente.

## Falhas e compatibilidade

- Rejeitar lista vazia, IDs repetidos/inválidos, usuários inexistentes ou que não sejam gestores, e gestores vinculados a outra empresa.
- Em falha de validação ou gravação, a transação não altera parcialmente a lista.
- Empresas antigas continuam retornando o campo `manager` principal; também passam a retornar `managers` e `managerIds` para as telas administrativas.
- A autenticação de gestores continua baseada no vínculo de organização existente.

## Critérios de aceite

1. Admin cria uma empresa com dois gestores disponíveis; ambos recebem `organizationId` da empresa e um fica como `managerId` principal.
2. Admin cria um gestor novo já associado a uma empresa; o gestor principal anterior não é substituído.
3. Admin edita a empresa para adicionar e remover gestores; a lista retorna correta e sem gravações parciais.
4. Manager e USER não conseguem alterar `managerIds`; tentativa via API é recusada.
5. Um gestor vinculado a outra empresa, um usuário de outro perfil e IDs repetidos são recusados.
6. A tela administrativa mostra nomes de todos os gestores e mantém os vínculos após recarregar.

## Verificação

- Testes unitários de serviço para criação, atualização, validação e transação.
- Testes de rota para perfil ADMIN e negação para perfis não administrativos.
- Testes de interface para cadastro e edição de empresa e vínculo no cadastro de gestor.
- Build e checagem de tipos do frontend e backend.

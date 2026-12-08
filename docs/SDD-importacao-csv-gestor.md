# SDD: Importação CSV pelo gestor

## Objetivo

Permitir que gestores importem o CSV MapTree pelo próprio mapa, enviando o arquivo do computador e vinculando as árvores à empresa da sessão.

## Contrato e escopo

- ADMIN e MANAGER podem enviar um arquivo `.csv` de até 10 MB; o endpoint antigo por caminho absoluto continua exclusivo do ADMIN.
- O arquivo mantém o formato MapTree IA: registros `Plantae` com `species`, `decimalLatitude` e `decimalLongitude`.
- As coordenadas precisam estar dentro dos intervalos válidos. Para MANAGER, somente pontos dentro do limite municipal configurado são importados.
- MANAGER precisa pertencer a uma empresa ativa com limite municipal configurado. As árvores importadas recebem `organizationId` da sessão e `createdById` do gestor; nenhum identificador de empresa é aceito do cliente.
- Espécies continuam compartilhadas. Linhas fora do município ou com coordenadas inválidas são ignoradas e contabilizadas no retorno.
- A importação não cria limites territoriais nem tem prévia; o mapa atualiza após a gravação.

## Interface

- O atalho aparece no mapa para ADMIN e MANAGER.
- O diálogo oferece seleção de arquivo local e informa o vínculo empresarial e o limite municipal aplicável.
- O botão de importação permanece desabilitado sem CSV selecionado.

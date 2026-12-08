# SDD — Acesso claro à importação CSV existente

## Objetivo

Deixar a importação CSV MapTree fácil de encontrar e explicar o formato atual sem sugerir envio de arquivo local.

## Comportamento

- A área inicial do ADMIN mostra um atalho direto para importar árvores via CSV.
- O mapa oferece o mesmo acesso na navegação principal, sem exigir abrir a aba Configurações.
- O atalho abre o diálogo e explica que o CSV MapTree já deve estar no servidor, que cada registro válido vira um ponto de árvore e que o importador não desenha limites de localidade nem oferece prévia.
- O campo começa vazio, exige o caminho absoluto no servidor e mantém o valor informado quando há falha.
- A ação continua restrita ao ADMIN pela rota existente. O formato e o processamento do CSV não mudam.

## Critérios de aceite

1. O ADMIN encontra a importação na tela inicial e no mapa, com rótulos explícitos.
2. O diálogo informa que o caminho é do servidor e que o formulário não envia arquivo do dispositivo.
3. Sem caminho informado, a importação não pode ser iniciada.
4. A ação continua usando a rota administrativa existente e atualiza o inventário após sucesso.

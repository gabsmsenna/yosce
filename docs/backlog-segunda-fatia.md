# Segunda fatia do MVP: login do avaliador e identificação por código

Escopo aprovado e implementado para demonstração local. O avaliador entra com e-mail e senha, seleciona uma estação atribuída, digita o código de um estudante pré-cadastrado e confirma sua identidade. Em seguida, preenche o checklist, retoma o rascunho se necessário e finaliza a avaliação com autoria registrada. A jornada reaproveita a [primeira fatia](backlog-primeira-fatia.md).

A ordem proposta é preparar os dados, autenticar o avaliador, aplicar o contexto institucional e só então ligar a busca por código ao checklist. Isso permite validar cada decisão separadamente. Cognito e OIDC ficam para uma etapa posterior. A aplicação usa um ID interno estável para o avaliador, que poderá ser associado à identidade do Cognito sem alterar a autoria das avaliações. O login local é uma decisão temporária desta fatia em relação ao ADR-009 do [SAD](sad.md).

## Backlog ordenado

| Ordem | Entrega | Critério de aceite |
| --- | --- | --- |
| 1 | Preparar a lista de estudantes e avaliadores | Carregar dados sintéticos reproduzíveis com duas instituições, contas individuais, estudantes e atribuições de estação. Cada estudante recebe um código opaco, estável e único dentro da instituição. A lista inicial é pré-carregada e a migração preserva avaliações existentes. |
| 2 | Autenticar e renovar a sessão | Validar a senha com hash Argon2id e emitir JWT de acesso com duração máxima de 15 minutos e o ID interno do avaliador. A API recebe `Authorization: Bearer <token>` e valida assinatura, algoritmo configurado, emissor, audiência e expiração. Renovar o acesso com um refresh token de duração maior, rotacionado em cada uso. Usar chaves fora do repositório, HTTPS e limite de tentativas de login. |
| 3 | Aplicar autorização e isolamento | O backend verifica conta ativa, vínculo institucional e atribuição à estação em cada operação. Quando houver mais de um vínculo, o avaliador escolhe a instituição ativa. Aplicar RLS nas tabelas acadêmicas com contexto por transação e papéis de migração e de aplicação separados. |
| 4 | Identificar o estudante pelo código | Após selecionar a estação, o avaliador digita o código. O servidor verifica se o estudante está na lista de elegíveis daquela estação e retorna os dados mínimos para conferência. A confirmação explícita inicia ou retoma o checklist. Código desconhecido, de outra instituição ou inelegível mostra a mesma mensagem de indisponibilidade. |
| 5 | Concluir e verificar a jornada | Salvar, recuperar e finalizar pelo fluxo autenticado. Registrar a autoria a partir da conta validada pelo servidor e manter a versão do checklist e a pontuação já verificadas na primeira fatia. Atualizar o contrato OpenAPI e documentar a execução do cenário. |

## Decisões para a demonstração

- **Recarga e renovação.** Guardar o JWT de acesso em memória. Na recarga, o navegador perde a cópia local e usa o refresh token para obter um novo JWT e recuperar o rascunho salvo. Durante o uso, renovar quando necessário e manter a sessão até o limite absoluto. Usar 8 horas desde o login como valor inicial de teste para cobrir um turno. A renovação não estende esse limite.
- **Rotação e logout.** Usar um refresh token aleatório e opaco em cookie `HttpOnly`, `Secure` e `SameSite`, limitado às rotas de autenticação e com proteção contra CSRF. Guardar no banco apenas o hash do token e o estado da sessão. Em uma mesma transação, invalidar o token anterior e emitir seu sucessor. Se um token já usado reaparecer, revogar a sessão correspondente. Coordenar renovações concorrentes da mesma sessão, inclusive entre abas. O logout revoga a sessão no servidor e limpa o cookie. A API verifica se a sessão vinculada ao JWT segue ativa para que o logout tenha efeito imediato. [Prática de rotação e detecção de reuso, RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14.2)
- **Código.** Usar texto curto e sem dados pessoais, separado da matrícula e da chave primária. O código localiza um estudante elegível. A permissão vem da conta, do vínculo e da atribuição do avaliador. Um futuro leitor de QR Code pode preencher o mesmo campo e usar a mesma confirmação.
- **Preparação.** Usar carga inicial de dados fictícios. Telas de cadastro, importação de listas, convite, recuperação de senha, Cognito, QR Code e sincronização offline ficam para etapas seguintes.

## Verificação

1. Fazer login, rejeitar credenciais inválidas, token ausente, expirado ou com assinatura inválida e verificar que a inativação do vínculo bloqueia a próxima operação acadêmica.
2. Confirmar que um código válido exibe o estudante correto sem abrir o checklist antes da confirmação. Verificar os casos de código desconhecido, estudante inelegível e código exclusivo de outra instituição.
3. Testar acesso a estações e avaliações na API e isolamento de leitura e escrita no PostgreSQL com o papel de aplicação, inclusive após reutilizar conexões e sem contexto institucional.
4. Responder um critério com zero, recarregar e conferir que o rascunho voltou sem digitar a senha novamente. Repetir com o JWT de acesso expirado e a sessão ainda válida. Finalizar e conferir pontuação, autoria e bloqueio de edição.
5. Confirmar a rotação em cada renovação, a revogação após reuso, logout e expiração do limite de sessão. Ensaiar a renovação em duas abas e a rejeição de renovações sem proteção CSRF.

A fatia cobre parte de RF-02–04, RF-19 e RF-21–22 dos [requisitos](requisitos.md). A homologação do Cognito permanece em H-03. Referências técnicas para a autenticação temporária estão nas recomendações de [armazenamento de senhas da OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) e nas [boas práticas de JWT](https://www.rfc-editor.org/rfc/rfc8725).

## Evidências da implementação

- O backend compilou em Java 25 e os builds do frontend passaram nos modos de demonstração e autenticado. As migrações passaram em um banco vazio e na base existente. O teste da primeira fatia também passou após a migração.
- O teste integrado em HTTPS verificou a duração máxima do JWT, a substituição do refresh token, a revogação por reuso e logout, a expiração da sessão e a proteção contra CSRF. O teste exercitou acesso por código, autorização entre instituições, RLS com o papel de aplicação após commit e rollback, persistência de rascunho e autoria.
- Em Chromium com largura de 820 pixels, duas abas recarregadas juntas recuperaram o rascunho com zero pontos sem repetir o login. A finalização exibiu nota 5,00, a troca de instituição mostrou as estações do novo contexto e a outra aba voltou ao login após o logout. [Como reproduzir o cenário](../README.md#executar-a-segunda-fatia-com-login)

A consulta interna por código apresenta avaliações finalizadas a qualquer avaliador com vínculo ativo na instituição, inclusive de estações às quais ele não foi atribuído. O checklist e a nota ficam disponíveis para leitura. Rascunhos e operações de avaliação continuam sujeitos à autoria e à atribuição. Essa consulta faz parte do perfil de avaliador. A publicação de notas e o acesso dos estudantes seguem o fluxo previsto no PRD.

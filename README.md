# Documentação do easy-osce

| Documento | Conteúdo | Versão |
|---|---|---|
| [PRD](docs/prd.md) | Missão, escopo, perfis, jornada e critérios de liberação. | v0.1, proposta de produto |
| [Requisitos](docs/requisitos.md) | Requisitos funcionais e não funcionais, critérios de aceite, regras de negócio e testes integrados. | v0.1, proposta técnica |
| [SAD](docs/sad.md) | Arquitetura, sete diagramas Mermaid, 15 ADRs aprovados, rastreabilidade e homologação. | v1.0, base arquitetural aprovada |
| [Primeira fatia do backlog](docs/backlog-primeira-fatia.md) | Jornada inicial, itens ordenados, aceite e limites para demonstração. | Demonstração local aprovada |
| [Segunda fatia do backlog](docs/backlog-segunda-fatia.md) | Login do avaliador, identificação por código e isolamento institucional. | Implementada para demonstração local |
| [Terceira fatia do backlog](docs/backlog-terceira-fatia.md) | Cadastro, checklist publicado e abertura de prova pela coordenação. | Implementada para demonstração local |
| [Quarta fatia do backlog](docs/backlog-quarta-fatia.md) | Rascunho offline, sincronização e proteção contra conflito. | Implementada para demonstração local |
| [Quinta fatia do backlog](docs/backlog-quinta-fatia.md) | Encerramento, reconciliação, consolidação ponderada, retificação, publicação, CSV e auditoria. | Implementada para demonstração local |
| [Sexta fatia do backlog](docs/backlog-sexta-fatia.md) | Política de visibilidade, observações da avaliação, relatório coletivo, histórico individual e emissão de PDF. | Implementada para demonstração local |

A pasta [assets/docs](assets/docs) preserva o [PRD em Word](assets/docs/PRD_MVP_OSCE_v0.1.docx), a [especificação em Word](assets/docs/Especificacao_Requisitos_MVP_OSCE_v0.1.docx) e o SAD entregue em [Word](assets/docs/SAD_MVP_OSCE_v1.0.docx) e [Markdown](assets/docs/SAD_MVP_OSCE_v1.0.md). Use os arquivos desta pasta para consultar e evoluir a documentação no projeto. O SAD registra os detalhes que ainda exigem homologação.

## Executar a demonstração local

Use Java 25, Maven, Docker Compose e Node.js 20.19+ na linha 20 ou 22.12+. Os serviços locais usam as portas 55432 (PostgreSQL), 8080 (API) e 5173 (interface). [Requisitos do Vite](https://vite.dev/guide/)

Na raiz do repositório, suba o PostgreSQL. O Flyway aplica as migrações e carrega o cenário fictício ao iniciar o backend no perfil `demo`.

```sh
docker compose up -d --wait
mvn -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=demo
```

Em outro terminal, inicie o frontend.

```sh
npm --prefix frontend ci
npm --prefix frontend run dev
```

Abra [a demonstração local](http://127.0.0.1:5173), selecione **Acolhimento inicial** e busque a matrícula fictícia **DEMO-001**. Confirme o estudante, escolha uma resposta de zero pontos e recarregue a página para conferir o rascunho. Com as opções de 0, 1 e 2 pontos nos três critérios, o servidor deve confirmar a nota **5,00 de 10** depois da finalização.

O perfil `demo` usa um examinador fictício fixo e uma base local. A avaliação permanece no volume do PostgreSQL após reiniciar os serviços. Para repetir a demonstração desde o início, pare o backend e use `docker compose down --volumes` para apagar a base local fictícia. Suba os serviços novamente em seguida.

## Executar a suíte de testes

Para rodar os testes rápidos a partir da raiz, use Java 25, Maven e uma versão do Node.js compatível com o projeto.

```sh
mvn -f backend/pom.xml test
npm --prefix frontend ci
npm --prefix frontend test
```

O JUnit verifica pontuação por estação, consolidação ponderada, arredondamento e dados de relatórios. O Vitest e a Testing Library verificam o editor de checklists, a sessão, os estados da avaliação, a gestão de turmas e provas, a tela de resultados e a consulta de estações e notas pelo avaliador.

A suíte completa também usa Docker Compose, Python 3.10+, curl, OpenSSL e Chromium. Instale o navegador do Playwright uma vez após instalar as dependências do frontend.

```sh
npm --prefix frontend exec -- playwright install chromium
bash scripts/test-suite.sh
```

Em Linux, se faltarem bibliotecas do navegador, o Playwright oferece `install --with-deps chromium`. Para usar um Chromium já instalado, informe seu caminho em `OSCE_TEST_CHROMIUM`. [Instalação de navegadores no Playwright](https://playwright.dev/docs/browsers)

O script roda os testes rápidos, empacota o backend, gera os builds da interface e inicia um PostgreSQL descartável com as migrações reais. A API e a interface usam portas de teste escolhidas a cada execução. O script remove os recursos que criou ao terminar. O navegador usa HTTPS com um certificado temporário e as contas fictícias do perfil autenticado.

| Verificação integrada | Comportamento verificado |
| --- | --- |
| `smoke-demo.py` | Elegibilidade, rascunho, respostas inválidas e nota 0/5/10. |
| `smoke-authenticated.py` | Login, isolamento institucional, finalização, limites de observações e sincronização com revisões inválidas, operações repetidas e conflitos. |
| `smoke-management.py` e `smoke-cohorts.py` | Estudantes, turmas, publicação de checklist, condições de abertura da prova e elegibilidade após abertura. |
| `smoke-results.py` e `smoke-reports.py` | Repetição de encerramento e publicação, ocorrências, faixas de nota, retificação, auditoria, CSV e PDF com ou sem publicação vigente. |
| Playwright | Abertura da prova, finalização e publicação da nota, conflito entre sessões, reenvio após falha de sincronização, troca de estudante com observação e expiração do acesso offline. |

Ao concluir, a suíte gera dois relatórios locais de cobertura. Abra `.local/coverage/backend/index.html` para ver o Java medido pelo JaCoCo durante o JUnit e os cenários de API nos dois perfis. Abra `.local/coverage/frontend/index.html` para ver a cobertura combinada de Vitest e Chromium sobre o código TypeScript e TSX em `frontend/src`. O fluxo offline é exercitado no navegador. O código JavaScript do service worker fica fora dessa métrica.

Os relatórios mostram linhas e ramificações, úteis para acompanhar caminhos de erro e condições alternativas. As versões legíveis por ferramentas ficam nos arquivos `.local/coverage/backend/jacoco.xml` e `.local/coverage/frontend/coverage-summary.json`.

Em caso de falha no navegador, o Playwright grava o trace em `.local/test-results/`. Em caso de falha de infraestrutura, o script exibe os logs dos serviços que iniciou.

## Verificação da primeira fatia

Com Java 25 disponível no Maven, execute os builds. Com o perfil `demo` e o PostgreSQL em execução, rode o cenário integrado da API com Python 3.10 ou superior. O script cria e limpa estudantes de teste próprios e preserva a avaliação de DEMO-001.

```sh
mvn -f backend/pom.xml package
npm --prefix frontend run build
python3 scripts/smoke-demo.py
```

O teste integrado confere elegibilidade, retomada de rascunho, bloqueio de opção inválida e de avaliação incompleta, notas de 0, 5 e 10 e preservação do registro finalizado. [Contrato OpenAPI](contracts/assessment.openapi.yaml)

## Executar a segunda fatia com login

Com Java 25, Docker Compose, OpenSSL e Node.js, execute os comandos abaixo a partir da raiz, em dois terminais. O perfil autenticado usa as mesmas portas da demonstração da primeira fatia. Pare os processos dessa demonstração antes de iniciar a segunda.

```sh
bash scripts/start-authenticated.sh
```

```sh
npm --prefix frontend ci
npm --prefix frontend run dev -- --mode authenticated
```

Abra [https://localhost:5173](https://localhost:5173). O script cria um certificado local autoassinado em `.local/localhost.crt`. Confie nele apenas para a demonstração no navegador local. Use o endereço com `localhost` para que a origem do navegador corresponda à configurada no backend.

O ambiente local cria dois acessos para a **Uniosce**. Ambos usam a senha fictícia **osce-avaliacao-demo**. A instituição abre automaticamente após o login.

| Conta | Perfil |
| --- | --- |
| **avaliador@example.test** | Avaliador. Use o código `OSCE-A7K9` na estação **Acolhimento inicial**. |
| **coordenador@example.test** | Coordenador. Prepare e acompanhe as provas da Uniosce. |

Cada avaliação existente continua vinculada ao seu autor. O perfil autenticado usa um JWT de acesso de até 15 minutos e renova a sessão em HTTPS por até 8 horas desde o login. A opção **Manter conectado neste aparelho durante a prova** torna o cookie persistente até esse limite. Ao desmarcar, o navegador recebe um cookie de sessão. O navegador precisa oferecer Web Locks para coordenar a renovação entre abas. O script cria as credenciais da aplicação e a chave de assinatura em `.local/`, fora do Git.

Com o perfil e a interface autenticados em execução, rode `python3 scripts/smoke-authenticated.py --local-default` para conferir os dois acessos padrão.

Os testes de isolamento entre instituições usam as contas fictícias `avaliador.horizonte@example.test` e `visitante@example.test`. Inicie o backend de testes com `OSCE_CROSS_INSTITUTION_FIXTURES=true bash scripts/start-authenticated.sh` para habilitar essas contas na Instituição Horizonte.

```sh
python3 scripts/smoke-authenticated.py
npm --prefix frontend run build -- --mode authenticated
```

O cenário inclui login, renovação, revogação, isolamento na API e no banco, identificação por código, rascunho e finalização. [Contrato OpenAPI](contracts/assessment.openapi.yaml)

## Preparar uma prova como coordenador

Use a mesma [demonstração em HTTPS](#executar-a-segunda-fatia-com-login). Entre com **coordenador@example.test** e a senha fictícia usada pelos avaliadores. Essa conta gerencia a Uniosce.

1. Em **Estudantes**, cadastre nome e matrícula e anote o código gerado.
2. Em **Turmas**, vincule o estudante a uma turma.
3. Em **Checklists**, crie um critério, salve o rascunho e publique.
4. Em **Provas**, selecione as turmas elegíveis ao criar a prova. Adicione uma estação com a versão publicada e o **Examinador de demonstração**.
5. Abra a prova e entre como **avaliador@example.test**. No painel da Uniosce, selecione a estação criada. Selecione o estudante na lista da estação e confirme a identidade para finalizar o checklist. A busca pelo código também está disponível.

Em **Preparar avaliação → Turmas**, a coordenação pode cadastrar turmas, editar seus nomes e vincular estudantes da instituição. O avaliador encontra esses grupos em **Turmas e alunos** e pode buscar as próprias estações pelo nome da turma. Todas as estações recebem os estudantes das turmas selecionadas para a prova. A lista de elegíveis fica congelada na abertura. Em **Notas e relatórios**, a média considera as avaliações finalizadas pelo próprio avaliador nas estações atribuídas.

Durante a avaliação, a nota parcial usa o total máximo do checklist para calcular a nota de 0 a 10. Após responder todos os critérios e sincronizar as respostas, use **Finalizar avaliação** para revisar a nota, os pontos por categoria e a observação. A confirmação salva a nota e a observação juntas. Em seguida, o seletor permite escolher outro estudante da mesma estação.

Com as contas de teste da Instituição Horizonte habilitadas, rode `python3 scripts/smoke-management.py` para testar a transição da coordenação para a avaliação.

## Ensaiar a avaliação sem conexão

Inicie o [backend autenticado](#executar-a-segunda-fatia-com-login). Pare o Vite de desenvolvimento se ele estiver usando a porta 5173. Sirva o build autenticado pelo preview HTTPS para habilitar o service worker.

```sh
npm --prefix frontend ci
npm --prefix frontend run build -- --mode authenticated
npm --prefix frontend run preview -- --mode authenticated --port 5173
```

Abra [https://localhost:5173](https://localhost:5173) em um navegador que confie no certificado local `.local/localhost.crt`. Um navegador que apenas ignora o aviso de certificado pode impedir a instalação do service worker. Use o avaliador fictício, abra uma avaliação em rascunho e desconecte a rede. Marque uma resposta que ainda estava vazia, recarregue a mesma URL e confira se aparece **Rascunho salvo neste dispositivo**. Reconecte, aguarde a confirmação do servidor e finalize. Para exercitar reenvio e conflito pela API, execute `python3 scripts/smoke-authenticated.py` com os serviços ativos.

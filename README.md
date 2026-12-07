# Documentação do easy-osce

| Documento | Conteúdo | Versão |
|---|---|---|
| [PRD](docs/prd.md) | Missão, escopo, perfis, jornada e critérios de liberação. | v0.1, proposta de produto |
| [Requisitos](docs/requisitos.md) | Requisitos funcionais e não funcionais, critérios de aceite, regras de negócio e testes integrados. | v0.1, proposta técnica |
| [SAD](docs/sad.md) | Arquitetura, sete diagramas Mermaid, 15 ADRs aprovados, rastreabilidade e homologação. | v1.0, base arquitetural aprovada |
| [Primeira fatia do backlog](docs/backlog-primeira-fatia.md) | Jornada inicial, itens ordenados, aceite e limites para demonstração. | Demonstração local aprovada |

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

## Verificação da primeira fatia

Com Java 25 disponível no Maven, execute os builds. Com o perfil `demo` e o PostgreSQL em execução, rode o cenário integrado da API com Python 3.10 ou superior. O script cria e limpa estudantes de teste próprios e preserva a avaliação de DEMO-001.

```sh
mvn -f backend/pom.xml package
npm --prefix frontend run build
python3 scripts/smoke-demo.py
```

O teste integrado confere elegibilidade, retomada de rascunho, bloqueio de opção inválida e de avaliação incompleta, notas de 0, 5 e 10 e preservação do registro finalizado. [Contrato OpenAPI](contracts/assessment.openapi.yaml)

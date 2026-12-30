# Arquitetura de software do MVP OSCE

**SAD v1.0 · 7 de dezembro de 2026 · Base arquitetural aprovada**

## 1. Propósito, alcance e fontes

A plataforma permite que uma faculdade de medicina conduza uma avaliação prática estruturada (OSCE), da preparação dos critérios à emissão de resultados, dispensando a transcrição manual das notas. Este documento estabelece a arquitetura do MVP e registra as 15 decisões aprovadas. O desenho de implementação orienta o desenvolvimento. Os parâmetros, regras e evidências que dependem de validação estão na seção 9.

A faculdade organiza salas, rodadas, estudantes e recursos físicos. O software oferece gestão institucional e acadêmica, checklists, provas e estações, aplicação em tablet, consolidação, publicação, relatórios, histórico e operação auditada. O piloto P0 inclui importação revisada de PDF textual de formatos homologados (RF-14). A coordenação entrega relatórios por canal autorizado. Portal do estudante (RF-39), identificação por QR e assinatura formal têm tratamento posterior ou condicionado. Cronometragem de circuitos, ERP, gravação, aplicativos nativos e avaliação automática por IA ficam fora do MVP.

**Fontes de escopo e aceite.** PRD do MVP OSCE v0.1, §§ 3–11 e 14. Especificação de requisitos v0.1, §§ 2–9, incluindo RF-01 a RF-42, RNF-01 a RNF-16, RN-01 a RN-12 e T01 a T08. Ambos os anexos registram propostas de produto, metas e regras em validação. As aprovações de arquitetura constam dos dois turnos de validação na conversa [Definição Do Produto](chatgpt-conversation://6b1698f2-80e0-83ea-8396-9460e6b30bfb).

## 2. C4 nível 1 — Contexto

O administrador da plataforma (AP) provisiona instituições e opera o SaaS. A coordenação institucional (CI) prepara, revisa, publica e fornece os documentos autorizados. O examinador (EX) atua nas estações atribuídas e nos estudantes elegíveis. O estudante recebe devolutiva por meio da coordenação no P0. O Cognito fornece identidade. O OSCE é a autoridade para vínculo, papel e acesso acadêmico.

```mermaid
flowchart LR
  AP["AP · administração"]
  CI["CI · coordenação"]
  EX["EX · examinador"]
  OS["Sistema · SaaS OSCE"]
  ID["Externo · Amazon Cognito"]
  ES["Estudante · destinatário P0"]
  AP -->|"Provisiona"| OS
  CI -->|"Prepara e publica"| OS
  EX -->|"Aplica avaliação"| OS
  OS -->|"Autentica via OIDC"| ID
  CI -->|"Entrega autorizada"| ES
```

## 3. C4 níveis 2 e 3 — Contêineres e componentes

A PWA e o backend são implantados separadamente. O backend é um monólito modular Spring Boot em Java 25, com BFF (backend para o frontend), API REST e execução de jobs no mesmo código. O navegador acessa uma origem lógica comum. PostgreSQL guarda estado acadêmico e operacional. O armazenamento de objetos guarda documentos e artefatos autorizados. IndexedDB é a proposta para proteção temporária de rascunhos no dispositivo sob as condições da seção 5.

### 3.1 Contêineres

```mermaid
flowchart LR
  U["Equipe da instituição"]
  P["OSCE · PWA React / TS / Vite"]
  B["OSCE · Spring Boot / BFF / API / jobs"]
  D["OSCE · PostgreSQL / Flyway / RLS"]
  S["OSCE · objetos privados S3"]
  C["Externo · Cognito"]
  U -->|"Navegador"| P
  P -->|"HTTPS / REST / cookie"| B
  B -->|"Sessão OIDC"| C
  B -->|"Transação por instituição"| D
  B -->|"Arquivos autorizados"| S
```

### 3.2 Componentes do monólito

```mermaid
flowchart TB
  W["Entrada HTTP · BFF e REST"]
  I["Identidade e instituição"]
  A["Cadastros acadêmicos"]
  C["Checklists"]
  P["Provas e estações"]
  E["Avaliações"]
  R["Resultados"]
  D["Documentos e exportação"]
  J["Jobs e auditoria"]
  W -->|"Resolve acesso"| I
  W -->|"Aciona casos de uso"| P
  W -->|"Registra respostas"| E
  P -->|"Consulta elegibilidade"| A
  P -->|"Fixa versões"| C
  E -->|"Valida contexto da prova"| P
  E -->|"Finalização ou retificação"| R
  R -->|"Versão autorizada"| D
  D -->|"Solicita trabalho persistido"| J
```

| Módulo | Estado sob sua responsabilidade e interfaces |
|---|---|
| Identidade e instituição | Institution, User e Membership. Provisionamento, ativação, papéis, política de visibilidade e autorização por vínculo vigente. |
| Cadastros acadêmicos | Student, Class, AcademicPeriod e Enrollment. Importação validada de CSV ou XLSX e situação acadêmica. |
| Checklists | Checklist, versões, itens e opções. Editor, duplicação, arquivamento e importação de PDF como rascunho para revisão humana. |
| Provas e estações | Exam, Station, participação e atribuição. Fixa checklist, pesos e regra de cálculo antes da abertura. Trata elegibilidade, fechamento e ocorrências. |
| Avaliações | Assessment, respostas, tentativas e revisões. Valida autoria, versão, completude e concorrência. Registra ausência ou cancelamento conforme autorização e regra acadêmica. |
| Resultados | ExamResult, revisões e Publication. Calcula notas, reconcilia pendências, consolida, publica e permite histórico. |
| Documentos, jobs e auditoria | Documentos e exportações controlam artefatos e sua origem. Jobs controlam trabalho assíncrono. Auditoria registra fatos acadêmicos e operacionais consultáveis conforme papel. Cada componente possui seu próprio estado. |

Cada módulo publica interfaces de aplicação e eventos próprios. Dependências seguem para o domínio por meio de portas implementadas pelos adaptadores. Controladores convertem DTOs e aplicam os controles de entrada. Módulos consultam dados alheios por interface explícita ou projeção autorizada, preservando o dono da escrita. Evitar ciclos, entidades de outro módulo como contrato e dependência do domínio em HTTP, JPA ou AWS. Verificar fronteiras na CI. Spring Modulith, organização de pacotes e ferramenta de build entram em H-01.

## 4. Identidade, isolamento e proteção de dados

**Sessão e autorização.** O BFF é cliente OIDC do Cognito. Desenho de referência com Authorization Code, PKCE, state e nonce. O backend valida assinatura, emissor, audiência e tempo dos tokens aplicáveis, mantém os tokens no servidor e associa o usuário por emissor e subject. A PWA recebe cookie opaco com Secure, HttpOnly e política SameSite compatível com o callback. Mutações exigem proteção CSRF. Desabilitar cache compartilhado em rotas autenticadas e de login. MFA para AP e CI conforme RNF-02, com validação de convite, recuperação, limites de tentativa, rotação e revogação da sessão. A recuperação após vencimento da sessão requer login e nova autorização para o mesmo usuário e instituição.

```mermaid
flowchart LR
  P["PWA · inicia login"]
  B["BFF · prepara sessão OIDC"]
  C["Cognito · autentica e retorna código"]
  V["BFF · troca código e valida identidade"]
  T["API · valida vínculo e papel ativos"]
  D["PostgreSQL · aplica RLS na transação"]
  P --> B
  B --> C
  C --> V
  V -->|"Cookie e requisição autenticada"| T
  T -->|"Contexto autorizado"| D
```

**Shared schema com RLS.** A instituição é o tenant. As tabelas acadêmicas compartilham o schema e carregam tenant_id obrigatório. Chaves de negócio e referências entre registros incluem o tenant, como unicidade de matrícula e chaves estrangeiras compostas. RLS (segurança por linha) aplica filtros de leitura e escrita com USING e WITH CHECK. A aplicação valida o usuário, o vínculo e o recurso antes da operação. O identificador enviado pelo navegador é apenas um seletor. A resolução do vínculo fica em uma interface de controle restrita ao usuário autenticado, com regras próprias de leitura e escrita, antes do acesso acadêmico.

**Escopo da transação.** Configurar o tenant na mesma conexão e transação antes do primeiro acesso a dados de negócio, inclusive em jobs. A política falha fechada na ausência de contexto. O papel de runtime fica sem propriedade das tabelas, sem superusuário e sem BYPASSRLS. O papel de migração é separado. Aplicar FORCE ROW LEVEL SECURITY às tabelas de tenant e testar seu comportamento com os papéis efetivos. O teste alterna tenants na mesma conexão reutilizada, incluindo rollback e contexto ausente. AP não tem acesso acadêmico ordinário. Suporte excepcional usa autorização específica, prazo e trilha de auditoria.

**Arquivos e dados pessoais.** Objetos privados com acesso público bloqueado, chaves segregadas por instituição e metadados autorizados no banco. Antes da entrega, o backend revalida tenant, papel e visibilidade do registro. Para URLs assinadas, homologar a duração e o risco de acesso até o vencimento. Quando a revogação imediata for necessária, entregar via rota autenticada. Isolar o processamento de uploads, limitar tipo, tamanho e recursos, validar conteúdo e neutralizar fórmulas no CSV. Cifrar trânsito e repouso, incluindo backups. Manter segredos fora de código e logs, minimizar dados e excluir dados reais de pacientes dos checklists. Os controles de tratamento, guarda e eliminação exigem aprovação institucional.

## 5. Aplicação da prova e recuperação de rede

O examinador entra e carrega online o pacote mínimo da estação aberta (`GET /institutions/{tenant}/stations/{station}/offline-pack`), contendo versão do checklist, critérios/opções, lista mínima de estudantes elegíveis (nome e matrícula, sem código de identificação) e disponibilidade por ficha. Durante uma queda de rede, consegue continuar o rascunho atual, concluir a ficha offline (travando-a como somente leitura com intenção imutável e UUID) e avaliar estudantes consecutivos da mesma estação pela lista local. A PWA grava respostas, observações e intenções de finalização em IndexedDB v2 cifrado (AES-GCM, chave não exportável), separado por conta e instituição, com janela offline de 2 horas (renovada ao reconectar), proteção contra limpeza automática de pendências ou conflitos e retenção cifrada e invisível para outras contas em caso de saída em tablet compartilhado. Enquanto houver ficha em edição sem rede, o avaliador deve concluí-la ou descartar explicitamente o rascunho antes de abrir outro estudante.

Na retomada da conexão (na abertura da aplicação, no retorno da rede ou por reenvio manual), a PWA descobre e drena sequencialmente as fichas pendentes da conta usando entrega transacional única (`PUT /institutions/{tenant}/stations/{station}/assessments/{student}/offline-submissions/{submission}`), enviando `baseRevision`, `pendingOperationIds`, o snapshot final (`answers`, `notes`) e `clientFinalizedAt`. A API verifica o recibo pelo UUID e hash canônico SHA-256 antes do estado da prova (permitindo replay idempotente inclusive após `CLOSED`/`PUBLISHED`), serializa com encerramento e ocorrências via `pg_advisory_xact_lock_shared` / `pg_advisory_xact_lock`, revalida sessão, vínculo, atribuição, elegibilidade, checklist, titularidade, ocorrências (`ABSENT`/`CANCELLED`) e revisão (reconciliando acks perdidos via `pendingOperationIds`), calcula a nota no servidor e grava o `finalized_at` oficial (preservando `client_finalized_at` no recibo para auditoria). Conflitos permanentes retornam `409` com códigos distinguíveis (`OWNED_BY_OTHER`, `EXAM_NOT_OPEN`, `REVISION_CONFLICT`, `OCCURRENCE_RECORDED`, `NOT_ELIGIBLE`, `CHECKLIST_CHANGED`), ficam preservados em modo somente leitura no dispositivo para conferência com a coordenação (com descarte explícito) e não bloqueiam o envio de outras fichas elegíveis.

```mermaid
flowchart TB
  L["Examinador carrega estação online"]
  D["PWA grava rascunho e operação local"]
  S["PWA envia ou retenta com a mesma chave"]
  V["API revalida sessão, vínculo e revisão"]
  A["Servidor confirma após persistir"]
  R["Examinador reautentica e retenta"]
  X["Coordenação reconcilia pendência ou conflito"]
  L --> D
  D -->|"Conexão disponível"| S
  S --> V
  V -->|"Aceita ou já aplicada"| A
  V -->|"Sessão expirada"| R
  R --> S
  V -->|"Conflito ou prova encerrada"| X
```

A finalização exige resposta válida para cada critério obrigatório, observações exigidas e confirmação do servidor. Um toque offline registra intenção local e mantém estado pendente. O servidor rejeita ação incompatível com o estado vigente. Antes de fechar a prova, a coordenação confere o quadro de pendências e confirma com os examinadores que as filas locais foram esvaziadas, pois o servidor desconhece operações que ainda não recebeu. Se a prova fechar com pendência, a coordenação registra ocorrência e resolve por retomada excepcional autorizada ou contingência. Preservar o histórico e limpar a fila somente após confirmação ou descarte explícito conforme política homologada.

## 6. Integridade acadêmica, API e processamento

**Versões.** Publicar torna o checklist imutável. A prova fixa versões, pesos e regra de cálculo antes da abertura. O backend distingue resposta ausente, nota zero, ausência e cancelamento. Usa aritmética decimal determinística e regras versionadas. A especificação propõe escala de 0 a 10 por estação e média ponderada com duas casas e arredondamento half-up ao final. Escala, N.A., denominadores, pesos, ausências e reaplicações exigem homologação. Apenas resultados que satisfaçam as regras de completude podem ser liberados.

```mermaid
flowchart LR
  C["Checklist publicado"]
  P["Prova fixa versão e regra"]
  E["Avaliação finalizada"]
  R["Consolidação e revisão"]
  U["Publicação autorizada"]
  A["CSV e PDF permitidos"]
  X["Retificação motivada"]
  C --> P
  P --> E
  E --> R
  R --> U
  U --> A
  U --> X
  X -->|"Nova revisão"| R
```

**Retificação e auditoria.** Resultados e documentos apontam para revisões e regras específicas. Retificação registra motivo, valores pertinentes, autor e horário UTC. Quando altera resultado publicado, exige nova revisão e autorização explícita para substituir ou revogar a publicação anterior. A geração posterior de PDF usa a versão registrada e a política de visibilidade aplicável à entrega. A trilha protegida contra alteração por usuários comuns registra abertura, finalização, retificação, publicação, exportação e eventos relevantes de segurança. Registra referências e identificadores de correlação com minimização de dados. O documento de avaliação identifica sua proveniência. Assinatura formal é uma decisão institucional e jurídica separada.

**REST e OpenAPI.** Versionar o contrato no monorepo. Delimitar recursos de instituições, vínculos, alunos, checklists, provas, estações, avaliações, resultados, documentos e jobs. Explicitar esquemas, papéis, paginação, semântica de estados, erros, CSRF e idempotência. Como convenção a homologar, 401 solicita reautenticação, 409 sinaliza conflito e 202 informa trabalho aceito com consulta de status. Respostas a acessos não autorizados seguem uma política uniforme que preserva a confidencialidade de identificadores. Testar compatibilidade com a versão anterior da PWA e da fila persistida.

**Jobs persistidos.** Processar importação, geração de relatórios e portabilidade fora do caminho de resposta quando necessário. Ao aceitar trabalho vinculado a uma alteração de domínio, gravar o registro do job ou evento pendente na mesma transação da alteração. Guardar tenant, referência à origem, chave de deduplicação e estado. O executor reivindica trabalho de forma concorrente segura, executa sob tenant autorizado e admite reprocessamento sem efeito duplicado. Definir limites de tentativas, atraso progressivo, retomada de jobs interrompidos e falha visível. O despacho entre tenants pode usar um índice operacional com referências mínimas e papel restrito, mantendo o processamento dos dados no escopo RLS do tenant. Downloads e reexecuções exigem autorização atual.

## 7. Implantação, entrega e operação

AWS é a candidata de produção. Na topologia de referência, CloudFront serve a PWA estática em um bucket S3 privado e encaminha API e login sem cache para o backend via balanceador. Imagem no ECR, backend no ECS Fargate, PostgreSQL no RDS em rede privada e documentos em bucket privado separado do site. Secrets Manager e CloudWatch são candidatos para segredos e observabilidade. Confirmar região, disponibilidade, custo, rede, escala, serviços e estratégia de sessão entre réplicas em homologação. Cognito permanece a escolha aprovada de identidade.

```mermaid
flowchart LR
  U["Navegador"]
  C["CloudFront · origem pública"]
  S["S3 · aplicação estática"]
  B["ALB e ECS Fargate · backend"]
  D["RDS PostgreSQL · rede privada"]
  O["S3 privado · documentos"]
  U -->|"HTTPS"| C
  C -->|"Recursos estáticos"| S
  C -->|"API e login sem cache"| B
  B --> D
  B --> O
```

Repositório único com áreas propostas para frontend, backend, contratos, infraestrutura e documentação. Um workflow de CI sempre inicia nos PRs, calcula impacto e reporta o resultado obrigatório. Builds, versões, artefatos, promoção e rollback de frontend e backend são separados. GitHub Actions automatiza verificações e entrega. Terraform define a infraestrutura, com estado e permissões separados por ambiente. Proposta de credenciais temporárias por federação para a CI e de aprovação na promoção para produção.

| Mudança | Validação e implantação |
|---|---|
| Interface isolada | Valida e publica a PWA. Preserva o backend. |
| Regra no backend ou migração | Valida contrato e banco, executa a migração compatível quando aplicável e publica o backend. |
| Contrato compartilhado | Valida consumidores e produtores. Implanta os afetados em ordem compatível. |
| Infraestrutura ou documentação | Mudança de infraestrutura requer plano Terraform e validação do impacto. Documentação isolada dispensa deploy. |

Sequência para mudanças de contrato e dados: ampliar de forma compatível, publicar backend, atualizar consumidores e retirar o legado quando a versão antiga e as filas pendentes estiverem tratadas. Flyway usa execução controlada, com credencial separada e verificação em banco vazio e atualizado. Rollback de código depende de compatibilidade com o schema. Para alteração irreversível, preparar recuperação ou correção para frente. Validar recarga e atualização da PWA sem descartar rascunhos.

Monitorar latência, erros, fila e idade de jobs, conflitos, estado de sincronização observável e disponibilidade. Correlacionar eventos sem registrar notas, tokens ou conteúdo de avaliações em logs operacionais. Preparar alertas e runbook para janela de prova. Fazer backups automatizados e restauração isolada com reconciliação. O shared schema torna a recuperação de um único tenant uma operação de extração e revalidação, com autorização, teste e prevenção de mistura de registros.

## 8. Rastreabilidade e verificação

A matriz agrupa os IDs da especificação por responsabilidade arquitetural. T01–T08 são os cenários de origem. A cobertura complementar abaixo explicita verificações de arquitetura e do fluxo P1. A execução e o aceite devem ser registrados por ID e versão do artefato.

| Requisitos | Responsabilidade e ADRs | Evidência |
|---|---|---|
| RF-01–05; RNF-01–04; RN-01 | Identidade, isolamento e política. ADR-007/009/010. | T01 e T07: autorização por papel, entre tenants, objetos, MFA, revogação e pool de conexões. |
| RF-06–10; RN-01 | Cadastros e prévia de importação. ADR-003/006/007/014. | T02: validar lote, deduplicar por instituição e preservar histórico. |
| RF-11–16; RNF-14; RN-02/03/12 | Checklists e importação textual isolada. ADR-010/014/015. | T02 e T07: formatos homologados, alternativa manual, publicação imutável e histórico. |
| RF-17–24; RN-02/03/07/08 | Prova, elegibilidade, versões e aplicação. ADR-001/003/008/015. | T03: duas estações, atribuições, zero versus ausência e bloqueio de avaliações incompletas. |
| RF-25–28; RNF-06/10/11; RN-07/08 | Rascunho, sincronização, concorrência e finalização. ADR-004/005/006/008. | T04 e T07: queda, reload, resposta perdida, replay, versão divergente e dois dispositivos. |
| RF-29–34; RNF-15; RN-04–10 | Cálculo, revisão, publicação e CSV. ADR-003/006/015. | T03 e T05: casos oficiais, pendências, valores anteriores, republicação e proteção do CSV. |
| RF-35–38; RN-09/11 | Relatórios, histórico e documento. ADR-010/014/015. | T05: PDF por versão, omissão de campos restritos, agregados e origem rastreável. |
| RF-39 (P1); RN-09 | Portal posterior. No P0, entrega pela coordenação. ADR-007/009/015. | Quando implementado, verificar publicação, identidade própria e bloqueio entre estudantes. |
| RF-40; RNF-05 | Trilha e papéis de consulta. ADR-007/015. | T05 e T07: autor, horário, referência e proteção dos registros. |
| RF-41; RNF-07/08/12 | Contingência, recuperação e suporte. ADR-005/006/012/014/015. | T06 e T07: ausência, encerramento, retomada motivada, restauração e acionamento do suporte. |
| RF-42; RNF-04/16; RN-11 | Portabilidade, retenção e encerramento. ADR-007/010/014/015. | T08: conferência do pacote, entrega autorizada, auditoria, retenção e descarte. |
| RNF-09/13 | Capacidade e entrega independente. ADR-001/002/011/012/013. | T07 e ensaio de deploy: carga, fronteiras, mudança localizada, migração e recuperação. |

## 9. Homologação e liberação do piloto

Responsáveis abaixo são frentes sugeridas. A homologação registra decisão, ambiente, versão, resultado e evidência. A arquitetura tem aprovação de base. Nenhum ensaio de software ou de infraestrutura é dado como executado por este documento.

| ID | Ponto a homologar | Evidência para encerrar |
|---|---|---|
| H-01 | Engenharia: versões exatas, build, modularização, fronteiras e convenções OpenAPI. | Build reproduzível com Java 25, teste de dependências entre módulos e verificador de compatibilidade API/PWA. |
| H-02 | Engenharia: políticas RLS, bootstrap de vínculos, papel de migração, jobs e suporte excepcional. | Inventário de tabelas, testes de leitura/escrita entre dois tenants, referência cruzada, alternância de conexão e escopo do suporte. |
| H-03 | Engenharia e instituição: Cognito, MFA administrativo, convite, domínios, política de sessão, armazenamento, logout e revogação. | Ensaiar callback, expiração, conta revogada, troca de tenant, recuperação e múltiplas réplicas. |
| H-04 | Engenharia e coordenação: navegadores, proteção e duração da fila local, dispositivos compartilhados e contingência. | Ensaiar 15 min offline, recarga e retorno, armazenamento indisponível e troca de conta. Confirmar tablet, contraste, foco e toque. |
| H-05 | Coordenação: pontuação, N.A., pesos, arredondamento, ausência, fechamento, reaplicação e retificação. | Aprovar casos oficiais, incluindo limite, nota parcial, pendência e nova publicação. |
| H-06 | Coordenação e engenharia: modelos PDF/CSV/XLSX, visibilidade, processamento e prazo de acesso a arquivos. | Amostras anonimizadas aprovadas, fallback manual, exportação conferida e teste de isolamento dos artefatos. |
| H-07 | Engenharia: AWS, região, custos, topologia, identidade da CI, estratégia Flyway e de recuperação. | Comparar capacidade e custos, implantar em homologação, executar rollback compatível e restauração isolada. |
| H-08 | Engenharia, operação e coordenação: carga, disponibilidade e suporte real. | Calibrar e ensaiar as metas abaixo com a escala e a janela previstas. |
| H-09 | Instituição e jurídico: tratamento, acesso, consentimentos ou bases aplicáveis, retenção, portabilidade, guarda, emissão e eventual assinatura. | Aprovação institucional e contratual, inventário, política e ensaio de encerramento conforme T08. |
| H-10 | Engenharia: formato e despacho de eventos, concorrência, tentativas, deduplicação e reprocessamento de jobs. | Ensaiar queda antes e depois do efeito, múltiplos executores, falha terminal, recuperação e visibilidade operacional. |

**Metas propostas pelos documentos de produto.** RNF-07 aponta RPO de até 15 min (perda de dados tolerada) e RTO de até 2 h (tempo de recuperação). RNF-08 propõe disponibilidade mensal de 99,5%. RNF-09 propõe 50 examinadores simultâneos, 300 estudantes e 10 estações, com p95 de até 1 s para salvar ou consultar a API e erro abaixo de 1%, excluídas validações esperadas, em ensaio de 30 min. RNF-10 prevê cinco usuários representativos e até 15 min de treinamento. RNF-12 propõe reconhecimento do incidente em até 15 min na janela combinada. Confirmar limiares com o piloto e apresentar os resultados medidos.

**Liberação.** A demonstração pode usar dados sintéticos. Para o piloto real, obter aceite P0, evidências de regressão, autorização, restauração, carga, rede instável e cálculo oficial. Resolver defeitos críticos ou altos nas áreas indicadas pela especificação ou obter mitigação aceita nos termos do aceite institucional. Validar checklist real anonimizado, equipamentos, treinamento, reconciliação e contingência. Formalizar tratamento de dados, emissão de documentos e autorização de uso real. Tratar P1 com a alternativa operacional acordada.

## 10. Registro de decisões arquiteturais

Todos os registros abaixo têm estado **aprovado**. Os três itens inicialmente em revisão (ADR-007, ADR-009 e ADR-011) foram aprovados na validação complementar. Cada referência H identifica uma escolha de implementação ou evidência pendente.

### ADR-001 — Monólito modular

**Decisão.** Um backend implantável reúne os módulos de negócio e jobs. A organização mantém as fronteiras do domínio e permite transações locais.

**Alternativas consideradas.** Microsserviços acrescentariam coordenação operacional e transações distribuídas. Um monólito sem módulos enfraqueceria a propriedade dos dados.

**Consequências e homologação.** Verificar dependências e separar a capacidade de execução de jobs quando a carga justificar. H-01, H-10.

### ADR-002 — Java 25 e Spring Boot

**Decisão.** Usar Java 25 com Spring Boot para backend, segurança, API, persistência e operação.

**Alternativas consideradas.** Quarkus foi discutido. Spring Boot foi escolhido como base do monólito e de suas integrações.

**Consequências e homologação.** Homologar versões compatíveis, ferramenta de build, imagens e dependências. H-01.

### ADR-003 — Clean Architecture e DDD pragmático

**Decisão.** Organizar por domínio e caso de uso, usando portas para integrações, transações e persistência. Modelar explicitamente regras de avaliação e publicação.

**Alternativas consideradas.** CRUD uniforme reduziria o trabalho inicial, mas espalharia regras de integridade. Abstrações extensivas aumentariam custo onde o domínio é simples.

**Consequências e homologação.** Fixar dependências e testar fronteiras e invariantes. H-01, H-05.

### ADR-004 — React, TypeScript e Vite

**Decisão.** Construir PWA separada em React e TypeScript com Vite, adequada ao tablet durante a prova e ao desktop na gestão.

**Alternativas consideradas.** Uma interface acoplada às páginas do servidor reduziria a separação de entregas prevista. Aplicativos nativos ampliariam a manutenção.

**Consequências e homologação.** Validar UX, navegadores, acessibilidade e configuração de build e cache. H-01, H-04.

### ADR-005 — PWA tolerante a falhas de rede

**Decisão.** Manter rascunho e fila locais para a estação preparada, reenviar com idempotência e exigir confirmação do servidor na finalização.

**Alternativas consideradas.** Uma abordagem exclusivamente online perderia continuidade. Operação offline integral ampliaria o escopo de autorização, dados e conflitos.

**Consequências e homologação.** Homologar dispositivos, duração, revogação, descarte, proteção e contingência. H-04.

### ADR-006 — PostgreSQL e Flyway

**Decisão.** Persistir o estado relacional em PostgreSQL e evoluir o schema por migrações Flyway versionadas.

**Alternativas consideradas.** Atualização manual ou automática pelo ORM dificulta reprodução e controle das alterações.

**Consequências e homologação.** Validar estratégia de migração, papéis, compatibilidade e restauração. H-02, H-07.

### ADR-007 — Shared schema com RLS

**Decisão.** Compartilhar schema e tabelas, particionar logicamente por tenant_id e aplicar RLS como camada adicional à autorização e integridade.

**Alternativas consideradas.** Schema ou banco por tenant dão maior separação estrutural, com mais custo de migração e operação. Banco dedicado pode ser revisitado por exigência contratual.

**Consequências e homologação.** Testar política com papéis reais e recuperação seletiva. H-02, H-07.

### ADR-008 — REST e OpenAPI

**Decisão.** Expor API REST e manter contrato OpenAPI versionado para recursos, erros, estados e integração da PWA.

**Alternativas consideradas.** GraphQL ou RPC teriam outro modelo de contrato e operação. REST atende ao fluxo e aos recursos definidos no MVP.

**Consequências e homologação.** Fixar versionamento, compatibilidade, esquemas e política de erros e idempotência. H-01, H-04.

### ADR-009 — OIDC, Amazon Cognito e BFF

**Decisão.** Delegar identidade ao Cognito via OIDC. O BFF administra tokens, sessão e integração com o navegador. Vínculos e permissões acadêmicas ficam no OSCE.

**Alternativas consideradas.** Credenciais próprias ampliariam o trabalho de segurança. Fluxo direto no navegador exporia tokens ao contexto JavaScript.

**Consequências e homologação.** Validar MFA, ciclo da sessão, revogação e armazenamento. H-03.

### ADR-010 — Armazenamento compatível com S3

**Decisão.** Armazenar binários em objetos privados e manter metadados e autorização no PostgreSQL.

**Alternativas consideradas.** Guardar binários no banco aumentaria o volume de backup. Disco local acoplaria arquivos à instância.

**Consequências e homologação.** Homologar segregação, rotas ou URLs temporárias, criptografia, retenção e ciclo de vida. H-06, H-07, H-09.

### ADR-011 — Monorepo com deploys independentes

**Decisão.** Versionar aplicações, contrato, IaC e documentação em um repositório. Produzir e promover frontend e backend separadamente.

**Alternativas consideradas.** Repositórios separados reduzem dependências de processo, mas dificultam mudanças atômicas no contrato. Um deploy único criaria acoplamento de release.

**Consequências e homologação.** Ensaiar dependências de caminhos, builds, versões e rollback independente. H-01, H-07.

### ADR-012 — AWS como candidata à produção

**Decisão.** Usar AWS como primeira opção a validar para hospedagem e operação, mantendo a escolha de identidade do ADR-009.

**Alternativas consideradas.** Alternativas de hospedagem podem ser revistas pelo custo, disponibilidade ou exigência institucional. A topologia de referência é uma proposta.

**Consequências e homologação.** Validar serviços, região, privacidade, disponibilidade, custos e recuperação. H-07, H-08, H-09.

### ADR-013 — GitHub Actions e Terraform

**Decisão.** Automatizar CI/CD com GitHub Actions e descrever infraestrutura com Terraform.

**Alternativas consideradas.** Implantação manual dificulta repetição e auditoria. Configuração exclusiva por console dificulta revisão e reconstrução.

**Consequências e homologação.** Validar identidades temporárias, estado remoto, gates por ambiente e recuperação. H-07.

### ADR-014 — Eventos internos e jobs persistidos

**Decisão.** Usar eventos internos para comunicar fatos de domínio e persistir trabalho que deve sobreviver a falhas, com reprocessamento idempotente.

**Alternativas consideradas.** Eventos somente em memória perdem trabalho numa falha. Um broker dedicado acrescentaria operação prematura ao MVP.

**Consequências e homologação.** Validar atomicidade, execução concorrente, retries, escopo de tenant e visibilidade. H-02, H-10.

### ADR-015 — Versionamento e auditoria

**Decisão.** Preservar versões acadêmicas, regras de cálculo, revisões e publicações. Registrar autoria, referência e horário dos fatos relevantes.

**Alternativas consideradas.** Sobrescrever registros apagaria a história. Event sourcing integral acrescentaria reconstrução e complexidade ao MVP.

**Consequências e homologação.** Validar cálculos e retificações, consulta, guarda, descarte e proteção da trilha. H-05, H-09.

## 11. Referências técnicas

- [Políticas de segurança por linha do PostgreSQL](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), seção 4 e ADR-007.
- [Authorization Code e PKCE no Cognito](https://docs.aws.amazon.com/cognito/latest/developerguide/using-pkce-in-authorization-code.html), seção 4 e ADR-009.
- [Disponibilidade de Background Synchronization](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API), seção 5 e ADR-005.
- [Verificações pendentes em workflows ignorados](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs), seção 7 e ADR-011.

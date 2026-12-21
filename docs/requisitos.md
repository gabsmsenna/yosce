# Especificação de requisitos do MVP OSCE

[Documento original em Word](../assets/docs/Especificacao_Requisitos_MVP_OSCE_v0.1.docx)

ESPECIFICAÇÃO DE REQUISITOS DE SOFTWARE  /  V0.1

Plataforma de avaliação prática médica | MVP OSCE

Status: proposta técnica para validação  •  07/12/2026

## 1. Objetivo e convenções

Este documento detalha os requisitos necessários para executar avaliações práticas de medicina em formato digital, desde a configuração até o resultado. É complementar ao PRD v0.1 e deriva do alinhamento de escopo da reunião de 06/12/2026 (02:17:02).

| Código | Significado |
| --- | --- |
| RF | Requisito funcional: comportamento observável do sistema. |
| RNF | Requisito não funcional: qualidade, segurança ou operação. |
| RN | Regra de negócio: invariantes do domínio. |
| P0 | Bloqueador de liberação do piloto real. |
| P1 | Desejável; pode ser entregue depois do primeiro piloto, mediante aceite. |
| CA | Critério de aceitação verificável. Metas quantitativas são propostas a calibrar. |

## 2. Escopo de validação

Atores: administrador da plataforma (AP), coordenador institucional (CI), examinador (EX) e estudante (ES, acesso direto posterior). A instituição organiza fisicamente a prova. A plataforma registra os critérios e as avaliações, consolida notas e disponibiliza documentos autorizados.

## 3. Dependências e premissas

A instituição fornece matrículas, turmas, responsáveis, checklists oficiais, regras de cálculo e equipamentos. O piloto depende de autorização institucional e validação jurídica. A equipe disponibiliza treinamento, ambiente de demonstração, monitoramento, suporte e contingência.

Os requisitos e limiares abaixo são propostas derivadas das necessidades identificadas; não constituem obrigações legais certificadas nem garantias de desempenho já testadas.

## Identidade e cadastros acadêmicos

### RF-01 (P0) — Provisionar instituição

AP cadastra instituição, identificador único, status e administrador inicial.

**Critério de aceitação.** Uma nova instituição acessa apenas seu ambiente; inativação impede novos acessos sem apagar registros.

### RF-02 (P0) — Autenticar usuários

Permitir login, logout, convite e recuperação de acesso com credenciais individuais.

**Critério de aceitação.** Convite expira; senha inválida não autentica; logout revoga a sessão conforme política.

### RF-03 (P0) — Gerir membros e papéis

CI administra membros de sua instituição com os papéis permitidos; AP administra provisionamento.

**Critério de aceitação.** EX não cria usuários nem publica notas; CI não altera usuários de outro tenant.

### RF-04 (P0) — Isolar instituições

Toda operação acadêmica deve respeitar o vínculo do usuário com a instituição.

**Critério de aceitação.** Tentativa de acessar ID ou arquivo de outro tenant é negada, inclusive via API.

### RF-05 (P0) — Configurar política institucional

CI define visibilidade de notas, critérios, pesos e observações nos relatórios entregues.

**Critério de aceitação.** Exportação omite campos não autorizados; alterações ficam auditadas.

### RF-06 (P0) — Cadastrar estudante

CI cria e atualiza nome, matrícula única por instituição, situação e dados mínimos.

**Critério de aceitação.** Duplicidade de matrícula no tenant é rejeitada; inativação preserva histórico.

### RF-07 (P0) — Gerir turmas e períodos

CI cadastra turmas, disciplinas quando necessárias e períodos letivos, associando estudantes.

**Critério de aceitação.** Uma turma pode ser selecionada em prova; aluno inativo não entra automaticamente em nova prova.

### RF-08 (P0) — Importar estudantes

Importar CSV ou XLSX conforme modelo, com prévia e validação.

**Critério de aceitação.** Linhas inválidas/duplicadas são identificadas; confirmação importa apenas o lote válido conforme política explícita.

### RF-09 (P0) — Consultar estudantes

CI lista, pesquisa e filtra por nome, matrícula, turma e situação.

**Critério de aceitação.** Busca por matrícula encontra o registro correto e não retorna dados externos ao tenant.

### RF-10 (P0) — Gerir examinadores

CI vincula professores/examinadores à instituição e controla situação.

**Critério de aceitação.** Examinador desativado não inicia novas avaliações; registros anteriores mantêm autoria.

## Checklists, provas e estações

### RF-11 (P0) — Criar checklist

CI cadastra título, descrição, seções e critérios ordenados.

**Critério de aceitação.** Salvar rascunho e reabrir mantém os campos e a ordem.

### RF-12 (P0) — Configurar critérios e pontuação

CI define opções de resposta e pontos por opção (binária, parcial ou escala discreta), obrigatoriedade e observação.

**Critério de aceitação.** O editor rejeita opções sem pontuação e checklist sem máximo positivo; prévia reflete as regras.

### RF-13 (P0) — Duplicar checklist

CI reaproveita modelo ou versão como novo rascunho.

**Critério de aceitação.** Editar cópia não altera o original nem avaliações anteriores.

### RF-14 (P0) — Importar PDF

Extrair critérios de PDF textual nos formatos homologados, criando rascunho editável.

**Critério de aceitação.** Usuário revisa e confirma todos os critérios e pontos antes de publicar; PDF ilegível retorna erro e alternativa manual.

### RF-15 (P0) — Publicar e versionar

Publicação congela conteúdo e pontuação; alteração cria nova versão.

**Critério de aceitação.** Avaliação antiga continua vinculada à versão original após nova publicação.

### RF-16 (P0) — Consultar e arquivar modelos

CI pesquisa modelos e versões e arquiva os que não usa mais.

**Critério de aceitação.** Modelo arquivado não é selecionável em nova estação, mas permanece consultável no histórico.

### RF-17 (P0) — Cadastrar prova

CI cria prova com título, período, turmas elegíveis, regras de cálculo e status.

**Critério de aceitação.** Prova nasce em preparação e não aceita avaliações antes da abertura.

### RF-18 (P0) — Configurar estações

CI cria estações, ordem descritiva, versão publicada do checklist e peso na prova.

**Critério de aceitação.** Abertura é bloqueada se estação não possuir checklist válido ou peso adequado.

### RF-19 (P0) — Vincular examinadores e alunos

CI define os examinadores autorizados por estação e as turmas elegíveis por prova. Todas as estações recebem a união dos estudantes das turmas selecionadas, sem duplicatas. A composição acompanha as turmas durante a preparação e fica congelada na abertura.

**Critério de aceitação.** EX só vê estações atribuídas; estudante não elegível não pode ser avaliado.

### RF-20 (P0) — Abrir e encerrar prova

CI abre e encerra a aplicação; acompanha estado e impede novos registros após fechamento.

**Critério de aceitação.** Abertura valida vínculos; fechamento informa pendências e não descarta rascunhos silenciosamente.

## Aplicação e recuperação da avaliação

### RF-21 (P0) — Selecionar estação

EX consulta provas abertas e estações atribuídas, com indicação de pendências.

**Critério de aceitação.** Estação fechada ou não atribuída não permite início de avaliação.

### RF-22 (P0) — Identificar estudante

EX busca aluno por matrícula/nome e confirma identificação e estação antes de iniciar.

**Critério de aceitação.** Cabeçalho permanece visível; matrícula errada não é associada automaticamente.

### RF-23 (P0) — Preencher critérios

EX registra uma opção válida por item, podendo corrigir enquanto rascunho.

**Critério de aceitação.** Item não respondido fica pendente; valor zero é distinguido de ausência de resposta.

### RF-24 (P0) — Registrar observações

EX informa comentário por critério e/ou avaliação; obrigatoriedade conforme configuração.

**Critério de aceitação.** Se campo exigido estiver vazio, finalização é bloqueada; relatório segue visibilidade institucional.

### RF-25 (P0) — Salvar e retomar rascunho

Persistir alterações progressivamente e retomar sessão interrompida.

**Critério de aceitação.** Após recarga ou queda de rede no dispositivo testado, respostas persistidas localmente são recuperadas; estado de sincronização é visível.

### RF-26 (P0) — Sincronizar sem duplicar

Fila local protegida reenvia operações com identidade estável; conflitos exigem resolução.

**Critério de aceitação.** Repetir envio não cria resposta ou avaliação adicional; conflito não sobrescreve silenciosamente dados.

### RF-27 (P0) — Finalizar avaliação

EX confirma envio, sistema valida critérios e registra autoria, versão e data/hora.

**Critério de aceitação.** A avaliação só aparece finalizada após confirmação do servidor; rascunho incompleto não finaliza.

### RF-28 (P0) — Prevenir concorrência indevida

Garantir registro único por tentativa, estudante e estação; edição simultânea controlada.

**Critério de aceitação.** Dois dispositivos não geram avaliações finais duplicadas; segundo editor recebe aviso de conflito.

### Incremento após o primeiro piloto

Identificação por QR Code (P1): código opaco e validado no servidor, com confirmação visual do estudante. Não substituir autenticação do examinador nem funcionar como assinatura formal.

## Resultados, publicação e relatórios

### RF-29 (P0) — Calcular nota por estação

Backend soma pontos das respostas e normaliza conforme regra publicada.

**Critério de aceitação.** Casos de teste com zero, parcial e nota máxima reproduzem o cálculo oficial, sem uso de IA.

### RF-30 (P0) — Consolidar resultado

Agrupar estações concluídas com pesos da prova e indicar pendências.

**Critério de aceitação.** Nota final só é calculada como completa quando todas as estações exigidas estiverem resolvidas.

### RF-31 (P0) — Reconciliar avaliações

CI consulta esperadas, concluídas, ausentes, rascunhos e conflitos.

**Critério de aceitação.** Total por situação coincide com as tentativas elegíveis; pendências são identificáveis por estudante/estação.

### RF-32 (P0) — Revisar e retificar

CI autoriza correção motivada, registra valores anterior e novo e recalcula resultado.

**Critério de aceitação.** Registro original permanece consultável; correção após publicação exige nova versão e nova autorização de publicação.

### RF-33 (P0) — Publicar resultados

CI libera resultado conferido, com registro de responsável e horário.

**Critério de aceitação.** Rascunho não é disponibilizado ao aluno; correção revoga ou substitui explicitamente a versão publicada.

### RF-34 (P0) — Exportar notas

CI exporta CSV com matrícula, prova, notas, status e versão conforme esquema acordado.

**Critério de aceitação.** Arquivo de amostra confere com os dados exibidos; pendências não viram zero e campos de texto são protegidos contra fórmulas.

### RF-35 (P0) — Relatório individual

Gerar nota, desempenho por estação, critérios e observações permitidas.

**Critério de aceitação.** PDF corresponde ao resultado e versão selecionados e omite informações restritas.

### RF-36 (P0) — Relatório coletivo

CI consulta média, distribuição, conclusão e desempenho por estação e critério.

**Critério de aceitação.** Agregados informam denominadores; rascunhos não contam como notas concluídas.

### RF-37 (P0) — Histórico individual

CI consulta provas, datas, versões e resultados históricos por estudante.

**Critério de aceitação.** Nova versão de checklist ou prova não altera resultados antigos.

## Documentos, auditoria e operação

### RF-38 (P0) — Emitir documento de avaliação

Gerar PDF identificando instituição, aluno, prova, estação, versão, examinador, data e resultado autorizado.

**Critério de aceitação.** Documento pode ser associado ao registro de origem; regeneração usa dados versionados; não se apresenta como assinatura formal.

### RF-39 (P1) — Acesso próprio do estudante

ES autenticado consulta somente seus resultados publicados e autorizados.

**Critério de aceitação.** Aluno não consegue consultar resultado não publicado ou de terceiro; no P0 a coordenação distribui o PDF.

### RF-40 (P0) — Consultar trilha de auditoria

CI consulta eventos relevantes de seu tenant; AP acessa eventos operacionais autorizados.

**Critério de aceitação.** Registros de abertura, finalização, retificação, publicação e exportação contêm autor, momento e referência.

### RF-41 (P0) — Registrar ausência e contingência

CI registra ausência, cancelamento ou ocorrência justificada e permite retomada excepcional autorizada.

**Critério de aceitação.** Ausência não vira nota zero automaticamente; recuperação/reabertura preserva original e evita duplicação.

### RF-42 (P0) — Exportar registros e apoiar encerramento

CI solicita exportação dos registros acadêmicos de seu tenant; AP operacionaliza portabilidade/encerramento conforme contrato.

**Critério de aceitação.** Pacote conferido e entregue por canal autorizado; logs da exportação registrados; guarda ou eliminação segue política acordada.

### Incrementos condicionados

Assinatura eletrônica/digital formal: definir modalidade e necessidade com a instituição e assessoria jurídica; somente implementar após decisão. Integração com ERP, e-mail automático, OCR genérico e IA avançada também ficam fora do P0; a extração de PDF textual revisada permanece no RF-14.

### Mapa de status proposto

| Objeto | Estados principais |
| --- | --- |
| Checklist | Rascunho → publicado (imutável) → arquivado; edição origina nova versão. |
| Prova | Preparação → aberta → encerrada → publicada; retificações versionadas. |
| Avaliação | Pendente → rascunho → finalizada → retificada; ausência/cancelamento com motivo. |
| Sincronização | Local pendente → sincronizando → confirmado; erro/conflito exige ação. |

## Pontuação e integridade acadêmica

### 4. Regras propostas para homologação

| ID | Regra |
| --- | --- |
| RN-01 | Matrícula é única no tenant; usuários podem ter vínculos distintos por instituição. IDs de relações devem pertencer ao mesmo tenant. |
| RN-02 | Checklist publicado é imutável; estação fixa versão e pesos antes de abrir. A regra de cálculo também é congelada. |
| RN-03 | Cada critério recebe uma opção configurada; valor ausente não equivale a zero. Itens opcionais/N.A. e seus denominadores exigem regra aprovada; no P0 usar critérios obrigatórios por padrão. |
| RN-04 | Pontuação padrão proposta: nota da estação = 10 × pontos obtidos / pontos máximos aplicáveis. Máximo deve ser positivo. |
| RN-05 | Nota final padrão proposta: soma de (nota da estação × peso da estação) / soma dos pesos. Pesos positivos e estações exigidas concluídas. |
| RN-06 | Usar decimal de precisão definida, sem arredondamentos intermediários; padrão sugerido: duas casas no resultado final, arredondamento half-up. |
| RN-07 | Uma tentativa válida por aluno/estação/prova por padrão. Reaplicação excepcional cria tentativa identificada, sem apagar a anterior; CI escolhe a válida com justificativa. |
| RN-08 | EX finaliza apenas suas avaliações completas. Retificação é autorizada por CI e preserva valores, motivo, autor e versão anterior. |
| RN-09 | Somente resultados aprovados pela coordenação podem ser divulgados. Visibilidade de critérios, pesos e observações é configurável. |
| RN-10 | Ausências, cancelamentos e pendências não são zeros automáticos. Instituição define tratamento oficial antes da prova. |
| RN-11 | Histórico preserva identidade, versão, regra e pontuação; exclusão de dados acadêmicos segue política validada e autorizada. |
| RN-12 | O piloto não usa IA para avaliar alunos. Importação gera apenas rascunhos e exige revisão humana. |

### Exemplo sintético de cálculo

Estação A: 7 de 10 pontos → 7,00; estação B: 8 de 10 → 8,00. Com pesos 2 e 1, nota final = (7 × 2 + 8 × 1) / 3 = 7,33. Se B estiver pendente, exibir “incompleto”, não 4,67. Regras reais devem ser homologadas antes do piloto.

## Segurança, privacidade e disponibilidade

### RNF-01 (P0) — Autorização e segregação

Autorização server-side em consultas, mutações, exportações e armazenamento. Chaves e integridade por tenant; considerar RLS como defesa adicional.

**Critério de aceitação.** Testes automatizados de acesso cruzado em endpoints e objetos: nenhuma exposição.

### RNF-02 (P0) — Proteção de identidade

Senhas com hash forte ou provedor gerenciado, sessão segura, limitação de tentativas; MFA para AP e CI.

**Critério de aceitação.** Testes de sessão expirada, revogação, abuso de login e MFA administrativo passam.

### RNF-03 (P0) — Criptografia e segredos

HTTPS, criptografia de banco/backups/objetos em repouso; segredos fora do código e logs.

**Critério de aceitação.** TLS obrigatório; inspeção da configuração e varredura de segredos sem achados críticos.

### RNF-04 (P0) — Proteção de dados e LGPD

Minimizar dados, definir finalidade, papéis e acesso; não registrar dados reais de pacientes nos checklists; não enviar dados acadêmicos a IA externa sem avaliação e autorização.

**Critério de aceitação.** Inventário, fluxo de tratamento, política de retenção, canal de direitos e contrato aprovados antes de uso real.

### RNF-05 (P0) — Auditoria e integridade

Eventos de segurança e acadêmicos relevantes registrados em trilha protegida contra alteração por usuários comuns; timestamps UTC.

**Critério de aceitação.** Tentativa de modificar log por API comum é negada; cadeia de retificação é reconstruível.

### RNF-06 (P0) — Resiliência e sincronização

Salvar rascunho local a cada alteração, com acesso protegido e expiração/limpeza após sincronização; confirmação explícita do servidor.

**Critério de aceitação.** Simular 15 min sem rede, recarga no mesmo dispositivo e reconexão; nenhuma perda dos dados salvos e nenhuma duplicidade; testar conflito.

### RNF-07 (P0) — Backup e recuperação

Backups automatizados, cópia protegida fora da instância e recuperação pontual quando disponível. Metas propostas RPO ≤ 15 min e RTO ≤ 2 h para desastre.

**Critério de aceitação.** Executar restauração isolada antes do piloto, medir RPO/RTO e reconciliar registros; não confundir RPO com garantia de zero perda.

### RNF-08 (P0) — Disponibilidade

Meta piloto 99,5% mensal, monitorada; evitar manutenção em janela de prova, com contingência aprovada para falhas.

**Critério de aceitação.** Health checks e alertas testados; registrar indisponibilidade e simular acionamento de suporte.

## Desempenho, usabilidade e engenharia

### RNF-09 (P0) — Desempenho e carga

Meta inicial: 50 examinadores simultâneos, 300 estudantes e 10 estações; p95 ≤ 1 s para salvar/consultar API sob carga representativa, erro < 1% excluindo validações esperadas.

**Critério de aceitação.** Teste de 30 min com dados sintéticos; sem perda ou duplicação. Recalibrar pelo maior piloto previsto.

### RNF-10 (P0) — Usabilidade

Interface em português, tablet-first no exame; botões amplos, identificação persistente e indicação de salvamento local/remoto.

**Critério de aceitação.** Cinco usuários representativos completam avaliação de teste após treinamento de até 15 min; sem erro de identificação não percebido.

### RNF-11 (P0) — Compatibilidade e acessibilidade

Homologar navegadores atuais acordados (Chrome/Edge desktop e Chrome Android/Safari iPadOS conforme parque); contraste, foco, rótulos e alvos de toque adequados.

**Critério de aceitação.** Testes manuais e automatizados nos dispositivos reais; fluxo principal navegável por teclado e controles rotulados.

### RNF-12 (P0) — Observabilidade e suporte

Logs estruturados sem dados pessoais desnecessários, métricas, alertas de falha, contatos e runbook para prova.

**Critério de aceitação.** Simular falha e confirmar alerta e escalonamento; meta de reconhecimento em até 15 min durante janela combinada.

### RNF-13 (P0) — Manutenibilidade e deploy

Monólito modular, migrações versionadas, CI/CD, ambientes separados e rollback com estratégia de dados.

**Critério de aceitação.** Pipeline executa testes e verificação de migrações; demonstrar rollback ou recuperação em homologação.

### RNF-14 (P0) — Segurança de entradas e arquivos

Validação de payloads e permissões; limitar tamanho/tipo de upload e processar PDF de forma isolada; evitar injeções e fórmulas em CSV.

**Critério de aceitação.** Testes com entradas malformadas, uploads indevidos, tentativas de injeção e exportação de conteúdo perigoso passam.

### RNF-15 (P0) — Confiabilidade do cálculo

Cálculos decimais determinísticos, validação de pesos e regras, testes de regressão de pontuação.

**Critério de aceitação.** Suite cobre mínimo, máximo, parcial, pesos, ausência, revisão e arredondamento; resultados homologados pelo CI.

### RNF-16 (P0) — Portabilidade e retenção

Dados exportáveis, política de guarda e eliminação por instituição; descarte seguro de cache, arquivos e backups no ciclo previsto.

**Critério de aceitação.** Simular exportação e encerramento em ambiente de teste; política e responsabilidades documentadas e aceitas.

## Arquitetura de referência e testes

### 5. Arquitetura recomendada (não vinculante)

Frontend React/TypeScript/Vite com PWA; API REST em Java/Spring Boot (monólito modular); PostgreSQL e Flyway; armazenamento de objetos para PDFs; Docker, CI/CD e monitoramento. Banco compartilhado com tenant_id, autorização e integridade por tenant. Escolhas de infraestrutura serão validadas pelo custo e requisitos de segurança.

| Domínio | Entidades e relações essenciais |
| --- | --- |
| Identidade | Institution, User, Membership (papel e tenant). |
| Acadêmico | Student, Class, AcademicPeriod, Enrollment; matrícula única por tenant. |
| Checklist | Checklist → ChecklistVersion → ChecklistItem → ResponseOption. |
| Prova | Exam → Station (ChecklistVersion fixada), ExamParticipant, ExaminerAssignment. |
| Avaliação | Assessment (aluno, estação, tentativa, autor, versão) → AssessmentAnswer; retificações versionadas. |
| Resultados | ExamResult, ResultRevision, Publication, Document e AuditLog. |

### 6. Cenários mínimos de aceite integrados

| Teste | Cenário / resultado esperado | Rastreio |
| --- | --- | --- |
| T01 | Criar dois tenants e testar acessos cruzados negados. | RF-01–05; RNF-01 |
| T02 | Importar alunos e PDF, revisar e publicar; nova versão não afeta histórico. | RF-06–16; RN-02 |
| T03 | Executar prova com duas estações; completar respostas e conferir cálculo. | RF-17–30; RNF-15 |
| T04 | Perder conexão, recarregar, reenviar e reconciliar; nenhum duplicado. | RF-25–28; RNF-06 |
| T05 | Retificar, republicar, exportar CSV/PDF e validar visibilidade. | RF-31–38; RF-40 |
| T06 | Simular ausência, conflito, encerramento e recuperação. | RF-41; RNF-07 |
| T07 | Executar carga, testes de segurança e ensaio de suporte. | RNF-02–14 |
| T08 | Exportar tenant e validar retenção e entrega autorizada. | RF-42; RNF-04/16 |

## Aceite, dependências e rastreabilidade

### 7. Definição de pronto para o piloto

- Todos os requisitos P0 aceitos por teste funcional ou evidência técnica; P1 não bloqueia o piloto quando houver alternativa definida.

- Nenhum defeito crítico ou alto de segurança, perda de dados, cálculo de nota ou indisponibilidade sem mitigação aprovada.

- Testes de regressão, carga, rede instável, restauração e autorização registrados; regras de cálculo aprovadas pelo coordenador.

- Checklist real anonimizado homologado; tablets e rede testados; equipe de apoio treinada; contingência e reconciliação ensaiadas.

- Termos de piloto, tratamento, retenção, emissão de documentos e autorização de uso real aprovados institucionalmente.

### 8. Decisões pendentes

| Tema | Ação / responsável sugerido |
| --- | --- |
| Pontuação e reaplicação | Luiz + coordenação: validar escalas, pesos, N.A., ausências e arredondamento. |
| Importação de PDF | Luiz + Gabriel: obter amostras reais anonimizadas; homologar formatos. |
| Assinatura e guarda | Gabriel + Artur (se integrar): consultar jurídico e instituição; não assumir prazo fixo ou validade. |
| Escala e suporte | Gabriel + coordenação: confirmar simultaneidade, dispositivos, rede e horários; calibrar metas RNF. |
| Privacidade e contrato | Equipe + instituição: definir controlador/operador, incidentes, exportação e encerramento. |

### 9. Controle de mudanças

Registrar alterações com ID, motivo, prioridade, impacto, responsável e versão. Aprovar alterações de regras acadêmicas com o coordenador antes da abertura da prova. Atualizar PRD, requisitos e testes correspondentes; não alterar dados históricos retroativamente.

Fonte: reunião de 06/12/2026, anotações do Gemini (principalmente 00:09:39–00:11:28; 00:28:03; 00:55:09; 02:16:28–02:19:47). Regras, arquitetura, metas e critérios de aceite foram detalhados como propostas técnicas; a reunião não estabeleceu todos esses parâmetros.

# PRD do MVP OSCE

[Documento original em Word](../assets/docs/PRD_MVP_OSCE_v0.1.docx)

DOCUMENTO DE DEFINIÇÃO DO PRODUTO  /  V0.1

Product Requirements Document (PRD) | MVP OSCE

Status: proposta para validação dos fundadores  •  07/12/2026

## Missão do MVP

Permitir que uma faculdade de medicina realize uma avaliação prática completa, do cadastro dos critérios à emissão dos resultados, sem precisar utilizar papel ou transcrever manualmente as notas.

## 1. Contexto e oportunidade

O OSCE (Objective Structured Clinical Examination) avalia estudantes em estações que simulam situações clínicas. O examinador registra a execução de critérios de desempenho. Na experiência relatada na reunião, os checklists em papel exigem transcrição posterior e frequentemente resultam apenas em uma nota final, sem devolutiva individualizada.

A solução é um SaaS B2B para instituições de ensino, inicialmente faculdades privadas de medicina, que digitaliza o processo avaliativo sem substituir a organização física das provas ou os sistemas acadêmicos existentes.

| Público | Proposta de valor |
| --- | --- |
| Coordenação / direção | Menos retrabalho, consolidação confiável e visibilidade pedagógica. |
| Professor examinador | Checklist rápido, padronizado e adequado ao tablet. |
| Estudante | Feedback individual e histórico, conforme autorização da instituição. |
| Equipe do produto | Implantação replicável e aprendizado comercial. |

## 2. Premissas e origem

Base: reunião de 06/12/2026, anotações do Gemini e alinhamento explícito às 02:17:02. A proposta técnica, metas operacionais e critérios de aceite detalhados neste PRD são recomendações a aprovar, não decisões já ratificadas. A marca definitiva ainda não foi definida.

## Escopo e prioridades

Referência cruzada: especificação de requisitos v0.1, IDs RF e RNF.

### 3. Entregas do MVP

| Entrega | Resultado mínimo | Referência |
| --- | --- | --- |
| Gestão institucional | Instituições isoladas; contas e papéis. | RF-01–05 |
| Gestão acadêmica | Alunos, turmas, períodos e importação em lote. | RF-06–10 |
| Checklists | Editor, pesos, duplicação, versões e importação de PDF revisada. | RF-11–16 |
| Provas e estações | Cadastro básico, vinculação e elegibilidade. | RF-17–20 |
| Avaliação digital | Identificação, respostas, observações, rascunho e finalização. | RF-21–28 |
| Resultados | Cálculo, pendências, revisão, publicação e CSV. | RF-29–34 |
| Relatórios | Relatório individual, agregado e histórico; PDF. | RF-35–39 |
| Operação | Auditoria, contingência, exportação e suporte. | RF-40–42; RNF |

### 4. Limites deliberados

Ficam fora da primeira versão: planejamento de circuitos e rodadas, cronometragem sincronizada, gravação audiovisual, hardware e manequins, aplicativo nativo, ERP acadêmico completo, avaliação de estudantes por IA, pacientes virtuais, B2C, cobrança automatizada e BI avançado.

QR Code, portal próprio do estudante e assinatura eletrônica formal são incrementos condicionados à necessidade do piloto. A importação de PDF é parte do escopo discutido, porém sua automação será limitada aos formatos validados; sem geração de critérios sem revisão humana.

### 5. Jornada principal

Coordenador cadastra ou importa alunos → prepara checklist e publica sua versão → cadastra prova e estações → vincula examinadores → abre prova → examinador identifica aluno, registra e finaliza → coordenação revisa e consolida → publica/exporta relatórios → consulta histórico.

## Usuários e operação

### 6. Perfis de acesso

| Perfil | Responsabilidades e limites |
| --- | --- |
| Administrador da plataforma | Provisionamento de instituições e gestão operacional. Sem acesso acadêmico ordinário; suporte excepcional autorizado e auditado. |
| Coordenador institucional | Configura cadastros, checklists, provas, permissões acadêmicas, revisão, publicação e relatórios. |
| Examinador | Acessa apenas as estações e estudantes autorizados; registra avaliações e consulta seus próprios registros quando permitido. |
| Estudante (posterior) | Consulta apenas resultados próprios publicados. No piloto, a coordenação entrega relatórios por canal autorizado. |

### 7. Princípios de experiência

- Tablet-first para a avaliação; desktop para edição, gestão e análise. Interface responsiva, em português, com botões grandes e feedback inequívoco de salvamento.

- Nenhum item deve ser marcado automaticamente como negativo por falta de resposta; o examinador precisa concluir todos os critérios aplicáveis.

- Busca por matrícula e confirmação explícita da identidade antes de avaliar; visualização contínua do aluno e da estação.

- A avaliação deve sobreviver a recargas e instabilidade de rede, dentro do cenário de contingência testado. Distinguir rascunho local, sincronização e finalização no servidor.

- Resultados e critérios restritos até publicação autorizada; correções após encerramento são excepcionais, justificadas e rastreadas.

### 8. Modelo de implantação

Oferecer ambiente demonstrativo com dados fictícios, depois piloto controlado em uma turma de uma instituição. A faculdade mantém a logística de rodadas, salas, atores e recursos. Treinar coordenador e examinadores, testar tablets e Wi-Fi, executar ensaio e definir procedimento de contingência antes da avaliação real.

A substituição definitiva do papel só ocorre após aceite institucional, revisão jurídica e teste operacional; no primeiro ensaio, uma verificação paralela poderá ser necessária.

## Sucesso, riscos e lançamento

### 9. Hipóteses e indicadores do piloto

| Indicador | Meta proposta / como medir |
| --- | --- |
| Integridade | 100% dos registros esperados reconciliados; zero perda ou duplicação; comparar alunos × estações elegíveis. |
| Produtividade | Reduzir ≥ 70% das horas de transcrição/consolidação frente ao processo anterior; medir horas antes/depois. |
| Usabilidade | Treinamento de até 15 min e ≥ 8/10 de satisfação dos examinadores; coletar duração e questionário. |
| Confiabilidade | Conferência das notas sem divergências nos casos de teste e amostra validada pela coordenação. |
| Valor pedagógico | Coordenação consulta relatório agregado e identifica ao menos uma oportunidade de melhoria. |
| Conversão | Manifestação de interesse e decisão comercial ao fim do piloto; acompanhar instituições prospectadas, testando e pagantes. |

### 10. Critérios de liberação

Demonstração: fluxo ponta a ponta com dados sintéticos. Piloto real: requisitos P0 aceitos; teste de carga, perda de rede e restauração aprovados; política de retenção e contrato de tratamento acordados; incidentes críticos resolvidos; plano de suporte e contingência validado. A coordenação deve aprovar o cálculo e os documentos.

### 11. Riscos e respostas

| Risco | Resposta |
| --- | --- |
| Metodologias divergentes | Obter checklists reais anonimizados de diferentes instituições; testar regras de pontuação. |
| Falha no dia da prova | Ensaio, fila local protegida, reconciliação, suporte e alternativa acordada. |
| Exposição de provas ou notas | Segregação, publicação controlada, testes de autorização e minimização. |
| Resistência / ciclo B2B longo | Piloto limitado, patrocinador interno, resultados mensuráveis e treinamento. |
| Excesso de escopo | Priorizar fluxo essencial; adiar automações e integrações. |

## Roadmap, responsabilidades e decisões

### 12. Roadmap proposto (sujeito à capacidade)

| Marco | Entregas / dependências |
| --- | --- |
| Dezembro/2026 | Validar fluxos e critérios; fundação técnica, checklists, provas, avaliação e resultados demonstráveis. |
| Janeiro/2027 | Demonstrações institucionais; completar requisitos P0 e ensaios; revisar regras e documentos. |
| Jan–fev/2027 | Piloto controlado conforme calendário e aprovação; feedback e correções. |
| Após primeiro piloto | Expandir para até cinco instituições parceiras, iterar e discutir conversão em licenças. |

### 13. Modelo de negócio e responsáveis

A reunião propôs piloto gratuito por um semestre, meta de cinco faculdades e hipótese de licença anual de R$ 25 mil por instituição (R$ 125 mil de ARR se cinco pagarem). Valores, prazo e condições devem ser validados, não tratados como receita garantida.

| Frente | Responsável proposto |
| --- | --- |
| Tecnologia / arquitetura | Gabriel: desenvolvimento, segurança, infraestrutura e operação técnica. |
| Domínio e relacionamento | Luiz Felipe: requisitos médicos, acesso a professores e validação institucional. |
| Mercado e operações | Léo: concorrência, prospecção, branding e apoio operacional. |
| Negócio e contratos | Artur: precificação e estruturação, condicionadas à confirmação de participação. |

### 14. Decisões pendentes antes do piloto

Validar métodos de pontuação e revisões; formatos reais de PDF; entrega de relatórios; exigências de assinatura e guarda documental; papéis no tratamento de dados; dispositivos e rede; volume simultâneo; SLA e suporte; termos do piloto e sociedade. Não se presume conformidade jurídica nem ausência de concorrentes nacionais.

Fonte primária: “Reunião iniciada às 2026_12_06 21:28 GMT-03:00 — Anotações do Gemini”, seções de decisões e detalhes, sobretudo 00:28:03, 00:55:09 e 02:17:02–02:19:47. Este documento complementa a fonte com proposta de implementação.

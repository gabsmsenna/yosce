package br.com.easyosce.management;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@Service
@Profile("authenticated")
class ExamReportsService {
    private static final DateTimeFormatter UTC_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm 'UTC'");
    private final JdbcClient db;
    private final ExamResultsService resultsService;
    private final ObjectMapper json;

    ExamReportsService(JdbcClient db, ExamResultsService resultsService, ObjectMapper json) {
        this.db = db;
        this.resultsService = resultsService;
        this.json = json;
    }

    record ReportPolicy(boolean showCriteria, boolean showWeights, boolean showObservations,
                        UUID updatedBy, OffsetDateTime updatedAt) {}
    record ReportPolicyInput(boolean showCriteria, boolean showWeights, boolean showObservations) {}

    record DistributionBucket(String label, int count) {}
    record CriterionPerformance(int position, String label, int denominator, BigDecimal averagePoints,
                                BigDecimal maxPoints, BigDecimal averagePercent) {}
    record StationPerformance(long stationId, String title, BigDecimal weight, int expectedCount,
                              int finalizedCount, BigDecimal averageScore, BigDecimal minScore,
                              BigDecimal maxScore, List<CriterionPerformance> criteria) {}
    record CollectiveReport(long examId, String examTitle, String examStatus,
                            int eligibleStudents, int completeStudents, int incompleteStudents, int absentStudents,
                            BigDecimal completionRatePercent, BigDecimal averageFinalScore,
                            BigDecimal minFinalScore, BigDecimal maxFinalScore,
                            List<DistributionBucket> distribution, List<StationPerformance> stations) {}

    record StudentStationHistory(long stationId, String stationTitle, BigDecimal weight,
                                 long checklistId, int checklistVersion, String status,
                                 BigDecimal score, OffsetDateTime finalizedAt) {}
    record StudentExamHistoryEntry(long examId, String examTitle, String examStatus,
                                   Integer publishedVersion, OffsetDateTime publishedAt,
                                   String studentStatus, BigDecimal finalScore,
                                   List<StudentStationHistory> stations) {}
    record StudentHistoryView(long studentId, String name, String registration, String code,
                              List<StudentExamHistoryEntry> exams) {}

    private record StudentBasic(long id, String name, String registration, String code) {}
    private record CriterionRow(int position, String label, BigDecimal maxPoints) {}
    private record CriterionAnswerPoint(long stationId, int position, BigDecimal points) {}
    private record AssessmentNotesRow(long stationId, String notes, String checklistTitle) {}
    private record OptionLabelRow(int position, int optionId, String label, BigDecimal points) {}
    private record AnswerOptionRow(long stationId, int position, int optionId) {}

    ReportPolicy getPolicy(long tenant) {
        return db.sql("""
            select show_criteria, show_weights, show_observations, updated_by, updated_at
            from institution_report_policy where tenant_id = ?
            """).param(tenant).query(ReportPolicy.class).optional()
            .orElse(new ReportPolicy(true, true, true, null, null));
    }

    ReportPolicy updatePolicy(long tenant, ReportPolicyInput input, UUID actor) {
        if (input == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT, "Informe a política de visibilidade.");
        }
        ReportPolicy saved = db.sql("""
            insert into institution_report_policy (tenant_id, show_criteria, show_weights, show_observations, updated_by)
            values (?, ?, ?, ?, ?)
            on conflict (tenant_id) do update
                set show_criteria = excluded.show_criteria,
                    show_weights = excluded.show_weights,
                    show_observations = excluded.show_observations,
                    updated_by = excluded.updated_by,
                    updated_at = current_timestamp
            returning show_criteria, show_weights, show_observations, updated_by, updated_at
            """).params(tenant, input.showCriteria(), input.showWeights(), input.showObservations(), actor)
            .query(ReportPolicy.class).single();
        writeAudit(tenant, "REPORT_POLICY_UPDATED", actor, null, null, null, Map.of(
            "showCriteria", saved.showCriteria(),
            "showWeights", saved.showWeights(),
            "showObservations", saved.showObservations()
        ));
        return saved;
    }

    CollectiveReport collectiveReport(long tenant, long examId) {
        ExamResultsService.ExamResultsView view = resultsService.results(tenant, examId);
        int eligible = view.students().size();
        int complete = 0;
        int incomplete = 0;
        int absent = 0;
        List<BigDecimal> finalScores = new ArrayList<>();

        int b0 = 0, b3 = 0, b5 = 0, b7 = 0, b9 = 0;
        for (var student : view.students()) {
            switch (student.status()) {
                case "COMPLETE" -> {
                    complete++;
                    if (student.finalScore() != null) {
                        BigDecimal s = student.finalScore();
                        finalScores.add(s);
                        if (s.compareTo(new BigDecimal("3.00")) < 0) b0++;
                        else if (s.compareTo(new BigDecimal("5.00")) < 0) b3++;
                        else if (s.compareTo(new BigDecimal("7.00")) < 0) b5++;
                        else if (s.compareTo(new BigDecimal("9.00")) < 0) b7++;
                        else b9++;
                    }
                }
                case "ABSENT" -> absent++;
                default -> incomplete++;
            }
        }

        BigDecimal completionRate = eligible == 0 ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
            : BigDecimal.valueOf(complete * 100L).divide(BigDecimal.valueOf(eligible), 2, RoundingMode.HALF_UP);

        List<DistributionBucket> distribution = List.of(
            new DistributionBucket("0,00 – 2,99", b0),
            new DistributionBucket("3,00 – 4,99", b3),
            new DistributionBucket("5,00 – 6,99", b5),
            new DistributionBucket("7,00 – 8,99", b7),
            new DistributionBucket("9,00 – 10,00", b9)
        );

        // Finalized criterion answers only (drafts strictly excluded!)
        Map<String, List<BigDecimal>> criterionPointsByStationPos = new HashMap<>();
        db.sql("""
            select a.station_id, aa.position, co.points
            from assessment a
            join station s on (s.tenant_id, s.id) = (a.tenant_id, a.station_id)
            join assessment_answer aa
                on (aa.tenant_id, aa.station_id, aa.student_id) = (a.tenant_id, a.station_id, a.student_id)
            join criterion_option co
                on (co.tenant_id, co.checklist_id, co.position, co.option_id)
                 = (aa.tenant_id, aa.checklist_id, aa.position, aa.option_id)
            where a.tenant_id = ? and s.exam_id = ? and a.finalized_at is not null
            """).params(tenant, examId).query(CriterionAnswerPoint.class).list()
            .forEach(row -> criterionPointsByStationPos
                .computeIfAbsent(row.stationId() + ":" + row.position(), ignored -> new ArrayList<>())
                .add(row.points()));

        List<StationPerformance> stationPerformances = new ArrayList<>();
        for (var station : view.stations()) {
            int expectedCount = 0;
            List<BigDecimal> stationScores = new ArrayList<>();
            for (var student : view.students()) {
                for (var cell : student.stations()) {
                    if (cell.stationId() == station.id()) {
                        expectedCount++;
                        if ("FINALIZED".equals(cell.status()) && cell.score() != null) {
                            stationScores.add(cell.score());
                        }
                    }
                }
            }
            List<CriterionRow> criteriaRows = db.sql("""
                select c.position, c.label, max(co.points) as max_points
                from criterion c
                join criterion_option co
                    on (co.tenant_id, co.checklist_id, co.position) = (c.tenant_id, c.checklist_id, c.position)
                where c.tenant_id = ? and c.checklist_id = ?
                group by c.position, c.label
                order by c.position
                """).params(tenant, station.checklistId()).query(CriterionRow.class).list();

            List<CriterionPerformance> criterionPerfs = criteriaRows.stream().map(c -> {
                List<BigDecimal> pts = criterionPointsByStationPos.getOrDefault(
                    station.id() + ":" + c.position(), List.of());
                BigDecimal avgPts = average(pts);
                BigDecimal avgPct = (avgPts == null || c.maxPoints().signum() <= 0) ? null
                    : avgPts.multiply(BigDecimal.valueOf(100)).divide(c.maxPoints(), 2, RoundingMode.HALF_UP);
                return new CriterionPerformance(c.position(), c.label(), pts.size(), avgPts, c.maxPoints(), avgPct);
            }).toList();

            stationPerformances.add(new StationPerformance(
                station.id(), station.title(), station.weight(), expectedCount, stationScores.size(),
                average(stationScores), min(stationScores), max(stationScores), criterionPerfs
            ));
        }

        return new CollectiveReport(
            view.exam().id(), view.exam().title(), view.exam().status(),
            eligible, complete, incomplete, absent, completionRate,
            average(finalScores), min(finalScores), max(finalScores),
            distribution, stationPerformances
        );
    }

    StudentHistoryView studentHistory(long tenant, long studentId) {
        StudentBasic student = db.sql("""
            select id, name, registration, identification_code as code
            from student where tenant_id = ? and id = ?
            """).params(tenant, studentId).query(StudentBasic.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Estudante indisponível."));

        List<Long> examIds = db.sql("""
            select distinct s.exam_id
            from station_student ss
            join station s on (s.tenant_id, s.id) = (ss.tenant_id, ss.station_id)
            where ss.tenant_id = ? and ss.student_id = ?
            order by s.exam_id desc
            """).params(tenant, studentId).query(Long.class).list();

        List<StudentExamHistoryEntry> entries = new ArrayList<>();
        for (long examId : examIds) {
            ExamResultsService.ExamResultsView view = resultsService.results(tenant, examId);
            var studentRes = view.students().stream()
                .filter(s -> s.studentId() == studentId).findFirst().orElse(null);
            if (studentRes == null) continue;

            Map<Long, ExamResultsService.StationSummary> stationMap = new HashMap<>();
            for (var st : view.stations()) stationMap.put(st.id(), st);

            var activePub = view.publications().stream()
                .filter(p -> p.revokedAt() == null).findFirst().orElse(null);

            List<StudentStationHistory> stationHistories = studentRes.stations().stream().map(cell -> {
                var st = stationMap.get(cell.stationId());
                return new StudentStationHistory(
                    cell.stationId(), cell.stationTitle(), cell.weight(),
                    st.checklistId(), st.checklistVersion(),
                    cell.status(), cell.score(), cell.finalizedAt()
                );
            }).toList();

            entries.add(new StudentExamHistoryEntry(
                view.exam().id(), view.exam().title(), view.exam().status(),
                activePub != null ? activePub.version() : null,
                activePub != null ? activePub.publishedAt() : null,
                studentRes.status(), studentRes.finalScore(), stationHistories
            ));
        }

        return new StudentHistoryView(student.id(), student.name(), student.registration(), student.code(), entries);
    }

    byte[] generateIndividualPdf(long tenant, long examId, long studentId, UUID actor) {
        ExamResultsService.ExamResultsView view = resultsService.results(tenant, examId);
        if (!"CLOSED".equals(view.exam().status()) && !"PUBLISHED".equals(view.exam().status())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Encerre a prova antes de emitir o relatório individual.");
        }
        var studentRes = view.students().stream()
            .filter(s -> s.studentId() == studentId).findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                "Estudante não elegível para esta prova."));

        String institutionName = db.sql("select name from institution where id = ?")
            .param(tenant).query(String.class).single();
        ReportPolicy policy = getPolicy(tenant);
        var activePub = view.publications().stream()
            .filter(p -> p.revokedAt() == null).findFirst().orElse(null);

        Map<Long, ExamResultsService.StationSummary> stationMeta = new HashMap<>();
        for (var st : view.stations()) stationMeta.put(st.id(), st);

        Map<Long, AssessmentNotesRow> notesByStation = new HashMap<>();
        db.sql("""
            select a.station_id, a.notes, cv.title as checklist_title
            from assessment a
            join station s on (s.tenant_id, s.id) = (a.tenant_id, a.station_id)
            join checklist_version cv on (cv.tenant_id, cv.id) = (a.tenant_id, a.checklist_id)
            where a.tenant_id = ? and s.exam_id = ? and a.student_id = ? and a.finalized_at is not null
            """).params(tenant, examId, studentId).query(AssessmentNotesRow.class).list()
            .forEach(row -> notesByStation.put(row.stationId(), row));

        Map<Long, Map<Integer, Integer>> answersByStation = new HashMap<>();
        if (policy.showCriteria()) {
            db.sql("""
                select aa.station_id, aa.position, aa.option_id
                from assessment_answer aa
                join assessment a
                    on (a.tenant_id, a.station_id, a.student_id) = (aa.tenant_id, aa.station_id, aa.student_id)
                join station s on (s.tenant_id, s.id) = (a.tenant_id, a.station_id)
                where a.tenant_id = ? and s.exam_id = ? and a.student_id = ? and a.finalized_at is not null
                order by aa.station_id, aa.position
                """).params(tenant, examId, studentId).query(AnswerOptionRow.class).list()
                .forEach(row -> answersByStation
                    .computeIfAbsent(row.stationId(), ignored -> new LinkedHashMap<>())
                    .put(row.position(), row.optionId()));
        }

        SimplePdfWriter pdf = new SimplePdfWriter();
        pdf.heading("Relatorio Individual de Avaliacao OSCE");
        pdf.boldLine("Instituicao: " + institutionName);
        pdf.line("Prova: " + view.exam().title() + " (" + translateExamStatus(view.exam().status()) + ")");
        pdf.line("Versao de publicacao: " + (activePub != null
            ? "v" + activePub.version() + " (" + UTC_FORMAT.format(activePub.publishedAt().withOffsetSameInstant(ZoneOffset.UTC)) + ")"
            : "Conferencia interna (nao publicada)"));
        pdf.divider();

        pdf.boldLine("Estudante: " + studentRes.name());
        pdf.line("Matricula: " + studentRes.registration());
        pdf.line("Situacao consolidada: " + translateStudentStatus(studentRes.status()));
        pdf.boldLine("Nota final: " + (studentRes.finalScore() != null ? formatScore(studentRes.finalScore()) + " / 10,00" : "Incompleta (nao calculada)"));
        pdf.divider();

        for (var cell : studentRes.stations()) {
            var meta = stationMeta.get(cell.stationId());
            String stationHeader = cell.stationTitle()
                + (policy.showWeights() ? " (peso " + cell.weight().stripTrailingZeros().toPlainString() + ")" : "");
            pdf.subheading(stationHeader);
            pdf.line("Checklist: versao " + meta.checklistVersion() + " (ID " + meta.checklistId() + ")");

            if ("FINALIZED".equals(cell.status())) {
                pdf.boldLine("Nota da estacao: " + formatScore(cell.score()) + " / 10,00");
                pdf.line("Examinador: " + cell.examinerName() + " | Finalizada em: "
                    + UTC_FORMAT.format(cell.finalizedAt().withOffsetSameInstant(ZoneOffset.UTC)));
                if (cell.rectificationCount() > 0) {
                    pdf.line("Retificacoes registradas: " + cell.rectificationCount());
                }

                if (policy.showCriteria()) {
                    List<CriterionRow> criteria = db.sql("""
                        select c.position, c.label, max(co.points) as max_points
                        from criterion c
                        join criterion_option co
                            on (co.tenant_id, co.checklist_id, co.position) = (c.tenant_id, c.checklist_id, c.position)
                        where c.tenant_id = ? and c.checklist_id = ?
                        group by c.position, c.label
                        order by c.position
                        """).params(tenant, meta.checklistId()).query(CriterionRow.class).list();
                    Map<String, OptionLabelRow> optionLookup = new HashMap<>();
                    db.sql("""
                        select position, option_id, label, points from criterion_option
                        where tenant_id = ? and checklist_id = ?
                        """).params(tenant, meta.checklistId()).query(OptionLabelRow.class).list()
                        .forEach(opt -> optionLookup.put(opt.position() + ":" + opt.optionId(), opt));
                    Map<Integer, Integer> chosen = answersByStation.getOrDefault(cell.stationId(), Map.of());
                    for (CriterionRow c : criteria) {
                        Integer optId = chosen.get(c.position());
                        OptionLabelRow opt = optId != null ? optionLookup.get(c.position() + ":" + optId) : null;
                        String answerDesc = opt != null
                            ? opt.label() + " (" + formatScore(opt.points()) + " / " + formatScore(c.maxPoints()) + " pt)"
                            : "Sem registro";
                        pdf.line("  " + c.position() + ". " + c.label() + " -> " + answerDesc);
                    }
                }

                if (policy.showObservations()) {
                    AssessmentNotesRow notesRow = notesByStation.get(cell.stationId());
                    if (notesRow != null && notesRow.notes() != null && !notesRow.notes().isBlank()) {
                        pdf.line("Observacoes do examinador: " + notesRow.notes());
                    }
                }
            } else {
                // Drafts are NEVER leaked as finalized results (RF-33 / RF-35)
                String statusLabel = switch (cell.status()) {
                    case "ABSENT" -> "Ausente";
                    case "CANCELLED" -> "Cancelada";
                    default -> "Pendente (nao finalizada)";
                };
                pdf.line("Situacao na estacao: " + statusLabel + " (sem nota atribuida)");
                if (cell.occurrence() != null) {
                    pdf.line("Motivo registrado: " + cell.occurrence().reason());
                }
            }
            pdf.spacer(4);
        }

        pdf.divider();
        pdf.mutedLine("Emitido em: " + UTC_FORMAT.format(OffsetDateTime.now(ZoneOffset.UTC)));
        pdf.mutedLine("Documento informativo gerado a partir de registros versionados da instituicao. Nao constitui assinatura eletronica formal.");

        writeAudit(tenant, "INDIVIDUAL_REPORT_PDF_EXPORTED", actor, examId, null, studentId, Map.of(
            "publishedVersion", activePub != null ? activePub.version() : 0,
            "showCriteria", policy.showCriteria(),
            "showWeights", policy.showWeights(),
            "showObservations", policy.showObservations()
        ));
        return pdf.toBytes();
    }

    private void writeAudit(long tenant, String eventType, UUID actor, Long examId, Long stationId,
                            Long studentId, Map<String, Object> details) {
        db.sql("""
            insert into audit_log (tenant_id, event_type, actor_account_id, exam_id, station_id, student_id, details)
            values (?, ?, ?, ?, ?, ?, cast(? as jsonb))
            """).params(tenant, eventType, actor, examId, stationId, studentId,
                json.writeValueAsString(details)).update();
    }

    static BigDecimal average(List<BigDecimal> values) {
        if (values == null || values.isEmpty()) return null;
        BigDecimal sum = BigDecimal.ZERO;
        for (BigDecimal v : values) sum = sum.add(v);
        return sum.divide(BigDecimal.valueOf(values.size()), 2, RoundingMode.HALF_UP);
    }

    private static BigDecimal min(List<BigDecimal> values) {
        return values.stream().min(BigDecimal::compareTo).orElse(null);
    }

    private static BigDecimal max(List<BigDecimal> values) {
        return values.stream().max(BigDecimal::compareTo).orElse(null);
    }

    private static String formatScore(BigDecimal value) {
        return value.setScale(2, RoundingMode.HALF_UP).toPlainString().replace('.', ',');
    }

    private static String translateExamStatus(String status) {
        return switch (status) {
            case "PUBLISHED" -> "Publicada";
            case "CLOSED" -> "Encerrada";
            case "OPEN" -> "Aberta";
            default -> "Em preparacao";
        };
    }

    private static String translateStudentStatus(String status) {
        return switch (status) {
            case "COMPLETE" -> "Completa";
            case "ABSENT" -> "Ausente";
            default -> "Incompleta";
        };
    }
}

package br.com.easyosce.management;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Service
@Profile("authenticated")
class ExamResultsService {
    private final JdbcClient db;
    private final ObjectMapper json;

    ExamResultsService(JdbcClient db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    record StationSummary(long id, String title, BigDecimal weight, long checklistId, int checklistVersion) {}
    record OccurrenceInfo(String kind, String reason, UUID recordedBy, OffsetDateTime recordedAt) {}
    record RectificationRecord(long id, BigDecimal previousScore, BigDecimal newScore,
                               Map<Integer, Integer> previousAnswers, Map<Integer, Integer> newAnswers,
                               String reason, UUID rectifiedBy, OffsetDateTime rectifiedAt) {}
    record StationCell(long stationId, String stationTitle, BigDecimal weight, String status,
                       BigDecimal score, OffsetDateTime finalizedAt, Long examinerId, String examinerName,
                       int rectificationCount, OccurrenceInfo occurrence) {}
    record StudentResult(long studentId, String name, String registration, String code,
                         String status, BigDecimal finalScore, List<StationCell> stations) {}
    record ReconciliationCounts(int expected, int finalized, int drafts, int pending, int absent, int cancelled) {}
    record PublicationRecord(int version, UUID publishedBy, OffsetDateTime publishedAt, OffsetDateTime revokedAt) {}
    record ExamResultsView(ExamManagement.Exam exam, ReconciliationCounts counts, List<StationSummary> stations,
                           List<StudentResult> students, List<PublicationRecord> publications,
                           boolean needsRepublication) {}
    record CloseResult(ExamManagement.Exam exam, ReconciliationCounts counts) {}
    record OccurrenceInput(String kind, String reason) {}
    record RectificationInput(Map<Integer, Integer> answers, String reason) {}
    record CriterionOptionView(int id, String label, BigDecimal points) {}
    record CriterionView(int position, String label, List<CriterionOptionView> options) {}
    record AssessmentDetail(long examId, String examStatus, long stationId, String stationTitle,
                            long studentId, String studentName, String studentRegistration,
                            long checklistId, int checklistVersion, BigDecimal score, OffsetDateTime finalizedAt,
                            String examinerName, List<CriterionView> criteria, Map<Integer, Integer> answers,
                            List<RectificationRecord> rectifications) {}
    record AuditEvent(long id, String eventType, UUID actorAccountId, String actorEmail,
                      Long examId, Long stationId, Long studentId, Map<String, Object> details,
                      OffsetDateTime occurredAt) {}

    private record StudentRow(long id, String name, String registration, String code) {}
    private record CellKey(long stationId, long studentId) {}
    private record AssessmentRow(long stationId, long studentId, long examinerId, String examinerName,
                                 OffsetDateTime finalizedAt, BigDecimal score, int rectificationCount) {}
    private record OccurrenceRow(long stationId, long studentId, String kind, String reason,
                                 UUID recordedBy, OffsetDateTime recordedAt) {}
    private record StationContext(long examId, String examStatus, long stationId, String stationTitle,
                                  long checklistId, int checklistVersion) {}
    private record LockedAssessment(long examinerId, String examinerName, OffsetDateTime finalizedAt,
                                    BigDecimal score) {}

    ExamResultsView results(long tenant, long examId) {
        ExamManagement.Exam exam = findExam(tenant, examId, false);
        return buildResults(tenant, exam);
    }

    CloseResult closeExam(long tenant, long examId, UUID actor) {
        lockExamSubmissions(tenant, examId);
        ExamManagement.Exam exam = findExam(tenant, examId, true);
        if ("PREPARATION".equals(exam.status())) {
            throw conflict("A prova ainda não foi aberta.");
        }
        if ("PUBLISHED".equals(exam.status())) {
            throw conflict("A prova já foi publicada.");
        }
        if ("CLOSED".equals(exam.status())) {
            ExamResultsView current = buildResults(tenant, exam);
            return new CloseResult(exam, current.counts());
        }
        ExamManagement.Exam closed = db.sql("""
            update exam set status = 'CLOSED' where tenant_id = ? and id = ?
            returning id, title, status
            """).params(tenant, examId).query(ExamManagement.Exam.class).single();
        ExamResultsView view = buildResults(tenant, closed);
        writeAudit(tenant, "EXAM_CLOSED", actor, examId, null, null, Map.of(
            "expected", view.counts().expected(),
            "finalized", view.counts().finalized(),
            "drafts", view.counts().drafts(),
            "pending", view.counts().pending(),
            "absent", view.counts().absent(),
            "cancelled", view.counts().cancelled()
        ));
        return new CloseResult(closed, view.counts());
    }

    ExamResultsView recordOccurrence(long tenant, long examId, long stationId, long studentId,
                                     OccurrenceInput input, UUID actor) {
        lockExamSubmissions(tenant, examId);
        ExamManagement.Exam exam = findExam(tenant, examId, true);
        if ("PREPARATION".equals(exam.status())) {
            throw conflict("Abra a prova antes de registrar ocorrências.");
        }
        if ("PUBLISHED".equals(exam.status())) {
            throw conflict("A prova já foi publicada. Retifique avaliações antes de alterar resultados.");
        }
        String kind = input == null || input.kind() == null ? "" : input.kind().strip().toUpperCase();
        if (!"ABSENT".equals(kind) && !"CANCELLED".equals(kind)) {
            throw invalid("Informe o tipo de ocorrência (ABSENT ou CANCELLED).");
        }
        String reason = text(input.reason(), 500, "Informe o motivo da ocorrência.");
        boolean eligible = db.sql("""
            select exists(
                select 1 from station_student ss
                join station s on (s.tenant_id, s.id) = (ss.tenant_id, ss.station_id)
                where ss.tenant_id = ? and s.exam_id = ? and ss.station_id = ? and ss.student_id = ?
            )
            """).params(tenant, examId, stationId, studentId).query(Boolean.class).single();
        if (!eligible) {
            throw missing("Estudante não elegível para esta estação.");
        }
        boolean alreadyFinalized = db.sql("""
            select exists(
                select 1 from assessment
                where tenant_id = ? and station_id = ? and student_id = ? and finalized_at is not null
            )
            """).params(tenant, stationId, studentId).query(Boolean.class).single();
        if (alreadyFinalized) {
            throw conflict("Já existe avaliação finalizada para este estudante nesta estação.");
        }
        db.sql("""
            insert into station_student_occurrence (tenant_id, station_id, student_id, kind, reason, recorded_by)
            values (?, ?, ?, ?, ?, ?)
            on conflict (tenant_id, station_id, student_id)
            do update set kind = excluded.kind, reason = excluded.reason,
                          recorded_by = excluded.recorded_by, recorded_at = current_timestamp
            """).params(tenant, stationId, studentId, kind, reason, actor).update();
        writeAudit(tenant, "OCCURRENCE_RECORDED", actor, examId, stationId, studentId, Map.of(
            "kind", kind,
            "reason", reason
        ));
        return buildResults(tenant, exam);
    }

    AssessmentDetail assessmentDetail(long tenant, long examId, long stationId, long studentId) {
        StationContext context = stationContext(tenant, examId, stationId);
        LockedAssessment assessment = db.sql("""
            select a.examiner_id, e.name as examiner_name, a.finalized_at, a.score
            from assessment a
            join examiner e on (e.tenant_id, e.id) = (a.tenant_id, a.examiner_id)
            where a.tenant_id = ? and a.station_id = ? and a.student_id = ? and a.finalized_at is not null
            """).params(tenant, stationId, studentId).query(LockedAssessment.class).optional()
            .orElseThrow(() -> missing("Avaliação finalizada não encontrada."));
        return buildAssessmentDetail(tenant, context, studentId, assessment);
    }

    AssessmentDetail rectifyAssessment(long tenant, long examId, long stationId, long studentId,
                                       RectificationInput input, UUID actor) {
        ExamManagement.Exam exam = findExam(tenant, examId, true);
        if (!"CLOSED".equals(exam.status()) && !"PUBLISHED".equals(exam.status())) {
            throw conflict("Encerre a prova antes de retificar uma avaliação.");
        }
        String reason = text(input == null ? null : input.reason(), 500, "Informe o motivo da retificação.");
        StationContext context = stationContext(tenant, examId, stationId);
        LockedAssessment current = db.sql("""
            select a.examiner_id, e.name as examiner_name, a.finalized_at, a.score
            from assessment a
            join examiner e on (e.tenant_id, e.id) = (a.tenant_id, a.examiner_id)
            where a.tenant_id = ? and a.station_id = ? and a.student_id = ?
            for update of a
            """).params(tenant, stationId, studentId).query(LockedAssessment.class).optional()
            .orElseThrow(() -> missing("Avaliação não encontrada."));
        if (current.finalizedAt() == null || current.score() == null) {
            throw conflict("Somente avaliações finalizadas podem ser retificadas.");
        }

        List<CriterionView> criteria = loadCriteria(tenant, context.checklistId());
        Map<Integer, Integer> previousAnswers = loadAnswers(tenant, stationId, studentId);
        Map<Integer, Integer> newAnswers = new LinkedHashMap<>();
        if (input != null && input.answers() != null) {
            for (CriterionView criterion : criteria) {
                Integer selected = input.answers().get(criterion.position());
                if (selected != null) {
                    newAnswers.put(criterion.position(), selected);
                }
            }
        }
        BigDecimal newScore = ResultCalculator.stationScore(criteria, newAnswers);

        db.sql("""
            insert into assessment_rectification
                (tenant_id, station_id, student_id, previous_score, new_score,
                 previous_answers, new_answers, reason, rectified_by)
            values (?, ?, ?, ?, ?, cast(? as jsonb), cast(? as jsonb), ?, ?)
            """).params(tenant, stationId, studentId, current.score(), newScore,
                json.writeValueAsString(previousAnswers), json.writeValueAsString(newAnswers),
                reason, actor).update();

        for (var entry : newAnswers.entrySet()) {
            db.sql("""
                insert into assessment_answer (tenant_id, station_id, student_id, checklist_id, position, option_id)
                values (?, ?, ?, ?, ?, ?)
                on conflict (tenant_id, station_id, student_id, position)
                do update set option_id = excluded.option_id
                """).params(tenant, stationId, studentId, context.checklistId(),
                    entry.getKey(), entry.getValue()).update();
        }
        db.sql("""
            update assessment set score = ?, revision = revision + 1
            where tenant_id = ? and station_id = ? and student_id = ?
            """).params(newScore, tenant, stationId, studentId).update();

        boolean revokedPublication = false;
        String nextStatus = exam.status();
        if ("PUBLISHED".equals(exam.status())) {
            db.sql("""
                update exam_publication set revoked_at = current_timestamp
                where tenant_id = ? and exam_id = ? and revoked_at is null
                """).params(tenant, examId).update();
            db.sql("update exam set status = 'CLOSED' where tenant_id = ? and id = ?")
                .params(tenant, examId).update();
            revokedPublication = true;
            nextStatus = "CLOSED";
        }

        writeAudit(tenant, "ASSESSMENT_RECTIFIED", actor, examId, stationId, studentId, Map.of(
            "previousScore", current.score(),
            "newScore", newScore,
            "reason", reason,
            "revokedPublication", revokedPublication
        ));

        StationContext updatedContext = new StationContext(context.examId(), nextStatus, context.stationId(),
            context.stationTitle(), context.checklistId(), context.checklistVersion());
        LockedAssessment updated = new LockedAssessment(current.examinerId(), current.examinerName(),
            current.finalizedAt(), newScore);
        return buildAssessmentDetail(tenant, updatedContext, studentId, updated);
    }

    ExamResultsView publishExam(long tenant, long examId, UUID actor) {
        ExamManagement.Exam exam = findExam(tenant, examId, true);
        if ("PREPARATION".equals(exam.status()) || "OPEN".equals(exam.status())) {
            throw conflict("Encerre a prova antes de publicar os resultados.");
        }
        if ("PUBLISHED".equals(exam.status())) {
            return buildResults(tenant, exam);
        }
        ExamResultsView snapshotView = buildResults(tenant, exam);
        int nextVersion = db.sql("""
            select coalesce(max(version), 0) + 1 from exam_publication where tenant_id = ? and exam_id = ?
            """).params(tenant, examId).query(Integer.class).single();
        db.sql("""
            insert into exam_publication (tenant_id, exam_id, version, published_by, snapshot)
            values (?, ?, ?, ?, cast(? as jsonb))
            """).params(tenant, examId, nextVersion, actor,
                json.writeValueAsString(snapshotView.students())).update();
        ExamManagement.Exam published = db.sql("""
            update exam set status = 'PUBLISHED' where tenant_id = ? and id = ?
            returning id, title, status
            """).params(tenant, examId).query(ExamManagement.Exam.class).single();
        writeAudit(tenant, "EXAM_PUBLISHED", actor, examId, null, null, Map.of(
            "version", nextVersion,
            "finalized", snapshotView.counts().finalized(),
            "expected", snapshotView.counts().expected()
        ));
        return buildResults(tenant, published);
    }

    String exportCsv(long tenant, long examId, UUID actor) {
        ExamManagement.Exam exam = findExam(tenant, examId, false);
        if (!"CLOSED".equals(exam.status()) && !"PUBLISHED".equals(exam.status())) {
            throw conflict("Encerre a prova antes de exportar as notas.");
        }
        ExamResultsView view = buildResults(tenant, exam);
        String publishedVersion = view.publications().stream()
            .filter(pub -> pub.revokedAt() == null)
            .findFirst()
            .map(pub -> String.valueOf(pub.version()))
            .orElse("");

        StringBuilder csv = new StringBuilder();
        List<String> header = new ArrayList<>();
        header.add("matricula");
        header.add("estudante");
        header.add("status");
        header.add("versao_publicada");
        header.add("nota_final");
        for (StationSummary station : view.stations()) {
            String weightLabel = station.weight().stripTrailingZeros().toPlainString();
            header.add(CsvSafety.text(station.title() + " (peso " + weightLabel + ")"));
        }
        csv.append(String.join(",", header)).append("\r\n");

        for (StudentResult student : view.students()) {
            Map<Long, StationCell> cellsByStation = new HashMap<>();
            for (StationCell cell : student.stations()) {
                cellsByStation.put(cell.stationId(), cell);
            }
            List<String> row = new ArrayList<>();
            row.add(CsvSafety.text(student.registration()));
            row.add(CsvSafety.text(student.name()));
            row.add(CsvSafety.text(student.status()));
            row.add(CsvSafety.text(publishedVersion));
            row.add(CsvSafety.score(student.finalScore()));
            for (StationSummary station : view.stations()) {
                StationCell cell = cellsByStation.get(station.id());
                row.add(cell != null && "FINALIZED".equals(cell.status()) ? CsvSafety.score(cell.score()) : "");
            }
            csv.append(String.join(",", row)).append("\r\n");
        }

        writeAudit(tenant, "RESULTS_EXPORTED_CSV", actor, examId, null, null, Map.of(
            "publishedVersion", publishedVersion,
            "studentCount", view.students().size()
        ));
        return csv.toString();
    }

    List<AuditEvent> auditLog(long tenant, Long examId) {
        if (examId != null) {
            return db.sql("""
                select a.id, a.event_type, a.actor_account_id, u.email as actor_email,
                       a.exam_id, a.station_id, a.student_id, a.details, a.occurred_at
                from audit_log a
                join evaluator_account u on u.id = a.actor_account_id
                where a.tenant_id = ? and a.exam_id = ?
                order by a.occurred_at desc, a.id desc
                limit 200
                """).params(tenant, examId).query(this::readAuditEvent).list();
        }
        return db.sql("""
            select a.id, a.event_type, a.actor_account_id, u.email as actor_email,
                   a.exam_id, a.station_id, a.student_id, a.details, a.occurred_at
            from audit_log a
            join evaluator_account u on u.id = a.actor_account_id
            where a.tenant_id = ?
            order by a.occurred_at desc, a.id desc
            limit 200
            """).param(tenant).query(this::readAuditEvent).list();
    }

    private ExamResultsView buildResults(long tenant, ExamManagement.Exam exam) {
        long examId = exam.id();
        List<StationSummary> stations = db.sql("""
            select s.id, s.title, s.weight, s.checklist_id, c.version as checklist_version
            from station s
            join checklist_version c on (c.tenant_id, c.id) = (s.tenant_id, s.checklist_id)
            where s.tenant_id = ? and s.exam_id = ?
            order by s.id
            """).params(tenant, examId).query(StationSummary.class).list();

        List<StudentRow> students = db.sql("""
            select distinct st.id, st.name, st.registration, st.identification_code as code
            from station_student ss
            join station s on (s.tenant_id, s.id) = (ss.tenant_id, ss.station_id)
            join student st on (st.tenant_id, st.id) = (ss.tenant_id, ss.student_id)
            where ss.tenant_id = ? and s.exam_id = ?
            order by st.name, st.registration, st.id
            """).params(tenant, examId).query(StudentRow.class).list();

        Set<CellKey> eligiblePairs = new HashSet<>(db.sql("""
            select ss.station_id, ss.student_id
            from station_student ss
            join station s on (s.tenant_id, s.id) = (ss.tenant_id, ss.station_id)
            where ss.tenant_id = ? and s.exam_id = ?
            """).params(tenant, examId).query(CellKey.class).list());

        Map<CellKey, AssessmentRow> assessments = new HashMap<>();
        db.sql("""
            select a.station_id, a.student_id, a.examiner_id, e.name as examiner_name,
                   a.finalized_at, a.score,
                   (select count(*) from assessment_rectification r
                    where r.tenant_id = a.tenant_id and r.station_id = a.station_id
                      and r.student_id = a.student_id) as rectification_count
            from assessment a
            join station s on (s.tenant_id, s.id) = (a.tenant_id, a.station_id)
            join examiner e on (e.tenant_id, e.id) = (a.tenant_id, a.examiner_id)
            where a.tenant_id = ? and s.exam_id = ?
            """).params(tenant, examId).query(AssessmentRow.class).list()
            .forEach(row -> assessments.put(new CellKey(row.stationId(), row.studentId()), row));

        Map<CellKey, OccurrenceRow> occurrences = new HashMap<>();
        db.sql("""
            select o.station_id, o.student_id, o.kind, o.reason, o.recorded_by, o.recorded_at
            from station_student_occurrence o
            join station s on (s.tenant_id, s.id) = (o.tenant_id, o.station_id)
            where o.tenant_id = ? and s.exam_id = ?
            """).params(tenant, examId).query(OccurrenceRow.class).list()
            .forEach(row -> occurrences.put(new CellKey(row.stationId(), row.studentId()), row));

        List<PublicationRecord> publications = db.sql("""
            select version, published_by, published_at, revoked_at
            from exam_publication
            where tenant_id = ? and exam_id = ?
            order by version desc
            """).params(tenant, examId).query(PublicationRecord.class).list();

        int expected = 0;
        int finalized = 0;
        int drafts = 0;
        int pending = 0;
        int absent = 0;
        int cancelled = 0;

        List<StudentResult> studentResults = new ArrayList<>();
        for (StudentRow student : students) {
            List<StationCell> cells = new ArrayList<>();
            List<ResultCalculator.WeightedStation> weightedScores = new ArrayList<>();
            boolean allFinalized = true;
            boolean allAbsentOrCancelled = true;

            for (StationSummary station : stations) {
                CellKey key = new CellKey(station.id(), student.id());
                if (!eligiblePairs.contains(key)) continue;
                expected++;

                AssessmentRow assessment = assessments.get(key);
                OccurrenceRow occurrence = occurrences.get(key);
                OccurrenceInfo occurrenceInfo = occurrence == null ? null
                    : new OccurrenceInfo(occurrence.kind(), occurrence.reason(),
                        occurrence.recordedBy(), occurrence.recordedAt());

                if (assessment != null && assessment.finalizedAt() != null) {
                    finalized++;
                    allAbsentOrCancelled = false;
                    weightedScores.add(new ResultCalculator.WeightedStation(assessment.score(), station.weight()));
                    cells.add(new StationCell(station.id(), station.title(), station.weight(), "FINALIZED",
                        assessment.score(), assessment.finalizedAt(), assessment.examinerId(),
                        assessment.examinerName(), assessment.rectificationCount(), null));
                } else if (occurrenceInfo != null) {
                    allFinalized = false;
                    if ("ABSENT".equals(occurrenceInfo.kind())) absent++;
                    else cancelled++;
                    cells.add(new StationCell(station.id(), station.title(), station.weight(), occurrenceInfo.kind(),
                        null, null, assessment != null ? assessment.examinerId() : null,
                        assessment != null ? assessment.examinerName() : null, 0, occurrenceInfo));
                } else if (assessment != null) {
                    drafts++;
                    allFinalized = false;
                    allAbsentOrCancelled = false;
                    cells.add(new StationCell(station.id(), station.title(), station.weight(), "DRAFT",
                        null, null, assessment.examinerId(), assessment.examinerName(), 0, null));
                } else {
                    pending++;
                    allFinalized = false;
                    allAbsentOrCancelled = false;
                    cells.add(new StationCell(station.id(), station.title(), station.weight(), "PENDING",
                        null, null, null, null, 0, null));
                }
            }

            String studentStatus;
            BigDecimal finalScore = null;
            if (!cells.isEmpty() && allFinalized) {
                studentStatus = "COMPLETE";
                finalScore = ResultCalculator.weightedFinalScore(weightedScores);
            } else if (!cells.isEmpty() && allAbsentOrCancelled) {
                studentStatus = "ABSENT";
            } else {
                studentStatus = "INCOMPLETE";
            }

            studentResults.add(new StudentResult(student.id(), student.name(), student.registration(),
                student.code(), studentStatus, finalScore, cells));
        }

        ReconciliationCounts counts = new ReconciliationCounts(expected, finalized, drafts, pending, absent, cancelled);
        boolean needsRepublication = "CLOSED".equals(exam.status()) && !publications.isEmpty();
        return new ExamResultsView(exam, counts, stations, studentResults, publications, needsRepublication);
    }

    private AssessmentDetail buildAssessmentDetail(long tenant, StationContext context, long studentId,
                                                   LockedAssessment assessment) {
        StudentRow student = db.sql("""
            select id, name, registration, identification_code as code
            from student where tenant_id = ? and id = ?
            """).params(tenant, studentId).query(StudentRow.class).single();
        List<CriterionView> criteria = loadCriteria(tenant, context.checklistId());
        Map<Integer, Integer> answers = loadAnswers(tenant, context.stationId(), studentId);
        List<RectificationRecord> rectifications = db.sql("""
            select id, previous_score, new_score, previous_answers, new_answers,
                   reason, rectified_by, rectified_at
            from assessment_rectification
            where tenant_id = ? and station_id = ? and student_id = ?
            order by rectified_at desc, id desc
            """).params(tenant, context.stationId(), studentId).query(this::readRectification).list();
        return new AssessmentDetail(context.examId(), context.examStatus(), context.stationId(),
            context.stationTitle(), student.id(), student.name(), student.registration(),
            context.checklistId(), context.checklistVersion(), assessment.score(), assessment.finalizedAt(),
            assessment.examinerName(), criteria, answers, rectifications);
    }

    private List<CriterionView> loadCriteria(long tenant, long checklistId) {
        List<CriterionView> criteria = db.sql("""
            select position, label from criterion
            where tenant_id = ? and checklist_id = ? order by position
            """).params(tenant, checklistId).query((rs, row) ->
                new CriterionView(rs.getInt("position"), rs.getString("label"), List.of())).list();
        return criteria.stream().map(criterion -> new CriterionView(
            criterion.position(), criterion.label(),
            db.sql("""
                select option_id as id, label, points from criterion_option
                where tenant_id = ? and checklist_id = ? and position = ? order by option_id
                """).params(tenant, checklistId, criterion.position()).query(CriterionOptionView.class).list()
        )).toList();
    }

    private Map<Integer, Integer> loadAnswers(long tenant, long stationId, long studentId) {
        Map<Integer, Integer> answers = new LinkedHashMap<>();
        db.sql("""
            select position, option_id from assessment_answer
            where tenant_id = ? and station_id = ? and student_id = ? order by position
            """).params(tenant, stationId, studentId).query((rs, row) ->
                Map.entry(rs.getInt("position"), rs.getInt("option_id"))).list()
            .forEach(entry -> answers.put(entry.getKey(), entry.getValue()));
        return answers;
    }

    private void lockExamSubmissions(long tenant, long examId) {
        db.sql("select pg_advisory_xact_lock(hashtextextended('osce-exam:' || ? || ':' || ?, 0))")
            .params(tenant, examId).query().singleValue();
    }

    private ExamManagement.Exam findExam(long tenant, long examId, boolean lock) {
        String query = "select id, title, status from exam where tenant_id = ? and id = ?"
            + (lock ? " for update" : "");
        return db.sql(query).params(tenant, examId).query(ExamManagement.Exam.class).optional()
            .orElseThrow(() -> missing("Prova indisponível."));
    }

    private StationContext stationContext(long tenant, long examId, long stationId) {
        return db.sql("""
            select e.id as exam_id, e.status as exam_status, s.id as station_id, s.title as station_title,
                   s.checklist_id, c.version as checklist_version
            from station s
            join exam e on (e.tenant_id, e.id) = (s.tenant_id, s.exam_id)
            join checklist_version c on (c.tenant_id, c.id) = (s.tenant_id, s.checklist_id)
            where s.tenant_id = ? and e.id = ? and s.id = ?
            """).params(tenant, examId, stationId).query(StationContext.class).optional()
            .orElseThrow(() -> missing("Estação indisponível."));
    }

    private void writeAudit(long tenant, String eventType, UUID actor, Long examId, Long stationId,
                            Long studentId, Map<String, Object> details) {
        db.sql("""
            insert into audit_log (tenant_id, event_type, actor_account_id, exam_id, station_id, student_id, details)
            values (?, ?, ?, ?, ?, ?, cast(? as jsonb))
            """).params(tenant, eventType, actor, examId, stationId, studentId,
                json.writeValueAsString(details)).update();
    }

    private RectificationRecord readRectification(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new RectificationRecord(
            row.getLong("id"),
            row.getBigDecimal("previous_score"),
            row.getBigDecimal("new_score"),
            json.readValue(row.getString("previous_answers"), new TypeReference<Map<Integer, Integer>>() {}),
            json.readValue(row.getString("new_answers"), new TypeReference<Map<Integer, Integer>>() {}),
            row.getString("reason"),
            row.getObject("rectified_by", UUID.class),
            row.getObject("rectified_at", OffsetDateTime.class)
        );
    }

    private AuditEvent readAuditEvent(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new AuditEvent(
            row.getLong("id"),
            row.getString("event_type"),
            row.getObject("actor_account_id", UUID.class),
            row.getString("actor_email"),
            row.getObject("exam_id", Long.class),
            row.getObject("station_id", Long.class),
            row.getObject("student_id", Long.class),
            json.readValue(row.getString("details"), new TypeReference<Map<String, Object>>() {}),
            row.getObject("occurred_at", OffsetDateTime.class)
        );
    }

    private static String text(String value, int maxLength, String message) {
        if (value == null || value.isBlank() || value.strip().length() > maxLength) throw invalid(message);
        return value.strip();
    }

    private static ResponseStatusException invalid(String message) {
        return new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT, message);
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    private static ResponseStatusException missing(String message) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, message);
    }
}

package br.com.easyosce.assessment;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AssessmentService {
    private final JdbcClient db;
    private static final String STATION_DETAILS = """
        select s.id, s.title, e.title as exam_title, e.status, s.checklist_id, c.version
        from station s
        join exam e on (e.tenant_id, e.id) = (s.tenant_id, s.exam_id)
        join checklist_version c on (c.tenant_id, c.id) = (s.tenant_id, s.checklist_id)
        """;

    public AssessmentService(JdbcClient db) {
        this.db = db;
    }

    record Station(long id, String title, String examTitle, String status, long checklistId, int version) {}
    record Student(long id, String registration, String name) {}
    record EligibleStudent(long id, String registration, String name, String availability, String occurrenceKind) {}
    record Option(int id, String label, BigDecimal points) {}
    record Criterion(int position, String label, List<Option> options) {}
    record Submission(Long examinerId, OffsetDateTime finalizedAt, BigDecimal score, long revision, String notes) {}
    record DraftChange(Long baseRevision, int position, int optionId) {}
    record AppliedChange(long baseRevision, int position, int optionId, long appliedRevision) {}
    record Acknowledgement(long revision) {}
    record FinalizedSummary(long stationId, long studentId, String stationTitle, String examTitle,
                            OffsetDateTime finalizedAt) {}
    record OfflinePackDraft(long revision, Map<Integer, Integer> answers, String notes) {}
    record OfflinePackStudent(Student student, String availability, OffsetDateTime finalizedAt,
                              BigDecimal ownScore, String occurrenceKind, OfflinePackDraft ownDraft,
                              List<Cohort> cohorts) {}
    record OfflinePack(Station station, List<Criterion> criteria, List<OfflinePackStudent> students,
                       OffsetDateTime preparedAt) {}
    record OfflineSubmission(Long checklistId, Integer checklistVersion, Long baseRevision,
                             List<UUID> pendingOperationIds, Map<Integer, Integer> answers,
                             String notes, OffsetDateTime clientFinalizedAt) {}
    record View(Station station, Student student, List<Criterion> criteria, Map<Integer, Integer> answers,
                OffsetDateTime finalizedAt, BigDecimal score, long revision, String notes) {}
    private record StationExam(Station station, long examId) {}
    private record OfflineReceipt(UUID accountId, long examinerId, long checklistId, String contentHash,
                                  long appliedRevision, OffsetDateTime clientFinalizedAt,
                                  OffsetDateTime finalizedAt, BigDecimal score) {}

    List<Station> stations(long tenant, long examiner) {
        return db.sql(STATION_DETAILS + """
            join station_examiner a on (a.tenant_id, a.station_id) = (s.tenant_id, s.id)
            where s.tenant_id = ? and a.examiner_id = ? order by s.id
            """).params(tenant, examiner).query(Station.class).list();
    }

    record Cohort(long id, String name) {}
    record DashboardStudent(Student student, OffsetDateTime finalizedAt, boolean ownDraft,
                            BigDecimal ownScore, List<Cohort> cohorts) {}
    record DashboardStation(Station station, int criteriaCount, List<DashboardStudent> students) {}
    private record CohortMembership(long studentId, Cohort cohort) {}

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public List<DashboardStation> dashboard(long tenant, long examiner) {
        List<Station> assigned = stations(tenant, examiner);
        Map<Long, List<Cohort>> cohorts = new LinkedHashMap<>();
        db.sql("""
            select m.student_id, c.id, c.name
            from cohort_student m join cohort c on (c.tenant_id, c.id) = (m.tenant_id, m.cohort_id)
            where m.tenant_id = ? and exists (
                select 1 from station_student ss
                join station_examiner se using (tenant_id, station_id)
                where ss.tenant_id = m.tenant_id and ss.student_id = m.student_id and se.examiner_id = ?
            )
            order by c.name, c.id
            """).params(tenant, examiner).query((row, index) ->
                new CohortMembership(row.getLong("student_id"), new Cohort(row.getLong("id"), row.getString("name"))))
            .list().forEach(item -> cohorts.computeIfAbsent(item.studentId(), id -> new ArrayList<>()).add(item.cohort()));

        Map<Long, List<DashboardStudent>> roster = new LinkedHashMap<>();
        db.sql("""
            select ss.station_id, st.id, st.registration, st.name, a.finalized_at,
                   coalesce(a.examiner_id = :examiner and a.finalized_at is null, false) as own_draft,
                   case when a.examiner_id = :examiner then a.score end as own_score
            from station_student ss
            join station_examiner se using (tenant_id, station_id)
            join student st on (st.tenant_id, st.id) = (ss.tenant_id, ss.student_id)
            left join assessment a
                on (a.tenant_id, a.station_id, a.student_id) = (ss.tenant_id, ss.station_id, ss.student_id)
            where ss.tenant_id = :tenant and se.examiner_id = :examiner
            order by ss.station_id, st.name, st.registration, st.id
            """)
            .param("examiner", examiner).param("tenant", tenant).query((row, index) -> {
                long id = row.getLong("id");
                Student student = new Student(id, row.getString("registration"), row.getString("name"));
                return Map.entry(row.getLong("station_id"), new DashboardStudent(student,
                    row.getObject("finalized_at", OffsetDateTime.class), row.getBoolean("own_draft"),
                    row.getBigDecimal("own_score"), cohorts.getOrDefault(id, List.of())));
            }).list().forEach(item -> roster.computeIfAbsent(item.getKey(), id -> new ArrayList<>()).add(item.getValue()));

        Map<Long, Integer> counts = new LinkedHashMap<>();
        db.sql("""
            select c.checklist_id, count(*) as criteria_count from criterion c
            where c.tenant_id = :tenant and exists (
                select 1 from station s join station_examiner se
                on (se.tenant_id, se.station_id) = (s.tenant_id, s.id)
                where s.tenant_id = c.tenant_id and s.checklist_id = c.checklist_id and se.examiner_id = :examiner
            )
            group by c.checklist_id
            """).param("tenant", tenant).param("examiner", examiner)
            .query((row, index) -> Map.entry(row.getLong("checklist_id"), row.getInt("criteria_count")))
            .list().forEach(item -> counts.put(item.getKey(), item.getValue()));
        return assigned.stream().map(station -> new DashboardStation(station,
            counts.getOrDefault(station.checklistId(), 0), roster.getOrDefault(station.id(), List.of()))).toList();
    }

    Student lookup(long tenant, long examiner, long station, String registration) {
        return lookup(tenant, examiner, station, registration.strip(), false);
    }

    Student lookupCode(long tenant, long examiner, long station, String code) {
        String normalized = normalizeCode(code);
        if (normalized.length() > 64 || normalized.isBlank()) throw codeUnavailable();
        return lookup(tenant, examiner, station, normalized, true);
    }

    @Transactional(readOnly = true)
    public List<EligibleStudent> eligibleStudents(long tenant, long examiner, long stationId) {
        requireOpen(station(tenant, examiner, stationId));
        return db.sql("""
            select st.id, st.registration, st.name, a.examiner_id, a.finalized_at, o.kind as occurrence_kind
            from station_student ss
            join student st on (st.tenant_id, st.id) = (ss.tenant_id, ss.student_id)
            left join assessment a
                on (a.tenant_id, a.station_id, a.student_id) = (ss.tenant_id, ss.station_id, ss.student_id)
            left join station_student_occurrence o
                on (o.tenant_id, o.station_id, o.student_id) = (ss.tenant_id, ss.station_id, ss.student_id)
            where ss.tenant_id = ? and ss.station_id = ?
            order by st.name, st.registration, st.id
            """).params(tenant, stationId).query((row, index) -> {
                String availability = availability(examiner, row.getObject("examiner_id", Long.class),
                    row.getObject("finalized_at", OffsetDateTime.class), row.getString("occurrence_kind"));
                return new EligibleStudent(row.getLong("id"), row.getString("registration"), row.getString("name"),
                    availability, "OCCURRENCE".equals(availability) ? row.getString("occurrence_kind") : null);
            }).list();
    }

    private static String availability(long examiner, Long owner, OffsetDateTime finalizedAt, String occurrence) {
        if (finalizedAt != null) return "FINALIZED";
        if (occurrence != null) return "OCCURRENCE";
        if (owner == null) return "AVAILABLE";
        return owner == examiner ? "OWN_DRAFT" : "OTHER_EXAMINER";
    }

    List<FinalizedSummary> finalizedByCode(long tenant, String code) {
        String normalized = normalizeCode(code);
        if (normalized.length() > 64 || normalized.isBlank()) return List.of();
        return db.sql("""
            select a.station_id, a.student_id, s.title as station_title, e.title as exam_title, a.finalized_at
            from assessment a
            join student st on (st.tenant_id, st.id) = (a.tenant_id, a.student_id)
            join station s on (s.tenant_id, s.id) = (a.tenant_id, a.station_id)
            join exam e on (e.tenant_id, e.id) = (s.tenant_id, s.exam_id)
            where a.tenant_id = ? and st.identification_code = ? and a.finalized_at is not null
            order by a.finalized_at desc, a.station_id
            """).params(tenant, normalized).query(FinalizedSummary.class).list();
    }

    private static String normalizeCode(String code) {
        return code == null ? "" : code.strip().toUpperCase(java.util.Locale.ROOT);
    }

    private Student lookup(long tenant, long examiner, long station, String identifier, boolean byCode) {
        requireOpen(station(tenant, examiner, station));
        String column = byCode ? "s.identification_code" : "s.registration";
        return db.sql("""
            select s.id, s.registration, s.name from student s
            join station_student a on (a.tenant_id, a.student_id) = (s.tenant_id, s.id)
            where s.tenant_id = ? and a.station_id = ? and %s = ?
            """.formatted(column)).params(tenant, station, identifier).query(Student.class).optional()
            .orElseThrow(() -> byCode ? codeUnavailable() :
                AssessmentFailure.missing("Matrícula não encontrada entre os estudantes desta estação."));
    }

    private static AssessmentFailure codeUnavailable() {
        return AssessmentFailure.missing("Código indisponível para esta estação.");
    }

    @Transactional
    public View start(long tenant, long examiner, long stationId, long studentId) {
        return start(tenant, examiner, stationId, studentId, false);
    }

    @Transactional
    public View startAuthenticated(long tenant, long examiner, long stationId, long studentId) {
        return start(tenant, examiner, stationId, studentId, true);
    }

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public OfflinePack offlinePack(long tenant, long examiner, long stationId) {
        Station station = station(tenant, examiner, stationId);
        requireOpen(station);
        List<Criterion> criteria = criteriaWithOptions(tenant, station.checklistId());

        Map<Long, List<Cohort>> cohorts = new LinkedHashMap<>();
        db.sql("""
            select m.student_id, c.id, c.name
            from cohort_student m
            join cohort c on (c.tenant_id, c.id) = (m.tenant_id, m.cohort_id)
            where m.tenant_id = ? and exists (
                select 1 from station_student ss
                where ss.tenant_id = m.tenant_id and ss.station_id = ? and ss.student_id = m.student_id
            )
            order by c.name, c.id
            """).params(tenant, stationId).query((row, index) ->
                new CohortMembership(row.getLong("student_id"), new Cohort(row.getLong("id"), row.getString("name"))))
            .list().forEach(item -> cohorts.computeIfAbsent(item.studentId(), id -> new ArrayList<>()).add(item.cohort()));

        Map<Long, Map<Integer, Integer>> ownDraftAnswers = new LinkedHashMap<>();
        db.sql("""
            select a.student_id, ans.position, ans.option_id
            from assessment a
            join assessment_answer ans
                on (ans.tenant_id, ans.station_id, ans.student_id) = (a.tenant_id, a.station_id, a.student_id)
            where a.tenant_id = ? and a.station_id = ? and a.examiner_id = ? and a.finalized_at is null
            order by a.student_id, ans.position
            """).params(tenant, stationId, examiner).query((row, index) -> {
                ownDraftAnswers.computeIfAbsent(row.getLong("student_id"), id -> new LinkedHashMap<>())
                    .put(row.getInt("position"), row.getInt("option_id"));
                return 0;
            }).list();

        List<OfflinePackStudent> students = db.sql("""
            select st.id, st.registration, st.name,
                   a.examiner_id, a.finalized_at, a.score, a.revision, a.notes,
                   o.kind as occurrence_kind
            from station_student ss
            join student st on (st.tenant_id, st.id) = (ss.tenant_id, ss.student_id)
            left join assessment a
                on (a.tenant_id, a.station_id, a.student_id) = (ss.tenant_id, ss.station_id, ss.student_id)
            left join station_student_occurrence o
                on (o.tenant_id, o.station_id, o.student_id) = (ss.tenant_id, ss.station_id, ss.student_id)
            where ss.tenant_id = ? and ss.station_id = ?
            order by st.name, st.registration, st.id
            """).params(tenant, stationId).query((row, index) -> {
                long studentId = row.getLong("id");
                Student student = new Student(studentId, row.getString("registration"), row.getString("name"));
                Long owner = row.getObject("examiner_id", Long.class);
                OffsetDateTime finalizedAt = row.getObject("finalized_at", OffsetDateTime.class);
                BigDecimal score = row.getBigDecimal("score");
                Long revision = row.getObject("revision", Long.class);
                String notes = row.getString("notes");
                String occurrenceKind = row.getString("occurrence_kind");
                List<Cohort> studentCohorts = cohorts.getOrDefault(studentId, List.of());

                String availability = availability(examiner, owner, finalizedAt, occurrenceKind);
                BigDecimal ownScore = "FINALIZED".equals(availability) && owner != null && owner == examiner ? score : null;
                OfflinePackDraft draft = "OWN_DRAFT".equals(availability)
                    ? new OfflinePackDraft(revision == null ? 0L : revision,
                        ownDraftAnswers.getOrDefault(studentId, Map.of()), notes)
                    : null;
                return new OfflinePackStudent(student, availability, finalizedAt, ownScore,
                    "OCCURRENCE".equals(availability) ? occurrenceKind : null, draft, studentCohorts);
            }).list();

        OffsetDateTime preparedAt = db.sql("select current_timestamp").query(OffsetDateTime.class).single();
        return new OfflinePack(station, criteria, students, preparedAt);
    }

    @Transactional
    public View offlineSubmit(long tenant, UUID accountId, long examiner, long stationId, long studentId,
                              UUID submissionId, OfflineSubmission input) {
        if (submissionId == null || input == null) {
            throw AssessmentFailure.invalid("Submissão offline inválida.");
        }
        if (input.checklistId() == null || input.checklistId() <= 0) {
            throw AssessmentFailure.invalid("Checklist inválido.");
        }
        long baseRevision = input.baseRevision() == null ? 0L : input.baseRevision();
        if (baseRevision < 0) {
            throw AssessmentFailure.invalid("Revisão de base inválida.");
        }
        if (input.answers() == null || input.answers().isEmpty()) {
            throw AssessmentFailure.invalid("Responda a todos os critérios antes de finalizar.");
        }
        for (var entry : input.answers().entrySet()) {
            if (entry.getKey() == null || entry.getValue() == null) {
                throw AssessmentFailure.invalid("Respostas inválidas.");
            }
        }
        Set<UUID> pendingOps = new HashSet<>();
        if (input.pendingOperationIds() != null) {
            for (UUID op : input.pendingOperationIds()) {
                if (op == null) throw AssessmentFailure.invalid("Operação pendente inválida.");
                pendingOps.add(op);
            }
        }
        String cleanedNotes = cleanNotes(input.notes());
        String contentHash = canonicalSubmissionHash(input.checklistId(), input.answers(), cleanedNotes);

        StationExam stationExam = stationWithExam(tenant, examiner, stationId);
        Optional<OfflineReceipt> existing = findOfflineReceipt(tenant, stationId, studentId, submissionId);
        if (existing.isPresent()) {
            return verifyOfflineReceipt(tenant, stationExam.station(), studentId, accountId, examiner, contentHash,
                existing.get());
        }

        // Acquire shared exam lock first (serializes with closeExam/recordOccurrence), then per-assessment lock
        // (serializes concurrent first-time submissions for the same student without multi-index conflict races).
        db.sql("select pg_advisory_xact_lock_shared(hashtextextended('osce-exam:' || ? || ':' || ?, 0))")
            .params(tenant, stationExam.examId()).query().singleValue();
        db.sql("select pg_advisory_xact_lock(hashtextextended('osce-assessment:' || ? || ':' || ? || ':' || ?, 0))")
            .params(tenant, stationId, studentId).query().singleValue();
        String lockedExamStatus = db.sql("select status from exam where tenant_id = ? and id = ?")
            .params(tenant, stationExam.examId()).query(String.class).single();
        Station station = new Station(stationExam.station().id(), stationExam.station().title(),
            stationExam.station().examTitle(), lockedExamStatus, stationExam.station().checklistId(),
            stationExam.station().version());

        Optional<OfflineReceipt> afterLock = findOfflineReceipt(tenant, stationId, studentId, submissionId);
        if (afterLock.isPresent()) {
            return verifyOfflineReceipt(tenant, station, studentId, accountId, examiner, contentHash, afterLock.get());
        }

        requireOpen(station);
        if (input.checklistId() != station.checklistId()
            || (input.checklistVersion() != null && input.checklistVersion() != station.version())) {
            throw AssessmentFailure.conflict("CHECKLIST_CHANGED",
                "O checklist desta estação mudou. Recarregue antes de enviar.");
        }
        Student student = findEligibleStudent(tenant, stationId, studentId)
            .orElseThrow(() -> AssessmentFailure.conflict("NOT_ELIGIBLE",
                "Estudante não elegível para esta estação."));
        boolean hasOccurrence = db.sql("""
            select exists(select 1 from station_student_occurrence
                where tenant_id = ? and station_id = ? and student_id = ?)
            """).params(tenant, stationId, studentId).query(Boolean.class).single();
        if (hasOccurrence) {
            throw AssessmentFailure.conflict("OCCURRENCE_RECORDED",
                "Há uma ocorrência registrada pela coordenação para este estudante nesta estação.");
        }

        db.sql("""
            insert into assessment (tenant_id, station_id, student_id, examiner_id, checklist_id)
            values (?, ?, ?, ?, ?) on conflict do nothing
            """).params(tenant, stationId, studentId, examiner, station.checklistId()).update();
        Submission current = db.sql("""
            select examiner_id, finalized_at, score, revision, notes from assessment
            where tenant_id = ? and station_id = ? and student_id = ? for update
            """).params(tenant, stationId, studentId).query(Submission.class).single();

        Optional<OfflineReceipt> underAssessmentLock = findOfflineReceipt(tenant, stationId, studentId, submissionId);
        if (underAssessmentLock.isPresent()) {
            return verifyOfflineReceipt(tenant, station, studentId, accountId, examiner, contentHash,
                underAssessmentLock.get());
        }
        if (current.examinerId() != examiner) {
            throw AssessmentFailure.conflict("OWNED_BY_OTHER", "Esta avaliação pertence a outro avaliador.");
        }
        if (current.finalizedAt() != null) {
            throw AssessmentFailure.conflict("REVISION_CONFLICT", "Esta avaliação já foi finalizada.");
        }
        if (current.revision() < baseRevision) {
            throw AssessmentFailure.conflict("REVISION_CONFLICT",
                "O rascunho mudou em outro dispositivo. Confira as respostas antes de continuar.");
        }
        if (current.revision() > baseRevision) {
            List<UUID> appliedOps = db.sql("""
                select operation_id from assessment_draft_operation
                where tenant_id = ? and station_id = ? and student_id = ?
                  and applied_revision > ? and applied_revision <= ?
                """).params(tenant, stationId, studentId, baseRevision, current.revision())
                .query(UUID.class).list();
            long expectedDelta = current.revision() - baseRevision;
            if (appliedOps.size() != expectedDelta || !pendingOps.containsAll(appliedOps)) {
                throw AssessmentFailure.conflict("REVISION_CONFLICT",
                    "O rascunho mudou em outro dispositivo. Confira as respostas antes de continuar.");
            }
        }

        List<Criterion> criteria = criteriaWithOptions(tenant, station.checklistId());
        Set<Integer> validPositions = new HashSet<>();
        for (Criterion criterion : criteria) {
            validPositions.add(criterion.position());
        }
        for (Integer position : input.answers().keySet()) {
            if (!validPositions.contains(position)) {
                throw AssessmentFailure.invalid("Critério inválido para este checklist.");
            }
        }
        BigDecimal score = StationScore.calculate(criteria, input.answers());

        Map<Integer, Integer> finalAnswers = new LinkedHashMap<>();
        for (Criterion criterion : criteria) {
            int optionId = input.answers().get(criterion.position());
            db.sql("""
                insert into assessment_answer (tenant_id, station_id, student_id, checklist_id, position, option_id)
                values (?, ?, ?, ?, ?, ?)
                on conflict (tenant_id, station_id, student_id, position)
                do update set option_id = excluded.option_id
                """).params(tenant, stationId, studentId, station.checklistId(), criterion.position(), optionId).update();
            finalAnswers.put(criterion.position(), optionId);
        }
        Submission finalRecord = db.sql("""
            update assessment set score = ?, notes = ?, finalized_at = current_timestamp, revision = revision + 1
            where tenant_id = ? and station_id = ? and student_id = ?
            returning examiner_id, finalized_at, score, revision, notes
            """).params(score, cleanedNotes, tenant, stationId, studentId).query(Submission.class).single();

        db.sql("""
            insert into assessment_offline_submission
                (tenant_id, station_id, student_id, submission_id, account_id, examiner_id,
                 checklist_id, content_hash, applied_revision, client_finalized_at, finalized_at, score)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """).params(tenant, stationId, studentId, submissionId, accountId, examiner,
                station.checklistId(), contentHash, finalRecord.revision(), input.clientFinalizedAt(),
                finalRecord.finalizedAt(), finalRecord.score()).update();

        return new View(station, student, criteria, finalAnswers, finalRecord.finalizedAt(), finalRecord.score(),
            finalRecord.revision(), finalRecord.notes());
    }

    private View start(long tenant, long examiner, long stationId, long studentId, boolean sharedFinalized) {
        Station station = station(tenant, examiner, stationId);
        requireOpen(station);
        student(tenant, stationId, studentId);
        db.sql("""
            insert into assessment (tenant_id, station_id, student_id, examiner_id, checklist_id)
            values (?, ?, ?, ?, ?) on conflict do nothing
            """).params(tenant, stationId, studentId, examiner, station.checklistId()).update();
        Optional<Submission> owned = findSubmission(tenant, examiner, stationId, studentId, true);
        if (owned.isPresent()) return view(tenant, station, studentId, owned.get());
        if (sharedFinalized) {
            Optional<Submission> finalized = findFinalizedSubmission(tenant, stationId, studentId);
            if (finalized.isPresent()) return view(tenant, station, studentId, finalized.get());
        }
        throw AssessmentFailure.conflict("OWNED_BY_OTHER", "Esta avaliação já está em andamento com outro avaliador.");
    }

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public View read(long tenant, long examiner, long stationId, long studentId) {
        Station station = station(tenant, examiner, stationId);
        return view(tenant, station, studentId, submission(tenant, examiner, stationId, studentId, false));
    }

    View readAuthenticated(long tenant, long examiner, long stationId, long studentId) {
        Optional<Submission> finalized = db.sql("""
            select examiner_id, finalized_at, score, revision, notes from assessment
            where tenant_id = ? and station_id = ? and student_id = ? and finalized_at is not null
            """).params(tenant, stationId, studentId).query(Submission.class).optional();
        if (finalized.isEmpty()) return read(tenant, examiner, stationId, studentId);

        Station station = db.sql(STATION_DETAILS + "where s.tenant_id = ? and s.id = ?")
            .params(tenant, stationId).query(Station.class).single();
        return view(tenant, station, studentId, finalized.get());
    }

    @Transactional
    public View save(long tenant, long examiner, long stationId, long studentId, int position, int option) {
        return save(tenant, examiner, stationId, studentId, position, option, null);
    }

    @Transactional
    public View save(long tenant, long examiner, long stationId, long studentId, int position, int option, Long revision) {
        Station station = station(tenant, examiner, stationId);
        requireOpen(station);
        Submission submission = submission(tenant, examiner, stationId, studentId, true);
        requireDraft(submission);
        requireRevision(submission, revision);
        Submission saved = writeAnswer(tenant, station, studentId, position, option);
        return view(tenant, station, studentId, saved);
    }

    @Transactional
    public View saveNotes(long tenant, long examiner, long stationId, long studentId, String notes, Long revision) {
        Station station = station(tenant, examiner, stationId);
        requireOpen(station);
        Submission submission = submission(tenant, examiner, stationId, studentId, true);
        requireDraft(submission);
        requireRevision(submission, revision);
        String cleaned = cleanNotes(notes);
        Submission saved = db.sql("""
            update assessment set notes = ?, revision = revision + 1
            where tenant_id = ? and station_id = ? and student_id = ?
            returning examiner_id, finalized_at, score, revision, notes
            """).params(cleaned, tenant, stationId, studentId).query(Submission.class).single();
        return view(tenant, station, studentId, saved);
    }

    private static String cleanNotes(String notes) {
        String cleaned = notes == null || notes.isBlank() ? null : notes.strip();
        if (cleaned != null && cleaned.length() > 2000) {
            throw AssessmentFailure.invalid("A observação deve ter no máximo 2000 caracteres.");
        }
        return cleaned;
    }

    @Transactional
    public Acknowledgement sync(long tenant, long examiner, long stationId, long studentId,
                                UUID operationId, DraftChange change) {
        if (change.baseRevision() == null || change.baseRevision() < 0) {
            throw AssessmentFailure.invalid("Revisão de base inválida.");
        }
        Station station = station(tenant, examiner, stationId);
        Submission current = submission(tenant, examiner, stationId, studentId, true);
        Optional<AppliedChange> existing = db.sql("""
            select base_revision, position, option_id, applied_revision from assessment_draft_operation
            where tenant_id = ? and station_id = ? and student_id = ? and operation_id = ?
            """).params(tenant, stationId, studentId, operationId).query(AppliedChange.class).optional();
        if (existing.isPresent()) {
            AppliedChange applied = existing.get();
            if (applied.baseRevision() != change.baseRevision() || applied.position() != change.position()
                || applied.optionId() != change.optionId()) {
                throw AssessmentFailure.conflict("Essa operação já foi usada com outra resposta.");
            }
            return new Acknowledgement(applied.appliedRevision());
        }
        requireOpen(station);
        requireDraft(current);
        requireRevision(current, change.baseRevision());
        Submission saved = writeAnswer(tenant, station, studentId, change.position(), change.optionId());
        db.sql("""
            insert into assessment_draft_operation
                (tenant_id, station_id, student_id, operation_id, base_revision, position, option_id, applied_revision)
            values (?, ?, ?, ?, ?, ?, ?, ?)
            """).params(tenant, stationId, studentId, operationId, change.baseRevision(), change.position(),
                change.optionId(), saved.revision()).update();
        return new Acknowledgement(saved.revision());
    }

    private Submission writeAnswer(long tenant, Station station, long studentId, int position, int option) {
        long stationId = station.id();
        boolean valid = db.sql("""
            select exists(select 1 from criterion_option
            where tenant_id = ? and checklist_id = ? and position = ? and option_id = ?)
            """).params(tenant, station.checklistId(), position, option).query(Boolean.class).single();
        if (!valid) {
            throw AssessmentFailure.invalid("Opção inválida para este critério.");
        }
        db.sql("""
            insert into assessment_answer (tenant_id, station_id, student_id, checklist_id, position, option_id)
            values (?, ?, ?, ?, ?, ?)
            on conflict (tenant_id, station_id, student_id, position)
            do update set option_id = excluded.option_id
            """).params(tenant, stationId, studentId, station.checklistId(), position, option).update();
        return db.sql("""
            update assessment set revision = revision + 1 where tenant_id = ? and station_id = ? and student_id = ?
            returning examiner_id, finalized_at, score, revision, notes
            """).params(tenant, stationId, studentId).query(Submission.class).single();
    }

    @Transactional
    public View finish(long tenant, long examiner, long stationId, long studentId) {
        return finish(tenant, examiner, stationId, studentId, null, null);
    }

    @Transactional
    public View finish(long tenant, long examiner, long stationId, long studentId, Long revision, String notes) {
        Station station = station(tenant, examiner, stationId);
        Submission before = submission(tenant, examiner, stationId, studentId, true);
        requireRevision(before, revision);
        if (before.finalizedAt() != null) {
            return view(tenant, station, studentId, before);
        }
        requireOpen(station);
        View draft = view(tenant, station, studentId, before);
        BigDecimal score = StationScore.calculate(draft.criteria(), draft.answers());
        String finalNotes = notes == null ? before.notes() : cleanNotes(notes);
        Submission finalRecord = db.sql("""
            update assessment set score = ?, notes = ?, finalized_at = current_timestamp
            where tenant_id = ? and station_id = ? and student_id = ?
            returning examiner_id, finalized_at, score, revision, notes
            """).params(score, finalNotes, tenant, stationId, studentId).query(Submission.class).single();
        return new View(station, draft.student(), draft.criteria(), draft.answers(), finalRecord.finalizedAt(), score,
            finalRecord.revision(), finalRecord.notes());
    }

    private Station station(long tenant, long examiner, long id) {
        return stations(tenant, examiner).stream().filter(station -> station.id() == id).findFirst()
            .orElseThrow(() -> AssessmentFailure.missing("Estação não encontrada."));
    }

    private StationExam stationWithExam(long tenant, long examiner, long id) {
        return db.sql("""
            select s.id, s.title, e.title as exam_title, e.status, s.checklist_id, c.version, s.exam_id
            from station s
            join exam e on (e.tenant_id, e.id) = (s.tenant_id, s.exam_id)
            join checklist_version c on (c.tenant_id, c.id) = (s.tenant_id, s.checklist_id)
            join station_examiner a on (a.tenant_id, a.station_id) = (s.tenant_id, s.id)
            where s.tenant_id = ? and a.examiner_id = ? and s.id = ?
            """).params(tenant, examiner, id).query((rs, row) -> new StationExam(
                new Station(rs.getLong("id"), rs.getString("title"), rs.getString("exam_title"),
                    rs.getString("status"), rs.getLong("checklist_id"), rs.getInt("version")),
                rs.getLong("exam_id")
            )).optional().orElseThrow(() -> AssessmentFailure.missing("Estação não encontrada."));
    }

    private Optional<Student> findEligibleStudent(long tenant, long station, long id) {
        return db.sql("""
            select s.id, s.registration, s.name from student s
            join station_student a on (a.tenant_id, a.student_id) = (s.tenant_id, s.id)
            where s.tenant_id = ? and a.station_id = ? and s.id = ?
            """).params(tenant, station, id).query(Student.class).optional();
    }

    private Student student(long tenant, long station, long id) {
        return findEligibleStudent(tenant, station, id)
            .orElseThrow(() -> AssessmentFailure.missing("Estudante não elegível para esta estação."));
    }

    private Optional<Submission> findFinalizedSubmission(long tenant, long station, long student) {
        return db.sql("""
            select examiner_id, finalized_at, score, revision, notes from assessment
            where tenant_id = ? and station_id = ? and student_id = ? and finalized_at is not null
            """).params(tenant, station, student).query(Submission.class).optional();
    }

    private Optional<OfflineReceipt> findOfflineReceipt(long tenant, long station, long student, UUID submissionId) {
        return db.sql("""
            select account_id, examiner_id, checklist_id, content_hash, applied_revision,
                   client_finalized_at, finalized_at, score
            from assessment_offline_submission
            where tenant_id = ? and station_id = ? and student_id = ? and submission_id = ?
            """).params(tenant, station, student, submissionId).query(OfflineReceipt.class).optional();
    }

    private View verifyOfflineReceipt(long tenant, Station station, long studentId, UUID accountId, long examiner,
                                      String contentHash, OfflineReceipt receipt) {
        if (!receipt.accountId().equals(accountId) || receipt.examinerId() != examiner) {
            throw AssessmentFailure.conflict("OWNED_BY_OTHER", "Esta avaliação pertence a outro avaliador.");
        }
        if (!receipt.contentHash().equals(contentHash)) {
            throw AssessmentFailure.conflict("REVISION_CONFLICT",
                "Essa entrega offline já foi usada com outro conteúdo.");
        }
        Submission committed = findSubmission(tenant, examiner, station.id(), studentId, false)
            .orElseThrow(() -> AssessmentFailure.missing("Avaliação não encontrada."));
        return view(tenant, station, studentId, committed);
    }

    private static String canonicalSubmissionHash(long checklistId, Map<Integer, Integer> answers, String cleanedNotes) {
        Map<Integer, Integer> sorted = new TreeMap<>(answers);
        StringBuilder canonical = new StringBuilder();
        canonical.append("checklist=").append(checklistId).append(";answers=");
        for (var entry : sorted.entrySet()) {
            canonical.append(entry.getKey()).append('=').append(entry.getValue()).append(',');
        }
        if (cleanedNotes == null) {
            canonical.append(";notes=null");
        } else {
            canonical.append(";notes=").append(cleanedNotes.length()).append(':').append(cleanedNotes);
        }
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(canonical.toString().getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException failure) {
            throw new IllegalStateException("SHA-256 indisponível.", failure);
        }
    }

    private List<Criterion> criteriaWithOptions(long tenant, long checklistId) {
        Map<Integer, List<Option>> optionsByPosition = new LinkedHashMap<>();
        db.sql("""
            select position, option_id as id, label, points from criterion_option
            where tenant_id = ? and checklist_id = ? order by position, option_id
            """).params(tenant, checklistId).query((rs, row) -> {
                optionsByPosition.computeIfAbsent(rs.getInt("position"), p -> new ArrayList<>())
                    .add(new Option(rs.getInt("id"), rs.getString("label"), rs.getBigDecimal("points")));
                return 0;
            }).list();
        return db.sql("""
            select position, label from criterion where tenant_id = ? and checklist_id = ? order by position
            """).params(tenant, checklistId).query((rs, row) -> {
                int pos = rs.getInt("position");
                return new Criterion(pos, rs.getString("label"), optionsByPosition.getOrDefault(pos, List.of()));
            }).list();
    }

    private Submission submission(long tenant, long examiner, long station, long student, boolean lock) {
        return findSubmission(tenant, examiner, station, student, lock)
            .orElseThrow(() -> AssessmentFailure.missing("Avaliação não encontrada."));
    }

    private Optional<Submission> findSubmission(long tenant, long examiner, long station, long student, boolean lock) {
        String query = """
            select examiner_id, finalized_at, score, revision, notes from assessment
            where tenant_id = ? and station_id = ? and student_id = ? and examiner_id = ?
            """;
        return db.sql(lock ? query + " for update" : query)
            .params(tenant, station, student, examiner).query(Submission.class).optional();
    }

    private View view(long tenant, Station station, long studentId, Submission submission) {
        List<Criterion> withOptions = criteriaWithOptions(tenant, station.checklistId());
        Map<Integer, Integer> answers = new LinkedHashMap<>();
        db.sql("""
            select position, option_id from assessment_answer
            where tenant_id = ? and station_id = ? and student_id = ? order by position
            """).params(tenant, station.id(), studentId).query((rs, row) ->
                Map.entry(rs.getInt("position"), rs.getInt("option_id"))).list()
            .forEach(answer -> answers.put(answer.getKey(), answer.getValue()));
        return new View(station, student(tenant, station.id(), studentId), withOptions, answers,
            submission.finalizedAt(), submission.score(), submission.revision(), submission.notes());
    }

    private static void requireOpen(Station station) {
        if (!station.status().equals("OPEN")) {
            throw AssessmentFailure.conflict("EXAM_NOT_OPEN", "A prova não está aberta.");
        }
    }

    private static void requireRevision(Submission submission, Long revision) {
        if (revision != null && revision != submission.revision()) {
            throw AssessmentFailure.conflict("REVISION_CONFLICT",
                "O rascunho mudou em outro dispositivo. Confira as respostas antes de continuar.");
        }
    }

    private static void requireDraft(Submission submission) {
        if (submission.finalizedAt() != null) {
            throw AssessmentFailure.conflict("REVISION_CONFLICT", "Esta avaliação já foi finalizada.");
        }
    }
}

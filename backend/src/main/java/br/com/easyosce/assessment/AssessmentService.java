package br.com.easyosce.assessment;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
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
    record Option(int id, String label, BigDecimal points) {}
    record Criterion(int position, String label, List<Option> options) {}
    record Submission(Long examinerId, OffsetDateTime finalizedAt, BigDecimal score) {}
    record FinalizedSummary(long stationId, long studentId, String stationTitle, String examTitle,
                            OffsetDateTime finalizedAt) {}
    record View(Station station, Student student, List<Criterion> criteria, Map<Integer, Integer> answers,
                OffsetDateTime finalizedAt, BigDecimal score) {}

    List<Station> stations(long tenant, long examiner) {
        return db.sql(STATION_DETAILS + """
            join station_examiner a on (a.tenant_id, a.station_id) = (s.tenant_id, s.id)
            where s.tenant_id = ? and a.examiner_id = ? order by s.id
            """).params(tenant, examiner).query(Station.class).list();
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
    public List<Student> eligibleStudents(long tenant, long examiner, long stationId) {
        requireOpen(station(tenant, examiner, stationId));
        return db.sql("""
            select s.id, s.registration, s.name from student s
            join station_student a on (a.tenant_id, a.student_id) = (s.tenant_id, s.id)
            where s.tenant_id = ? and a.station_id = ?
            order by s.name, s.registration, s.id
            """).params(tenant, stationId).query(Student.class).list();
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

    private View start(long tenant, long examiner, long stationId, long studentId, boolean sharedFinalized) {
        Station station = station(tenant, examiner, stationId);
        requireOpen(station);
        student(tenant, stationId, studentId);
        db.sql("""
            insert into assessment (tenant_id, station_id, student_id, examiner_id, checklist_id)
            values (?, ?, ?, ?, ?) on conflict (tenant_id, station_id, student_id) do nothing
            """).params(tenant, stationId, studentId, examiner, station.checklistId()).update();
        return sharedFinalized
            ? readAuthenticated(tenant, examiner, stationId, studentId)
            : view(tenant, station, studentId, submission(tenant, examiner, stationId, studentId, false));
    }

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public View read(long tenant, long examiner, long stationId, long studentId) {
        Station station = station(tenant, examiner, stationId);
        return view(tenant, station, studentId, submission(tenant, examiner, stationId, studentId, false));
    }

    View readAuthenticated(long tenant, long examiner, long stationId, long studentId) {
        Optional<Submission> finalized = db.sql("""
            select examiner_id, finalized_at, score from assessment
            where tenant_id = ? and station_id = ? and student_id = ? and finalized_at is not null
            """).params(tenant, stationId, studentId).query(Submission.class).optional();
        if (finalized.isEmpty()) return read(tenant, examiner, stationId, studentId);

        Station station = db.sql(STATION_DETAILS + "where s.tenant_id = ? and s.id = ?")
            .params(tenant, stationId).query(Station.class).single();
        return view(tenant, station, studentId, finalized.get());
    }

    @Transactional
    public View save(long tenant, long examiner, long stationId, long studentId, int position, int option) {
        Station station = station(tenant, examiner, stationId);
        requireOpen(station);
        Submission submission = submission(tenant, examiner, stationId, studentId, true);
        requireDraft(submission);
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
        return view(tenant, station, studentId, submission);
    }

    @Transactional
    public View finish(long tenant, long examiner, long stationId, long studentId) {
        Station station = station(tenant, examiner, stationId);
        Submission before = submission(tenant, examiner, stationId, studentId, true);
        if (before.finalizedAt() != null) {
            return view(tenant, station, studentId, before);
        }
        requireOpen(station);
        View draft = view(tenant, station, studentId, before);
        BigDecimal score = StationScore.calculate(draft.criteria(), draft.answers());
        Submission finalRecord = db.sql("""
            update assessment set score = ?, finalized_at = current_timestamp
            where tenant_id = ? and station_id = ? and student_id = ?
            returning examiner_id, finalized_at, score
            """).params(score, tenant, stationId, studentId).query(Submission.class).single();
        return new View(station, draft.student(), draft.criteria(), draft.answers(), finalRecord.finalizedAt(), score);
    }

    private Station station(long tenant, long examiner, long id) {
        return stations(tenant, examiner).stream().filter(station -> station.id() == id).findFirst()
            .orElseThrow(() -> AssessmentFailure.missing("Estação não encontrada."));
    }

    private Student student(long tenant, long station, long id) {
        return db.sql("""
            select s.id, s.registration, s.name from student s
            join station_student a on (a.tenant_id, a.student_id) = (s.tenant_id, s.id)
            where s.tenant_id = ? and a.station_id = ? and s.id = ?
            """).params(tenant, station, id).query(Student.class).optional()
            .orElseThrow(() -> AssessmentFailure.missing("Estudante não elegível para esta estação."));
    }

    private Submission submission(long tenant, long examiner, long station, long student, boolean lock) {
        String query = """
            select examiner_id, finalized_at, score from assessment
            where tenant_id = ? and station_id = ? and student_id = ? and examiner_id = ?
            """;
        return db.sql(lock ? query + " for update" : query)
            .params(tenant, station, student, examiner).query(Submission.class).optional()
            .orElseThrow(() -> AssessmentFailure.missing("Avaliação não encontrada."));
    }

    private View view(long tenant, Station station, long studentId, Submission submission) {
        List<Criterion> criteria = db.sql("""
            select position, label from criterion where tenant_id = ? and checklist_id = ? order by position
            """).params(tenant, station.checklistId()).query((rs, row) ->
                new Criterion(rs.getInt("position"), rs.getString("label"), List.of())).list();
        List<Criterion> withOptions = criteria.stream().map(criterion -> new Criterion(
            criterion.position(), criterion.label(), db.sql("""
                select option_id as id, label, points from criterion_option
                where tenant_id = ? and checklist_id = ? and position = ? order by option_id
                """).params(tenant, station.checklistId(), criterion.position()).query(Option.class).list()
        )).toList();
        Map<Integer, Integer> answers = new LinkedHashMap<>();
        db.sql("""
            select position, option_id from assessment_answer
            where tenant_id = ? and station_id = ? and student_id = ? order by position
            """).params(tenant, station.id(), studentId).query((rs, row) ->
                Map.entry(rs.getInt("position"), rs.getInt("option_id"))).list()
            .forEach(answer -> answers.put(answer.getKey(), answer.getValue()));
        return new View(station, student(tenant, station.id(), studentId), withOptions, answers,
            submission.finalizedAt(), submission.score());
    }

    private static void requireOpen(Station station) {
        if (!station.status().equals("OPEN")) {
            throw AssessmentFailure.conflict("A prova não está aberta.");
        }
    }

    private static void requireDraft(Submission submission) {
        if (submission.finalizedAt() != null) {
            throw AssessmentFailure.conflict("Esta avaliação já foi finalizada.");
        }
    }
}

package br.com.easyosce.management;

import java.math.BigDecimal;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashSet;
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
class ExamManagement {
    private final JdbcClient db;
    private final ObjectMapper json;
    private final SecureRandom random = new SecureRandom();

    ExamManagement(JdbcClient db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    record StudentInput(String name, String registration) {}
    record Student(long id, String name, String registration, String code) {}
    record Examiner(long id, String name) {}
    record Option(String label, BigDecimal points) {}
    record Criterion(String label, List<Option> options) {}
    record ChecklistInput(String title, List<Criterion> criteria) {}
    record Draft(long id, String title, List<Criterion> criteria, Long publishedVersionId) {}
    record Version(long id, String title, int version) {}
    record ExamInput(String title) {}
    record Exam(long id, String title, String status) {}
    record StationInput(String title, Long checklistId, BigDecimal weight, List<Long> examinerIds, List<Long> cohortIds) {}
    record StationRow(long id, long examId, String title, long checklistId, BigDecimal weight, int examinerCount, int studentCount) {}
    record Station(long id, long examId, String title, long checklistId, BigDecimal weight, int examinerCount, int studentCount, List<Long> cohortIds) {}
    record Overview(List<Student> students, List<Examiner> examiners, List<Draft> drafts,
                    List<Version> versions, List<Exam> exams, List<Station> stations) {}

    Overview overview(long tenant) {
        Map<Long, List<Long>> cohortsByStation = new HashMap<>();
        db.sql("""
            select sc.station_id, sc.cohort_id
            from station_cohort sc
            join cohort c on (c.tenant_id, c.id) = (sc.tenant_id, sc.cohort_id)
            where sc.tenant_id = ?
            order by c.name, c.id
            """).param(tenant).query((rs, row) -> {
            cohortsByStation.computeIfAbsent(rs.getLong("station_id"), ignored -> new ArrayList<>())
                .add(rs.getLong("cohort_id"));
            return null;
        }).list();
        List<Station> stations = db.sql("""
            select s.id, s.exam_id, s.title, s.checklist_id, s.weight,
              (select count(*) from station_examiner a where (a.tenant_id, a.station_id) = (s.tenant_id, s.id))
                as examiner_count,
              (select count(*) from station_student a where (a.tenant_id, a.station_id) = (s.tenant_id, s.id))
                as student_count
            from station s where s.tenant_id = ? order by s.id
            """).param(tenant).query(StationRow.class).list().stream()
            .map(row -> new Station(row.id(), row.examId(), row.title(), row.checklistId(), row.weight(),
                row.examinerCount(), row.studentCount(), List.copyOf(cohortsByStation.getOrDefault(row.id(), List.of()))))
            .toList();
        return new Overview(
            db.sql("""
                select id, name, registration, identification_code as code from student
                where tenant_id = ? order by name, id
                """).param(tenant).query(Student.class).list(),
            activeExaminers(tenant),
            db.sql("""
                select id, title, criteria, published_version_id from checklist_draft
                where tenant_id = ? order by id desc
                """).param(tenant).query(this::readDraft).list(),
            db.sql("""
                select id, title, version from checklist_version where tenant_id = ? order by id desc
                """).param(tenant).query(Version.class).list(),
            db.sql("select id, title, status from exam where tenant_id = ? order by id desc")
                .param(tenant).query(Exam.class).list(),
            stations);
    }

    Student createStudent(long tenant, StudentInput input) {
        String name = text(input.name(), 120, "Informe o nome do estudante.");
        String registration = text(input.registration(), 64, "Informe a matrícula.");
        byte[] bytes = new byte[6];
        random.nextBytes(bytes);
        String code = HexFormat.of().withUpperCase().formatHex(bytes);
        return db.sql("""
            insert into student (tenant_id, name, registration, identification_code) values (?, ?, ?, ?)
            on conflict (tenant_id, registration) do nothing
            returning id, name, registration, identification_code as code
            """).params(tenant, name, registration, code).query(Student.class).optional()
            .orElseThrow(() -> conflict("Já existe um estudante com essa matrícula."));
    }

    Student updateStudent(long tenant, long id, StudentInput input) {
        if (!exists("select exists(select 1 from student where tenant_id = ? and id = ?)", tenant, id)) {
            throw missing("Estudante indisponível.");
        }
        String name = text(input.name(), 120, "Informe o nome do estudante.");
        String registration = text(input.registration(), 64, "Informe a matrícula.");
        boolean duplicated = db.sql("""
            select exists(select 1 from student where tenant_id = ? and registration = ? and id <> ?)
            """).params(tenant, registration, id).query(Boolean.class).single();
        if (duplicated) throw conflict("Já existe um estudante com essa matrícula.");
        return db.sql("""
            update student set name = ?, registration = ?
            where tenant_id = ? and id = ?
            returning id, name, registration, identification_code as code
            """).params(name, registration, tenant, id).query(Student.class).single();
    }

    Draft createDraft(long tenant, ChecklistInput input) {
        ChecklistInput draft = validateDraft(input);
        return db.sql("""
            insert into checklist_draft (tenant_id, title, criteria) values (?, ?, cast(? as jsonb))
            returning id, title, criteria, published_version_id
            """).params(tenant, draft.title(), json.writeValueAsString(draft.criteria()))
            .query(this::readDraft).single();
    }

    Draft updateDraft(long tenant, long id, ChecklistInput input) {
        Draft existing = draftForUpdate(tenant, id);
        if (existing.publishedVersionId() != null) throw conflict("Esse checklist já foi publicado.");
        ChecklistInput draft = validateDraft(input);
        return db.sql("""
            update checklist_draft set title = ?, criteria = cast(? as jsonb) where tenant_id = ? and id = ?
            returning id, title, criteria, published_version_id
            """).params(draft.title(), json.writeValueAsString(draft.criteria()), tenant, id)
            .query(this::readDraft).single();
    }

    Draft publish(long tenant, long id) {
        Draft draft = draftForUpdate(tenant, id);
        if (draft.publishedVersionId() != null) return draft;
        validatePublication(draft.criteria());
        long version = db.sql("insert into checklist_version (tenant_id, title, version) values (?, ?, 1) returning id")
            .params(tenant, draft.title()).query(Long.class).single();
        int position = 0;
        for (Criterion criterion : draft.criteria()) {
            position++;
            db.sql("insert into criterion values (?, ?, ?, ?)").params(tenant, version, position, criterion.label()).update();
            int optionId = 0;
            for (Option option : criterion.options()) {
                db.sql("insert into criterion_option values (?, ?, ?, ?, ?, ?)")
                    .params(tenant, version, position, ++optionId, option.label(), option.points()).update();
            }
        }
        db.sql("update checklist_draft set published_version_id = ? where tenant_id = ? and id = ?")
            .params(version, tenant, id).update();
        return new Draft(id, draft.title(), draft.criteria(), version);
    }

    Exam createExam(long tenant, ExamInput input) {
        String title = text(input.title(), 150, "Informe o título da prova.");
        return db.sql("insert into exam (tenant_id, title, status) values (?, ?, 'PREPARATION') returning id, title, status")
            .params(tenant, title).query(Exam.class).single();
    }

    Station addStation(long tenant, long examId, StationInput input) {
        requirePreparation(examForUpdate(tenant, examId));
        String title = text(input.title(), 150, "Informe o nome da estação.");
        if (input.checklistId() == null || !exists("""
            select exists(select 1 from checklist_version where tenant_id = ? and id = ?)
            """, tenant, input.checklistId())) throw invalid("Selecione um checklist publicado nesta instituição.");
        BigDecimal weight = decimal(input.weight(), new BigDecimal("9999.99"), "Informe um peso positivo com até duas casas decimais.");
        if (weight.signum() == 0) throw invalid("Informe um peso positivo.");
        List<Long> examiners = ids(input.examinerIds(), "Selecione pelo menos um avaliador.");
        List<Long> cohorts = ids(input.cohortIds(), "Selecione pelo menos uma turma.");
        var availableExaminers = activeExaminers(tenant).stream().map(Examiner::id).toList();
        if (!new HashSet<>(availableExaminers).containsAll(examiners)) throw invalid("Há avaliador indisponível nesta instituição.");
        Set<Long> students = new LinkedHashSet<>();
        for (long cohortId : cohorts) {
            if (!exists("select exists(select 1 from cohort where tenant_id = ? and id = ?)", tenant, cohortId)) {
                throw invalid("Há turma indisponível nesta instituição.");
            }
            List<Long> cohortStudents = db.sql("""
                select student_id from cohort_student
                where tenant_id = ? and cohort_id = ? order by student_id
                """).params(tenant, cohortId).query(Long.class).list();
            if (cohortStudents.isEmpty()) {
                throw invalid("Cada turma selecionada precisa ter pelo menos um estudante.");
            }
            students.addAll(cohortStudents);
        }
        long station = db.sql("""
            insert into station (tenant_id, exam_id, checklist_id, title, calculation_rule, weight)
            values (?, ?, ?, ?, 'NORMALIZED_10_V1', ?) returning id
            """).params(tenant, examId, input.checklistId(), title, weight).query(Long.class).single();
        for (long id : examiners) db.sql("insert into station_examiner values (?, ?, ?)").params(tenant, station, id).update();
        for (long id : cohorts) db.sql("insert into station_cohort values (?, ?, ?)").params(tenant, station, id).update();
        for (long id : students) db.sql("insert into station_student values (?, ?, ?)").params(tenant, station, id).update();
        return new Station(station, examId, title, input.checklistId(), weight, examiners.size(), students.size(), cohorts);
    }

    Exam open(long tenant, long id, UUID actor) {
        Exam exam = examForUpdate(tenant, id);
        if ("OPEN".equals(exam.status())) return exam;
        requirePreparation(exam);
        if (!exists("select exists(select 1 from station where tenant_id = ? and exam_id = ?)", tenant, id)) {
            throw invalid("Adicione uma estação antes de abrir a prova.");
        }
        if (exists("""
            select exists(select 1 from station s where s.tenant_id = ? and s.exam_id = ? and (
                not exists(select 1 from station_examiner a join evaluator_membership m
                    on (m.tenant_id, m.examiner_id) = (a.tenant_id, a.examiner_id)
                    join evaluator_account account on account.id = m.account_id
                    where (a.tenant_id, a.station_id) = (s.tenant_id, s.id) and m.active and account.active)
                or not exists(select 1 from station_student a where (a.tenant_id, a.station_id) = (s.tenant_id, s.id))
            ))
            """, tenant, id)) throw invalid("Cada estação precisa de um avaliador ativo e um estudante elegível.");
        Exam opened = db.sql("update exam set status = 'OPEN' where tenant_id = ? and id = ? returning id, title, status")
            .params(tenant, id).query(Exam.class).single();
        db.sql("""
            insert into audit_log (tenant_id, event_type, actor_account_id, exam_id, details)
            values (?, 'EXAM_OPENED', ?, ?, '{}'::jsonb)
            """).params(tenant, actor, id).update();
        return opened;
    }

    private Draft draftForUpdate(long tenant, long id) {
        return db.sql("""
            select id, title, criteria, published_version_id from checklist_draft
            where tenant_id = ? and id = ? for update
            """).params(tenant, id).query(this::readDraft).optional().orElseThrow(() -> missing("Checklist indisponível."));
    }

    private Draft readDraft(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new Draft(row.getLong("id"), row.getString("title"),
            json.readValue(row.getString("criteria"), new TypeReference<List<Criterion>>() {}),
            row.getObject("published_version_id", Long.class));
    }

    private Exam examForUpdate(long tenant, long id) {
        return db.sql("select id, title, status from exam where tenant_id = ? and id = ? for update")
            .params(tenant, id).query(Exam.class).optional().orElseThrow(() -> missing("Prova indisponível."));
    }

    private List<Examiner> activeExaminers(long tenant) {
        return db.sql("""
            select e.id, e.name from examiner e join evaluator_membership m
                on (m.tenant_id, m.examiner_id) = (e.tenant_id, e.id)
            join evaluator_account a on a.id = m.account_id
            where e.tenant_id = ? and m.active and a.active order by e.name, e.id
            """).param(tenant).query(Examiner.class).list();
    }

    private boolean exists(String query, long tenant, long id) {
        return db.sql(query).params(tenant, id).query(Boolean.class).single();
    }

    private static ChecklistInput validateDraft(ChecklistInput input) {
        String title = text(input.title(), 150, "Informe o título do checklist.");
        if (input.criteria() == null || input.criteria().size() > 30) throw invalid("Informe até 30 critérios.");
        List<Criterion> criteria = input.criteria().stream().map(criterion -> {
            if (criterion == null || criterion.options() == null || criterion.options().size() > 8) {
                throw invalid("Cada critério aceita até oito opções.");
            }
            String label = text(criterion.label(), 240, "Informe o texto do critério.");
            List<Option> options = criterion.options().stream().map(option -> {
                if (option == null) throw invalid("Preencha a opção de resposta.");
                return new Option(text(option.label(), 120, "Informe o texto da opção."),
                    decimal(option.points(), new BigDecimal("999999.99"), "Informe pontos válidos com até duas casas decimais."));
            }).toList();
            return new Criterion(label, options);
        }).toList();
        return new ChecklistInput(title, criteria);
    }

    private static void validatePublication(List<Criterion> criteria) {
        if (criteria.isEmpty()) throw invalid("Adicione pelo menos um critério.");
        if (criteria.stream().anyMatch(criterion -> criterion.options().size() < 2)) {
            throw invalid("Cada critério precisa de pelo menos duas opções.");
        }
        if (criteria.stream().flatMap(criterion -> criterion.options().stream()).noneMatch(option -> option.points().signum() > 0)) {
            throw invalid("A pontuação máxima deve ser maior que zero.");
        }
    }

    private static List<Long> ids(List<Long> values, String message) {
        if (values == null || values.isEmpty() || values.size() > 500 || values.stream().anyMatch(id -> id == null || id <= 0)) {
            throw invalid(message);
        }
        return values.stream().distinct().toList();
    }

    private static void requirePreparation(Exam exam) {
        if (!"PREPARATION".equals(exam.status())) throw conflict("A prova já saiu da preparação.");
    }

    private static String text(String value, int maxLength, String message) {
        if (value == null || value.isBlank() || value.strip().length() > maxLength) throw invalid(message);
        return value.strip();
    }

    private static BigDecimal decimal(BigDecimal value, BigDecimal maximum, String message) {
        if (value == null || value.signum() < 0 || value.compareTo(maximum) > 0 || value.stripTrailingZeros().scale() > 2) {
            throw invalid(message);
        }
        return value;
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

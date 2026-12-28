package br.com.easyosce.management;

import java.math.BigDecimal;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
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
    private final CohortMembership membership;
    private final SecureRandom random = new SecureRandom();

    ExamManagement(JdbcClient db, ObjectMapper json, CohortMembership membership) {
        this.db = db;
        this.json = json;
        this.membership = membership;
    }

    record StudentInput(String name, String registration) {}
    record StudentRegistrationInput(String name, String registration, List<Long> cohortIds) {}
    record Student(long id, String name, String registration, String code) {}
    record RegisteredStudent(long id, String name, String registration, String code, List<Long> cohortIds) {}
    record Examiner(long id, String name) {}
    record Option(String label, BigDecimal points) {}
    record Criterion(String label, List<Option> options) {}
    record ChecklistInput(String title, List<Criterion> criteria) {}
    record Draft(long id, String title, List<Criterion> criteria, Long publishedVersionId) {}
    record Version(long id, String title, int version) {}
    record ExamInput(String title, List<Long> cohortIds) {}
    record Exam(long id, String title, String status) {}
    record ExamAssessmentSummary(int expected, int finalized, int absent, int cancelled) {}
    record LatestPublication(int version, OffsetDateTime publishedAt, OffsetDateTime revokedAt) {}
    record ConfiguredExam(long id, String title, String status, List<Long> cohortIds, int studentCount,
                          int stationCount, ExamAssessmentSummary assessments, LatestPublication latestPublication) {}
    record StationInput(String title, Long checklistId, BigDecimal weight, List<Long> examinerIds) {}
    record Station(long id, long examId, String title, long checklistId, BigDecimal weight, int examinerCount, int studentCount) {}
    record PublishedChecklist(long id, String title, int version, List<Criterion> criteria) {}
    record StationDetail(long id, String title, BigDecimal weight, int studentCount, PublishedChecklist checklist,
                         List<Examiner> examiners) {}
    private record StationConfiguration(String title, BigDecimal weight, int studentCount, long checklistId,
                                        String checklistTitle, int checklistVersion) {}
    record Overview(List<Student> students, List<Examiner> examiners, List<Draft> drafts,
                    List<Version> versions, List<ConfiguredExam> exams, List<Station> stations) {}

    private static final String CONFIGURED_EXAMS = """
        select e.id, e.title, e.status,
            array(select ec.cohort_id from exam_cohort ec
                where (ec.tenant_id, ec.exam_id) = (e.tenant_id, e.id) order by ec.cohort_id) as cohort_ids,
            case when e.status = 'PREPARATION' then (
                select count(distinct cs.student_id) from exam_cohort ec
                join cohort_student cs on (cs.tenant_id, cs.cohort_id) = (ec.tenant_id, ec.cohort_id)
                where (ec.tenant_id, ec.exam_id) = (e.tenant_id, e.id)
            ) else (
                select count(distinct ss.student_id) from station s
                join station_student ss on (ss.tenant_id, ss.station_id) = (s.tenant_id, s.id)
                where (s.tenant_id, s.exam_id) = (e.tenant_id, e.id)
            ) end as student_count,
            (select count(*) from station s
                where (s.tenant_id, s.exam_id) = (e.tenant_id, e.id)) as station_count,
            coalesce(summary.expected, 0) as expected_assessments,
            coalesce(summary.finalized, 0) as finalized_assessments,
            coalesce(summary.absent, 0) as absent_assessments,
            coalesce(summary.cancelled, 0) as cancelled_assessments,
            pub.version as latest_publication_version,
            pub.published_at as latest_publication_published_at,
            pub.revoked_at as latest_publication_revoked_at
        from exam e
        left join lateral (
            select
                count(*) as expected,
                count(*) filter (where a.finalized_at is not null) as finalized,
                count(*) filter (where a.finalized_at is null and o.kind = 'ABSENT') as absent,
                count(*) filter (where a.finalized_at is null and o.kind = 'CANCELLED') as cancelled
            from station s
            join station_student ss on (ss.tenant_id, ss.station_id) = (s.tenant_id, s.id)
            left join assessment a
                on (a.tenant_id, a.station_id, a.student_id) = (ss.tenant_id, ss.station_id, ss.student_id)
            left join station_student_occurrence o
                on (o.tenant_id, o.station_id, o.student_id) = (ss.tenant_id, ss.station_id, ss.student_id)
            where (s.tenant_id, s.exam_id) = (e.tenant_id, e.id)
        ) summary on true
        left join lateral (
            select p.version, p.published_at, p.revoked_at
            from exam_publication p
            where (p.tenant_id, p.exam_id) = (e.tenant_id, e.id)
            order by p.version desc
            limit 1
        ) pub on true
        where e.tenant_id = ?
        """;

    Overview overview(long tenant) {
        List<Station> stations = db.sql("""
            select s.id, s.exam_id, s.title, s.checklist_id, s.weight,
              (select count(*) from station_examiner a where (a.tenant_id, a.station_id) = (s.tenant_id, s.id))
                as examiner_count,
              (select count(*) from station_student a where (a.tenant_id, a.station_id) = (s.tenant_id, s.id))
                as student_count
            from station s where s.tenant_id = ? order by s.id
            """).param(tenant).query(Station.class).list();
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
            db.sql(CONFIGURED_EXAMS + " order by e.id desc").param(tenant).query(this::readConfiguredExam).list(),
            stations);
    }

    Student createStudent(long tenant, StudentInput input) {
        RegisteredStudent registered = createStudent(tenant,
            new StudentRegistrationInput(input == null ? null : input.name(), input == null ? null : input.registration(), List.of()));
        return new Student(registered.id(), registered.name(), registered.registration(), registered.code());
    }

    RegisteredStudent createStudent(long tenant, StudentRegistrationInput input) {
        String name = text(input == null ? null : input.name(), 120, "Informe o nome do estudante.");
        String registration = text(input == null ? null : input.registration(), 64, "Informe a matrícula.");
        List<Long> cohortIds = optionalIds(input == null ? null : input.cohortIds(), "Lista de turmas inválida.");
        List<Long> preparationExams = List.of();
        if (!cohortIds.isEmpty()) {
            membership.lockCohorts(tenant, cohortIds);
            preparationExams = membership.lockPreparationExams(tenant, cohortIds);
        }
        byte[] bytes = new byte[6];
        random.nextBytes(bytes);
        String code = HexFormat.of().withUpperCase().formatHex(bytes);
        Student student = db.sql("""
            insert into student (tenant_id, name, registration, identification_code) values (?, ?, ?, ?)
            on conflict (tenant_id, registration) do nothing
            returning id, name, registration, identification_code as code
            """).params(tenant, name, registration, code).query(Student.class).optional()
            .orElseThrow(() -> conflict("Já existe um estudante com essa matrícula."));
        if (!cohortIds.isEmpty()) {
            membership.addMembers(tenant, cohortIds, List.of(student.id()));
            membership.syncPreparationStations(tenant, preparationExams);
        }
        return new RegisteredStudent(student.id(), student.name(), student.registration(), student.code(), cohortIds);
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

    private record ValidatedExamInput(String title, List<Long> cohorts) {}

    ConfiguredExam createExam(long tenant, ExamInput input) {
        ValidatedExamInput validated = validateExamInput(tenant, input);
        long examId = db.sql("insert into exam (tenant_id, title, status) values (?, ?, 'PREPARATION') returning id")
            .params(tenant, validated.title()).query(Long.class).single();
        db.sql("""
            insert into exam_cohort (tenant_id, exam_id, cohort_id)
            select tenant_id, :exam, id from cohort where tenant_id = :tenant and id in (:ids)
            """).param("tenant", tenant).param("exam", examId).param("ids", validated.cohorts()).update();
        return configuredExam(tenant, examId);
    }

    ConfiguredExam updateExam(long tenant, long id, ExamInput input) {
        requirePreparation(examForUpdate(tenant, id));
        ValidatedExamInput validated = validateExamInput(tenant, input);
        db.sql("update exam set title = ? where tenant_id = ? and id = ?")
            .params(validated.title(), tenant, id).update();
        db.sql("delete from exam_cohort where tenant_id = ? and exam_id = ?")
            .params(tenant, id).update();
        db.sql("""
            insert into exam_cohort (tenant_id, exam_id, cohort_id)
            select tenant_id, :exam, id from cohort where tenant_id = :tenant and id in (:ids)
            """).param("tenant", tenant).param("exam", id).param("ids", validated.cohorts()).update();
        syncPreparationStationStudents(tenant, id);
        return configuredExam(tenant, id);
    }

    void deleteExam(long tenant, long id) {
        requirePreparation(examForUpdate(tenant, id));
        db.sql("""
            delete from station_student ss using station s
            where (ss.tenant_id, ss.station_id) = (s.tenant_id, s.id)
              and s.tenant_id = ? and s.exam_id = ?
            """).params(tenant, id).update();
        db.sql("""
            delete from station_examiner se using station s
            where (se.tenant_id, se.station_id) = (s.tenant_id, s.id)
              and s.tenant_id = ? and s.exam_id = ?
            """).params(tenant, id).update();
        db.sql("delete from station where tenant_id = ? and exam_id = ?")
            .params(tenant, id).update();
        db.sql("delete from exam_cohort where tenant_id = ? and exam_id = ?")
            .params(tenant, id).update();
        db.sql("delete from exam where tenant_id = ? and id = ?")
            .params(tenant, id).update();
    }

    private ValidatedExamInput validateExamInput(long tenant, ExamInput input) {
        String title = text(input == null ? null : input.title(), 150, "Informe o título da prova.");
        List<Long> cohorts = ids(input == null ? null : input.cohortIds(), "Selecione pelo menos uma turma válida.");
        List<Long> available = db.sql("""
            select id from cohort where tenant_id = :tenant and id in (:ids) order by id for no key update
            """).param("tenant", tenant).param("ids", cohorts).query(Long.class).list();
        if (available.size() != cohorts.size()) throw invalid("Há turma indisponível nesta instituição.");
        boolean hasEmptyCohort = db.sql("""
            select exists(select 1 from cohort c where c.tenant_id = :tenant and c.id in (:ids)
                and not exists(select 1 from cohort_student cs
                    where (cs.tenant_id, cs.cohort_id) = (c.tenant_id, c.id)))
            """).param("tenant", tenant).param("ids", cohorts).query(Boolean.class).single();
        if (hasEmptyCohort) throw invalid("Cada turma selecionada precisa ter pelo menos um estudante.");
        return new ValidatedExamInput(title, cohorts);
    }

    private void syncPreparationStationStudents(long tenant, long examId) {
        db.sql("""
            with target_stations as (
                select tenant_id, id, exam_id from station where tenant_id = :tenant and exam_id = :exam
            ), eligible as (
                select distinct s.id as station_id, cs.student_id from target_stations s
                join exam_cohort ec on (ec.tenant_id, ec.exam_id) = (s.tenant_id, s.exam_id)
                join cohort_student cs on (cs.tenant_id, cs.cohort_id) = (ec.tenant_id, ec.cohort_id)
            ), added as (
                insert into station_student (tenant_id, station_id, student_id)
                select :tenant, station_id, student_id from eligible on conflict do nothing
            )
            delete from station_student ss using target_stations s
            where (ss.tenant_id, ss.station_id) = (s.tenant_id, s.id)
              and not exists (
                  select 1 from eligible where (station_id, student_id) = (ss.station_id, ss.student_id)
              )
            """).param("tenant", tenant).param("exam", examId).update();
    }

    StationDetail stationDetail(long tenant, long examId, long stationId) {
        StationConfiguration station = db.sql("""
            select s.title, s.weight, v.id as checklist_id, v.title as checklist_title, v.version as checklist_version,
                case when e.status = 'PREPARATION' then (
                    select count(distinct cs.student_id) from exam_cohort ec
                    join cohort_student cs on (cs.tenant_id, cs.cohort_id) = (ec.tenant_id, ec.cohort_id)
                    where (ec.tenant_id, ec.exam_id) = (e.tenant_id, e.id)
                ) else (
                    select count(*) from station_student ss
                    where (ss.tenant_id, ss.station_id) = (s.tenant_id, s.id)
                ) end as student_count
            from station s
            join exam e on (e.tenant_id, e.id) = (s.tenant_id, s.exam_id)
            join checklist_version v on (v.tenant_id, v.id) = (s.tenant_id, s.checklist_id)
            where s.tenant_id = ? and s.exam_id = ? and s.id = ?
            """).params(tenant, examId, stationId).query(StationConfiguration.class).optional()
            .orElseThrow(() -> missing("Estação indisponível."));

        List<Examiner> examiners = db.sql("""
            select e.id, e.name from station_examiner se
            join examiner e on (e.tenant_id, e.id) = (se.tenant_id, se.examiner_id)
            where se.tenant_id = ? and se.station_id = ? order by e.name, e.id
            """).params(tenant, stationId).query(Examiner.class).list();
        PublishedChecklist checklist = new PublishedChecklist(station.checklistId(), station.checklistTitle(),
            station.checklistVersion(), publishedCriteria(tenant, station.checklistId()));
        return new StationDetail(stationId, station.title(), station.weight(), station.studentCount(), checklist, examiners);
    }

    private List<Criterion> publishedCriteria(long tenant, long checklistId) {
        return db.sql("""
            select c.position, c.label, o.option_id, o.label as option_label, o.points from criterion c
            left join criterion_option o
                on (o.tenant_id, o.checklist_id, o.position) = (c.tenant_id, c.checklist_id, c.position)
            where c.tenant_id = ? and c.checklist_id = ? order by c.position, o.option_id
            """).params(tenant, checklistId).query(rows -> {
                var criteria = new LinkedHashMap<Integer, Criterion>();
                while (rows.next()) {
                    int position = rows.getInt("position");
                    Criterion criterion = criteria.get(position);
                    if (criterion == null) {
                        criterion = new Criterion(rows.getString("label"), new ArrayList<>());
                        criteria.put(position, criterion);
                    }
                    if (rows.getObject("option_id") != null) {
                        criterion.options().add(new Option(rows.getString("option_label"), rows.getBigDecimal("points")));
                    }
                }
                return List.copyOf(criteria.values());
            });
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
        var availableExaminers = activeExaminers(tenant).stream().map(Examiner::id).toList();
        if (!new HashSet<>(availableExaminers).containsAll(examiners)) throw invalid("Há avaliador indisponível nesta instituição.");
        long station = db.sql("""
            insert into station (tenant_id, exam_id, checklist_id, title, calculation_rule, weight)
            values (?, ?, ?, ?, 'NORMALIZED_10_V1', ?) returning id
            """).params(tenant, examId, input.checklistId(), title, weight).query(Long.class).single();
        for (long id : examiners) db.sql("insert into station_examiner values (?, ?, ?)").params(tenant, station, id).update();
        int studentCount = db.sql("""
            insert into station_student (tenant_id, station_id, student_id)
            select distinct ec.tenant_id, :station, cs.student_id from exam_cohort ec
            join cohort_student cs on (cs.tenant_id, cs.cohort_id) = (ec.tenant_id, ec.cohort_id)
            where ec.tenant_id = :tenant and ec.exam_id = :exam
            """).param("station", station).param("tenant", tenant).param("exam", examId).update();
        return new Station(station, examId, title, input.checklistId(), weight, examiners.size(), studentCount);
    }

    ConfiguredExam open(long tenant, long id, UUID actor) {
        Exam exam = examForUpdate(tenant, id);
        if ("OPEN".equals(exam.status())) return configuredExam(tenant, id);
        requirePreparation(exam);
        if (!exists("select exists(select 1 from station where tenant_id = ? and exam_id = ?)", tenant, id)) {
            throw invalid("Adicione uma estação antes de abrir a prova.");
        }
        if (configuredExam(tenant, id).studentCount() == 0) {
            throw invalid("A prova precisa de pelo menos um estudante elegível nas turmas vinculadas.");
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
        db.sql("update exam set status = 'OPEN' where tenant_id = ? and id = ?").params(tenant, id).update();
        db.sql("""
            insert into audit_log (tenant_id, event_type, actor_account_id, exam_id, details)
            values (?, 'EXAM_OPENED', ?, ?, '{}'::jsonb)
            """).params(tenant, actor, id).update();
        return configuredExam(tenant, id);
    }

    private ConfiguredExam configuredExam(long tenant, long id) {
        return db.sql(CONFIGURED_EXAMS + " and e.id = ?").params(tenant, id).query(this::readConfiguredExam).single();
    }

    private ConfiguredExam readConfiguredExam(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        Integer latestVersion = row.getObject("latest_publication_version", Integer.class);
        LatestPublication latestPublication = latestVersion == null ? null : new LatestPublication(
            latestVersion,
            row.getObject("latest_publication_published_at", OffsetDateTime.class),
            row.getObject("latest_publication_revoked_at", OffsetDateTime.class)
        );
        return new ConfiguredExam(
            row.getLong("id"),
            row.getString("title"),
            row.getString("status"),
            List.of((Long[]) row.getArray("cohort_ids").getArray()),
            row.getInt("student_count"),
            row.getInt("station_count"),
            new ExamAssessmentSummary(
                row.getInt("expected_assessments"),
                row.getInt("finalized_assessments"),
                row.getInt("absent_assessments"),
                row.getInt("cancelled_assessments")
            ),
            latestPublication
        );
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
                    ChecklistRules.storedPoints(decimal(option.points(), new BigDecimal("999999.99"),
                        "Informe pontos válidos com até duas casas decimais.")));
            }).toList();
            return new Criterion(label, options);
        }).toList();
        ChecklistRules.requireDistinctPoints(criteria);
        return new ChecklistInput(title, criteria);
    }

    private static void validatePublication(List<Criterion> criteria) {
        if (criteria.isEmpty()) throw invalid("Adicione pelo menos um critério.");
        if (criteria.stream().anyMatch(criterion -> criterion.options().size() < 2)) {
            throw invalid("Cada critério precisa de pelo menos duas opções.");
        }
        ChecklistRules.requireDistinctPoints(criteria);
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

    private static List<Long> optionalIds(List<Long> values, String message) {
        if (values == null || values.isEmpty()) return List.of();
        if (values.size() > 500 || values.stream().anyMatch(id -> id == null || id <= 0)) {
            throw invalid(message);
        }
        return values.stream().distinct().sorted().toList();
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

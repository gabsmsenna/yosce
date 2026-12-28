package br.com.easyosce.management;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import br.com.easyosce.auth.InstitutionAccess;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Supplier;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.ObjectMapper;

@Testcontainers
class CohortAndStudentRegistrationTest {
    @Container
    static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17-alpine");

    private static JdbcClient db;
    private static TransactionTemplate transactions;
    private static InstitutionAccess access;
    private static ExamManagement management;
    private static ExamManagementController controller;
    private static CohortManagement cohorts;
    private static ObjectMapper json;

    private static final long TENANT_A = 1L;
    private static final long TENANT_B = 2L;
    private static final UUID ACTOR_A = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID ACTOR_B = UUID.fromString("22222222-2222-2222-2222-222222222222");

    @BeforeAll
    static void startDatabase() {
        PGSimpleDataSource dataSource = new PGSimpleDataSource();
        dataSource.setURL(postgres.getJdbcUrl());
        dataSource.setUser(postgres.getUsername());
        dataSource.setPassword(postgres.getPassword());

        Flyway.configure()
            .dataSource(dataSource)
            .locations("classpath:db/migration")
            .load()
            .migrate();

        db = JdbcClient.create(dataSource);
        transactions = new TransactionTemplate(new DataSourceTransactionManager(dataSource));
        access = new InstitutionAccess(db) {
            @Override
            public <T> T coordinate(Jwt jwt, long tenant, Supplier<T> work) {
                return transactions.execute(status -> {
                    db.sql("select set_config('osce.tenant_id', ?, true)")
                        .param(Long.toString(tenant)).query(String.class).single();
                    db.sql("select set_config('osce.coordinator', 'true', true)")
                        .query(String.class).single();
                    return work.get();
                });
            }

            @Override
            public <T> T coordinate(Jwt jwt, long tenant, Function<UUID, T> work) {
                return coordinate(jwt, tenant, () -> work.apply(tenant == TENANT_A ? ACTOR_A : ACTOR_B));
            }
        };
        json = new ObjectMapper();
        CohortMembership membership = new CohortMembership(db);
        management = new ExamManagement(db, json, membership);
        controller = new ExamManagementController(access, management);
        cohorts = new CohortManagement(access, db, membership);
    }

    @BeforeEach
    void resetFixtures() {
        db.sql("""
            truncate table
                audit_log,
                exam_publication,
                assessment_rectification,
                station_student_occurrence,
                assessment_answer,
                assessment,
                station_student,
                station_examiner,
                exam_cohort,
                station,
                exam,
                checklist_draft,
                criterion_option,
                criterion,
                checklist_version,
                cohort_student,
                cohort,
                student,
                evaluator_membership,
                examiner,
                evaluator_account,
                institution
            cascade
            """).update();

        db.sql("insert into institution (id, name) values (?, 'Instituicao A'), (?, 'Instituicao B')")
            .params(TENANT_A, TENANT_B).update();
        db.sql("""
            insert into evaluator_account (id, email, password_hash, active) values
                (?, 'coord-a@example.test', 'hash', true),
                (?, 'coord-b@example.test', 'hash', true)
            """).params(ACTOR_A, ACTOR_B).update();
        db.sql("insert into examiner (tenant_id, id, name) values (?, 1, 'Examinador A'), (?, 1, 'Examinador B')")
            .params(TENANT_A, TENANT_B).update();
        db.sql("""
            insert into evaluator_membership (account_id, tenant_id, examiner_id, active) values
                (?, ?, 1, true),
                (?, ?, 1, true)
            """).params(ACTOR_A, TENANT_A, ACTOR_B, TENANT_B).update();
    }

    @Test
    void cohortMembershipRoutesSyncPreparationStationsAndLeaveOpenExamsUntouched() {
        long checklistId = publishChecklist(TENANT_A, "Checklist");
        long s1 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Ana", "MAT-1")).id();
        long s2 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Bruno", "MAT-2")).id();
        long s3 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Carla", "MAT-3")).id();
        long s4 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Diego", "MAT-4")).id();

        CohortManagement.Cohort cohort = cohorts.create(null, TENANT_A,
            new CohortManagement.Input("Turma A", "2026.2", 6, "T-A", null, null, null, List.of(s1)));

        long prepExam = management.createExam(TENANT_A, new ExamManagement.ExamInput("Prova Preparacao", List.of(cohort.id()))).id();
        long prepStation = management.addStation(TENANT_A, prepExam,
            new ExamManagement.StationInput("Estacao Prep", checklistId, BigDecimal.ONE, List.of(1L))).id();

        long openExam = management.createExam(TENANT_A, new ExamManagement.ExamInput("Prova Aberta", List.of(cohort.id()))).id();
        long openStation = management.addStation(TENANT_A, openExam,
            new ExamManagement.StationInput("Estacao Aberta", checklistId, BigDecimal.ONE, List.of(1L))).id();
        management.open(TENANT_A, openExam, ACTOR_A);

        assertEquals(List.of(s1), stationStudents(TENANT_A, prepStation));
        assertEquals(List.of(s1), stationStudents(TENANT_A, openStation));

        // Batch add (POST /cohorts/{id}/students)
        CohortManagement.Cohort afterBatch = cohorts.addStudents(null, TENANT_A, cohort.id(),
            new CohortManagement.StudentBatchInput(List.of(s2, s3)));
        assertEquals(List.of(s1, s2, s3), afterBatch.studentIds());
        assertEquals(List.of(s1, s2, s3), stationStudents(TENANT_A, prepStation));
        assertEquals(List.of(s1), stationStudents(TENANT_A, openStation));

        // Single add (POST /cohorts/{id}/students/{studentId})
        CohortManagement.Cohort afterSingle = cohorts.addStudent(null, TENANT_A, cohort.id(), s4);
        assertEquals(List.of(s1, s2, s3, s4), afterSingle.studentIds());
        assertEquals(List.of(s1, s2, s3, s4), stationStudents(TENANT_A, prepStation));
        assertEquals(List.of(s1), stationStudents(TENANT_A, openStation));

        // Remove (DELETE /cohorts/{id}/students/{studentId})
        CohortManagement.Cohort afterRemove = cohorts.removeStudent(null, TENANT_A, cohort.id(), s2);
        assertEquals(List.of(s1, s3, s4), afterRemove.studentIds());
        assertEquals(List.of(s1, s3, s4), stationStudents(TENANT_A, prepStation));
        assertEquals(List.of(s1), stationStudents(TENANT_A, openStation));

        // Replace (PUT /cohorts/{id})
        CohortManagement.Cohort afterReplace = cohorts.replace(null, TENANT_A, cohort.id(),
            new CohortManagement.Input("Turma A", "2026.2", 6, "T-A", null, null, null, List.of(s1, s4)));
        assertEquals(List.of(s1, s4), afterReplace.studentIds());
        assertEquals(List.of(s1, s4), stationStudents(TENANT_A, prepStation));
        assertEquals(List.of(s1), stationStudents(TENANT_A, openStation));

        // Missing cohort still returns 404
        ResponseStatusException missing = assertThrows(ResponseStatusException.class,
            () -> cohorts.addStudent(null, TENANT_A, 99999L, s1));
        assertEquals(HttpStatus.NOT_FOUND, missing.getStatusCode());
    }

    @Test
    void registersStudentWithoutCohortsWhenCohortIdsOmittedOrEmpty() {
        ExamManagement.RegisteredStudent withNull = controller.student(null, TENANT_A,
            new ExamManagement.StudentRegistrationInput("Ana", "MAT-NULL", null));
        ExamManagement.RegisteredStudent withEmpty = controller.student(null, TENANT_A,
            new ExamManagement.StudentRegistrationInput("Bruno", "MAT-EMPTY", List.of()));

        assertEquals(List.of(), withNull.cohortIds());
        assertEquals(List.of(), withEmpty.cohortIds());
        assertEquals(List.of(), studentCohorts(TENANT_A, withNull.id()));
        assertEquals(List.of(), studentCohorts(TENANT_A, withEmpty.id()));
    }

    @Test
    void registersStudentLinkedToOneOrMultipleCohortsWithDeduplicationAndOrdering() {
        CohortManagement.Cohort c1 = cohorts.create(null, TENANT_A,
            new CohortManagement.Input("Turma 1", "2026.2", 6, null, null, null, null, List.of()));
        CohortManagement.Cohort c2 = cohorts.create(null, TENANT_A,
            new CohortManagement.Input("Turma 2", "2026.2", 7, null, null, null, null, List.of()));

        ExamManagement.RegisteredStudent one = controller.student(null, TENANT_A,
            new ExamManagement.StudentRegistrationInput("Ana", "MAT-ONE", List.of(c1.id())));
        assertEquals(List.of(c1.id()), one.cohortIds());
        assertEquals(List.of(c1.id()), studentCohorts(TENANT_A, one.id()));

        ExamManagement.RegisteredStudent two = controller.student(null, TENANT_A,
            new ExamManagement.StudentRegistrationInput("Bruno", "MAT-TWO", List.of(c2.id(), c1.id(), c2.id())));
        assertEquals(List.of(c1.id(), c2.id()), two.cohortIds());
        assertEquals(List.of(c1.id(), c2.id()), studentCohorts(TENANT_A, two.id()));

        ResponseStatusException nonPositive = assertThrows(ResponseStatusException.class,
            () -> controller.student(null, TENANT_A,
                new ExamManagement.StudentRegistrationInput("Carla", "MAT-BAD-0", List.of(0L))));
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, nonPositive.getStatusCode());

        List<Long> withNullItem = java.util.Arrays.asList(c1.id(), null);
        ResponseStatusException nullItem = assertThrows(ResponseStatusException.class,
            () -> controller.student(null, TENANT_A,
                new ExamManagement.StudentRegistrationInput("Carla", "MAT-BAD-N", withNullItem)));
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, nullItem.getStatusCode());

        assertEquals(2L, studentCount(TENANT_A));
    }

    @Test
    void rejectsMissingOrCrossTenantCohortAtomicallyWithoutCreatingOrphanStudent() {
        CohortManagement.Cohort cohortA = cohorts.create(null, TENANT_A,
            new CohortManagement.Input("Turma A", "2026.2", 6, null, null, null, null, List.of()));
        CohortManagement.Cohort cohortB = cohorts.create(null, TENANT_B,
            new CohortManagement.Input("Turma B", "2026.2", 6, null, null, null, null, List.of()));

        ResponseStatusException missing = assertThrows(ResponseStatusException.class,
            () -> controller.student(null, TENANT_A,
                new ExamManagement.StudentRegistrationInput("Ana", "MAT-MISS", List.of(99999L))));
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, missing.getStatusCode());
        assertEquals("Há turma indisponível nesta instituição.", missing.getReason());

        ResponseStatusException crossTenant = assertThrows(ResponseStatusException.class,
            () -> controller.student(null, TENANT_A,
                new ExamManagement.StudentRegistrationInput("Bruno", "MAT-CROSS", List.of(cohortB.id()))));
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, crossTenant.getStatusCode());
        assertEquals("Há turma indisponível nesta instituição.", crossTenant.getReason());

        ResponseStatusException partialInvalid = assertThrows(ResponseStatusException.class,
            () -> controller.student(null, TENANT_A,
                new ExamManagement.StudentRegistrationInput("Carla", "MAT-MIX", List.of(cohortA.id(), cohortB.id()))));
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, partialInvalid.getStatusCode());

        assertEquals(0L, studentCount(TENANT_A));
        assertEquals(0L, cohortMemberCount(TENANT_A));
    }

    @Test
    void rejectsDuplicateRegistrationWithoutCreatingCohortLink() {
        CohortManagement.Cohort cohort = cohorts.create(null, TENANT_A,
            new CohortManagement.Input("Turma A", "2026.2", 6, null, null, null, null, List.of()));
        controller.student(null, TENANT_A,
            new ExamManagement.StudentRegistrationInput("Ana", "MAT-DUP", List.of()));

        ResponseStatusException duplicate = assertThrows(ResponseStatusException.class,
            () -> controller.student(null, TENANT_A,
                new ExamManagement.StudentRegistrationInput("Outra Ana", "MAT-DUP", List.of(cohort.id()))));
        assertEquals(HttpStatus.CONFLICT, duplicate.getStatusCode());
        assertEquals(0L, cohortMemberCount(TENANT_A));
    }

    @Test
    void syncsPreparationStationsAndLeavesOpenExamsUntouchedOnStudentRegistration() {
        long checklistId = publishChecklist(TENANT_A, "Checklist");
        long initial = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Ana", "MAT-1")).id();
        CohortManagement.Cohort cohort = cohorts.create(null, TENANT_A,
            new CohortManagement.Input("Turma A", "2026.2", 6, null, null, null, null, List.of(initial)));

        long prepExam = management.createExam(TENANT_A, new ExamManagement.ExamInput("Prova Prep", List.of(cohort.id()))).id();
        long prepStation = management.addStation(TENANT_A, prepExam,
            new ExamManagement.StationInput("Estacao Prep", checklistId, BigDecimal.ONE, List.of(1L))).id();

        long openExam = management.createExam(TENANT_A, new ExamManagement.ExamInput("Prova Aberta", List.of(cohort.id()))).id();
        long openStation = management.addStation(TENANT_A, openExam,
            new ExamManagement.StationInput("Estacao Aberta", checklistId, BigDecimal.ONE, List.of(1L))).id();
        management.open(TENANT_A, openExam, ACTOR_A);

        ExamManagement.RegisteredStudent newcomer = controller.student(null, TENANT_A,
            new ExamManagement.StudentRegistrationInput("Bruno", "MAT-2", List.of(cohort.id())));

        assertEquals(List.of(initial, newcomer.id()), stationStudents(TENANT_A, prepStation));
        assertEquals(List.of(initial), stationStudents(TENANT_A, openStation));
    }

    @Test
    void updateStudentDoesNotModifyCohortMemberships() {
        CohortManagement.Cohort c1 = cohorts.create(null, TENANT_A,
            new CohortManagement.Input("Turma 1", "2026.2", 6, null, null, null, null, List.of()));
        CohortManagement.Cohort c2 = cohorts.create(null, TENANT_A,
            new CohortManagement.Input("Turma 2", "2026.2", 7, null, null, null, null, List.of()));
        ExamManagement.RegisteredStudent created = controller.student(null, TENANT_A,
            new ExamManagement.StudentRegistrationInput("Ana", "MAT-1", List.of(c1.id())));

        ExamManagement.StudentInput input = json.readValue(
            "{\"name\":\"Ana Maria\",\"registration\":\"MAT-1\",\"cohortIds\":[" + c2.id() + "]}",
            ExamManagement.StudentInput.class);
        ExamManagement.Student updated = controller.updateStudent(null, TENANT_A, created.id(), input);

        assertEquals("Ana Maria", updated.name());
        assertEquals(List.of(c1.id()), studentCohorts(TENANT_A, created.id()));
    }

    private static long publishChecklist(long tenant, String title) {
        var draft = management.createDraft(tenant, new ExamManagement.ChecklistInput(title, List.of(
            new ExamManagement.Criterion("Criterio 1", List.of(
                new ExamManagement.Option("Nao realizou", BigDecimal.ZERO),
                new ExamManagement.Option("Realizou", new BigDecimal("10"))
            ))
        )));
        return management.publish(tenant, draft.id()).publishedVersionId();
    }

    private static List<Long> stationStudents(long tenant, long stationId) {
        return db.sql("""
            select student_id from station_student where tenant_id = ? and station_id = ? order by student_id
            """).params(tenant, stationId).query(Long.class).list();
    }

    private static List<Long> studentCohorts(long tenant, long studentId) {
        return db.sql("""
            select cohort_id from cohort_student where tenant_id = ? and student_id = ? order by cohort_id
            """).params(tenant, studentId).query(Long.class).list();
    }

    private static long studentCount(long tenant) {
        return db.sql("select count(*) from student where tenant_id = ?").param(tenant).query(Long.class).single();
    }

    private static long cohortMemberCount(long tenant) {
        return db.sql("select count(*) from cohort_student where tenant_id = ?").param(tenant).query(Long.class).single();
    }
}

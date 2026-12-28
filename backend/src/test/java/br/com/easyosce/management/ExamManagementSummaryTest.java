package br.com.easyosce.management;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.ObjectMapper;

@Testcontainers
class ExamManagementSummaryTest {
    @Container
    static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17-alpine");

    private static JdbcClient db;
    private static TransactionTemplate transactions;
    private static ExamManagement management;
    private static ExamResultsService resultsService;
    private static ExamReportsService reports;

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
        ObjectMapper json = new ObjectMapper();
        management = new ExamManagement(db, json, new CohortMembership(db));
        resultsService = new ExamResultsService(db, json);
        reports = new ExamReportsService(db, resultsService, json);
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
    void summarizesPreparationOpenClosedPublishedAndRectifiedExamsWithParity() {
        long checklistId = publishChecklist(TENANT_A, "Checklist Clinico");
        long s1 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Ana", "MAT-1")).id();
        long s2 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Bruno", "MAT-2")).id();
        long s3 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Carla", "MAT-3")).id();
        long s4 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Diego", "MAT-4")).id();
        long cohortId = createCohort(TENANT_A, "Turma A", List.of(s1, s2, s3, s4));

        // 1. PREPARATION with 0 stations via createExam (POST /exams)
        ExamManagement.ConfiguredExam created = management.createExam(
            TENANT_A, new ExamManagement.ExamInput("Prova OSCE 1", List.of(cohortId))
        );
        assertEquals("PREPARATION", created.status());
        assertEquals(4, created.studentCount());
        assertEquals(0, created.stationCount());
        assertEquals(new ExamManagement.ExamAssessmentSummary(0, 0, 0, 0), created.assessments());
        assertNull(created.latestPublication());
        assertParityWithBuildResults(TENANT_A, created);

        // Add 2 stations while still in PREPARATION
        ExamManagement.Station st1 = management.addStation(TENANT_A, created.id(),
            new ExamManagement.StationInput("Estacao 1", checklistId, new BigDecimal("2"), List.of(1L)));
        ExamManagement.Station st2 = management.addStation(TENANT_A, created.id(),
            new ExamManagement.StationInput("Estacao 2", checklistId, new BigDecimal("1"), List.of(1L)));

        ExamManagement.ConfiguredExam prepWithStations = findExamInOverview(TENANT_A, created.id());
        assertEquals("PREPARATION", prepWithStations.status());
        assertEquals(2, prepWithStations.stationCount());
        assertEquals(new ExamManagement.ExamAssessmentSummary(8, 0, 0, 0), prepWithStations.assessments());
        assertNull(prepWithStations.latestPublication());
        assertParityWithBuildResults(TENANT_A, prepWithStations);

        // 2. OPEN via open (PUT /exams/{id}/opening)
        ExamManagement.ConfiguredExam opened = management.open(TENANT_A, created.id(), ACTOR_A);
        assertEquals("OPEN", opened.status());
        assertEquals(4, opened.studentCount());
        assertEquals(2, opened.stationCount());
        assertEquals(new ExamManagement.ExamAssessmentSummary(8, 0, 0, 0), opened.assessments());
        assertNull(opened.latestPublication());
        assertParityWithBuildResults(TENANT_A, opened);

        // Record assessments in every state:
        // - s1: st1 finalized, st2 finalized (2 finalized)
        // - s2: st1 draft only, st2 pending (1 draft, 1 pending -> neither counted in finalized/absent/cancelled)
        // - s3: st1 finalized, st2 absent (1 finalized, 1 absent)
        // - s4: st1 draft + cancelled occurrence (occurrence takes precedence over draft -> 1 cancelled), st2 pending
        insertAssessment(TENANT_A, st1.id(), s1, 1L, checklistId, true, new BigDecimal("7.00"), 2);
        insertAssessment(TENANT_A, st2.id(), s1, 1L, checklistId, true, new BigDecimal("10.00"), 3);
        insertAssessment(TENANT_A, st1.id(), s2, 1L, checklistId, false, null, 2);
        insertAssessment(TENANT_A, st1.id(), s3, 1L, checklistId, true, new BigDecimal("10.00"), 3);
        resultsService.recordOccurrence(TENANT_A, created.id(), st2.id(), s3,
            new ExamResultsService.OccurrenceInput("ABSENT", "Faltou"), ACTOR_A);
        insertAssessment(TENANT_A, st1.id(), s4, 1L, checklistId, false, null, 1);
        resultsService.recordOccurrence(TENANT_A, created.id(), st1.id(), s4,
            new ExamResultsService.OccurrenceInput("CANCELLED", "Estacao cancelada"), ACTOR_A);

        ExamManagement.ConfiguredExam openInProgress = findExamInOverview(TENANT_A, created.id());
        assertEquals("OPEN", openInProgress.status());
        assertEquals(2, openInProgress.stationCount());
        assertEquals(new ExamManagement.ExamAssessmentSummary(8, 3, 1, 1), openInProgress.assessments());
        assertNull(openInProgress.latestPublication());
        assertParityWithBuildResults(TENANT_A, openInProgress);

        // 3. CLOSED
        resultsService.closeExam(TENANT_A, created.id(), ACTOR_A);
        ExamManagement.ConfiguredExam closed = findExamInOverview(TENANT_A, created.id());
        assertEquals("CLOSED", closed.status());
        assertEquals(new ExamManagement.ExamAssessmentSummary(8, 3, 1, 1), closed.assessments());
        assertNull(closed.latestPublication());
        assertParityWithBuildResults(TENANT_A, closed);

        // 4. PUBLISHED (v1)
        resultsService.publishExam(TENANT_A, created.id(), ACTOR_A);
        ExamManagement.ConfiguredExam publishedV1 = findExamInOverview(TENANT_A, created.id());
        assertEquals("PUBLISHED", publishedV1.status());
        assertEquals(new ExamManagement.ExamAssessmentSummary(8, 3, 1, 1), publishedV1.assessments());
        assertNotNull(publishedV1.latestPublication());
        assertEquals(1, publishedV1.latestPublication().version());
        assertNotNull(publishedV1.latestPublication().publishedAt());
        assertNull(publishedV1.latestPublication().revokedAt());
        assertParityWithBuildResults(TENANT_A, publishedV1);

        // 5. Rectified after publication -> returns to CLOSED with latestPublication.revokedAt != null
        resultsService.rectifyAssessment(TENANT_A, created.id(), st1.id(), s1,
            new ExamResultsService.RectificationInput(Map.of(1, 3), "Revisao de nota"), ACTOR_A);
        ExamManagement.ConfiguredExam rectified = findExamInOverview(TENANT_A, created.id());
        assertEquals("CLOSED", rectified.status());
        assertEquals(new ExamManagement.ExamAssessmentSummary(8, 3, 1, 1), rectified.assessments());
        assertNotNull(rectified.latestPublication());
        assertEquals(1, rectified.latestPublication().version());
        assertNotNull(rectified.latestPublication().publishedAt());
        assertNotNull(rectified.latestPublication().revokedAt());
        assertParityWithBuildResults(TENANT_A, rectified);

        // 6. Republished (v2) -> latestPublication must be version 2 with revokedAt == null
        resultsService.publishExam(TENANT_A, created.id(), ACTOR_A);
        ExamManagement.ConfiguredExam publishedV2 = findExamInOverview(TENANT_A, created.id());
        assertEquals("PUBLISHED", publishedV2.status());
        assertNotNull(publishedV2.latestPublication());
        assertEquals(2, publishedV2.latestPublication().version());
        assertNotNull(publishedV2.latestPublication().publishedAt());
        assertNull(publishedV2.latestPublication().revokedAt());
        assertTrue(!publishedV2.latestPublication().publishedAt().isBefore(publishedV1.latestPublication().publishedAt()));
        assertParityWithBuildResults(TENANT_A, publishedV2);
    }

    @Test
    void isolatesStationCountAssessmentsAndLatestPublicationByTenantEvenWithCollidingIds() {
        // Insert colliding exam_id=500, station_id=600, student_id=700, checklist_id=800 in both tenants.
        // Because tests connect as the table owner (bypassing RLS), any missing tenant_id filter in SQL
        // will immediately leak counts or publication metadata across tenants.
        db.sql("""
            insert into checklist_version (tenant_id, id, title, version) values
                (?, 800, 'Checklist A', 1),
                (?, 800, 'Checklist B', 1)
            """).params(TENANT_A, TENANT_B).update();
        db.sql("""
            insert into student (tenant_id, id, registration, name, identification_code) values
                (?, 700, 'A-700', 'Estudante A', 'CODE-A-700'),
                (?, 700, 'B-700', 'Estudante B1', 'CODE-B-700'),
                (?, 701, 'B-701', 'Estudante B2', 'CODE-B-701')
            """).params(TENANT_A, TENANT_B, TENANT_B).update();
        db.sql("""
            insert into exam (tenant_id, id, title, status) values
                (?, 500, 'Prova A', 'OPEN'),
                (?, 500, 'Prova B', 'PUBLISHED')
            """).params(TENANT_A, TENANT_B).update();
        db.sql("""
            insert into station (tenant_id, id, exam_id, checklist_id, title, calculation_rule, weight) values
                (?, 600, 500, 800, 'Estacao A1', 'NORMALIZED_10_V1', 1),
                (?, 600, 500, 800, 'Estacao B1', 'NORMALIZED_10_V1', 1),
                (?, 601, 500, 800, 'Estacao B2', 'NORMALIZED_10_V1', 1)
            """).params(TENANT_A, TENANT_B, TENANT_B).update();
        db.sql("""
            insert into station_examiner (tenant_id, station_id, examiner_id) values
                (?, 600, 1),
                (?, 600, 1),
                (?, 601, 1)
            """).params(TENANT_A, TENANT_B, TENANT_B).update();
        db.sql("""
            insert into station_student (tenant_id, station_id, student_id) values
                (?, 600, 700),
                (?, 600, 700),
                (?, 600, 701),
                (?, 601, 700),
                (?, 601, 701)
            """).params(TENANT_A, TENANT_B, TENANT_B, TENANT_B, TENANT_B).update();
        // Tenant B has finalized, absent, cancelled, and a publication; Tenant A has only 1 pending assessment and no publication.
        db.sql("""
            insert into assessment (tenant_id, station_id, student_id, examiner_id, checklist_id, finalized_at, score)
            values (?, 600, 700, 1, 800, current_timestamp, 9.00)
            """).param(TENANT_B).update();
        db.sql("""
            insert into station_student_occurrence (tenant_id, station_id, student_id, kind, reason, recorded_by) values
                (?, 600, 701, 'ABSENT', 'Faltou', ?),
                (?, 601, 700, 'CANCELLED', 'Cancelada', ?)
            """).params(TENANT_B, ACTOR_B, TENANT_B, ACTOR_B).update();
        db.sql("""
            insert into exam_publication (tenant_id, exam_id, version, published_by, snapshot)
            values (?, 500, 3, ?, '[]'::jsonb)
            """).params(TENANT_B, ACTOR_B).update();

        ExamManagement.ConfiguredExam examA = findExamInOverview(TENANT_A, 500L);
        assertEquals(1, examA.stationCount());
        assertEquals(1, examA.studentCount());
        assertEquals(new ExamManagement.ExamAssessmentSummary(1, 0, 0, 0), examA.assessments());
        assertNull(examA.latestPublication());
        assertParityWithBuildResults(TENANT_A, examA);

        ExamManagement.ConfiguredExam examB = findExamInOverview(TENANT_B, 500L);
        assertEquals(2, examB.stationCount());
        assertEquals(2, examB.studentCount());
        assertEquals(new ExamManagement.ExamAssessmentSummary(4, 1, 1, 1), examB.assessments());
        assertNotNull(examB.latestPublication());
        assertEquals(3, examB.latestPublication().version());
        assertNull(examB.latestPublication().revokedAt());
        assertParityWithBuildResults(TENANT_B, examB);
    }

    @Test
    void worksUnderRuntimeRoleWithRowLevelSecurityAndSerializesExpectedContractFields() {
        long checklistId = publishChecklist(TENANT_A, "Checklist RLS");
        long s1 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Eva", "MAT-RLS-1")).id();
        long cohortId = createCohort(TENANT_A, "Turma RLS", List.of(s1));
        ExamManagement.ConfiguredExam created = management.createExam(
            TENANT_A, new ExamManagement.ExamInput("Prova RLS", List.of(cohortId))
        );
        management.addStation(TENANT_A, created.id(),
            new ExamManagement.StationInput("Estacao RLS", checklistId, BigDecimal.ONE, List.of(1L)));
        ExamManagement.ConfiguredExam opened = management.open(TENANT_A, created.id(), ACTOR_A);
        ExamManagement.ConfiguredExam reopened = management.open(TENANT_A, created.id(), ACTOR_A);
        assertEquals(opened, reopened);

        transactions.executeWithoutResult(status -> {
            db.sql("set local role easyosce_runtime").update();
            db.sql("select set_config('osce.tenant_id', ?, true)").param(String.valueOf(TENANT_A)).query(String.class).single();
            db.sql("select set_config('osce.coordinator', 'true', true)").query(String.class).single();

            ExamManagement.ConfiguredExam fromRuntime = findExamInOverview(TENANT_A, created.id());
            assertEquals(1, fromRuntime.stationCount());
            assertEquals(new ExamManagement.ExamAssessmentSummary(1, 0, 0, 0), fromRuntime.assessments());
            assertNull(fromRuntime.latestPublication());

            var serialized = new ObjectMapper().readTree(new ObjectMapper().writeValueAsString(fromRuntime));
            assertEquals(1, serialized.get("stationCount").asInt());
            assertEquals(1, serialized.get("assessments").get("expected").asInt());
            assertEquals(0, serialized.get("assessments").get("finalized").asInt());
            assertEquals(0, serialized.get("assessments").get("absent").asInt());
            assertEquals(0, serialized.get("assessments").get("cancelled").asInt());
            assertTrue(serialized.get("latestPublication").isNull());
            status.setRollbackOnly();
        });
    }

    @Test
    void stationDetailsCountCurrentStudentsOnceAndRequireMatchingTenantAndExam() {
        long checklistId = publishChecklist(TENANT_A, "Checklist da estação");
        long firstStudent = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Ana", "MAT-1")).id();
        long secondStudent = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Eva", "MAT-2")).id();
        long firstCohort = createCohort(TENANT_A, "Turma A", List.of(firstStudent));
        long secondCohort = createCohort(TENANT_A, "Turma B", List.of(firstStudent));
        long exam = management.createExam(TENANT_A, new ExamManagement.ExamInput("Prova", List.of(firstCohort, secondCohort))).id();
        var station = management.addStation(TENANT_A, exam,
            new ExamManagement.StationInput("Anamnese", checklistId, new BigDecimal("1.50"), List.of(1L)));
        assertEquals(1, station.studentCount());
        db.sql("insert into cohort_student (tenant_id, cohort_id, student_id) values (?, ?, ?)")
            .params(TENANT_A, secondCohort, secondStudent).update();

        var details = management.stationDetail(TENANT_A, exam, station.id());
        assertEquals(2, details.studentCount());
        assertEquals(0, new BigDecimal("1.50").compareTo(details.weight()));
        assertEquals(List.of(new ExamManagement.Examiner(1, "Examinador A")), details.examiners());
        assertEquals(checklistId, details.checklist().id());
        assertEquals(List.of("Zero", "Parcial", "Total"),
            details.checklist().criteria().getFirst().options().stream().map(ExamManagement.Option::label).toList());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
            () -> management.stationDetail(TENANT_B, exam, station.id())).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
            () -> management.stationDetail(TENANT_A, 0, station.id())).getStatusCode());
    }

    @Test
    void latestStudentExamsUsesOnlyTheNewestAppliedExamOfTheInstitution() {
        long checklistId = publishChecklist(TENANT_A, "Checklist Clinico");
        long done = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Ana", "MAT-1")).id();
        long drafted = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Bruno", "MAT-2")).id();
        long newcomer = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Carla", "MAT-3")).id();
        long cohortId = createCohort(TENANT_A, "Turma A", List.of(done, drafted));

        ExamManagement.ConfiguredExam exam = management.createExam(
            TENANT_A, new ExamManagement.ExamInput("Prova aplicada", List.of(cohortId)));
        ExamManagement.Station first = management.addStation(TENANT_A, exam.id(),
            new ExamManagement.StationInput("Estacao 1", checklistId, new BigDecimal("2"), List.of(1L)));
        ExamManagement.Station second = management.addStation(TENANT_A, exam.id(),
            new ExamManagement.StationInput("Estacao 2", checklistId, new BigDecimal("1"), List.of(1L)));
        management.open(TENANT_A, exam.id(), ACTOR_A);
        insertAssessment(TENANT_A, first.id(), done, 1L, checklistId, true, new BigDecimal("7.00"), 2);
        insertAssessment(TENANT_A, second.id(), done, 1L, checklistId, true, new BigDecimal("10.00"), 3);
        insertAssessment(TENANT_A, first.id(), drafted, 1L, checklistId, false, null, 2);

        assertEquals(List.of(
            new ExamReportsService.LatestStudentExam(done, exam.id(), "Prova aplicada", "OPEN", "COMPLETE", new BigDecimal("8.00")),
            new ExamReportsService.LatestStudentExam(drafted, exam.id(), "Prova aplicada", "OPEN", "IN_PROGRESS", null)
        ), reports.latestStudentExams(TENANT_A));

        // Uma prova anterior, já aplicada, não pode somar as próprias estações à mais recente.
        ExamManagement.ConfiguredExam latest = management.createExam(
            TENANT_A, new ExamManagement.ExamInput("Prova seguinte", List.of(cohortId)));
        ExamManagement.Station only = management.addStation(TENANT_A, latest.id(),
            new ExamManagement.StationInput("Estacao unica", checklistId, new BigDecimal("1"), List.of(1L)));
        management.open(TENANT_A, latest.id(), ACTOR_A);
        assertEquals(List.of("PENDING", "PENDING"), reports.latestStudentExams(TENANT_A).stream()
            .map(ExamReportsService.LatestStudentExam::progress).toList());
        insertAssessment(TENANT_A, only.id(), done, 1L, checklistId, true, new BigDecimal("10.00"), 3);

        long nextCohort = createCohort(TENANT_A, "Turma B", List.of(done, newcomer));
        ExamManagement.ConfiguredExam next = management.createExam(
            TENANT_A, new ExamManagement.ExamInput("Prova em preparacao", List.of(nextCohort)));
        management.addStation(TENANT_A, next.id(),
            new ExamManagement.StationInput("Estacao 1", checklistId, new BigDecimal("1"), List.of(1L)));

        assertEquals(List.of(
            new ExamReportsService.LatestStudentExam(done, latest.id(), "Prova seguinte", "OPEN", "COMPLETE", new BigDecimal("10.00")),
            new ExamReportsService.LatestStudentExam(drafted, latest.id(), "Prova seguinte", "OPEN", "PENDING", null)
        ), reports.latestStudentExams(TENANT_A));
        assertEquals(List.of(), reports.latestStudentExams(TENANT_B));
    }

    @Test
    void updatesPreparationExamTitleCohortsAndSynchronizesStationStudentsUnderRuntimeRole() {
        long checklistId = publishChecklist(TENANT_A, "Checklist Edicao");
        long s1 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Ana", "MAT-E1")).id();
        long s2 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Bruno", "MAT-E2")).id();
        long s3 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Carla", "MAT-E3")).id();
        long cohortA = createCohort(TENANT_A, "Turma A", List.of(s1, s2));
        long cohortB = createCohort(TENANT_A, "Turma B", List.of(s2, s3));
        long emptyCohort = createCohort(TENANT_A, "Turma Vazia", List.of());
        long tenantBS = management.createStudent(TENANT_B, new ExamManagement.StudentInput("Outro", "MAT-B1")).id();
        long tenantBCohort = createCohort(TENANT_B, "Turma B Extern", List.of(tenantBS));

        ExamManagement.ConfiguredExam created = management.createExam(
            TENANT_A, new ExamManagement.ExamInput("Prova Inicial", List.of(cohortA))
        );
        ExamManagement.Station station = management.addStation(TENANT_A, created.id(),
            new ExamManagement.StationInput("Estacao 1", checklistId, BigDecimal.ONE, List.of(1L)));

        transactions.executeWithoutResult(status -> {
            db.sql("set local role easyosce_runtime").update();
            db.sql("select set_config('osce.tenant_id', ?, true)").param(String.valueOf(TENANT_A)).query(String.class).single();
            db.sql("select set_config('osce.coordinator', 'true', true)").query(String.class).single();

            ExamManagement.ConfiguredExam updated = management.updateExam(
                TENANT_A, created.id(), new ExamManagement.ExamInput("Prova Atualizada", List.of(cohortB))
            );
            assertEquals("Prova Atualizada", updated.title());
            assertEquals("PREPARATION", updated.status());
            assertEquals(List.of(cohortB), updated.cohortIds());
            assertEquals(2, updated.studentCount());
            assertEquals(1, updated.stationCount());

            List<Long> stationStudents = db.sql("""
                select student_id from station_student where tenant_id = ? and station_id = ? order by student_id
                """).params(TENANT_A, station.id()).query(Long.class).list();
            assertEquals(List.of(s2, s3), stationStudents);

            assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, assertThrows(ResponseStatusException.class,
                () -> management.updateExam(TENANT_A, created.id(),
                    new ExamManagement.ExamInput("   ", List.of(cohortB)))).getStatusCode());
            assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, assertThrows(ResponseStatusException.class,
                () -> management.updateExam(TENANT_A, created.id(),
                    new ExamManagement.ExamInput("Valida", List.of()))).getStatusCode());
            assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, assertThrows(ResponseStatusException.class,
                () -> management.updateExam(TENANT_A, created.id(),
                    new ExamManagement.ExamInput("Valida", List.of(emptyCohort)))).getStatusCode());
            assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, assertThrows(ResponseStatusException.class,
                () -> management.updateExam(TENANT_A, created.id(),
                    new ExamManagement.ExamInput("Valida", List.of(tenantBCohort)))).getStatusCode());
            assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> management.updateExam(TENANT_A, 999999L,
                    new ExamManagement.ExamInput("Valida", List.of(cohortB)))).getStatusCode());
            status.setRollbackOnly();
        });

        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
            () -> management.updateExam(TENANT_B, created.id(),
                new ExamManagement.ExamInput("Outro tenant", List.of(tenantBCohort)))).getStatusCode());
    }

    @Test
    void deletesPreparationExamWithStationsAndCohortsUnderRuntimeRole() {
        long checklistId = publishChecklist(TENANT_A, "Checklist Exclusao");
        long s1 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Ana", "MAT-D1")).id();
        long cohortA = createCohort(TENANT_A, "Turma Exclusao", List.of(s1));

        ExamManagement.ConfiguredExam created = management.createExam(
            TENANT_A, new ExamManagement.ExamInput("Prova Para Excluir", List.of(cohortA))
        );
        ExamManagement.Station station = management.addStation(TENANT_A, created.id(),
            new ExamManagement.StationInput("Estacao Para Excluir", checklistId, BigDecimal.ONE, List.of(1L)));

        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
            () -> management.deleteExam(TENANT_B, created.id())).getStatusCode());

        transactions.executeWithoutResult(status -> {
            db.sql("set local role easyosce_runtime").update();
            db.sql("select set_config('osce.tenant_id', ?, true)").param(String.valueOf(TENANT_A)).query(String.class).single();
            db.sql("select set_config('osce.coordinator', 'true', true)").query(String.class).single();

            management.deleteExam(TENANT_A, created.id());

            assertTrue(management.overview(TENANT_A).exams().stream().noneMatch(e -> e.id() == created.id()));
            assertTrue(management.overview(TENANT_A).stations().stream().noneMatch(st -> st.id() == station.id()));
            assertEquals(0L, db.sql("select count(*) from exam_cohort where tenant_id = ? and exam_id = ?")
                .params(TENANT_A, created.id()).query(Long.class).single());
            assertEquals(0L, db.sql("select count(*) from station_examiner where tenant_id = ? and station_id = ?")
                .params(TENANT_A, station.id()).query(Long.class).single());
            assertEquals(0L, db.sql("select count(*) from station_student where tenant_id = ? and station_id = ?")
                .params(TENANT_A, station.id()).query(Long.class).single());

            assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> management.deleteExam(TENANT_A, created.id())).getStatusCode());
            status.setRollbackOnly();
        });
    }

    @Test
    void rejectsEditingAndDeletingExamAfterOpening() {
        long checklistId = publishChecklist(TENANT_A, "Checklist Aberta");
        long s1 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Ana", "MAT-O1")).id();
        long cohortA = createCohort(TENANT_A, "Turma Aberta", List.of(s1));

        ExamManagement.ConfiguredExam created = management.createExam(
            TENANT_A, new ExamManagement.ExamInput("Prova Aberta", List.of(cohortA))
        );
        management.addStation(TENANT_A, created.id(),
            new ExamManagement.StationInput("Estacao Aberta", checklistId, BigDecimal.ONE, List.of(1L)));
        management.open(TENANT_A, created.id(), ACTOR_A);

        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
            () -> management.updateExam(TENANT_A, created.id(),
                new ExamManagement.ExamInput("Tentativa", List.of(cohortA)))).getStatusCode());
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
            () -> management.deleteExam(TENANT_A, created.id())).getStatusCode());

        resultsService.closeExam(TENANT_A, created.id(), ACTOR_A);

        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
            () -> management.updateExam(TENANT_A, created.id(),
                new ExamManagement.ExamInput("Tentativa Fechada", List.of(cohortA)))).getStatusCode());
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
            () -> management.deleteExam(TENANT_A, created.id())).getStatusCode());

        resultsService.publishExam(TENANT_A, created.id(), ACTOR_A);

        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
            () -> management.updateExam(TENANT_A, created.id(),
                new ExamManagement.ExamInput("Tentativa Publicada", List.of(cohortA)))).getStatusCode());
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
            () -> management.deleteExam(TENANT_A, created.id())).getStatusCode());
    }

    @Test
    void blocksExamUpdateAndDeleteUnderRuntimeRoleWithoutCoordinatorFlag() {
        long checklistId = publishChecklist(TENANT_A, "Checklist Sem Coordenador");
        long s1 = management.createStudent(TENANT_A, new ExamManagement.StudentInput("Ana", "MAT-NC1")).id();
        long cohortA = createCohort(TENANT_A, "Turma NC", List.of(s1));

        ExamManagement.ConfiguredExam created = management.createExam(
            TENANT_A, new ExamManagement.ExamInput("Prova Protegida", List.of(cohortA))
        );
        ExamManagement.Station station = management.addStation(TENANT_A, created.id(),
            new ExamManagement.StationInput("Estacao Protegida", checklistId, BigDecimal.ONE, List.of(1L)));

        transactions.executeWithoutResult(status -> {
            db.sql("set local role easyosce_runtime").update();
            db.sql("select set_config('osce.tenant_id', ?, true)").param(String.valueOf(TENANT_A)).query(String.class).single();
            db.sql("select set_config('osce.coordinator', 'false', true)").query(String.class).single();

            assertEquals(0, db.sql("update exam set title = 'Alterado' where tenant_id = ? and id = ?")
                .params(TENANT_A, created.id()).update());
            assertEquals(0, db.sql("delete from station_student where tenant_id = ? and station_id = ?")
                .params(TENANT_A, station.id()).update());
            assertEquals(0, db.sql("delete from station_examiner where tenant_id = ? and station_id = ?")
                .params(TENANT_A, station.id()).update());
            assertEquals(0, db.sql("delete from station where tenant_id = ? and id = ?")
                .params(TENANT_A, station.id()).update());
            assertEquals(0, db.sql("delete from exam_cohort where tenant_id = ? and exam_id = ?")
                .params(TENANT_A, created.id()).update());
            assertEquals(0, db.sql("delete from exam where tenant_id = ? and id = ?")
                .params(TENANT_A, created.id()).update());
            status.setRollbackOnly();
        });
    }

    private void assertParityWithBuildResults(long tenant, ExamManagement.ConfiguredExam exam) {
        ExamResultsService.ReconciliationCounts counts = resultsService.results(tenant, exam.id()).counts();
        assertEquals(counts.expected(), exam.assessments().expected(), "expected parity");
        assertEquals(counts.finalized(), exam.assessments().finalized(), "finalized parity");
        assertEquals(counts.absent(), exam.assessments().absent(), "absent parity");
        assertEquals(counts.cancelled(), exam.assessments().cancelled(), "cancelled parity");
    }

    private ExamManagement.ConfiguredExam findExamInOverview(long tenant, long examId) {
        return management.overview(tenant).exams().stream()
            .filter(item -> item.id() == examId)
            .findFirst()
            .orElseThrow();
    }

    private long publishChecklist(long tenant, String title) {
        ExamManagement.Draft draft = management.createDraft(tenant, new ExamManagement.ChecklistInput(
            title,
            List.of(new ExamManagement.Criterion("Criterio 1", List.of(
                new ExamManagement.Option("Zero", BigDecimal.ZERO),
                new ExamManagement.Option("Parcial", new BigDecimal("7")),
                new ExamManagement.Option("Total", new BigDecimal("10"))
            )))
        ));
        return management.publish(tenant, draft.id()).publishedVersionId();
    }

    private long createCohort(long tenant, String name, List<Long> studentIds) {
        long cohortId = db.sql("insert into cohort (tenant_id, name) values (?, ?) returning id")
            .params(tenant, name).query(Long.class).single();
        for (long studentId : studentIds) {
            db.sql("insert into cohort_student (tenant_id, cohort_id, student_id) values (?, ?, ?)")
                .params(tenant, cohortId, studentId).update();
        }
        return cohortId;
    }

    private void insertAssessment(long tenant, long stationId, long studentId, long examinerId,
                                  long checklistId, boolean finalized, BigDecimal score, int optionId) {
        db.sql("""
            insert into assessment (tenant_id, station_id, student_id, examiner_id, checklist_id, finalized_at, score)
            values (?, ?, ?, ?, ?, case when ? then current_timestamp else null end, ?)
            """).params(tenant, stationId, studentId, examinerId, checklistId, finalized, score).update();
        db.sql("""
            insert into assessment_answer (tenant_id, station_id, student_id, checklist_id, position, option_id)
            values (?, ?, ?, ?, 1, ?)
            """).params(tenant, stationId, studentId, checklistId, optionId).update();
    }
}

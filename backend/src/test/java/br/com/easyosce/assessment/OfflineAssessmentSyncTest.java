package br.com.easyosce.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import br.com.easyosce.auth.InstitutionAccess;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import java.util.function.LongFunction;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers
class OfflineAssessmentSyncTest {
    @Container
    static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17-alpine");

    private static JdbcClient adminDb;
    private static JdbcClient runtimeDb;
    private static TransactionTemplate runtimeTx;
    private static TransactionTemplate runtimeSnapshotTx;
    private static AssessmentService assessments;
    private static AuthenticatedAssessmentController controller;

    private static final long TENANT_A = 1L;
    private static final long TENANT_B = 2L;
    private static final long EXAMINER_1 = 10L;
    private static final long EXAMINER_2 = 20L;
    private static final long EXAMINER_B = 30L;
    private static final UUID ACCOUNT_1 = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID ACCOUNT_2 = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final UUID ACCOUNT_COORD = UUID.fromString("33333333-3333-3333-3333-333333333333");
    private static final UUID ACCOUNT_B = UUID.fromString("44444444-4444-4444-4444-444444444444");

    private static final long CHECKLIST_A = 100L;
    private static final long EXAM_A = 200L;
    private static final long STATION_A = 300L;
    private static final long CHECKLIST_B = 101L;
    private static final long EXAM_B = 201L;
    private static final long STATION_B = 301L;

    private static final long STUDENT_1 = 1001L;
    private static final long STUDENT_2 = 1002L;
    private static final long STUDENT_3 = 1003L;
    private static final long STUDENT_4 = 1004L;
    private static final long STUDENT_5 = 1005L;
    private static final long STUDENT_UNASSIGNED = 1099L;
    private static final long STUDENT_B = 2001L;

    @BeforeAll
    static void startDatabase() {
        PGSimpleDataSource adminDs = new PGSimpleDataSource();
        adminDs.setURL(postgres.getJdbcUrl());
        adminDs.setUser(postgres.getUsername());
        adminDs.setPassword(postgres.getPassword());

        Flyway.configure()
            .dataSource(adminDs)
            .locations("classpath:db/migration")
            .load()
            .migrate();

        adminDb = JdbcClient.create(adminDs);
        adminDb.sql("alter role easyosce_runtime with login password 'runtime-pass'").update();

        PGSimpleDataSource runtimeDs = new PGSimpleDataSource();
        runtimeDs.setURL(postgres.getJdbcUrl());
        runtimeDs.setUser("easyosce_runtime");
        runtimeDs.setPassword("runtime-pass");

        runtimeDb = JdbcClient.create(runtimeDs);
        DataSourceTransactionManager txManager = new DataSourceTransactionManager(runtimeDs);
        runtimeTx = new TransactionTemplate(txManager);
        runtimeSnapshotTx = new TransactionTemplate(txManager);
        runtimeSnapshotTx.setReadOnly(true);
        runtimeSnapshotTx.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);

        assessments = new AssessmentService(runtimeDb);
        InstitutionAccess access = new InstitutionAccess(runtimeDb) {
            @Override
            public <T> T within(Jwt jwt, long tenant, LongFunction<T> work) {
                return runAsEvaluator(tenant, () -> work.apply(EXAMINER_1));
            }

            @Override
            public <T> T withinSnapshot(Jwt jwt, long tenant, LongFunction<T> work) {
                return runAsEvaluatorSnapshot(tenant, () -> work.apply(EXAMINER_1));
            }

            @Override
            public <T> T withinAccount(Jwt jwt, long tenant, Function<EvaluatorContext, T> work) {
                return runAsEvaluator(tenant, () -> work.apply(new EvaluatorContext(ACCOUNT_1, EXAMINER_1)));
            }
        };
        controller = new AuthenticatedAssessmentController(access, assessments);
    }

    @BeforeEach
    void resetFixtures() {
        adminDb.sql("""
            truncate table
                assessment_offline_submission,
                assessment_draft_operation,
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
                coordinator_membership,
                evaluator_membership,
                examiner,
                evaluator_account,
                institution
            cascade
            """).update();

        adminDb.sql("insert into institution (id, name) values (?, 'Instituicao A'), (?, 'Instituicao B')")
            .params(TENANT_A, TENANT_B).update();
        adminDb.sql("""
            insert into evaluator_account (id, email, password_hash, active) values
                (?, 'ex1@example.test', 'hash', true),
                (?, 'ex2@example.test', 'hash', true),
                (?, 'coord@example.test', 'hash', true),
                (?, 'exb@example.test', 'hash', true)
            """).params(ACCOUNT_1, ACCOUNT_2, ACCOUNT_COORD, ACCOUNT_B).update();
        adminDb.sql("""
            insert into examiner (tenant_id, id, name) values
                (?, ?, 'Avaliador 1'),
                (?, ?, 'Avaliador 2'),
                (?, ?, 'Avaliador B')
            """).params(TENANT_A, EXAMINER_1, TENANT_A, EXAMINER_2, TENANT_B, EXAMINER_B).update();
        adminDb.sql("""
            insert into evaluator_membership (account_id, tenant_id, examiner_id, active) values
                (?, ?, ?, true),
                (?, ?, ?, true),
                (?, ?, ?, true)
            """).params(ACCOUNT_1, TENANT_A, EXAMINER_1, ACCOUNT_2, TENANT_A, EXAMINER_2,
                ACCOUNT_B, TENANT_B, EXAMINER_B).update();
        adminDb.sql("insert into coordinator_membership (account_id, tenant_id, active) values (?, ?, true)")
            .params(ACCOUNT_COORD, TENANT_A).update();

        adminDb.sql("""
            insert into checklist_version (tenant_id, id, title, version) values
                (?, ?, 'Checklist Clinico', 1),
                (?, ?, 'Checklist B', 1)
            """).params(TENANT_A, CHECKLIST_A, TENANT_B, CHECKLIST_B).update();
        adminDb.sql("""
            insert into criterion (tenant_id, checklist_id, position, label) values
                (?, ?, 1, 'Higienizacao das maos'),
                (?, ?, 2, 'Anamnese dirigida'),
                (?, ?, 1, 'Criterio B')
            """).params(TENANT_A, CHECKLIST_A, TENANT_A, CHECKLIST_A, TENANT_B, CHECKLIST_B).update();
        adminDb.sql("""
            insert into criterion_option (tenant_id, checklist_id, position, option_id, label, points) values
                (?, ?, 1, 1, 'Nao realizou', 0.00),
                (?, ?, 1, 2, 'Realizou', 2.00),
                (?, ?, 2, 1, 'Nao realizou', 0.00),
                (?, ?, 2, 2, 'Parcial', 1.00),
                (?, ?, 2, 3, 'Completo', 2.00),
                (?, ?, 1, 1, 'Nao realizou', 0.00),
                (?, ?, 1, 2, 'Realizou', 2.00)
            """).params(
                TENANT_A, CHECKLIST_A, TENANT_A, CHECKLIST_A,
                TENANT_A, CHECKLIST_A, TENANT_A, CHECKLIST_A, TENANT_A, CHECKLIST_A,
                TENANT_B, CHECKLIST_B, TENANT_B, CHECKLIST_B
            ).update();

        adminDb.sql("""
            insert into exam (tenant_id, id, title, status) values
                (?, ?, 'OSCE 2026', 'OPEN'),
                (?, ?, 'OSCE B', 'OPEN')
            """).params(TENANT_A, EXAM_A, TENANT_B, EXAM_B).update();
        adminDb.sql("""
            insert into station (tenant_id, id, exam_id, checklist_id, title, calculation_rule) values
                (?, ?, ?, ?, 'Estacao 1', 'NORMALIZED_10_V1'),
                (?, ?, ?, ?, 'Estacao B', 'NORMALIZED_10_V1')
            """).params(TENANT_A, STATION_A, EXAM_A, CHECKLIST_A,
                TENANT_B, STATION_B, EXAM_B, CHECKLIST_B).update();
        adminDb.sql("""
            insert into station_examiner (tenant_id, station_id, examiner_id) values
                (?, ?, ?),
                (?, ?, ?),
                (?, ?, ?)
            """).params(TENANT_A, STATION_A, EXAMINER_1, TENANT_A, STATION_A, EXAMINER_2,
                TENANT_B, STATION_B, EXAMINER_B).update();

        adminDb.sql("""
            insert into student (tenant_id, id, registration, name, identification_code) values
                (?, ?, 'MAT-01', 'Ana Lima', 'SECRET-01'),
                (?, ?, 'MAT-02', 'Bruno Costa', 'SECRET-02'),
                (?, ?, 'MAT-03', 'Carla Dias', 'SECRET-03'),
                (?, ?, 'MAT-04', 'Diego Reis', 'SECRET-04'),
                (?, ?, 'MAT-05', 'Eva Souza', 'SECRET-05'),
                (?, ?, 'MAT-99', 'Fora da Estacao', 'SECRET-99'),
                (?, ?, 'MAT-B1', 'Aluno B', 'SECRET-B1')
            """).params(
                TENANT_A, STUDENT_1, TENANT_A, STUDENT_2, TENANT_A, STUDENT_3,
                TENANT_A, STUDENT_4, TENANT_A, STUDENT_5, TENANT_A, STUDENT_UNASSIGNED,
                TENANT_B, STUDENT_B
            ).update();
        adminDb.sql("""
            insert into station_student (tenant_id, station_id, student_id) values
                (?, ?, ?), (?, ?, ?), (?, ?, ?), (?, ?, ?), (?, ?, ?), (?, ?, ?)
            """).params(
                TENANT_A, STATION_A, STUDENT_1,
                TENANT_A, STATION_A, STUDENT_2,
                TENANT_A, STATION_A, STUDENT_3,
                TENANT_A, STATION_A, STUDENT_4,
                TENANT_A, STATION_A, STUDENT_5,
                TENANT_B, STATION_B, STUDENT_B
            ).update();
    }

    @Test
    void offlinePackReturnsConsistentSnapshotAndDistinguishesAvailabilityUnderRuntimeRls() {
        // STUDENT_1: available
        // STUDENT_2: own draft by EXAMINER_1 with answer and notes
        runAsEvaluator(TENANT_A, () -> {
            assessments.startAuthenticated(TENANT_A, EXAMINER_1, STATION_A, STUDENT_2);
            assessments.save(TENANT_A, EXAMINER_1, STATION_A, STUDENT_2, 1, 2, 0L);
            assessments.saveNotes(TENANT_A, EXAMINER_1, STATION_A, STUDENT_2, "Boa comunicacao", 1L);
            return null;
        });
        // STUDENT_3: draft owned by EXAMINER_2 (must NOT leak answers or notes)
        runAsEvaluator(TENANT_A, () -> {
            assessments.startAuthenticated(TENANT_A, EXAMINER_2, STATION_A, STUDENT_3);
            assessments.save(TENANT_A, EXAMINER_2, STATION_A, STUDENT_3, 1, 2, 0L);
            assessments.saveNotes(TENANT_A, EXAMINER_2, STATION_A, STUDENT_3, "Nota privada", 1L);
            return null;
        });
        // STUDENT_4: finalized by EXAMINER_1
        runAsEvaluator(TENANT_A, () -> {
            assessments.startAuthenticated(TENANT_A, EXAMINER_1, STATION_A, STUDENT_4);
            assessments.save(TENANT_A, EXAMINER_1, STATION_A, STUDENT_4, 1, 2, 0L);
            assessments.save(TENANT_A, EXAMINER_1, STATION_A, STUDENT_4, 2, 3, 1L);
            assessments.finish(TENANT_A, EXAMINER_1, STATION_A, STUDENT_4, 2L, null);
            return null;
        });
        // STUDENT_5: occurrence recorded by coordinator
        runAsCoordinator(TENANT_A, () -> {
            runtimeDb.sql("""
                insert into station_student_occurrence (tenant_id, station_id, student_id, kind, reason, recorded_by)
                values (?, ?, ?, 'ABSENT', 'Nao compareceu', ?)
                """).params(TENANT_A, STATION_A, STUDENT_5, ACCOUNT_COORD).update();
            return null;
        });

        AssessmentService.OfflinePack pack = runAsEvaluatorSnapshot(TENANT_A,
            () -> assessments.offlinePack(TENANT_A, EXAMINER_1, STATION_A));

        assertEquals(STATION_A, pack.station().id());
        assertEquals(CHECKLIST_A, pack.station().checklistId());
        assertEquals(1, pack.station().version());
        assertEquals(2, pack.criteria().size());
        assertEquals(2, pack.criteria().get(0).options().size());
        assertEquals(3, pack.criteria().get(1).options().size());
        assertNotNull(pack.preparedAt());
        assertEquals(5, pack.students().size());

        Map<Long, AssessmentService.OfflinePackStudent> byId = pack.students().stream()
            .collect(java.util.stream.Collectors.toMap(item -> item.student().id(), item -> item));

        assertEquals("AVAILABLE", byId.get(STUDENT_1).availability());
        assertNull(byId.get(STUDENT_1).ownDraft());

        assertEquals("OWN_DRAFT", byId.get(STUDENT_2).availability());
        assertNotNull(byId.get(STUDENT_2).ownDraft());
        assertEquals(2L, byId.get(STUDENT_2).ownDraft().revision());
        assertEquals(Map.of(1, 2), byId.get(STUDENT_2).ownDraft().answers());
        assertEquals("Boa comunicacao", byId.get(STUDENT_2).ownDraft().notes());

        assertEquals("OTHER_EXAMINER", byId.get(STUDENT_3).availability());
        assertNull(byId.get(STUDENT_3).ownDraft());
        assertNull(byId.get(STUDENT_3).ownScore());

        assertEquals("FINALIZED", byId.get(STUDENT_4).availability());
        assertNotNull(byId.get(STUDENT_4).finalizedAt());
        assertEquals(new BigDecimal("10.00"), byId.get(STUDENT_4).ownScore());
        assertNull(byId.get(STUDENT_4).ownDraft());

        assertEquals("OCCURRENCE", byId.get(STUDENT_5).availability());
        assertEquals("ABSENT", byId.get(STUDENT_5).occurrenceKind());
        assertNull(byId.get(STUDENT_5).ownDraft());

        // Controller wiring returns the same pack
        AssessmentService.OfflinePack viaController = controller.offlinePack(null, TENANT_A, STATION_A);
        assertEquals(5, viaController.students().size());

        // Examiner 2 sees STUDENT_4 as FINALIZED without leaking EXAMINER_1's ownScore
        AssessmentService.OfflinePack packEx2 = runAsEvaluatorSnapshot(TENANT_A,
            () -> assessments.offlinePack(TENANT_A, EXAMINER_2, STATION_A));
        Map<Long, AssessmentService.OfflinePackStudent> byIdEx2 = packEx2.students().stream()
            .collect(java.util.stream.Collectors.toMap(item -> item.student().id(), item -> item));
        assertEquals("FINALIZED", byIdEx2.get(STUDENT_4).availability());
        assertNull(byIdEx2.get(STUDENT_4).ownScore());
        assertEquals("OTHER_EXAMINER", byIdEx2.get(STUDENT_2).availability());
        assertNull(byIdEx2.get(STUDENT_2).ownDraft());

        // Closed exam rejects offline-pack with 409 EXAM_NOT_OPEN
        closeExamAsCoordinator(TENANT_A, EXAM_A);
        AssessmentFailure closed = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluatorSnapshot(TENANT_A, () -> assessments.offlinePack(TENANT_A, EXAMINER_1, STATION_A)));
        assertEquals(HttpStatus.CONFLICT, closed.status);
        assertEquals("EXAM_NOT_OPEN", closed.code);
    }

    @Test
    void offlineSubmitCreatesFinalizesReplaysAfterCloseAndRejectsModifiedPayload() {
        UUID submissionId = UUID.randomUUID();
        OffsetDateTime clientTime = OffsetDateTime.of(2026, 12, 29, 14, 30, 0, 0, ZoneOffset.UTC);
        AssessmentService.OfflineSubmission payload = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(),
            Map.of(1, 1, 2, 2), // 0 + 1 out of 4 = 2.50
            "  Observacao offline  ",
            clientTime
        );

        AssessmentService.View first = controller.offlineSubmit(
            null, TENANT_A, STATION_A, STUDENT_1, submissionId, payload);

        assertEquals(new BigDecimal("2.50"), first.score());
        assertNotNull(first.finalizedAt());
        assertEquals("Observacao offline", first.notes());
        assertEquals(Map.of(1, 1, 2, 2), first.answers());

        // Verify client_finalized_at stored in receipt while finalized_at is server time
        OffsetDateTime storedClientTime = adminDb.sql("""
            select client_finalized_at from assessment_offline_submission
            where tenant_id = ? and station_id = ? and student_id = ? and submission_id = ?
            """).params(TENANT_A, STATION_A, STUDENT_1, submissionId).query(OffsetDateTime.class).single();
        assertEquals(clientTime.toInstant(), storedClientTime.toInstant());

        // Replay identical payload (different map order & untrimmed notes) returns same confirmed view
        AssessmentService.OfflineSubmission identicalReplay = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(),
            Map.of(2, 2, 1, 1),
            "Observacao offline",
            clientTime.plusMinutes(1)
        );
        AssessmentService.View replayOpen = runAsEvaluator(TENANT_A, () ->
            assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_1, submissionId, identicalReplay));
        assertEquals(first.finalizedAt(), replayOpen.finalizedAt());
        assertEquals(first.score(), replayOpen.score());
        assertEquals(first.revision(), replayOpen.revision());

        // Close exam, then replay same UUID + same canonical payload -> STILL returns receipt!
        closeExamAsCoordinator(TENANT_A, EXAM_A);
        AssessmentService.View replayAfterClose = runAsEvaluator(TENANT_A, () ->
            assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_1, submissionId, identicalReplay));
        assertEquals(first.finalizedAt(), replayAfterClose.finalizedAt());
        assertEquals(first.score(), replayAfterClose.score());

        // Replay same UUID with modified answers -> 409 REVISION_CONFLICT
        AssessmentService.OfflineSubmission modifiedPayload = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(),
            Map.of(1, 2, 2, 3),
            "Observacao offline",
            clientTime
        );
        AssessmentFailure mutated = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_1, submissionId, modifiedPayload)));
        assertEquals(HttpStatus.CONFLICT, mutated.status);
        assertEquals("REVISION_CONFLICT", mutated.code);

        // Replay same UUID by a different examiner/account -> 409 OWNED_BY_OTHER
        AssessmentFailure foreignReplay = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_2, EXAMINER_2, STATION_A, STUDENT_1, submissionId, identicalReplay)));
        assertEquals(HttpStatus.CONFLICT, foreignReplay.status);
        assertEquals("OWNED_BY_OTHER", foreignReplay.code);
    }

    @Test
    void offlineSubmitReconcilesHybridDraftWithPendingOperationIdsAndRejectsForeignChanges() {
        UUID op1 = UUID.randomUUID();
        UUID op2 = UUID.randomUUID();
        runAsEvaluator(TENANT_A, () -> {
            assessments.startAuthenticated(TENANT_A, EXAMINER_1, STATION_A, STUDENT_1);
            assessments.sync(TENANT_A, EXAMINER_1, STATION_A, STUDENT_1, op1, new AssessmentService.DraftChange(0L, 1, 2));
            assessments.sync(TENANT_A, EXAMINER_1, STATION_A, STUDENT_1, op2, new AssessmentService.DraftChange(1L, 2, 2));
            return null;
        });

        // Foreign / missing pending op -> 409 REVISION_CONFLICT
        AssessmentService.OfflineSubmission missingPending = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(op1),
            Map.of(1, 2, 2, 3), "Final", OffsetDateTime.now(ZoneOffset.UTC)
        );
        AssessmentFailure missingOpConflict = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_1, UUID.randomUUID(), missingPending)));
        assertEquals(HttpStatus.CONFLICT, missingOpConflict.status);
        assertEquals("REVISION_CONFLICT", missingOpConflict.code);

        // Full pendingOperationIds proves lost-ack prefix belongs to this client -> succeeds!
        AssessmentService.OfflineSubmission validHybrid = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(op1, op2),
            Map.of(1, 2, 2, 3), "Final hibrida", OffsetDateTime.now(ZoneOffset.UTC)
        );
        AssessmentService.View finalized = runAsEvaluator(TENANT_A, () ->
            assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_1, UUID.randomUUID(), validHybrid));
        assertEquals(new BigDecimal("10.00"), finalized.score());
        assertEquals("Final hibrida", finalized.notes());
        assertNotNull(finalized.finalizedAt());

        // Online saveNotes (which has no draft_operation row) from another device MUST trigger 409 REVISION_CONFLICT
        UUID opOther = UUID.randomUUID();
        runAsEvaluator(TENANT_A, () -> {
            assessments.startAuthenticated(TENANT_A, EXAMINER_1, STATION_A, STUDENT_2);
            assessments.sync(TENANT_A, EXAMINER_1, STATION_A, STUDENT_2, opOther, new AssessmentService.DraftChange(0L, 1, 2));
            assessments.saveNotes(TENANT_A, EXAMINER_1, STATION_A, STUDENT_2, "Editado online", 1L);
            return null;
        });
        AssessmentService.OfflineSubmission staleAfterNotes = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(opOther),
            Map.of(1, 2, 2, 3), "Offline", OffsetDateTime.now(ZoneOffset.UTC)
        );
        AssessmentFailure notesConflict = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_2, UUID.randomUUID(), staleAfterNotes)));
        assertEquals(HttpStatus.CONFLICT, notesConflict.status);
        assertEquals("REVISION_CONFLICT", notesConflict.code);
    }

    @Test
    void offlineSubmitRejectsConflictsAndInvalidPayloadsAtomicallyWithoutOrphanRows() {
        AssessmentService.OfflineSubmission valid = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(), Map.of(1, 2, 2, 3), null, OffsetDateTime.now(ZoneOffset.UTC)
        );

        // 1. NOT_ELIGIBLE
        AssessmentFailure notEligible = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_UNASSIGNED, UUID.randomUUID(), valid)));
        assertEquals(HttpStatus.CONFLICT, notEligible.status);
        assertEquals("NOT_ELIGIBLE", notEligible.code);

        // 2. CHECKLIST_CHANGED (wrong checklistId or version)
        AssessmentService.OfflineSubmission wrongChecklist = new AssessmentService.OfflineSubmission(
            999L, 1, 0L, List.of(), Map.of(1, 2, 2, 3), null, OffsetDateTime.now(ZoneOffset.UTC)
        );
        AssessmentFailure checklistConflict = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_1, UUID.randomUUID(), wrongChecklist)));
        assertEquals(HttpStatus.CONFLICT, checklistConflict.status);
        assertEquals("CHECKLIST_CHANGED", checklistConflict.code);

        AssessmentService.OfflineSubmission wrongVersion = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 99, 0L, List.of(), Map.of(1, 2, 2, 3), null, OffsetDateTime.now(ZoneOffset.UTC)
        );
        AssessmentFailure versionConflict = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_1, UUID.randomUUID(), wrongVersion)));
        assertEquals(HttpStatus.CONFLICT, versionConflict.status);
        assertEquals("CHECKLIST_CHANGED", versionConflict.code);

        // 3. OCCURRENCE_RECORDED (coordinator marked ABSENT)
        runAsCoordinator(TENANT_A, () -> {
            runtimeDb.sql("""
                insert into station_student_occurrence (tenant_id, station_id, student_id, kind, reason, recorded_by)
                values (?, ?, ?, 'CANCELLED', 'Cancelado', ?)
                """).params(TENANT_A, STATION_A, STUDENT_1, ACCOUNT_COORD).update();
            return null;
        });
        AssessmentFailure occurrenceConflict = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_1, UUID.randomUUID(), valid)));
        assertEquals(HttpStatus.CONFLICT, occurrenceConflict.status);
        assertEquals("OCCURRENCE_RECORDED", occurrenceConflict.code);
        assertEquals(0L, assessmentCount(TENANT_A, STATION_A, STUDENT_1));

        // 4. OWNED_BY_OTHER (another examiner started draft)
        runAsEvaluator(TENANT_A, () -> assessments.startAuthenticated(TENANT_A, EXAMINER_2, STATION_A, STUDENT_2));
        AssessmentFailure ownedConflict = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_2, UUID.randomUUID(), valid)));
        assertEquals(HttpStatus.CONFLICT, ownedConflict.status);
        assertEquals("OWNED_BY_OTHER", ownedConflict.code);

        // 5. Incomplete answers -> 422 and zero orphan row
        AssessmentService.OfflineSubmission incomplete = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(), Map.of(1, 2), null, OffsetDateTime.now(ZoneOffset.UTC)
        );
        AssessmentFailure invalid = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_3, UUID.randomUUID(), incomplete)));
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, invalid.status);
        assertEquals(0L, assessmentCount(TENANT_A, STATION_A, STUDENT_3));

        // 6. Extraneous unknown position -> 422 and zero orphan row
        AssessmentService.OfflineSubmission unknownPosition = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(), Map.of(1, 2, 2, 3, 99, 1), null, OffsetDateTime.now(ZoneOffset.UTC)
        );
        AssessmentFailure extraPos = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_3, UUID.randomUUID(), unknownPosition)));
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, extraPos.status);
        assertEquals(0L, assessmentCount(TENANT_A, STATION_A, STUDENT_3));

        // 7. Already finalized by same examiner via different submission -> 409 REVISION_CONFLICT
        runAsEvaluator(TENANT_A, () ->
            assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_3, UUID.randomUUID(), valid));
        AssessmentFailure duplicateSubmission = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_3, UUID.randomUUID(), valid)));
        assertEquals(HttpStatus.CONFLICT, duplicateSubmission.status);
        assertEquals("REVISION_CONFLICT", duplicateSubmission.code);

        // 8. EXAM_NOT_OPEN -> 409 and zero orphan row
        closeExamAsCoordinator(TENANT_A, EXAM_A);
        AssessmentFailure closedConflict = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () ->
                assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_4, UUID.randomUUID(), valid)));
        assertEquals(HttpStatus.CONFLICT, closedConflict.status);
        assertEquals("EXAM_NOT_OPEN", closedConflict.code);
        assertEquals(0L, assessmentCount(TENANT_A, STATION_A, STUDENT_4));
    }

    @Test
    void startAuthenticatedDistinguishesOwnedByOtherDraftAndPreservesFinalizedRead() {
        runAsEvaluator(TENANT_A, () -> assessments.startAuthenticated(TENANT_A, EXAMINER_1, STATION_A, STUDENT_1));

        // While draft is open, another examiner gets 409 OWNED_BY_OTHER instead of 404
        AssessmentFailure conflict = assertThrows(AssessmentFailure.class, () ->
            runAsEvaluator(TENANT_A, () -> assessments.startAuthenticated(TENANT_A, EXAMINER_2, STATION_A, STUDENT_1)));
        assertEquals(HttpStatus.CONFLICT, conflict.status);
        assertEquals("OWNED_BY_OTHER", conflict.code);

        // Controller maps failure code into ProblemDetail
        ProblemDetail problem = controller.failure(conflict);
        assertEquals(HttpStatus.CONFLICT.value(), problem.getStatus());
        assertEquals("OWNED_BY_OTHER", problem.getProperties().get("code"));

        // Once finalized by EXAMINER_1, EXAMINER_2 still sees the shared finalized assessment
        runAsEvaluator(TENANT_A, () -> {
            assessments.save(TENANT_A, EXAMINER_1, STATION_A, STUDENT_1, 1, 2, 0L);
            assessments.save(TENANT_A, EXAMINER_1, STATION_A, STUDENT_1, 2, 3, 1L);
            return assessments.finish(TENANT_A, EXAMINER_1, STATION_A, STUDENT_1, 2L, null);
        });
        AssessmentService.View shared = runAsEvaluator(TENANT_A, () ->
            assessments.startAuthenticated(TENANT_A, EXAMINER_2, STATION_A, STUDENT_1));
        assertNotNull(shared.finalizedAt());
        assertEquals(new BigDecimal("10.00"), shared.score());
    }

    @Test
    void offlineSubmitAndCloseExamSerializeWithoutDeadlockOrPartialDraft() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CountDownLatch closeLockedExam = new CountDownLatch(1);
            CountDownLatch allowCloseToCommit = new CountDownLatch(1);

            Future<Void> closer = pool.submit(() -> runAsCoordinator(TENANT_A, () -> {
                runtimeDb.sql("select pg_advisory_xact_lock(hashtextextended('osce-exam:' || ? || ':' || ?, 0))")
                    .params(TENANT_A, EXAM_A).query().singleValue();
                runtimeDb.sql("select status from exam where tenant_id = ? and id = ? for update")
                    .params(TENANT_A, EXAM_A).query(String.class).single();
                closeLockedExam.countDown();
                try {
                    assertTrue(allowCloseToCommit.await(5, TimeUnit.SECONDS));
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new RuntimeException(e);
                }
                runtimeDb.sql("update exam set status = 'CLOSED' where tenant_id = ? and id = ?")
                    .params(TENANT_A, EXAM_A).update();
                return null;
            }));

            assertTrue(closeLockedExam.await(5, TimeUnit.SECONDS));

            AssessmentService.OfflineSubmission payload = new AssessmentService.OfflineSubmission(
                CHECKLIST_A, 1, 0L, List.of(), Map.of(1, 2, 2, 3), null, OffsetDateTime.now(ZoneOffset.UTC)
            );
            Future<AssessmentFailure> submitter = pool.submit(() -> assertThrows(AssessmentFailure.class, () ->
                runAsEvaluator(TENANT_A, () ->
                    assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_1, UUID.randomUUID(), payload))));

            // Give submitter a moment to block on exam FOR SHARE, then let closeExam commit
            Thread.sleep(150);
            allowCloseToCommit.countDown();

            closer.get(5, TimeUnit.SECONDS);
            AssessmentFailure failure = submitter.get(5, TimeUnit.SECONDS);
            assertEquals(HttpStatus.CONFLICT, failure.status);
            assertEquals("EXAM_NOT_OPEN", failure.code);
            assertEquals(0L, assessmentCount(TENANT_A, STATION_A, STUDENT_1));
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void enforcesRlsIsolationOnOfflineSubmissionAndOccurrenceUnderRuntimeRole() {
        UUID submissionA = UUID.randomUUID();
        AssessmentService.OfflineSubmission payloadA = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(), Map.of(1, 2, 2, 3), null, OffsetDateTime.now(ZoneOffset.UTC)
        );
        runAsEvaluator(TENANT_A, () ->
            assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_1, submissionA, payloadA));

        // Tenant B cannot see Tenant A's offline submission receipt
        long visibleToB = runAsEvaluator(TENANT_B, () ->
            runtimeDb.sql("select count(*) from assessment_offline_submission").query(Long.class).single());
        assertEquals(0L, visibleToB);

        // Evaluator cannot insert into station_student_occurrence (still restricted to coordinator)
        assertThrows(Exception.class, () -> runAsEvaluator(TENANT_A, () ->
            runtimeDb.sql("""
                insert into station_student_occurrence (tenant_id, station_id, student_id, kind, reason, recorded_by)
                values (?, ?, ?, 'ABSENT', 'Tentativa indevida', ?)
                """).params(TENANT_A, STATION_A, STUDENT_2, ACCOUNT_1).update()));

        // Evaluator cannot update exam status (coordinator_open_exam restrictive UPDATE RLS remains intact)
        int updatedExams = runAsEvaluator(TENANT_A, () ->
            runtimeDb.sql("update exam set status = 'CLOSED' where tenant_id = ? and id = ?")
                .params(TENANT_A, EXAM_A).update());
        assertEquals(0, updatedExams);
    }

    @Test
    void concurrentIdenticalSubmissionRetriesReturnSameReceiptWithoutError() throws Exception {
        UUID submissionId = UUID.randomUUID();
        AssessmentService.OfflineSubmission payload = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(), Map.of(1, 2, 2, 3), "Simultaneo", OffsetDateTime.now(ZoneOffset.UTC)
        );
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CountDownLatch ready = new CountDownLatch(2);
            CountDownLatch go = new CountDownLatch(1);
            java.util.concurrent.Callable<AssessmentService.View> call = () -> {
                ready.countDown();
                assertTrue(go.await(5, TimeUnit.SECONDS));
                return runAsEvaluator(TENANT_A, () ->
                    assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_1, submissionId, payload));
            };
            Future<AssessmentService.View> f1 = pool.submit(call);
            Future<AssessmentService.View> f2 = pool.submit(call);
            assertTrue(ready.await(5, TimeUnit.SECONDS));
            go.countDown();
            AssessmentService.View v1 = f1.get(5, TimeUnit.SECONDS);
            AssessmentService.View v2 = f2.get(5, TimeUnit.SECONDS);
            assertEquals(v1.finalizedAt(), v2.finalizedAt());
            assertEquals(v1.score(), v2.score());
            assertEquals(v1.revision(), v2.revision());
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void concurrentCompetingExaminersSubmitSameStudentOneWinsOtherGetsOwnedByOther() throws Exception {
        AssessmentService.OfflineSubmission payload1 = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(), Map.of(1, 2, 2, 3), "Avaliador 1", OffsetDateTime.now(ZoneOffset.UTC)
        );
        AssessmentService.OfflineSubmission payload2 = new AssessmentService.OfflineSubmission(
            CHECKLIST_A, 1, 0L, List.of(), Map.of(1, 1, 2, 1), "Avaliador 2", OffsetDateTime.now(ZoneOffset.UTC)
        );
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CountDownLatch ready = new CountDownLatch(2);
            CountDownLatch go = new CountDownLatch(1);
            java.util.concurrent.Callable<Object> c1 = () -> {
                ready.countDown();
                assertTrue(go.await(5, TimeUnit.SECONDS));
                try {
                    return runAsEvaluator(TENANT_A, () ->
                        assessments.offlineSubmit(TENANT_A, ACCOUNT_1, EXAMINER_1, STATION_A, STUDENT_1, UUID.randomUUID(), payload1));
                } catch (AssessmentFailure failure) {
                    return failure;
                }
            };
            java.util.concurrent.Callable<Object> c2 = () -> {
                ready.countDown();
                assertTrue(go.await(5, TimeUnit.SECONDS));
                try {
                    return runAsEvaluator(TENANT_A, () ->
                        assessments.offlineSubmit(TENANT_A, ACCOUNT_2, EXAMINER_2, STATION_A, STUDENT_1, UUID.randomUUID(), payload2));
                } catch (AssessmentFailure failure) {
                    return failure;
                }
            };
            Future<Object> f1 = pool.submit(c1);
            Future<Object> f2 = pool.submit(c2);
            assertTrue(ready.await(5, TimeUnit.SECONDS));
            go.countDown();
            Object r1 = f1.get(5, TimeUnit.SECONDS);
            Object r2 = f2.get(5, TimeUnit.SECONDS);
            assertTrue((r1 instanceof AssessmentService.View && r2 instanceof AssessmentFailure)
                || (r2 instanceof AssessmentService.View && r1 instanceof AssessmentFailure));
            AssessmentFailure loser = r1 instanceof AssessmentFailure f ? f : (AssessmentFailure) r2;
            assertEquals(HttpStatus.CONFLICT, loser.status);
            assertEquals("OWNED_BY_OTHER", loser.code);
        } finally {
            pool.shutdownNow();
        }
    }

    private static <T> T runAsEvaluator(long tenant, java.util.function.Supplier<T> work) {
        return runtimeTx.execute(status -> {
            runtimeDb.sql("select set_config('osce.tenant_id', ?, true)")
                .param(Long.toString(tenant)).query(String.class).single();
            return work.get();
        });
    }

    private static <T> T runAsEvaluatorSnapshot(long tenant, java.util.function.Supplier<T> work) {
        return runtimeSnapshotTx.execute(status -> {
            runtimeDb.sql("select set_config('osce.tenant_id', ?, true)")
                .param(Long.toString(tenant)).query(String.class).single();
            return work.get();
        });
    }

    private static <T> T runAsCoordinator(long tenant, java.util.function.Supplier<T> work) {
        return runtimeTx.execute(status -> {
            runtimeDb.sql("select set_config('osce.tenant_id', ?, true)")
                .param(Long.toString(tenant)).query(String.class).single();
            runtimeDb.sql("select set_config('osce.coordinator', 'true', true)")
                .query(String.class).single();
            return work.get();
        });
    }

    private static void closeExamAsCoordinator(long tenant, long examId) {
        runAsCoordinator(tenant, () -> {
            runtimeDb.sql("update exam set status = 'CLOSED' where tenant_id = ? and id = ?")
                .params(tenant, examId).update();
            return null;
        });
    }

    private static long assessmentCount(long tenant, long stationId, long studentId) {
        return adminDb.sql("""
            select count(*) from assessment where tenant_id = ? and station_id = ? and student_id = ?
            """).params(tenant, stationId, studentId).query(Long.class).single();
    }
}

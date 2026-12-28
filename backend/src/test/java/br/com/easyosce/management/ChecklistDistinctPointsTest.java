package br.com.easyosce.management;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.math.BigDecimal;
import java.util.List;
import java.util.stream.Stream;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.ObjectMapper;

@Testcontainers
class ChecklistDistinctPointsTest {
    private static final long TENANT = 1L;
    private static final String DUPLICATE_ONE = "O critério 1 tem mais de uma opção com 1 ponto.";

    @Container
    static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17-alpine");

    private static JdbcClient db;
    private static ExamManagement management;

    @BeforeAll
    static void startDatabase() {
        PGSimpleDataSource dataSource = new PGSimpleDataSource();
        dataSource.setURL(postgres.getJdbcUrl());
        dataSource.setUser(postgres.getUsername());
        dataSource.setPassword(postgres.getPassword());
        Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate();
        db = JdbcClient.create(dataSource);
        management = new ExamManagement(db, new ObjectMapper(), new CohortMembership(db));
    }

    @BeforeEach
    void resetFixtures() {
        db.sql("truncate table institution cascade").update();
        db.sql("insert into institution (id, name) values (?, 'Instituição')").param(TENANT).update();
    }

    @Test
    void rejectsDuplicatePointsWhenCreatingDraft() {
        assertInvalid(DUPLICATE_ONE, () -> management.createDraft(TENANT, input("Novo", "1", "1.00")));

        assertEquals(0, count("checklist_draft"));
    }

    @Test
    void rejectsDuplicatePointsWhenUpdatingAndKeepsPreviousDraft() {
        long id = management.createDraft(TENANT, input("Original", "1", "0")).id();
        String before = storedDraft(id);

        assertInvalid(DUPLICATE_ONE, () -> management.updateDraft(TENANT, id, input("Alterado", "1.0", "0", "1")));

        assertEquals(before, storedDraft(id));
    }

    @ParameterizedTest
    @ValueSource(strings = {"1.001", "0.999", "0.0000001"})
    void rejectsMoreThanTwoDecimalsInsteadOfRounding(String points) {
        assertInvalid("Informe pontos válidos com até duas casas decimais.",
            () -> management.createDraft(TENANT, input("Escala", "1", points)));

        assertEquals(0, count("checklist_draft"));
    }

    @Test
    void storesPointsWithTwoDecimals() {
        ExamManagement.Draft draft = management.createDraft(TENANT,
            input("Escala", "1.000", "0E-2000000000", "0.5", "1E+2"));

        List<BigDecimal> expected = Stream.of("1.00", "0.00", "0.50", "100.00").map(BigDecimal::new).toList();
        assertEquals(expected, points(draft));
        assertEquals("1.00,0.00,0.50,100.00", db.sql("""
            select string_agg(option ->> 'points', ',' order by position)
            from checklist_draft, jsonb_array_elements(criteria -> 0 -> 'options') with ordinality as item(option, position)
            where id = ?
            """).param(draft.id()).query(String.class).single());
    }

    @Test
    void refusesToPublishLegacyDraftWithDuplicatePoints() {
        long id = db.sql("""
            insert into checklist_draft (tenant_id, title, criteria) values (?, 'Legado', cast(? as jsonb)) returning id
            """).params(TENANT, """
                [{"label": "Sem conflito", "options": [{"label": "Sim", "points": 1}, {"label": "Não", "points": 0}]},
                 {"label": "Em conflito", "options": [{"label": "Total", "points": 0.5}, {"label": "Parcial", "points": 0.50}]}]
                """).query(Long.class).single();

        assertInvalid("O critério 2 tem mais de uma opção com 0,5 pontos.", () -> management.publish(TENANT, id));

        assertEquals(0, count("checklist_version"));
        assertEquals(0, count("criterion"));
        assertEquals(0, count("criterion_option"));
        assertNull(db.sql("select published_version_id from checklist_draft where id = ?")
            .param(id).query(Long.class).optional().orElse(null));
    }

    @Test
    void createsSwapsAndPublishesDistinctPoints() {
        long id = management.createDraft(TENANT, input("Fluxo", "1", "2")).id();
        management.updateDraft(TENANT, id, input("Fluxo", "2", "1"));

        assertNotNull(management.publish(TENANT, id).publishedVersionId());

        assertEquals(List.of(new BigDecimal("2.00"), new BigDecimal("1.00")),
            db.sql("select points from criterion_option order by option_id").query(BigDecimal.class).list());
    }

    private static void assertInvalid(String message, Executable action) {
        ResponseStatusException failure = assertThrows(ResponseStatusException.class, action);
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, failure.getStatusCode());
        assertEquals(message, failure.getReason());
    }

    private static ExamManagement.ChecklistInput input(String title, String... points) {
        List<ExamManagement.Option> options = Stream.of(points)
            .map(value -> new ExamManagement.Option("Opção", new BigDecimal(value))).toList();
        return new ExamManagement.ChecklistInput(title, List.of(new ExamManagement.Criterion("Critério", options)));
    }

    private static List<BigDecimal> points(ExamManagement.Draft draft) {
        return draft.criteria().getFirst().options().stream().map(ExamManagement.Option::points).toList();
    }

    private static String storedDraft(long id) {
        return db.sql("select title || criteria::text from checklist_draft where id = ?")
            .param(id).query(String.class).single();
    }

    private static int count(String table) {
        return db.sql("select count(*) from " + table).query(Integer.class).single();
    }
}

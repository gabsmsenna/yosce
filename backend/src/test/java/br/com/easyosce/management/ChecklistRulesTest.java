package br.com.easyosce.management;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.math.BigDecimal;
import java.util.List;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class ChecklistRulesTest {
    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
        1        | 1.00    | 1 ponto
        1        | 1.0     | 1 ponto
        0        | 0.0     | 0 pontos
        0.5      | 0.50    | 0,5 pontos
        2        | 2       | 2 pontos
        1E+3     | 1000.00 | 1.000 pontos
        999999.99| 999999.990 | 999.999,99 pontos
        """)
    void rejectsNumericallyEqualPoints(String first, String second, String formatted) {
        ResponseStatusException failure = assertThrows(ResponseStatusException.class,
            () -> ChecklistRules.requireDistinctPoints(List.of(criterion(first, second))));

        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, failure.getStatusCode());
        assertEquals("O critério 1 tem mais de uma opção com " + formatted + ".", failure.getReason());
    }

    @Test
    void reportsOneBasedPositionOfTheFirstCriterionInConflict() {
        ResponseStatusException failure = assertThrows(ResponseStatusException.class,
            () -> ChecklistRules.requireDistinctPoints(List.of(
                criterion("1", "0"), criterion("1", "0.5", "0"), criterion("0", "1", "1.00"), criterion("2", "2"))));

        assertEquals("O critério 3 tem mais de uma opção com 1 ponto.", failure.getReason());
    }

    @Test
    void rejectsPointsThatWouldCollideWhenStoredWithTwoDecimals() {
        assertThrows(ResponseStatusException.class,
            () -> ChecklistRules.requireDistinctPoints(List.of(criterion("1.00", "1.004"))));
    }

    @Test
    void acceptsDistinctPointsWithinEachCriterion() {
        assertAccepted();
        assertAccepted(criterion());
        assertAccepted(criterion("1"));
        assertAccepted(criterion("1", "0"), criterion("1.00", "0.0"));
        assertAccepted(criterion("0", "0.01", "0.5", "0.51", "1", "2", "10", "999999.99"));
    }

    @Test
    void acceptsSwappedPointsAndLabelOnlyChanges() {
        assertAccepted(new ExamManagement.Criterion("Critério", List.of(option("A", "2"), option("B", "1"))));
        assertAccepted(new ExamManagement.Criterion("Critério", List.of(option("Igual", "1"), option("Igual", "2"))));
    }

    private static void assertAccepted(ExamManagement.Criterion... criteria) {
        assertDoesNotThrow(() -> ChecklistRules.requireDistinctPoints(List.of(criteria)));
    }

    private static ExamManagement.Criterion criterion(String... points) {
        Stream<ExamManagement.Option> options = IntStream.range(0, points.length)
            .mapToObj(index -> option("Opção " + (index + 1), points[index]));
        return new ExamManagement.Criterion("Critério", options.toList());
    }

    private static ExamManagement.Option option(String label, String points) {
        return new ExamManagement.Option(label, new BigDecimal(points));
    }
}

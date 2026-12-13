package br.com.easyosce.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

class StationScoreTest {
    private static final List<AssessmentService.Option> OPTIONS = List.of(
        new AssessmentService.Option(1, "Não realizou", BigDecimal.ZERO),
        new AssessmentService.Option(2, "Parcial", BigDecimal.ONE),
        new AssessmentService.Option(3, "Realizou", new BigDecimal("2"))
    );
    private static final List<AssessmentService.Criterion> CRITERIA = List.of(
        new AssessmentService.Criterion(1, "Identificação", OPTIONS),
        new AssessmentService.Criterion(2, "Orientação", OPTIONS),
        new AssessmentService.Criterion(3, "Despedida", OPTIONS)
    );

    @Test
    void normalizesAndRoundsTheRecordedStationScore() {
        assertEquals(new BigDecimal("0.00"), StationScore.calculate(CRITERIA, Map.of(1, 1, 2, 1, 3, 1)));
        assertEquals(new BigDecimal("1.67"), StationScore.calculate(CRITERIA, Map.of(1, 2, 2, 1, 3, 1)));
        assertEquals(new BigDecimal("5.00"), StationScore.calculate(CRITERIA, Map.of(1, 3, 2, 2, 3, 1)));
        assertEquals(new BigDecimal("10.00"), StationScore.calculate(CRITERIA, Map.of(1, 3, 2, 3, 3, 3)));
    }

    @Test
    void rejectsIncompleteOrInvalidAnswers() {
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, assertThrows(AssessmentFailure.class,
            () -> StationScore.calculate(CRITERIA, Map.of(1, 1, 2, 2))).status);
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, assertThrows(AssessmentFailure.class,
            () -> StationScore.calculate(CRITERIA, Map.of(1, 1, 2, 2, 3, 99))).status);
    }

    @Test
    void rejectsAChecklistWithoutPositivePoints() {
        var criteria = List.of(new AssessmentService.Criterion(1, "Sem pontuação", List.of(OPTIONS.getFirst())));
        assertEquals(HttpStatus.CONFLICT, assertThrows(AssessmentFailure.class,
            () -> StationScore.calculate(criteria, Map.of(1, 1))).status);
    }
}

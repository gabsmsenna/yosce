package br.com.easyosce.management;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class ResultCalculatorTest {
    private static final List<ExamResultsService.CriterionView> CRITERIA = List.of(
        new ExamResultsService.CriterionView(1, "Critério", List.of(
            new ExamResultsService.CriterionOptionView(1, "Não realizou", BigDecimal.ZERO),
            new ExamResultsService.CriterionOptionView(2, "Parcial", BigDecimal.ONE),
            new ExamResultsService.CriterionOptionView(3, "Completo", new BigDecimal("2"))
        ))
    );

    @Test
    void weightsStationScoresAndRoundsHalfUp() {
        assertEquals(new BigDecimal("7.33"), weighted("7.00", "2", "8.00", "1"));
        assertEquals(new BigDecimal("3.33"), weighted("10.00", "1", "0.00", "2"));
        assertEquals(new BigDecimal("6.67"), weighted("10.00", "2", "0.00", "1"));
        assertEquals(new BigDecimal("0.01"), weighted("0.01", "1", "0.00", "1"));
    }

    @Test
    void leavesIncompleteResultsWithoutAFinalScore() {
        assertNull(ResultCalculator.weightedFinalScore(List.of(
            new ResultCalculator.WeightedStation(new BigDecimal("7.00"), new BigDecimal("2")),
            new ResultCalculator.WeightedStation(null, BigDecimal.ONE)
        )));
    }

    @Test
    void normalizesStationPointsFromZeroToTen() {
        assertEquals(new BigDecimal("0.00"), ResultCalculator.stationScore(CRITERIA, Map.of(1, 1)));
        assertEquals(new BigDecimal("5.00"), ResultCalculator.stationScore(CRITERIA, Map.of(1, 2)));
        assertEquals(new BigDecimal("10.00"), ResultCalculator.stationScore(CRITERIA, Map.of(1, 3)));
    }

    @Test
    void rejectsMissingAndUnknownOptionsDuringRectification() {
        assertEquals(422, assertThrows(ResponseStatusException.class,
            () -> ResultCalculator.stationScore(CRITERIA, Map.of())).getStatusCode().value());
        assertEquals(422, assertThrows(ResponseStatusException.class,
            () -> ResultCalculator.stationScore(CRITERIA, Map.of(1, 99))).getStatusCode().value());
    }

    private static BigDecimal weighted(String first, String firstWeight, String second, String secondWeight) {
        return ResultCalculator.weightedFinalScore(List.of(
            new ResultCalculator.WeightedStation(new BigDecimal(first), new BigDecimal(firstWeight)),
            new ResultCalculator.WeightedStation(new BigDecimal(second), new BigDecimal(secondWeight))
        ));
    }
}

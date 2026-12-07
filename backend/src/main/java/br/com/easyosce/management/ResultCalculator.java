package br.com.easyosce.management;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

final class ResultCalculator {
    private ResultCalculator() {}

    record WeightedStation(BigDecimal score, BigDecimal weight) {}

    static BigDecimal stationScore(List<ExamResultsService.CriterionView> criteria, Map<Integer, Integer> answers) {
        if (answers == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,
                "Informe as respostas para todos os critérios.");
        }
        BigDecimal earned = BigDecimal.ZERO;
        BigDecimal maximum = BigDecimal.ZERO;
        for (var criterion : criteria) {
            Integer selected = answers.get(criterion.position());
            if (selected == null) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,
                    "Responda a todos os critérios antes de retificar.");
            }
            var option = criterion.options().stream()
                .filter(candidate -> candidate.id() == selected)
                .findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,
                    "Opção inválida para este critério."));
            earned = earned.add(option.points());
            maximum = maximum.add(criterion.options().stream()
                .map(ExamResultsService.CriterionOptionView::points)
                .max(BigDecimal::compareTo)
                .orElseThrow());
        }
        if (maximum.signum() <= 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "O checklist precisa ter uma pontuação máxima positiva.");
        }
        return earned.multiply(BigDecimal.TEN).divide(maximum, 2, RoundingMode.HALF_UP);
    }

    static BigDecimal weightedFinalScore(List<WeightedStation> stations) {
        if (stations == null || stations.isEmpty()) {
            return null;
        }
        BigDecimal weightedSum = BigDecimal.ZERO;
        BigDecimal totalWeight = BigDecimal.ZERO;
        for (WeightedStation station : stations) {
            if (station.score() == null || station.weight() == null || station.weight().signum() <= 0) {
                return null;
            }
            weightedSum = weightedSum.add(station.score().multiply(station.weight()));
            totalWeight = totalWeight.add(station.weight());
        }
        if (totalWeight.signum() <= 0) {
            return null;
        }
        return weightedSum.divide(totalWeight, 2, RoundingMode.HALF_UP);
    }
}

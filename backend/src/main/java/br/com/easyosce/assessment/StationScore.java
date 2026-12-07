package br.com.easyosce.assessment;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Map;

final class StationScore {
    private StationScore() {}

    static BigDecimal calculate(List<AssessmentService.Criterion> criteria, Map<Integer, Integer> answers) {
        BigDecimal earned = BigDecimal.ZERO;
        BigDecimal maximum = BigDecimal.ZERO;
        for (var criterion : criteria) {
            Integer selected = answers.get(criterion.position());
            if (selected == null) {
                throw AssessmentFailure.invalid("Responda a todos os critérios antes de finalizar.");
            }
            var option = criterion.options().stream().filter(candidate -> selected == candidate.id()).findFirst()
                .orElseThrow(() -> AssessmentFailure.invalid("Opção inválida para este critério."));
            earned = earned.add(option.points());
            maximum = maximum.add(criterion.options().stream().map(AssessmentService.Option::points)
                .max(BigDecimal::compareTo).orElseThrow());
        }
        if (maximum.signum() <= 0) {
            throw AssessmentFailure.conflict("O checklist precisa ter uma pontuação máxima positiva.");
        }
        return earned.multiply(BigDecimal.TEN).divide(maximum, 2, RoundingMode.HALF_UP);
    }
}

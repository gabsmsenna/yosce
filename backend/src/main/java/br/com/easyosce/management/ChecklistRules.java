package br.com.easyosce.management;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

final class ChecklistRules {
    private static final Locale PT_BR = Locale.forLanguageTag("pt-BR");

    private ChecklistRules() {}

    static void requireDistinctPoints(List<ExamManagement.Criterion> criteria) {
        int position = 0;
        for (ExamManagement.Criterion criterion : criteria) {
            position++;
            Set<BigDecimal> used = new HashSet<>();
            for (ExamManagement.Option option : criterion.options()) {
                BigDecimal points = storedPoints(option.points());
                if (!used.add(points)) {
                    throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,
                        "O critério " + position + " tem mais de uma opção com " + format(points) + ".");
                }
            }
        }
    }

    /** Same scale and rounding as criterion_option.points, numeric(8, 2), so equal values share one representation. */
    static BigDecimal storedPoints(BigDecimal points) {
        return points.stripTrailingZeros().setScale(2, RoundingMode.HALF_UP);
    }

    private static String format(BigDecimal points) {
        String value = new DecimalFormat("#,##0.##", DecimalFormatSymbols.getInstance(PT_BR)).format(points);
        return value + (points.compareTo(BigDecimal.ONE) == 0 ? " ponto" : " pontos");
    }
}

package br.com.easyosce.management;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.springframework.web.server.ResponseStatusException;

public class ResultCalculatorTest {
    public static void main(String[] args) {
        // 1. RN-05 / RN-06 example: (7.00 * 2 + 8.00 * 1) / 3 = 7.33
        BigDecimal weighted = ResultCalculator.weightedFinalScore(List.of(
            new ResultCalculator.WeightedStation(new BigDecimal("7.00"), new BigDecimal("2")),
            new ResultCalculator.WeightedStation(new BigDecimal("8.00"), new BigDecimal("1"))
        ));
        requireEquals(new BigDecimal("7.33"), weighted, "weighted 7*2 + 8*1 / 3");

        // 2. HALF_UP rounding: (10 * 1 + 0 * 2) / 3 = 3.33; (10 * 2 + 0 * 1) / 3 = 6.67
        requireEquals(new BigDecimal("3.33"), ResultCalculator.weightedFinalScore(List.of(
            new ResultCalculator.WeightedStation(new BigDecimal("10.00"), new BigDecimal("1")),
            new ResultCalculator.WeightedStation(new BigDecimal("0.00"), new BigDecimal("2"))
        )), "weighted 3.33");
        requireEquals(new BigDecimal("6.67"), ResultCalculator.weightedFinalScore(List.of(
            new ResultCalculator.WeightedStation(new BigDecimal("10.00"), new BigDecimal("2")),
            new ResultCalculator.WeightedStation(new BigDecimal("0.00"), new BigDecimal("1"))
        )), "weighted 6.67");

        // 3. Exact .005 HALF_UP check: (0.01 * 1 + 0.00 * 1) / 2 = 0.005 -> 0.01
        requireEquals(new BigDecimal("0.01"), ResultCalculator.weightedFinalScore(List.of(
            new ResultCalculator.WeightedStation(new BigDecimal("0.01"), new BigDecimal("1")),
            new ResultCalculator.WeightedStation(new BigDecimal("0.00"), new BigDecimal("1"))
        )), "HALF_UP .005 -> .01");

        // 4. Incomplete / null station returns null (never 0)
        if (ResultCalculator.weightedFinalScore(List.of(
            new ResultCalculator.WeightedStation(new BigDecimal("7.00"), new BigDecimal("2")),
            new ResultCalculator.WeightedStation(null, new BigDecimal("1"))
        )) != null) {
            throw new AssertionError("Missing station score must yield null, not 0");
        }

        // 5. Station score calculation (0, partial, max, missing answer rejected)
        var criteria = List.of(
            new ExamResultsService.CriterionView(1, "C1", List.of(
                new ExamResultsService.CriterionOptionView(1, "Não realizou", BigDecimal.ZERO),
                new ExamResultsService.CriterionOptionView(2, "Parcial", BigDecimal.ONE),
                new ExamResultsService.CriterionOptionView(3, "Completo", new BigDecimal("2"))
            ))
        );
        requireEquals(new BigDecimal("0.00"), ResultCalculator.stationScore(criteria, Map.of(1, 1)), "zero");
        requireEquals(new BigDecimal("5.00"), ResultCalculator.stationScore(criteria, Map.of(1, 2)), "partial");
        requireEquals(new BigDecimal("10.00"), ResultCalculator.stationScore(criteria, Map.of(1, 3)), "max");
        try {
            ResultCalculator.stationScore(criteria, Map.of());
            throw new AssertionError("Missing answer must throw");
        } catch (ResponseStatusException expected) {
            if (expected.getStatusCode().value() != 422) {
                throw new AssertionError("Expected 422, got " + expected.getStatusCode());
            }
        }

        // 6. CSV formula injection neutralization & empty pending score
        requireEquals("\"'=HYPERLINK(\"\"http://evil\"\",\"\"x\"\")\"",
            CsvSafety.text("=HYPERLINK(\"http://evil\",\"x\")"), "formula =");
        requireEquals("'+123", CsvSafety.text("+123"), "formula +");
        requireEquals("'-123", CsvSafety.text("-123"), "formula -");
        requireEquals("'@SUM(A1)", CsvSafety.text("@SUM(A1)"), "formula @");
        requireEquals("' =CMD", CsvSafety.text(" =CMD"), "leading whitespace + formula");
        requireEquals("", CsvSafety.score(null), "null score must be empty string");
        requireEquals("0.00", CsvSafety.score(BigDecimal.ZERO), "zero score must be 0.00");

        // 7. Collective average & deterministic PDF 1.4 writer
        requireEquals(new BigDecimal("7.50"), ExamReportsService.average(List.of(
            new BigDecimal("7.00"), new BigDecimal("8.00")
        )), "average 7 and 8");
        if (ExamReportsService.average(List.of()) != null) {
            throw new AssertionError("Empty average must be null");
        }
        SimplePdfWriter writer = new SimplePdfWriter();
        writer.heading("Relatorio OSCE");
        writer.line("Nota: 7,50 / 10,00 (teste)");
        byte[] pdfBytes = writer.toBytes();
        String pdfText = new String(pdfBytes, java.nio.charset.StandardCharsets.ISO_8859_1);
        if (!pdfText.startsWith("%PDF-1.4") || !pdfText.contains("%%EOF") || !pdfText.contains("Relatorio OSCE")) {
            throw new AssertionError("Generated PDF missing required PDF 1.4 markers or text");
        }

        System.out.println("OK: ResultCalculatorTest passed all assertions.");
    }

    private static void requireEquals(Object expected, Object actual, String label) {
        if (!expected.equals(actual)) {
            throw new AssertionError(label + ": expected " + expected + " but got " + actual);
        }
    }
}

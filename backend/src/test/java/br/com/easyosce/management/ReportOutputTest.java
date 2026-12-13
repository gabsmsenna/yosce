package br.com.easyosce.management;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.Test;

class ReportOutputTest {
    @Test
    void exportsFormulaLikeTextAsLiteralCsvCells() {
        assertEquals("\"'=SUM(1,2)\"", CsvSafety.text("=SUM(1,2)"));
        assertEquals("'+123", CsvSafety.text("+123"));
        assertEquals("'-123", CsvSafety.text("-123"));
        assertEquals("'@SUM(A1)", CsvSafety.text("@SUM(A1)"));
        assertEquals("' =CMD", CsvSafety.text(" =CMD"));
        assertEquals("\"Texto \"\"entre aspas\"\"\"", CsvSafety.text("Texto \"entre aspas\""));
    }

    @Test
    void distinguishesMissingAndZeroScoresInCsv() {
        assertEquals("", CsvSafety.score(null));
        assertEquals("0.00", CsvSafety.score(BigDecimal.ZERO));
    }

    @Test
    void leavesAnEmptyCollectiveAverageWithoutAScore() {
        assertNull(ExamReportsService.average(List.of()));
        assertEquals(new BigDecimal("7.50"), ExamReportsService.average(List.of(
            new BigDecimal("7.00"), new BigDecimal("8.00")
        )));
    }

    @Test
    void writesReportTextInAPdfDocument() {
        SimplePdfWriter writer = new SimplePdfWriter();
        writer.heading("Relatorio OSCE");
        writer.line("Nota: 7,50 / 10,00");
        String pdf = new String(writer.toBytes(), StandardCharsets.ISO_8859_1);
        assertTrue(pdf.startsWith("%PDF-1.4"));
        assertTrue(pdf.contains("%%EOF"));
        assertTrue(pdf.contains("Relatorio OSCE"));
        assertTrue(pdf.contains("Nota: 7,50 / 10,00"));
    }

    @Test
    void preservesLongObservationsAcrossPagesAndEscapesPdfText() {
        SimplePdfWriter writer = new SimplePdfWriter();
        writer.heading("Relatorio OSCE");
        writer.line("Observacao (retorno) via A\\B — orientacao · conduta");
        for (int criterion = 1; criterion <= 100; criterion++) {
            writer.line("Criterio " + criterion + " com devolutiva ao estudante.");
        }
        writer.line("Ultima observacao do examinador.");

        String pdf = new String(writer.toBytes(), StandardCharsets.ISO_8859_1);
        assertTrue(pdf.contains("Observacao \\(retorno\\) via A\\\\B - orientacao - conduta"));
        assertTrue(pdf.contains("Criterio 1 com devolutiva"));
        assertTrue(pdf.contains("Criterio 100 com devolutiva"));
        assertTrue(pdf.contains("Ultima observacao do examinador."));
        assertTrue(pdf.contains("Pagina 2 de "));
        assertTrue(pdf.indexOf("Criterio 1 com devolutiva") < pdf.indexOf("Ultima observacao do examinador."));
    }
}

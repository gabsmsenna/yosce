package br.com.easyosce.management;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;

class LatestStudentExamsTest {
    @Test
    void scoresOnlyStudentsWithEveryStationFinalizedUsingTheWeights() {
        var complete = only(finalized("2", "7.00"), finalized("1", "10.00"));
        assertEquals("COMPLETE", complete.progress());
        assertEquals(new BigDecimal("8.00"), complete.finalScore());

        var partial = only(finalized("2", "8.00"), station(false, false));
        assertEquals("IN_PROGRESS", partial.progress());
        assertNull(partial.finalScore());
    }

    @Test
    void separatesDraftsPendingStationsAndOccurrences() {
        assertEquals("IN_PROGRESS", only(station(true, false)).progress());
        assertEquals("PENDING", only(station(false, false)).progress());
        assertEquals("ABSENT", only(station(false, true), station(true, true)).progress());
        assertEquals("PENDING", only(station(true, true), station(false, false)).progress());
        assertNull(only(station(false, true)).finalScore());
    }

    private static ExamReportsService.LatestStudentExam only(ExamReportsService.LatestExamStationRow... rows) {
        var latest = ExamReportsService.buildLatestStudentExams(List.of(rows));
        assertEquals(1, latest.size());
        return latest.getFirst();
    }

    private static ExamReportsService.LatestExamStationRow finalized(String weight, String score) {
        return new ExamReportsService.LatestExamStationRow(1L, 11L, "Prova", "OPEN", new BigDecimal(weight),
            true, true, new BigDecimal(score), false);
    }

    private static ExamReportsService.LatestExamStationRow station(boolean started, boolean occurrence) {
        return new ExamReportsService.LatestExamStationRow(1L, 11L, "Prova", "OPEN", BigDecimal.ONE,
            started, false, null, occurrence);
    }
}

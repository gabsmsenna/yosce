package br.com.easyosce.management;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.math.BigDecimal;
import java.util.List;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

class LatestStudentExamsTest {
    private static final BigDecimal ONE = BigDecimal.ONE;

    @Test
    void picksTheNewestExamOfEachStudentAndOnlyScoresCompleteOnes() {
        var exams = List.of(
            new ExamReportsService.DashboardExamRow(10L, "Prova antiga", "PUBLISHED"),
            new ExamReportsService.DashboardExamRow(11L, "Prova nova", "OPEN")
        );
        var stations = List.of(
            new ExamReportsService.DashboardStationRow(100L, 10L, ONE),
            new ExamReportsService.DashboardStationRow(110L, 11L, new BigDecimal("2")),
            new ExamReportsService.DashboardStationRow(111L, 11L, ONE)
        );
        var eligibilities = List.of(
            pair(11L, 110L, 1L), pair(11L, 111L, 1L),
            pair(11L, 110L, 2L), pair(11L, 111L, 2L),
            pair(11L, 110L, 3L),
            pair(11L, 110L, 4L), pair(11L, 111L, 4L),
            pair(11L, 110L, 5L),
            pair(10L, 100L, 1L), pair(10L, 100L, 6L)
        );
        var assessments = List.of(
            assessment(10L, 100L, 1L, true, "2.00"),
            assessment(10L, 100L, 6L, true, "9.00"),
            // 1: as duas estações finalizadas, com pesos 2 e 1
            assessment(11L, 110L, 1L, true, "7.00"),
            assessment(11L, 111L, 1L, true, "10.00"),
            // 2: uma finalizada e outra pendente, 5: só rascunho
            assessment(11L, 110L, 2L, true, "8.00"),
            assessment(11L, 110L, 5L, false, null)
        );
        var occurrences = List.of(
            new ExamReportsService.DashboardOccurrenceRow(11L, 110L, 4L, "ABSENT"),
            new ExamReportsService.DashboardOccurrenceRow(11L, 111L, 4L, "CANCELLED")
        );

        var latest = ExamReportsService.buildLatestStudentExams(
            exams, stations, eligibilities, assessments, occurrences
        ).stream().collect(Collectors.toMap(ExamReportsService.LatestStudentExam::studentId, item -> item));

        assertEquals(6, latest.size());
        assertEquals("Prova nova", latest.get(1L).examTitle());
        assertEquals("COMPLETE", latest.get(1L).progress());
        assertEquals(new BigDecimal("8.00"), latest.get(1L).finalScore());
        assertEquals("IN_PROGRESS", latest.get(2L).progress());
        assertNull(latest.get(2L).finalScore());
        assertEquals("PENDING", latest.get(3L).progress());
        assertEquals("ABSENT", latest.get(4L).progress());
        assertNull(latest.get(4L).finalScore());
        assertEquals("IN_PROGRESS", latest.get(5L).progress());
        assertEquals(10L, latest.get(6L).examId());
        assertEquals(new BigDecimal("9.00"), latest.get(6L).finalScore());
    }

    private static ExamReportsService.DashboardPairRow pair(long exam, long station, long student) {
        return new ExamReportsService.DashboardPairRow(exam, station, student);
    }

    private static ExamReportsService.DashboardAssessmentRow assessment(long exam, long station, long student,
                                                                        boolean finalized, String score) {
        return new ExamReportsService.DashboardAssessmentRow(exam, station, student, finalized,
            score == null ? null : new BigDecimal(score));
    }
}

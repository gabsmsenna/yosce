package br.com.easyosce.management;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;

class CoordinatorDashboardTest {
    @Test
    void summarizesMultipleExamsExcludingDraftsAndOccurrencesFromAverages() {
        var exams = List.of(
            new ExamReportsService.DashboardExamRow(10L, "Prova Publicada", "PUBLISHED"),
            new ExamReportsService.DashboardExamRow(11L, "Prova Aberta", "OPEN"),
            new ExamReportsService.DashboardExamRow(12L, "Prova em Preparo", "PREPARATION")
        );
        var stations = List.of(
            new ExamReportsService.DashboardStationRow(100L, 10L, new BigDecimal("2")),
            new ExamReportsService.DashboardStationRow(101L, 10L, new BigDecimal("1")),
            new ExamReportsService.DashboardStationRow(110L, 11L, new BigDecimal("1"))
        );
        var eligibilities = List.of(
            // Prova 10: estudante 1 completo (7.00 peso 2, 10.00 peso 1 => 8.00), estudante 2 ausente
            new ExamReportsService.DashboardPairRow(10L, 100L, 1L),
            new ExamReportsService.DashboardPairRow(10L, 101L, 1L),
            new ExamReportsService.DashboardPairRow(10L, 100L, 2L),
            new ExamReportsService.DashboardPairRow(10L, 101L, 2L),
            // Prova 11: estudante 1 completo (6.00), estudante 2 com rascunho (incompleto, não entra na média)
            new ExamReportsService.DashboardPairRow(11L, 110L, 1L),
            new ExamReportsService.DashboardPairRow(11L, 110L, 2L)
        );
        var assessments = List.of(
            new ExamReportsService.DashboardAssessmentRow(10L, 100L, 1L, true, new BigDecimal("7.00")),
            new ExamReportsService.DashboardAssessmentRow(10L, 101L, 1L, true, new BigDecimal("10.00")),
            new ExamReportsService.DashboardAssessmentRow(11L, 110L, 1L, true, new BigDecimal("6.00")),
            new ExamReportsService.DashboardAssessmentRow(11L, 110L, 2L, false, new BigDecimal("0.00"))
        );
        var occurrences = List.of(
            new ExamReportsService.DashboardOccurrenceRow(10L, 100L, 2L, "ABSENT"),
            new ExamReportsService.DashboardOccurrenceRow(10L, 101L, 2L, "CANCELLED")
        );

        var dashboard = ExamReportsService.buildCoordinatorDashboard(
            exams, stations, eligibilities, assessments, occurrences
        );

        assertEquals(3, dashboard.totalExams());
        assertEquals(1, dashboard.preparationExams());
        assertEquals(1, dashboard.openExams());
        assertEquals(0, dashboard.closedExams());
        assertEquals(1, dashboard.publishedExams());
        assertEquals(4, dashboard.totalEligibleEntries());
        assertEquals(2, dashboard.totalCompleteStudents());
        assertEquals(new BigDecimal("50.00"), dashboard.overallCompletionRatePercent());
        assertEquals(new BigDecimal("7.00"), dashboard.overallAverageScore());

        // Distribuição global: 6.00 -> "5,00 – 6,99" (1), 8.00 -> "7,00 – 8,99" (1)
        assertEquals(5, dashboard.overallDistribution().size());
        assertEquals(1, dashboard.overallDistribution().get(2).count());
        assertEquals(1, dashboard.overallDistribution().get(3).count());

        var pub = dashboard.exams().get(0);
        assertEquals(10L, pub.examId());
        assertEquals(2, pub.stationCount());
        assertEquals(2, pub.eligibleStudents());
        assertEquals(1, pub.completeStudents());
        assertEquals(0, pub.incompleteStudents());
        assertEquals(1, pub.absentStudents());
        assertEquals(new BigDecimal("50.00"), pub.completionRatePercent());
        assertEquals(new BigDecimal("8.00"), pub.averageFinalScore());
        assertEquals(new BigDecimal("8.00"), pub.minFinalScore());
        assertEquals(new BigDecimal("8.00"), pub.maxFinalScore());
        assertEquals(4, pub.expectedAssessments());
        assertEquals(2, pub.finalizedAssessments());
        assertEquals(1, pub.absentAssessments());
        assertEquals(1, pub.cancelledAssessments());

        var open = dashboard.exams().get(1);
        assertEquals(11L, open.examId());
        assertEquals(1, open.completeStudents());
        assertEquals(1, open.incompleteStudents());
        assertEquals(1, open.draftAssessments());
        assertEquals(new BigDecimal("6.00"), open.averageFinalScore());

        var prep = dashboard.exams().get(2);
        assertEquals(12L, prep.examId());
        assertEquals(0, prep.eligibleStudents());
        assertEquals(new BigDecimal("0.00"), prep.completionRatePercent());
        assertNull(prep.averageFinalScore());
    }

    @Test
    void handlesEmptyInstitutionWithoutScores() {
        var dashboard = ExamReportsService.buildCoordinatorDashboard(
            List.of(), List.of(), List.of(), List.of(), List.of()
        );

        assertEquals(0, dashboard.totalExams());
        assertEquals(new BigDecimal("0.00"), dashboard.overallCompletionRatePercent());
        assertNull(dashboard.overallAverageScore());
        assertEquals(5, dashboard.overallDistribution().size());
        assertEquals(0, dashboard.exams().size());
    }
}

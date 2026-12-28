package br.com.easyosce.management;

import br.com.easyosce.auth.InstitutionAccess;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@Profile("authenticated")
@RestController
@RequestMapping("/api/v1/institutions/{tenant}/management")
class ExamReportsController {
    private final InstitutionAccess access;
    private final ExamReportsService reports;

    ExamReportsController(InstitutionAccess access, ExamReportsService reports) {
        this.access = access;
        this.reports = reports;
    }

    @GetMapping("/report-policy")
    ExamReportsService.ReportPolicy getPolicy(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant) {
        return access.coordinate(jwt, tenant, () -> reports.getPolicy(tenant));
    }

    @PutMapping("/report-policy")
    ExamReportsService.ReportPolicy updatePolicy(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                                 @RequestBody ExamReportsService.ReportPolicyInput input) {
        return access.coordinate(jwt, tenant, actor -> reports.updatePolicy(tenant, input, actor));
    }

    @GetMapping("/dashboard")
    ExamReportsService.CoordinatorDashboard dashboard(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant) {
        return access.coordinate(jwt, tenant, () -> reports.coordinatorDashboard(tenant));
    }

    @GetMapping("/exams/{examId}/collective-report")
    ExamReportsService.CollectiveReport collectiveReport(@AuthenticationPrincipal Jwt jwt,
                                                         @PathVariable long tenant, @PathVariable long examId) {
        return access.coordinate(jwt, tenant, () -> reports.collectiveReport(tenant, examId));
    }

    @GetMapping("/students/latest-exams")
    List<ExamReportsService.LatestStudentExam> latestStudentExams(@AuthenticationPrincipal Jwt jwt,
                                                                  @PathVariable long tenant) {
        return access.coordinate(jwt, tenant, () -> reports.latestStudentExams(tenant));
    }

    @GetMapping("/students/{studentId}/history")
    ExamReportsService.StudentHistoryView studentHistory(@AuthenticationPrincipal Jwt jwt,
                                                         @PathVariable long tenant, @PathVariable long studentId) {
        return access.coordinate(jwt, tenant, () -> reports.studentHistory(tenant, studentId));
    }

    @GetMapping(value = "/exams/{examId}/students/{studentId}/report.pdf", produces = MediaType.APPLICATION_PDF_VALUE)
    ResponseEntity<byte[]> individualPdf(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                         @PathVariable long examId, @PathVariable long studentId) {
        byte[] pdf = access.coordinate(jwt, tenant,
            actor -> reports.generateIndividualPdf(tenant, examId, studentId, actor));
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_PDF);
        headers.setContentDisposition(ContentDisposition.attachment()
            .filename("relatorio-prova-" + examId + "-estudante-" + studentId + ".pdf", StandardCharsets.UTF_8)
            .build());
        return ResponseEntity.ok().headers(headers).body(pdf);
    }
}

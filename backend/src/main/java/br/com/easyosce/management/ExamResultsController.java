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
class ExamResultsController {
    private final InstitutionAccess access;
    private final ExamResultsService results;

    ExamResultsController(InstitutionAccess access, ExamResultsService results) {
        this.access = access;
        this.results = results;
    }

    @GetMapping("/exams/{examId}/results")
    ExamResultsService.ExamResultsView results(@AuthenticationPrincipal Jwt jwt,
                                               @PathVariable long tenant, @PathVariable long examId) {
        return access.coordinate(jwt, tenant, () -> results.results(tenant, examId));
    }

    @PutMapping("/exams/{examId}/closing")
    ExamResultsService.CloseResult close(@AuthenticationPrincipal Jwt jwt,
                                         @PathVariable long tenant, @PathVariable long examId) {
        return access.coordinate(jwt, tenant, actor -> results.closeExam(tenant, examId, actor));
    }

    @PutMapping("/exams/{examId}/stations/{stationId}/students/{studentId}/occurrence")
    ExamResultsService.ExamResultsView occurrence(@AuthenticationPrincipal Jwt jwt,
                                                  @PathVariable long tenant, @PathVariable long examId,
                                                  @PathVariable long stationId, @PathVariable long studentId,
                                                  @RequestBody ExamResultsService.OccurrenceInput input) {
        return access.coordinate(jwt, tenant,
            actor -> results.recordOccurrence(tenant, examId, stationId, studentId, input, actor));
    }

    @GetMapping("/exams/{examId}/stations/{stationId}/students/{studentId}/assessment")
    ExamResultsService.AssessmentDetail assessment(@AuthenticationPrincipal Jwt jwt,
                                                   @PathVariable long tenant, @PathVariable long examId,
                                                   @PathVariable long stationId, @PathVariable long studentId) {
        return access.coordinate(jwt, tenant, () -> results.assessmentDetail(tenant, examId, stationId, studentId));
    }

    @PostMapping("/exams/{examId}/stations/{stationId}/students/{studentId}/rectifications")
    ExamResultsService.AssessmentDetail rectify(@AuthenticationPrincipal Jwt jwt,
                                                @PathVariable long tenant, @PathVariable long examId,
                                                @PathVariable long stationId, @PathVariable long studentId,
                                                @RequestBody ExamResultsService.RectificationInput input) {
        return access.coordinate(jwt, tenant,
            actor -> results.rectifyAssessment(tenant, examId, stationId, studentId, input, actor));
    }

    @PostMapping("/exams/{examId}/publications")
    ExamResultsService.ExamResultsView publish(@AuthenticationPrincipal Jwt jwt,
                                               @PathVariable long tenant, @PathVariable long examId) {
        return access.coordinate(jwt, tenant, actor -> results.publishExam(tenant, examId, actor));
    }

    @GetMapping(value = "/exams/{examId}/results.csv", produces = "text/csv; charset=utf-8")
    ResponseEntity<byte[]> exportCsv(@AuthenticationPrincipal Jwt jwt,
                                     @PathVariable long tenant, @PathVariable long examId) {
        String csv = access.coordinate(jwt, tenant, actor -> results.exportCsv(tenant, examId, actor));
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(new MediaType("text", "csv", StandardCharsets.UTF_8));
        headers.setContentDisposition(ContentDisposition.attachment()
            .filename("prova-" + examId + "-resultados.csv", StandardCharsets.UTF_8).build());
        return ResponseEntity.ok().headers(headers).body(csv.getBytes(StandardCharsets.UTF_8));
    }

    @GetMapping("/audit-log")
    List<ExamResultsService.AuditEvent> auditLog(@AuthenticationPrincipal Jwt jwt,
                                                 @PathVariable long tenant,
                                                 @RequestParam(required = false) Long examId) {
        return access.coordinate(jwt, tenant, () -> results.auditLog(tenant, examId));
    }
}

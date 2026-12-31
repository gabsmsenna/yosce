package br.com.easyosce.assessment;

import br.com.easyosce.auth.InstitutionAccess;
import java.util.List;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ProblemDetail;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@Profile("authenticated")
@RestController
@RequestMapping("/api/v1/institutions")
class AuthenticatedAssessmentController {
    private static final String STATIONS = "/{tenant}/stations";
    private static final String ASSESSMENT = STATIONS + "/{station}/assessments/{student}";
    private final InstitutionAccess access;
    private final AssessmentService assessments;

    AuthenticatedAssessmentController(InstitutionAccess access, AssessmentService assessments) {
        this.access = access;
        this.assessments = assessments;
    }

    @GetMapping
    List<InstitutionAccess.Institution> institutions(@AuthenticationPrincipal Jwt jwt) {
        return access.institutions(jwt);
    }

    @GetMapping(STATIONS)
    List<AssessmentService.Station> stations(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant) {
        return access.within(jwt, tenant, examiner -> assessments.stations(tenant, examiner));
    }

    @GetMapping(STATIONS + "/dashboard")
    List<AssessmentService.DashboardStation> dashboard(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant) {
        return access.withinSnapshot(jwt, tenant, examiner -> assessments.dashboard(tenant, examiner));
    }

    record Identification(String code) {}

    @GetMapping(STATIONS + "/{station}/eligible-students")
    List<AssessmentService.EligibleStudent> eligibleStudents(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                                      @PathVariable long station) {
        return access.within(jwt, tenant, examiner -> assessments.eligibleStudents(tenant, examiner, station));
    }

    @GetMapping(STATIONS + "/{station}/offline-pack")
    AssessmentService.OfflinePack offlinePack(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                              @PathVariable long station) {
        return access.withinSnapshot(jwt, tenant, examiner -> assessments.offlinePack(tenant, examiner, station));
    }

    @PostMapping("/{tenant}/finalized-assessments/search")
    List<AssessmentService.FinalizedSummary> finalized(@AuthenticationPrincipal Jwt jwt,
                                                      @PathVariable long tenant,
                                                      @RequestBody Identification identification) {
        return access.within(jwt, tenant, examiner -> assessments.finalizedByCode(tenant, identification.code()));
    }

    // POST keeps the student code out of the URL and request path logs.
    @PostMapping(STATIONS + "/{station}/eligible-student")
    AssessmentService.Student lookup(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                     @PathVariable long station, @RequestBody Identification identification) {
        return access.within(jwt, tenant, examiner -> identify(tenant, examiner, station, identification));
    }

    @PutMapping(ASSESSMENT)
    AssessmentService.View start(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                  @PathVariable long station, @PathVariable long student,
                                  @RequestBody(required = false) Identification identification) {
        return access.within(jwt, tenant, examiner -> {
            if (identification != null && identify(tenant, examiner, station, identification).id() != student) {
                throw AssessmentFailure.missing("Código indisponível para esta estação.");
            }
            return assessments.startAuthenticated(tenant, examiner, station, student);
        });
    }

    @GetMapping(ASSESSMENT)
    AssessmentService.View read(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                 @PathVariable long station, @PathVariable long student) {
        return access.withinSnapshot(jwt, tenant, examiner -> assessments.readAuthenticated(tenant, examiner, station, student));
    }

    record Answer(int optionId, Long revision) {}

    @PutMapping(ASSESSMENT + "/answers/{position}")
    AssessmentService.View save(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                 @PathVariable long station, @PathVariable long student,
                                 @PathVariable int position, @RequestBody Answer answer) {
        return access.within(jwt, tenant, examiner ->
            assessments.save(tenant, examiner, station, student, position, answer.optionId(), answer.revision()));
    }

    record Notes(String notes, Long revision) {}

    @PutMapping(ASSESSMENT + "/notes")
    AssessmentService.View saveNotes(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                     @PathVariable long station, @PathVariable long student,
                                     @RequestBody Notes body) {
        return access.within(jwt, tenant, examiner ->
            assessments.saveNotes(tenant, examiner, station, student, body.notes(), body.revision()));
    }

    @PutMapping(ASSESSMENT + "/draft-operations/{operation}")
    AssessmentService.Acknowledgement sync(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                           @PathVariable long station, @PathVariable long student,
                                           @PathVariable UUID operation, @RequestBody AssessmentService.DraftChange change) {
        return access.within(jwt, tenant, examiner -> assessments.sync(tenant, examiner, station, student, operation, change));
    }

    record Finalization(Long revision, String notes) {}

    @PutMapping(ASSESSMENT + "/finalization")
    AssessmentService.View finish(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                   @PathVariable long station, @PathVariable long student,
                                   @RequestBody(required = false) Finalization finalization) {
        Long revision = finalization == null ? null : finalization.revision();
        String notes = finalization == null ? null : finalization.notes();
        return access.within(jwt, tenant, examiner -> assessments.finish(tenant, examiner, station, student, revision, notes));
    }

    @PutMapping(ASSESSMENT + "/offline-submissions/{submission}")
    AssessmentService.View offlineSubmit(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                         @PathVariable long station, @PathVariable long student,
                                         @PathVariable UUID submission,
                                         @RequestBody AssessmentService.OfflineSubmission body) {
        return access.withinAccount(jwt, tenant, ctx ->
            assessments.offlineSubmit(tenant, ctx.accountId(), ctx.examinerId(), station, student, submission, body));
    }

    private AssessmentService.Student identify(long tenant, long examiner, long station, Identification identification) {
        return assessments.lookupCode(tenant, examiner, station, identification.code() == null ? "" : identification.code());
    }

    @ExceptionHandler(AssessmentFailure.class)
    ProblemDetail failure(AssessmentFailure failure) {
        ProblemDetail detail = ProblemDetail.forStatusAndDetail(failure.status, failure.getMessage());
        if (failure.code != null) {
            detail.setProperty("code", failure.code);
        }
        return detail;
    }
}

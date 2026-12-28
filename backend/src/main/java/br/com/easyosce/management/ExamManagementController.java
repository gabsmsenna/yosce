package br.com.easyosce.management;

import br.com.easyosce.auth.InstitutionAccess;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@Profile("authenticated")
@RestController
@RequestMapping("/api/v1/institutions/{tenant}/management")
class ExamManagementController {
    private final InstitutionAccess access;
    private final ExamManagement management;

    ExamManagementController(InstitutionAccess access, ExamManagement management) {
        this.access = access;
        this.management = management;
    }

    @GetMapping
    ExamManagement.Overview overview(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant) {
        return access.coordinate(jwt, tenant, () -> management.overview(tenant));
    }

    @PostMapping("/students")
    ExamManagement.RegisteredStudent student(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                             @RequestBody ExamManagement.StudentRegistrationInput input) {
        return access.coordinate(jwt, tenant, () -> management.createStudent(tenant, input));
    }

    @PutMapping("/students/{id}")
    ExamManagement.Student updateStudent(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                         @PathVariable long id, @RequestBody ExamManagement.StudentInput input) {
        return access.coordinate(jwt, tenant, () -> management.updateStudent(tenant, id, input));
    }

    @PostMapping("/checklists")
    ExamManagement.Draft draft(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                               @RequestBody ExamManagement.ChecklistInput input) {
        return access.coordinate(jwt, tenant, () -> management.createDraft(tenant, input));
    }

    @PutMapping("/checklists/{id}")
    ExamManagement.Draft updateDraft(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                     @PathVariable long id, @RequestBody ExamManagement.ChecklistInput input) {
        return access.coordinate(jwt, tenant, () -> management.updateDraft(tenant, id, input));
    }

    @PutMapping("/checklists/{id}/publication")
    ExamManagement.Draft publish(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant, @PathVariable long id) {
        return access.coordinate(jwt, tenant, () -> management.publish(tenant, id));
    }

    @PostMapping("/exams")
    ExamManagement.ConfiguredExam exam(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                             @RequestBody ExamManagement.ExamInput input) {
        return access.coordinate(jwt, tenant, () -> management.createExam(tenant, input));
    }

    @PutMapping("/exams/{id}")
    ExamManagement.ConfiguredExam updateExam(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                             @PathVariable long id, @RequestBody ExamManagement.ExamInput input) {
        return access.coordinate(jwt, tenant, () -> management.updateExam(tenant, id, input));
    }

    @DeleteMapping("/exams/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteExam(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant, @PathVariable long id) {
        access.coordinate(jwt, tenant, () -> {
            management.deleteExam(tenant, id);
            return null;
        });
    }

    @PostMapping("/exams/{id}/stations")
    ExamManagement.Station station(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                   @PathVariable long id, @RequestBody ExamManagement.StationInput input) {
        return access.coordinate(jwt, tenant, () -> management.addStation(tenant, id, input));
    }

    @GetMapping("/exams/{id}/stations/{station}")
    ExamManagement.StationDetail stationDetail(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                                               @PathVariable long id, @PathVariable long station) {
        return access.coordinate(jwt, tenant, () -> management.stationDetail(tenant, id, station));
    }

    @PutMapping("/exams/{id}/opening")
    ExamManagement.ConfiguredExam open(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant, @PathVariable long id) {
        return access.coordinate(jwt, tenant, actor -> management.open(tenant, id, actor));
    }
}

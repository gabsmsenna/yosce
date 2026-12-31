package br.com.easyosce.assessment;

import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.*;

@Profile("demo")
@RestController
@RequestMapping(value = "/api/v1/stations", headers = "X-OSCE-Demo=1")
class DemoAssessmentController {
    private static final long DEMO_TENANT = 1;
    private static final long DEMO_EXAMINER = 1;
    private static final String ASSESSMENT = "/{station}/assessments/{student}";

    private final AssessmentService assessments;

    DemoAssessmentController(AssessmentService assessments) {
        this.assessments = assessments;
    }

    @GetMapping
    List<AssessmentService.Station> stations() {
        return assessments.stations(DEMO_TENANT, DEMO_EXAMINER);
    }

    @GetMapping("/dashboard")
    List<AssessmentService.DashboardStation> dashboard() {
        return assessments.dashboard(DEMO_TENANT, DEMO_EXAMINER);
    }

    @GetMapping("/{station}/eligible-student")
    AssessmentService.Student lookup(@PathVariable long station, @RequestParam String registration) {
        return assessments.lookup(DEMO_TENANT, DEMO_EXAMINER, station, registration);
    }

    @GetMapping("/{station}/eligible-students")
    List<AssessmentService.EligibleStudent> eligibleStudents(@PathVariable long station) {
        return assessments.eligibleStudents(DEMO_TENANT, DEMO_EXAMINER, station);
    }

    @PutMapping(ASSESSMENT)
    AssessmentService.View start(@PathVariable long station, @PathVariable long student) {
        return assessments.start(DEMO_TENANT, DEMO_EXAMINER, station, student);
    }

    @GetMapping(ASSESSMENT)
    AssessmentService.View read(@PathVariable long station, @PathVariable long student) {
        return assessments.read(DEMO_TENANT, DEMO_EXAMINER, station, student);
    }

    record Answer(int optionId) {}

    @PutMapping(ASSESSMENT + "/answers/{position}")
    AssessmentService.View save(@PathVariable long station, @PathVariable long student,
                                @PathVariable int position, @RequestBody Answer answer) {
        return assessments.save(DEMO_TENANT, DEMO_EXAMINER, station, student, position, answer.optionId());
    }

    @PutMapping(ASSESSMENT + "/finalization")
    AssessmentService.View finish(@PathVariable long station, @PathVariable long student) {
        return assessments.finish(DEMO_TENANT, DEMO_EXAMINER, station, student);
    }

    @ExceptionHandler(AssessmentFailure.class)
    ProblemDetail failure(AssessmentFailure failure) {
        return ProblemDetail.forStatusAndDetail(failure.status, failure.getMessage());
    }
}

package br.com.easyosce.assessment;

import org.springframework.http.HttpStatus;

final class AssessmentFailure extends RuntimeException {
    final HttpStatus status;

    private AssessmentFailure(HttpStatus status, String message) {
        super(message);
        this.status = status;
    }

    static AssessmentFailure missing(String message) {
        return new AssessmentFailure(HttpStatus.NOT_FOUND, message);
    }

    static AssessmentFailure invalid(String message) {
        return new AssessmentFailure(HttpStatus.UNPROCESSABLE_CONTENT, message);
    }

    static AssessmentFailure conflict(String message) {
        return new AssessmentFailure(HttpStatus.CONFLICT, message);
    }
}

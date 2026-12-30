package br.com.easyosce.assessment;

import org.springframework.http.HttpStatus;

final class AssessmentFailure extends RuntimeException {
    final HttpStatus status;
    final String code;

    private AssessmentFailure(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    static AssessmentFailure missing(String message) {
        return new AssessmentFailure(HttpStatus.NOT_FOUND, null, message);
    }

    static AssessmentFailure invalid(String message) {
        return new AssessmentFailure(HttpStatus.UNPROCESSABLE_CONTENT, null, message);
    }

    static AssessmentFailure conflict(String message) {
        return new AssessmentFailure(HttpStatus.CONFLICT, null, message);
    }

    static AssessmentFailure conflict(String code, String message) {
        return new AssessmentFailure(HttpStatus.CONFLICT, code, message);
    }
}

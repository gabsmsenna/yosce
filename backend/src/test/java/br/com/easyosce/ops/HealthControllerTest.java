package br.com.easyosce.ops;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

class HealthControllerTest {
    @Test
    void reportsUpWhenDatabaseCheckSucceeds() {
        var controller = new HealthController(() -> {});

        var response = controller.health();

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals(Map.of("status", "UP"), response.getBody());
        assertEquals("no-store", response.getHeaders().getCacheControl());
    }

    @Test
    void reportsServiceUnavailableWhenDatabaseCheckFails() {
        var controller = new HealthController(() -> {
            throw new IllegalStateException("database offline");
        });

        var response = controller.health();

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, response.getStatusCode());
        assertEquals(Map.of("status", "DOWN"), response.getBody());
        assertEquals("no-store", response.getHeaders().getCacheControl());
    }
}

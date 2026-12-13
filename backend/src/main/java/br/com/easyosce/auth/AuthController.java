package br.com.easyosce.auth;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Profile("authenticated")
@RequestMapping("/api/v1/auth")
class AuthController {
    static final String COOKIE = "osce_refresh";
    private final LocalSessionService sessions;
    private final String origin;

    AuthController(LocalSessionService sessions, @Value("${osce.auth.origin}") String origin) {
        this.sessions = sessions;
        this.origin = origin;
    }

    record Credentials(String email, String password, Boolean keepSignedIn) {}
    record Access(String accessToken, Instant expiresAt, java.util.UUID accountId) {}

    @PostMapping("/login")
    ResponseEntity<?> login(@RequestHeader(name = "Origin", required = false) String requestOrigin,
                            @RequestHeader(name = "X-OSCE-Intent", required = false) String intent,
                            @CookieValue(name = COOKIE, required = false) String refresh,
                            @RequestBody Credentials credentials) {
        verifyBrowser(requestOrigin, intent);
        return authenticated(sessions.login(credentials.email(), credentials.password(), refresh,
            !Boolean.FALSE.equals(credentials.keepSignedIn())));
    }

    @PostMapping("/refresh")
    ResponseEntity<?> refresh(@RequestHeader(name = "Origin", required = false) String requestOrigin,
                              @RequestHeader(name = "X-OSCE-Intent", required = false) String intent,
                              @CookieValue(name = COOKIE, required = false) String refresh) {
        verifyBrowser(requestOrigin, intent);
        LocalSessionService.Tokens tokens = sessions.rotate(refresh);
        if (tokens == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).cacheControl(CacheControl.noStore())
                .header(HttpHeaders.SET_COOKIE, cookie("", Duration.ZERO))
                .body(Map.of("detail", "Sua sessão terminou. Entre novamente."));
        }
        return authenticated(tokens);
    }

    @PostMapping("/logout")
    ResponseEntity<Void> logout(@RequestHeader(name = "Origin", required = false) String requestOrigin,
                                @RequestHeader(name = "X-OSCE-Intent", required = false) String intent,
                                @CookieValue(name = COOKIE, required = false) String refresh) {
        verifyBrowser(requestOrigin, intent);
        sessions.logout(refresh);
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore())
            .header(HttpHeaders.SET_COOKIE, cookie("", Duration.ZERO)).build();
    }

    private void verifyBrowser(String requestOrigin, String intent) {
        if (!origin.equals(requestOrigin) || !"session".equals(intent)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Origem da sessão inválida.");
        }
    }

    private static ResponseEntity<Access> authenticated(LocalSessionService.Tokens tokens) {
        Duration remaining = Duration.between(Instant.now(), tokens.sessionExpiresAt());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header(HttpHeaders.SET_COOKIE,
            cookie(tokens.refreshToken(), tokens.keepSignedIn() ? remaining : null))
            .body(new Access(tokens.accessToken(), tokens.accessExpiresAt(), tokens.accountId()));
    }

    private static String cookie(String token, Duration maxAge) {
        var cookie = ResponseCookie.from(COOKIE, token).httpOnly(true).secure(true).sameSite("Strict")
            .path("/api/v1/auth");
        if (maxAge != null) cookie.maxAge(maxAge.isNegative() ? Duration.ZERO : maxAge);
        return cookie.build().toString();
    }
}

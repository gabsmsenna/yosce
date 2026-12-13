package br.com.easyosce.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("authenticated")
class LocalSessionService {
    static final Duration ACCESS_LIFETIME = Duration.ofMinutes(15);
    static final Duration SESSION_LIFETIME = Duration.ofHours(8);

    private final JdbcClient db;
    private final PasswordEncoder passwords;
    private final JwtEncoder jwt;
    private final SecureRandom random = new SecureRandom();
    private final String dummyHash;
    private Instant windowEnds = Instant.EPOCH;
    private int attempts;

    LocalSessionService(JdbcClient db, PasswordEncoder passwords, JwtEncoder jwt) {
        this.db = db;
        this.passwords = passwords;
        this.jwt = jwt;
        this.dummyHash = passwords.encode(randomToken());
    }

    record Account(UUID id, String passwordHash, boolean active) {}
    record Session(UUID id, UUID accountId, OffsetDateTime expiresAt, OffsetDateTime revokedAt,
                   String currentHash, boolean active, boolean keepSignedIn) {}
    record Tokens(String accessToken, Instant accessExpiresAt, String refreshToken, Instant sessionExpiresAt, UUID accountId, boolean keepSignedIn) {}

    @Transactional
    public Tokens login(String email, String password, String previousRefresh, boolean keepSignedIn) {
        limitLoginAttempts();
        if (email == null || password == null || email.length() > 320 || password.length() > 256) {
            throw badCredentials();
        }
        Account account = db.sql("select id, password_hash, active from evaluator_account where email = ?")
            .param(email.strip().toLowerCase(Locale.ROOT)).query(Account.class).optional().orElse(null);
        boolean valid = passwords.matches(password, account == null ? dummyHash : account.passwordHash());
        if (!valid || account == null || !account.active()) throw badCredentials();

        logout(previousRefresh);
        Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        Instant expiresAt = now.plus(SESSION_LIFETIME);
        UUID id = UUID.randomUUID();
        String refresh = randomToken();
        String hash = hash(refresh);
        db.sql("insert into evaluator_session (id, account_id, expires_at, current_hash, keep_signed_in) values (?, ?, ?, ?, ?)")
            .params(id, account.id(), expiresAt.atOffset(ZoneOffset.UTC), hash, keepSignedIn).update();
        insertRefresh(id, hash);
        return tokens(id, account.id(), refresh, expiresAt, now, keepSignedIn);
    }

    @Transactional
    public Tokens rotate(String refresh) {
        String previousHash = tokenHash(refresh);
        if (previousHash == null) return null;
        Session session = lockSession(previousHash);
        Instant now = Instant.now();
        if (session == null || !session.active() || session.revokedAt() != null
            || !session.expiresAt().toInstant().isAfter(now)) return null;

        if (!session.currentHash().equals(previousHash)) {
            revoke(session.id());
            return null; // Commit the revocation before returning 401 in the controller.
        }

        String successor = randomToken();
        String nextHash = hash(successor);
        insertRefresh(session.id(), nextHash);
        db.sql("update evaluator_session set current_hash = ? where id = ?").params(nextHash, session.id()).update();
        return tokens(session.id(), session.accountId(), successor, session.expiresAt().toInstant(),
            now.truncatedTo(ChronoUnit.SECONDS), session.keepSignedIn());
    }

    @Transactional
    public void logout(String refresh) {
        String hash = tokenHash(refresh);
        if (hash == null) return;
        Session session = lockSession(hash);
        if (session != null) revoke(session.id());
    }

    private Session lockSession(String hash) {
        return db.sql("""
            select s.id, s.account_id, s.expires_at, s.revoked_at, s.current_hash, a.active, s.keep_signed_in
            from evaluator_refresh_token t join evaluator_session s on s.id = t.session_id
            join evaluator_account a on a.id = s.account_id
            where t.token_hash = ? for update of s
            """).param(hash).query(Session.class).optional().orElse(null);
    }

    private void revoke(UUID id) {
        db.sql("update evaluator_session set revoked_at = current_timestamp where id = ? and revoked_at is null")
            .param(id).update();
    }

    private void insertRefresh(UUID id, String hash) {
        db.sql("insert into evaluator_refresh_token (token_hash, session_id) values (?, ?)").params(hash, id).update();
    }

    private Tokens tokens(UUID id, UUID account, String refresh, Instant sessionExpiry, Instant now, boolean keepSignedIn) {
        Instant accessExpiry = now.plus(ACCESS_LIFETIME);
        if (accessExpiry.isAfter(sessionExpiry)) accessExpiry = sessionExpiry;
        JwtClaimsSet claims = JwtClaimsSet.builder()
            .issuer(SecurityConfiguration.ISSUER).audience(List.of(SecurityConfiguration.AUDIENCE))
            .subject(account.toString()).claim("sid", id.toString()).id(UUID.randomUUID().toString())
            .issuedAt(now).expiresAt(accessExpiry).build();
        String access = jwt.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims))
            .getTokenValue();
        return new Tokens(access, accessExpiry, refresh, sessionExpiry, account, keepSignedIn);
    }

    private synchronized void limitLoginAttempts() {
        Instant now = Instant.now();
        if (!now.isBefore(windowEnds)) {
            windowEnds = now.plusSeconds(60);
            attempts = 0;
        }
        if (++attempts > 60) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Muitas tentativas. Aguarde um minuto.");
        }
    }

    private String randomToken() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String tokenHash(String token) {
        return token != null && token.length() == 43 ? hash(token) : null;
    }

    private static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static ResponseStatusException badCredentials() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "E-mail ou senha inválidos.");
    }
}

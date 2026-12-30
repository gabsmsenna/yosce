package br.com.easyosce.auth;

import java.util.List;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.LongFunction;
import java.util.function.Supplier;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("authenticated")
public class InstitutionAccess {
    private final JdbcClient db;

    public InstitutionAccess(JdbcClient db) {
        this.db = db;
    }

    public record Institution(long id, String name, boolean canEvaluate, boolean canCoordinate) {}
    public record EvaluatorContext(UUID accountId, long examinerId) {}
    private record Membership(long tenantId, boolean canEvaluate, boolean canCoordinate) {}

    @Transactional(readOnly = true)
    public List<Institution> institutions(Jwt jwt) {
        UUID account = requireSession(jwt);
        List<Membership> memberships = db.sql("""
            select tenant_id, bool_or(evaluator) as can_evaluate, bool_or(coordinator) as can_coordinate
            from (
                select tenant_id, true as evaluator, false as coordinator from evaluator_membership
                where account_id = ? and active
                union all
                select tenant_id, false, true from coordinator_membership where account_id = ? and active
            ) memberships group by tenant_id order by tenant_id
            """).params(account, account).query(Membership.class).list();
        return memberships.stream().map(membership -> {
            applyTenant(membership.tenantId());
            String name = db.sql("select name from institution where id = ?")
                .param(membership.tenantId()).query(String.class).single();
            return new Institution(membership.tenantId(), name, membership.canEvaluate(), membership.canCoordinate());
        }).toList();
    }

    @Transactional
    public <T> T coordinate(Jwt jwt, long tenant, Supplier<T> work) {
        return coordinate(jwt, tenant, ignored -> work.get());
    }

    @Transactional
    public <T> T coordinate(Jwt jwt, long tenant, Function<UUID, T> work) {
        UUID account = requireSession(jwt);
        boolean allowed = db.sql("""
            select exists(select 1 from coordinator_membership where account_id = ? and tenant_id = ? and active)
            """).params(account, tenant).query(Boolean.class).single();
        if (!allowed) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Instituição indisponível.");
        applyTenant(tenant);
        db.sql("select set_config('osce.coordinator', 'true', true)").query(String.class).single();
        return work.apply(account);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public <T> T withinSnapshot(Jwt jwt, long tenant, LongFunction<T> work) {
        return withEvaluator(jwt, tenant, ctx -> work.apply(ctx.examinerId()));
    }

    @Transactional
    public <T> T within(Jwt jwt, long tenant, LongFunction<T> work) {
        return withEvaluator(jwt, tenant, ctx -> work.apply(ctx.examinerId()));
    }

    @Transactional
    public <T> T withinAccount(Jwt jwt, long tenant, Function<EvaluatorContext, T> work) {
        return withEvaluator(jwt, tenant, work);
    }

    private <T> T withEvaluator(Jwt jwt, long tenant, Function<EvaluatorContext, T> work) {
        UUID account = requireSession(jwt);
        long examiner = db.sql("""
            select examiner_id from evaluator_membership where account_id = ? and tenant_id = ? and active
            """).params(account, tenant).query(Long.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Instituição indisponível."));
        applyTenant(tenant);
        return work.apply(new EvaluatorContext(account, examiner));
    }

    private UUID requireSession(Jwt jwt) {
        UUID account = UUID.fromString(jwt.getSubject());
        UUID session = UUID.fromString(jwt.getClaimAsString("sid"));
        boolean active = db.sql("""
            select exists(select 1 from evaluator_session s join evaluator_account a on a.id = s.account_id
                where s.id = ? and s.account_id = ? and a.active and s.revoked_at is null
                  and s.expires_at > current_timestamp)
            """).params(session, account).query(Boolean.class).single();
        if (!active) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sua sessão terminou. Entre novamente.");
        return account;
    }

    private void applyTenant(long tenant) {
        db.sql("select set_config('osce.tenant_id', ?, true)").param(Long.toString(tenant)).query(String.class).single();
    }
}

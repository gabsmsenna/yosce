package br.com.easyosce.auth;

import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.crypto.password.PasswordEncoder;

@Configuration
@Profile("authenticated")
@ConditionalOnProperty(name = "osce.auth.fixtures.enabled", havingValue = "true", matchIfMissing = true)
class LocalFixtureConfiguration {
    private static final String HORIZON_EVALUATOR = "avaliador.horizonte@example.test";
    private static final String HORIZON_VISITOR = "visitante@example.test";

    @Bean
    ApplicationRunner localAccounts(@Value("${spring.flyway.url}") String url,
                                    @Value("${spring.flyway.user}") String user,
                                    @Value("${spring.flyway.password}") String dbPassword,
                                    @Value("${osce.auth.fixture-password}") String password,
                                    @Value("${osce.auth.cross-institution-fixtures}") boolean crossInstitutionFixtures,
                                    PasswordEncoder encoder) {
        return args -> {
            if (password.length() < 12 || password.length() > 256) {
                throw new IllegalArgumentException("OSCE_FIXTURE_PASSWORD precisa ter entre 12 e 256 caracteres.");
            }
            JdbcClient admin = JdbcClient.create(new DriverManagerDataSource(url, user, dbPassword));
            UUID evaluator = account(admin, "avaliador@example.test", encoder.encode(password));
            membership(admin, evaluator, 1, 1);
            UUID coordinator = account(admin, "coordenador@example.test", encoder.encode(password));
            admin.sql("insert into coordinator_membership (account_id, tenant_id) values (?, 1) on conflict do nothing")
                .param(coordinator).update();
            if (crossInstitutionFixtures) {
                membership(admin, account(admin, HORIZON_EVALUATOR, encoder.encode(password)), 2, 2);
                membership(admin, account(admin, HORIZON_VISITOR, encoder.encode(password)), 2, 3);
            }
            admin.sql("update evaluator_account set active = ? where email in (?, ?) and active <> ?")
                .params(crossInstitutionFixtures, HORIZON_EVALUATOR, HORIZON_VISITOR, crossInstitutionFixtures).update();
        };
    }

    private static UUID account(JdbcClient admin, String email, String hash) {
        admin.sql("insert into evaluator_account (email, password_hash) values (?, ?) on conflict (email) do nothing")
            .params(email, hash).update();
        return admin.sql("select id from evaluator_account where email = ?").param(email).query(UUID.class).single();
    }

    private static void membership(JdbcClient admin, UUID account, long tenant, long examiner) {
        admin.sql("""
            insert into evaluator_membership (account_id, tenant_id, examiner_id) values (?, ?, ?)
            on conflict (account_id, tenant_id) do nothing
            """).params(account, tenant, examiner).update();
    }
}

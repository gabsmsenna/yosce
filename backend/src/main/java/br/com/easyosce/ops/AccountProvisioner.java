package br.com.easyosce.ops;

import java.util.Locale;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.crypto.password.PasswordEncoder;

@Configuration
@Profile("provision")
public class AccountProvisioner {
    public record Request(
        long institutionId,
        String institutionName,
        String email,
        String password,
        String examinerName,
        boolean coordinator,
        boolean evaluator,
        boolean active
    ) {
        public static Request parse(
            long institutionId,
            String institutionName,
            String email,
            String password,
            String examinerName,
            boolean coordinator,
            boolean evaluator,
            boolean active
        ) {
            if (institutionId <= 0) {
                throw new IllegalArgumentException("institution-id precisa ser positivo.");
            }
            String normalizedEmail = email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
            if (normalizedEmail.isEmpty() || !normalizedEmail.contains("@")) {
                throw new IllegalArgumentException("Informe um --email válido.");
            }
            if (password != null && (password.length() < 12 || password.length() > 256)) {
                throw new IllegalArgumentException("A senha precisa ter entre 12 e 256 caracteres.");
            }
            String normalizedInstitution = trimToNull(institutionName);
            String normalizedExaminer = trimToNull(examinerName);
            if (active && !coordinator && !evaluator) {
                throw new IllegalArgumentException("Conta ativa precisa de --coordinator=true e/ou --evaluator=true.");
            }
            if (evaluator && normalizedExaminer == null) {
                throw new IllegalArgumentException("Informe --name para contas com --evaluator=true.");
            }
            return new Request(
                institutionId,
                normalizedInstitution,
                normalizedEmail,
                password,
                normalizedExaminer,
                coordinator,
                evaluator,
                active
            );
        }

        private static String trimToNull(String value) {
            if (value == null) return null;
            String trimmed = value.trim();
            return trimmed.isEmpty() ? null : trimmed;
        }
    }

    @Bean
    ApplicationRunner provisionAccountRunner(
        @Value("${spring.flyway.url}") String url,
        @Value("${spring.flyway.user}") String user,
        @Value("${spring.flyway.password}") String dbPassword,
        PasswordEncoder encoder
    ) {
        return args -> {
            Request request = fromArguments(args);
            JdbcClient admin = JdbcClient.create(new DriverManagerDataSource(url, user, dbPassword));
            provision(admin, encoder, request);
            System.out.printf(
                "Conta provisionada: email=%s institutionId=%d active=%s coordinator=%s evaluator=%s%n",
                request.email(),
                request.institutionId(),
                request.active(),
                request.coordinator(),
                request.evaluator()
            );
        };
    }

    static Request fromArguments(ApplicationArguments args) {
        long institutionId = Long.parseLong(option(args, "institution-id", "1"));
        String institutionName = option(args, "institution-name", null);
        String email = option(args, "email", null);
        String password = option(args, "password", System.getenv("OSCE_PROVISION_PASSWORD"));
        String name = option(args, "name", null);
        boolean coordinator = Boolean.parseBoolean(option(args, "coordinator", "false"));
        boolean evaluator = Boolean.parseBoolean(option(args, "evaluator", "false"));
        boolean active = Boolean.parseBoolean(option(args, "active", "true"));
        return Request.parse(institutionId, institutionName, email, password, name, coordinator, evaluator, active);
    }

    static void provision(JdbcClient admin, PasswordEncoder encoder, Request request) {
        if (request.institutionName() != null) {
            admin.sql("""
                insert into institution (id, name) values (?, ?)
                on conflict (id) do update set name = excluded.name
                """).params(request.institutionId(), request.institutionName()).update();
        } else {
            boolean exists = admin.sql("select exists(select 1 from institution where id = ?)")
                .param(request.institutionId()).query(Boolean.class).single();
            if (!exists) {
                throw new IllegalArgumentException(
                    "Instituição " + request.institutionId() + " não existe. Informe --institution-name."
                );
            }
        }

        UUID existingId = admin.sql("select id from evaluator_account where email = ?")
            .param(request.email()).query(UUID.class).optional().orElse(null);

        UUID accountId;
        if (existingId == null) {
            if (request.password() == null) {
                throw new IllegalArgumentException(
                    "Nova conta exige senha via --password ou variável OSCE_PROVISION_PASSWORD."
                );
            }
            accountId = admin.sql("""
                insert into evaluator_account (email, password_hash, active)
                values (?, ?, ?)
                returning id
                """).params(request.email(), encoder.encode(request.password()), request.active())
                .query(UUID.class).single();
        } else {
            accountId = existingId;
            if (request.password() != null) {
                admin.sql("update evaluator_account set password_hash = ?, active = ? where id = ?")
                    .params(encoder.encode(request.password()), request.active(), accountId).update();
            } else {
                admin.sql("update evaluator_account set active = ? where id = ?")
                    .params(request.active(), accountId).update();
            }
        }

        if (request.coordinator()) {
            admin.sql("""
                insert into coordinator_membership (account_id, tenant_id, active)
                values (?, ?, true)
                on conflict (account_id, tenant_id) do update set active = true
                """).params(accountId, request.institutionId()).update();
        } else {
            admin.sql("update coordinator_membership set active = false where account_id = ? and tenant_id = ?")
                .params(accountId, request.institutionId()).update();
        }

        if (request.evaluator()) {
            Long existingExaminer = admin.sql("""
                select examiner_id from evaluator_membership where account_id = ? and tenant_id = ?
                """).params(accountId, request.institutionId()).query(Long.class).optional().orElse(null);

            if (existingExaminer == null) {
                long examinerId = admin.sql("""
                    insert into examiner (tenant_id, id, name)
                    values (?, nextval('academic_id_seq'), ?)
                    returning id
                    """).params(request.institutionId(), request.examinerName()).query(Long.class).single();
                admin.sql("""
                    insert into evaluator_membership (account_id, tenant_id, examiner_id, active)
                    values (?, ?, ?, true)
                    """).params(accountId, request.institutionId(), examinerId).update();
            } else {
                admin.sql("update examiner set name = ? where tenant_id = ? and id = ?")
                    .params(request.examinerName(), request.institutionId(), existingExaminer).update();
                admin.sql("update evaluator_membership set active = true where account_id = ? and tenant_id = ?")
                    .params(accountId, request.institutionId()).update();
            }
        } else {
            admin.sql("update evaluator_membership set active = false where account_id = ? and tenant_id = ?")
                .params(accountId, request.institutionId()).update();
        }
    }

    private static String option(ApplicationArguments args, String name, String fallback) {
        if (!args.containsOption(name)) return fallback;
        var values = args.getOptionValues(name);
        if (values == null || values.isEmpty()) return "true";
        return values.getLast();
    }
}

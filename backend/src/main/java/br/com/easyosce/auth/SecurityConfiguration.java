package br.com.easyosce.auth;

import java.time.Duration;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
class SecurityConfiguration {
    static final String ISSUER = "easy-osce-local";
    static final String AUDIENCE = "easy-osce-api";

    @Bean
    @Profile("authenticated")
    @ConditionalOnWebApplication
    SecurityFilterChain authenticated(HttpSecurity http, JwtDecoder decoder, Environment environment) {
        return http.sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            // Cookie-based auth endpoints enforce the browser origin and an explicit header in AuthController.
            .csrf(csrf -> csrf.disable()).logout(logout -> logout.disable())
            .requestCache(cache -> cache.disable())
            .authorizeHttpRequests(auth -> {
                auth.requestMatchers(HttpMethod.GET, "/api/v1/health").permitAll();
                if (environment.matchesProfiles("preview")) {
                    auth.requestMatchers(HttpMethod.GET, "/", "/index.html", "/service-worker.js", "/assets/**",
                        "/favicon.ico", "/favicon.svg").permitAll();
                }
                auth.requestMatchers("/api/v1/auth/login", "/api/v1/auth/refresh", "/api/v1/auth/logout").permitAll()
                    .requestMatchers("/api/v1/institutions", "/api/v1/institutions/**").authenticated()
                    .anyRequest().denyAll();
            })
            .oauth2ResourceServer(resource -> resource.jwt(jwt -> jwt.decoder(decoder)))
            .build();
    }

    @Bean
    @Profile("!authenticated")
    @ConditionalOnWebApplication
    SecurityFilterChain fallback(HttpSecurity http, org.springframework.core.env.Environment environment) {
        return http.csrf(csrf -> csrf.disable()).logout(logout -> logout.disable())
            .authorizeHttpRequests(auth -> {
                if (environment.matchesProfiles("demo")) auth.requestMatchers("/api/v1/stations", "/api/v1/stations/**").permitAll();
                auth.anyRequest().denyAll();
            })
            .build();
    }

    @Bean
    @Profile("authenticated")
    SecretKey jwtKey(@Value("${osce.auth.signing-key}") String value) {
        byte[] key = java.util.Base64.getDecoder().decode(value);
        if (key.length < 32) throw new IllegalArgumentException("OSCE_JWT_KEY precisa ter pelo menos 32 bytes em base64.");
        return new SecretKeySpec(key, "HmacSHA256");
    }

    @Bean
    @Profile("authenticated")
    JwtEncoder encoder(SecretKey key) {
        return NimbusJwtEncoder.withSecretKey(key).build();
    }

    @Bean
    @Profile("authenticated")
    JwtDecoder decoder(SecretKey key) {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(key).build();
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
            new JwtTimestampValidator(Duration.ZERO), new JwtIssuerValidator(ISSUER),
            new JwtClaimValidator<java.util.List<String>>(JwtClaimNames.AUD, aud -> aud != null && aud.contains(AUDIENCE)),
            new JwtClaimValidator<Object>(JwtClaimNames.EXP, expiry -> expiry != null)
        ));
        return decoder;
    }

    @Bean
    @Profile({"authenticated", "provision"})
    PasswordEncoder passwordEncoder() {
        return new Argon2PasswordEncoder(16, 32, 1, 19 * 1024, 2);
    }
}

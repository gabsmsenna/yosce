package br.com.easyosce.management;

import br.com.easyosce.auth.InstitutionAccess;
import java.util.List;
import java.util.Objects;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Profile("authenticated")
@RestController
@RequestMapping("/api/v1/institutions/{tenant}/management/cohorts")
class CohortManagement {
    private final InstitutionAccess access;
    private final JdbcClient db;

    CohortManagement(InstitutionAccess access, JdbcClient db) {
        this.access = access;
        this.db = db;
    }

    record Input(String name, List<Long> studentIds) {}
    record Cohort(long id, String name, List<Long> studentIds) {}

    @GetMapping
    List<Cohort> list(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant) {
        return access.coordinate(jwt, tenant, () -> db.sql("""
            select c.id, c.name, array(select student_id from cohort_student m
                where m.tenant_id = c.tenant_id and m.cohort_id = c.id order by student_id) as members
            from cohort c where c.tenant_id = ? order by c.name, c.id
            """).param(tenant).query((row, index) -> new Cohort(row.getLong("id"), row.getString("name"),
                List.of((Long[]) row.getArray("members").getArray()))).list());
    }

    @PostMapping
    Cohort create(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant, @RequestBody Input input) {
        return access.coordinate(jwt, tenant, () -> save(tenant, null, input));
    }

    @PutMapping("/{id}")
    Cohort replace(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant, @PathVariable long id,
                   @RequestBody Input input) {
        return access.coordinate(jwt, tenant, () -> save(tenant, id, input));
    }

    private Cohort save(long tenant, Long id, Input input) {
        String name = input.name() == null ? "" : input.name().strip();
        if (name.isEmpty() || name.length() > 160 || input.studentIds() == null
            || input.studentIds().stream().anyMatch(Objects::isNull)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Informe o nome da turma e os estudantes.");
        }
        List<Long> students = input.studentIds().stream().distinct().sorted().toList();
        if (!students.isEmpty() && db.sql("select count(*) from student where tenant_id = :tenant and id in (:ids)")
            .param("tenant", tenant).param("ids", students).query(Long.class).single() != students.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Há estudantes indisponíveis nesta instituição.");
        }

        long cohort;
        try {
            cohort = id == null
                ? db.sql("insert into cohort (tenant_id, name) values (?, ?) returning id")
                    .params(tenant, name).query(Long.class).single()
                : db.sql("update cohort set name = ? where tenant_id = ? and id = ? returning id")
                    .params(name, tenant, id).query(Long.class).optional().orElseThrow(() ->
                        new ResponseStatusException(HttpStatus.NOT_FOUND, "Turma indisponível."));
        } catch (DuplicateKeyException duplicate) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Já existe uma turma com esse nome.");
        }

        db.sql("delete from cohort_student where tenant_id = ? and cohort_id = ?").params(tenant, cohort).update();
        if (!students.isEmpty()) {
            db.sql("""
                insert into cohort_student (tenant_id, cohort_id, student_id)
                select tenant_id, :cohort, id from student where tenant_id = :tenant and id in (:ids)
                """).param("cohort", cohort).param("tenant", tenant).param("ids", students).update();
        }
        return new Cohort(cohort, name, students);
    }
}

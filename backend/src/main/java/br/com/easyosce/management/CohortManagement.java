package br.com.easyosce.management;

import br.com.easyosce.auth.InstitutionAccess;
import java.sql.ResultSet;
import java.sql.SQLException;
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

    record Input(
        String name,
        String academicTerm,
        Integer coursePeriod,
        String code,
        String clinicalArea,
        String subgroup,
        String notes,
        List<Long> studentIds
    ) {}

    record StudentBatchInput(List<Long> studentIds) {}

    record Cohort(
        long id,
        String name,
        String academicTerm,
        int coursePeriod,
        String code,
        String clinicalArea,
        String subgroup,
        String notes,
        List<Long> studentIds
    ) {}

    @GetMapping
    List<Cohort> list(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant) {
        return access.coordinate(jwt, tenant, () -> db.sql("""
            select c.id, c.name, c.academic_term, c.course_period, c.code, c.clinical_area, c.subgroup, c.notes,
                   array(select student_id from cohort_student m
                       where m.tenant_id = c.tenant_id and m.cohort_id = c.id order by student_id) as members
            from cohort c where c.tenant_id = ? order by c.academic_term desc, c.course_period, c.name, c.id
            """).param(tenant).query(this::readCohort).list());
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

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant, @PathVariable long id) {
        access.coordinate(jwt, tenant, () -> {
            requireCohort(tenant, id);
            boolean linked = db.sql("""
                select exists(select 1 from station_cohort where tenant_id = ? and cohort_id = ?)
                """).params(tenant, id).query(Boolean.class).single();
            if (linked) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Esta turma já está vinculada a uma estação e não pode ser removida.");
            }
            db.sql("delete from cohort_student where tenant_id = ? and cohort_id = ?").params(tenant, id).update();
            db.sql("delete from cohort where tenant_id = ? and id = ?").params(tenant, id).update();
            return null;
        });
    }

    @PostMapping("/{id}/students")
    Cohort addStudents(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                       @PathVariable long id, @RequestBody StudentBatchInput input) {
        return access.coordinate(jwt, tenant, () -> {
            requireCohort(tenant, id);
            List<Long> raw = input == null ? null : input.studentIds();
            if (raw == null || raw.isEmpty() || raw.stream().anyMatch(Objects::isNull)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Selecione pelo menos um estudante.");
            }
            List<Long> students = raw.stream().distinct().sorted().toList();
            long available = db.sql("select count(*) from student where tenant_id = :tenant and id in (:ids)")
                .param("tenant", tenant).param("ids", students).query(Long.class).single();
            if (available != students.size()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Há estudantes indisponíveis nesta instituição.");
            }
            db.sql("""
                insert into cohort_student (tenant_id, cohort_id, student_id)
                select tenant_id, :cohort, id from student where tenant_id = :tenant and id in (:ids)
                on conflict do nothing
                """).param("cohort", id).param("tenant", tenant).param("ids", students).update();
            syncPreparationStations(tenant, id);
            return loadCohort(tenant, id);
        });
    }

    @PostMapping("/{id}/students/{studentId}")
    Cohort addStudent(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                      @PathVariable long id, @PathVariable long studentId) {
        return access.coordinate(jwt, tenant, () -> {
            requireCohort(tenant, id);
            boolean exists = db.sql("select exists(select 1 from student where tenant_id = ? and id = ?)")
                .params(tenant, studentId).query(Boolean.class).single();
            if (!exists) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Estudante indisponível.");
            }
            db.sql("""
                insert into cohort_student (tenant_id, cohort_id, student_id)
                values (?, ?, ?) on conflict do nothing
                """).params(tenant, id, studentId).update();
            syncPreparationStations(tenant, id);
            return loadCohort(tenant, id);
        });
    }

    @DeleteMapping("/{id}/students/{studentId}")
    Cohort removeStudent(@AuthenticationPrincipal Jwt jwt, @PathVariable long tenant,
                         @PathVariable long id, @PathVariable long studentId) {
        return access.coordinate(jwt, tenant, () -> {
            requireCohort(tenant, id);
            db.sql("delete from cohort_student where tenant_id = ? and cohort_id = ? and student_id = ?")
                .params(tenant, id, studentId).update();
            syncPreparationStations(tenant, id);
            return loadCohort(tenant, id);
        });
    }

    private Cohort save(long tenant, Long id, Input input) {
        String name = requiredText(input.name(), 160, "Informe o nome da turma.");
        String academicTerm = requiredText(input.academicTerm(), 32, "Informe o semestre letivo (ex.: 2026.2).");
        Integer coursePeriod = input.coursePeriod();
        if (coursePeriod == null || coursePeriod < 1 || coursePeriod > 12) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Selecione o período do curso entre 1º e 12º.");
        }
        String code = optionalText(input.code(), 32, "O código da turma deve ter até 32 caracteres.");
        String clinicalArea = optionalText(input.clinicalArea(), 120, "A área/módulo deve ter até 120 caracteres.");
        String subgroup = optionalText(input.subgroup(), 40, "O subgrupo/lote deve ter até 40 caracteres.");
        String notes = optionalText(input.notes(), 500, "As observações devem ter até 500 caracteres.");

        List<Long> rawStudents = input.studentIds();
        if (rawStudents != null && rawStudents.stream().anyMatch(Objects::isNull)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Lista de estudantes inválida.");
        }
        List<Long> students = rawStudents == null ? null : rawStudents.stream().distinct().sorted().toList();
        if (students != null && !students.isEmpty()
            && db.sql("select count(*) from student where tenant_id = :tenant and id in (:ids)")
                .param("tenant", tenant).param("ids", students).query(Long.class).single() != students.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Há estudantes indisponíveis nesta instituição.");
        }

        long cohort;
        try {
            cohort = id == null
                ? db.sql("""
                    insert into cohort (tenant_id, name, academic_term, course_period, code, clinical_area, subgroup, notes)
                    values (?, ?, ?, ?, ?, ?, ?, ?) returning id
                    """).params(tenant, name, academicTerm, coursePeriod, code, clinicalArea, subgroup, notes)
                    .query(Long.class).single()
                : db.sql("""
                    update cohort set name = ?, academic_term = ?, course_period = ?, code = ?,
                        clinical_area = ?, subgroup = ?, notes = ?
                    where tenant_id = ? and id = ? returning id
                    """).params(name, academicTerm, coursePeriod, code, clinicalArea, subgroup, notes, tenant, id)
                    .query(Long.class).optional().orElseThrow(() ->
                        new ResponseStatusException(HttpStatus.NOT_FOUND, "Turma indisponível."));
        } catch (DuplicateKeyException duplicate) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Já existe uma turma com esse nome.");
        }

        if (students != null) {
            db.sql("delete from cohort_student where tenant_id = ? and cohort_id = ?").params(tenant, cohort).update();
            if (!students.isEmpty()) {
                db.sql("""
                    insert into cohort_student (tenant_id, cohort_id, student_id)
                    select tenant_id, :cohort, id from student where tenant_id = :tenant and id in (:ids)
                    """).param("cohort", cohort).param("tenant", tenant).param("ids", students).update();
            }
            if (id != null) syncPreparationStations(tenant, cohort);
        }
        return loadCohort(tenant, cohort);
    }

    private static String requiredText(String value, int maxLength, String message) {
        if (value == null || value.isBlank() || value.strip().length() > maxLength) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
        return value.strip();
    }

    private static String optionalText(String value, int maxLength, String message) {
        if (value == null || value.isBlank()) return null;
        String stripped = value.strip();
        if (stripped.length() > maxLength) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
        return stripped;
    }

    private void requireCohort(long tenant, long id) {
        boolean exists = db.sql("select exists(select 1 from cohort where tenant_id = ? and id = ?)")
            .params(tenant, id).query(Boolean.class).single();
        if (!exists) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Turma indisponível.");
    }

    private Cohort loadCohort(long tenant, long id) {
        return db.sql("""
            select c.id, c.name, c.academic_term, c.course_period, c.code, c.clinical_area, c.subgroup, c.notes,
                   array(select student_id from cohort_student m
                       where m.tenant_id = c.tenant_id and m.cohort_id = c.id order by student_id) as members
            from cohort c where c.tenant_id = ? and c.id = ?
            """).params(tenant, id).query(this::readCohort).single();
    }

    private Cohort readCohort(ResultSet row, int index) throws SQLException {
        return new Cohort(
            row.getLong("id"),
            row.getString("name"),
            row.getString("academic_term"),
            row.getInt("course_period"),
            row.getString("code"),
            row.getString("clinical_area"),
            row.getString("subgroup"),
            row.getString("notes"),
            List.of((Long[]) row.getArray("members").getArray())
        );
    }

    private void syncPreparationStations(long tenant, long cohortId) {
        db.sql("""
            insert into station_student (tenant_id, station_id, student_id)
            select sc.tenant_id, sc.station_id, cs.student_id
            from station_cohort sc
            join station s on (s.tenant_id, s.id) = (sc.tenant_id, sc.station_id)
            join exam e on (e.tenant_id, e.id) = (s.tenant_id, s.exam_id)
            join cohort_student cs on (cs.tenant_id, cs.cohort_id) = (sc.tenant_id, sc.cohort_id)
            where sc.tenant_id = ? and sc.cohort_id = ? and e.status = 'PREPARATION'
            on conflict do nothing
            """).params(tenant, cohortId).update();
        db.sql("""
            delete from station_student ss
            where ss.tenant_id = ?
              and exists (
                  select 1 from station_cohort sc
                  join station s on (s.tenant_id, s.id) = (sc.tenant_id, sc.station_id)
                  join exam e on (e.tenant_id, e.id) = (s.tenant_id, s.exam_id)
                  where (sc.tenant_id, sc.station_id) = (ss.tenant_id, ss.station_id)
                    and sc.cohort_id = ? and e.status = 'PREPARATION'
              )
              and not exists (
                  select 1 from station_cohort sc2
                  join cohort_student cs2
                    on (cs2.tenant_id, cs2.cohort_id) = (sc2.tenant_id, sc2.cohort_id)
                  where (sc2.tenant_id, sc2.station_id) = (ss.tenant_id, ss.station_id)
                    and cs2.student_id = ss.student_id
              )
            """).params(tenant, cohortId).update();
    }
}

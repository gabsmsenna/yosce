package br.com.easyosce.management;

import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("authenticated")
class CohortMembership {
    private final JdbcClient db;

    CohortMembership(JdbcClient db) {
        this.db = db;
    }

    void lockCohort(long tenant, long id) {
        db.sql("select id from cohort where tenant_id = ? and id = ? for no key update")
            .params(tenant, id).query(Long.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Turma indisponível."));
    }

    void lockCohorts(long tenant, List<Long> cohortIds) {
        if (cohortIds.isEmpty()) return;
        List<Long> available = db.sql("""
            select id from cohort where tenant_id = :tenant and id in (:ids) order by id for no key update
            """).param("tenant", tenant).param("ids", cohortIds).query(Long.class).list();
        if (available.size() != cohortIds.size()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,
                "Há turma indisponível nesta instituição.");
        }
    }

    List<Long> lockPreparationExams(long tenant, long cohortId) {
        return lockPreparationExams(tenant, List.of(cohortId));
    }

    List<Long> lockPreparationExams(long tenant, List<Long> cohortIds) {
        if (cohortIds.isEmpty()) return List.of();
        // Lock before changing membership so opening and station creation see one complete roster.
        return db.sql("""
            select e.id from exam e
            where e.tenant_id = :tenant
              and e.status = 'PREPARATION'
              and exists (
                  select 1 from exam_cohort ec
                  where (ec.tenant_id, ec.exam_id) = (e.tenant_id, e.id)
                    and ec.cohort_id in (:cohorts)
              )
            order by e.id for update of e
            """).param("tenant", tenant).param("cohorts", cohortIds).query(Long.class).list();
    }

    void addMembers(long tenant, List<Long> cohortIds, List<Long> studentIds) {
        if (cohortIds.isEmpty() || studentIds.isEmpty()) return;
        db.sql("""
            insert into cohort_student (tenant_id, cohort_id, student_id)
            select c.tenant_id, c.id, s.id
            from cohort c
            join student s on s.tenant_id = c.tenant_id
            where c.tenant_id = :tenant and c.id in (:cohorts) and s.id in (:students)
            on conflict do nothing
            """).param("tenant", tenant).param("cohorts", cohortIds).param("students", studentIds).update();
    }

    void syncPreparationStations(long tenant, List<Long> exams) {
        if (exams.isEmpty()) return;
        db.sql("""
            with target_stations as (
                select tenant_id, id, exam_id from station where tenant_id = :tenant and exam_id in (:exams)
            ), eligible as (
                select distinct s.id as station_id, cs.student_id from target_stations s
                join exam_cohort ec on (ec.tenant_id, ec.exam_id) = (s.tenant_id, s.exam_id)
                join cohort_student cs on (cs.tenant_id, cs.cohort_id) = (ec.tenant_id, ec.cohort_id)
            ), added as (
                insert into station_student (tenant_id, station_id, student_id)
                select :tenant, station_id, student_id from eligible on conflict do nothing
            )
            delete from station_student ss using target_stations s
            where (ss.tenant_id, ss.station_id) = (s.tenant_id, s.id)
              and not exists (
                  select 1 from eligible where (station_id, student_id) = (ss.station_id, ss.student_id)
              )
            """).param("tenant", tenant).param("exams", exams).update();
    }
}

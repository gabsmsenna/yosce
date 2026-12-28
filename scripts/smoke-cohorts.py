#!/usr/bin/env python3
"""Verify critical paths for cohort management, student editing, PREPARATION sync,
post-OPEN immutability, multi-cohort deduplication, and PostgreSQL RLS enforcement."""
import secrets
from pathlib import Path
from runpy import run_path

support = run_path(str(Path(__file__).with_name("smoke-authenticated.py")))
Client, PASSWORD, sql = (support[name] for name in ("Client", "PASSWORD", "sql"))


def main():
    coordinator, evaluator, visitor = Client(), Client(), Client()
    coordinator.session("login", {"email": "coordenador@example.test", "password": PASSWORD})
    evaluator.session("login", {"email": "avaliador@example.test", "password": PASSWORD})
    visitor.session("login", {"email": "visitante@example.test", "password": PASSWORD})
    management = "/institutions/1/management"
    cohorts_path = management + "/cohorts"

    tag = "COH-" + secrets.token_hex(5)
    s_shared = s_only_a = s_added_later = s_with_cohort = None
    cohort_a = cohort_b = cohort_c = None
    draft = pub = exam = station_1 = station_2 = None

    try:
        # 1. Student editing edge cases & tenant/role isolation
        s_shared, _ = coordinator.request(management + "/students", "POST",
            {"name": f"Compartilhado {tag}", "registration": f"{tag}-1"})
        s_only_a, _ = coordinator.request(management + "/students", "POST",
            {"name": f"Apenas A {tag}", "registration": f"{tag}-2"})
        s_added_later, _ = coordinator.request(management + "/students", "POST",
            {"name": f"Adicionado Depois {tag}", "registration": f"{tag}-3"})

        # Duplicate registration on edit -> 409
        coordinator.request(f"{management}/students/{s_only_a['id']}", "PUT",
            {"name": s_only_a["name"], "registration": s_shared["registration"]}, expected=409)
        # Non-coordinator or cross-tenant edit -> 404
        evaluator.request(f"{management}/students/{s_shared['id']}", "PUT",
            {"name": "Hack", "registration": "HACK"}, expected=404)
        coordinator.request("/institutions/2/management/students/101", "PUT",
            {"name": "Hack", "registration": "HACK"}, expected=404)
        coordinator.request(f"{management}/students/101", "PUT",
            {"name": "Hack", "registration": "HACK"}, expected=404)

        # 2. Cohort metadata validations & editing
        base_meta = {"name": f"Turma A {tag}", "academicTerm": "2026.2", "coursePeriod": 6, "studentIds": []}
        coordinator.request(cohorts_path, "POST", {**base_meta, "coursePeriod": None}, expected=400)
        coordinator.request(cohorts_path, "POST", {**base_meta, "coursePeriod": 0}, expected=400)
        coordinator.request(cohorts_path, "POST", {**base_meta, "coursePeriod": 13}, expected=400)
        coordinator.request(cohorts_path, "POST", {**base_meta, "academicTerm": "   "}, expected=400)

        cohort_a, _ = coordinator.request(cohorts_path, "POST", {
            **base_meta, "studentIds": [s_shared["id"], s_only_a["id"]],
        })
        cohort_a, _ = coordinator.request(f"{cohorts_path}/{cohort_a['id']}", "PUT", {
            "name": f"Turma A Editada {tag}",
            "academicTerm": "2027.1",
            "coursePeriod": 10,
            "code": "INT-10P-A",
            "clinicalArea": "Pediatria",
            "subgroup": "G1",
            "notes": "Atualizada em teste",
            "studentIds": [s_shared["id"], s_only_a["id"]],
        })
        assert cohort_a["academicTerm"] == "2027.1" and cohort_a["coursePeriod"] == 10
        assert cohort_a["code"] == "INT-10P-A" and cohort_a["clinicalArea"] == "Pediatria"
        assert cohort_a["subgroup"] == "G1" and cohort_a["notes"] == "Atualizada em teste"

        cohort_b, _ = coordinator.request(cohorts_path, "POST", {
            "name": f"Turma B {tag}", "academicTerm": "2027.1", "coursePeriod": 10,
            "studentIds": [s_shared["id"]],
        })
        cohort_c, _ = coordinator.request(cohorts_path, "POST", {
            "name": f"Turma C {tag}", "academicTerm": "2027.1", "coursePeriod": 10,
            "studentIds": [s_only_a["id"]],
        })

        # Atomic student registration with cohortIds (deduped) + 422 on invalid cohort without orphan student
        s_with_cohort, _ = coordinator.request(management + "/students", "POST", {
            "name": f"Vinculado no Cadastro {tag}",
            "registration": f"{tag}-4",
            "cohortIds": [cohort_c["id"], cohort_c["id"]],
        })
        assert s_with_cohort["cohortIds"] == [cohort_c["id"]]
        cohorts_after_reg, _ = coordinator.request(cohorts_path)
        cohort_c_after = next(group for group in cohorts_after_reg if group["id"] == cohort_c["id"])
        assert s_with_cohort["id"] in cohort_c_after["studentIds"]

        invalid_reg = f"{tag}-INVALID"
        coordinator.request(management + "/students", "POST", {
            "name": f"Orfao {tag}",
            "registration": invalid_reg,
            "cohortIds": [999999],
        }, expected=422)
        overview_after_invalid, _ = coordinator.request(management)
        assert all(student["registration"] != invalid_reg for student in overview_after_invalid["students"])

        members_path = f"{cohorts_path}/{cohort_b['id']}/students"
        for payload in (None, {}, {"studentIds": []}, {"studentIds": [s_added_later["id"], None]},
                        {"studentIds": [s_added_later["id"], 101]}):
            coordinator.request(members_path, "POST", payload, expected=400)
        updated_cohorts, _ = coordinator.request(cohorts_path)
        assert next(group for group in updated_cohorts if group["id"] == cohort_b["id"]) == cohort_b

        # 3. Both stations inherit the same deduplicated exam roster.
        draft, _ = coordinator.request(management + "/checklists", "POST", {
            "title": f"Checklist {tag}",
            "criteria": [{
                "label": "Critério único",
                "options": [{"label": "Não", "points": 0}, {"label": "Sim", "points": 2}],
            }],
        })
        pub, _ = coordinator.request(f"{management}/checklists/{draft['id']}/publication", "PUT")
        exam, _ = coordinator.request(management + "/exams", "POST", {
            "title": f"Prova {tag}", "cohortIds": [cohort_a["id"], cohort_b["id"], cohort_a["id"]],
        })
        exam_path = f"{management}/exams/{exam['id']}"
        assert set(exam["cohortIds"]) == {cohort_a["id"], cohort_b["id"]}
        assert len(exam["cohortIds"]) == 2 and exam["studentCount"] == 2

        station_config = {
            "checklistId": pub["publishedVersionId"], "weight": 1, "examinerIds": [1],
        }
        station_1, _ = coordinator.request(exam_path + "/stations", "POST", {
            **station_config, "title": "Estação 1",
        })
        station_2, _ = coordinator.request(exam_path + "/stations", "POST", {
            **station_config, "title": "Estação 2",
        })
        assert all(station["studentCount"] == 2 and "cohortIds" not in station for station in (station_1, station_2))

        def assert_student_count(count):
            overview, _ = coordinator.request(management)
            current_exam = next(row for row in overview["exams"] if row["id"] == exam["id"])
            assert current_exam["studentCount"] == count
            stations = [row for row in overview["stations"] if row["examId"] == exam["id"]]
            assert len(stations) == 2 and all(row["studentCount"] == count for row in stations)

        # Membership changes affect every station. An unrelated cohort has no effect.
        coordinator.request(f"{cohorts_path}/{cohort_c['id']}/students", "POST", {"studentIds": [s_added_later["id"]]})
        assert_student_count(2)
        coordinator.request(f"{cohorts_path}/{cohort_b['id']}/students", "POST", {"studentIds": [s_added_later["id"]]})
        assert_student_count(3)
        coordinator.request(f"{cohorts_path}/{cohort_a['id']}/students/{s_shared['id']}", "DELETE")
        assert_student_count(3)
        coordinator.request(f"{cohorts_path}/{cohort_a['id']}/students/{s_only_a['id']}", "DELETE")
        assert_student_count(2)
        coordinator.request(f"{cohorts_path}/{cohort_b['id']}/students/{s_shared['id']}", "DELETE")
        coordinator.request(f"{cohorts_path}/{cohort_b['id']}/students/{s_added_later['id']}", "DELETE")
        assert_student_count(0)
        coordinator.request(exam_path + "/opening", "PUT", expected=422)
        coordinator.request(f"{cohorts_path}/{cohort_a['id']}/students/{s_shared['id']}", "POST")
        coordinator.request(f"{cohorts_path}/{cohort_b['id']}/students/{s_added_later['id']}", "POST")
        assert_student_count(2)
        opened, _ = coordinator.request(exam_path + "/opening", "PUT")
        assert coordinator.request(exam_path + "/opening", "PUT")[0] == opened

        # 4. Immutability after OPEN:
        assert_student_count(2)
        st1_path = f"/institutions/1/stations/{station_1['id']}"
        eligible_before, _ = evaluator.request(st1_path + "/eligible-students")
        assert {s["id"] for s in eligible_before} == {s_shared["id"], s_added_later["id"]}

        # Remove s_added_later from cohort_b AFTER exam is OPEN -> must NOT affect station_1 eligibility!
        coordinator.request(f"{cohorts_path}/{cohort_b['id']}/students/{s_added_later['id']}", "DELETE")
        # Add s_only_a back to cohort_a AFTER exam is OPEN -> must NOT inject into already-OPEN station_1!
        coordinator.request(f"{cohorts_path}/{cohort_a['id']}/students/{s_only_a['id']}", "POST")

        assert_student_count(2)
        for station in (station_1, station_2):
            eligible_after, _ = evaluator.request(f"/institutions/1/stations/{station['id']}/eligible-students")
            assert {s["id"] for s in eligible_after} == {s_shared["id"], s_added_later["id"]}

        # s_added_later can still be assessed and finalized normally
        assess_path = f"{st1_path}/assessments/{s_added_later['id']}"
        evaluator.request(assess_path, "PUT", {"code": s_added_later["code"]})
        evaluator.request(assess_path + "/answers/1", "PUT", {"optionId": 2})
        final, _ = evaluator.request(assess_path + "/finalization", "PUT")
        assert final["score"] == 10

        # 5. Direct PostgreSQL RLS enforcement for easyosce_runtime without coordinator flag
        rls_check = sql(f"""
            begin;
            set local role easyosce_runtime;
            select set_config('osce.tenant_id', '1', true);
            with u as (
                update student set name = 'TAMPERED' where id = {s_shared['id']} returning id
            ) select 'student_update:' || count(*) from u;
            with d as (
                delete from cohort where id = {cohort_a['id']} returning id
            ) select 'cohort_delete:' || count(*) from d;
            with ds as (
                delete from station_student where station_id = {station_1['id']} returning student_id
            ) select 'station_student_delete:' || count(*) from ds;
            do $$
            begin
                insert into exam_cohort (tenant_id, exam_id, cohort_id)
                    values (1, {exam['id']}, {cohort_c['id']});
                raise exception 'INSERT_SHOULD_FAIL';
            exception when insufficient_privilege then
                null;
            end $$;
            rollback;
        """)
        assert "student_update:0" in rls_check
        assert "cohort_delete:0" in rls_check
        assert "station_student_delete:0" in rls_check
        assert "INSERT_SHOULD_FAIL" not in rls_check
    finally:
        exam_id = exam["id"] if exam else 0
        station_sql = ",".join(str(s["id"]) for s in (station_1, station_2) if s) or "0"
        cohort_sql = ",".join(str(c["id"]) for c in (cohort_a, cohort_b, cohort_c) if c) or "0"
        student_sql = ",".join(str(s["id"]) for s in (s_shared, s_only_a, s_added_later, s_with_cohort) if s) or "0"
        draft_id = draft["id"] if draft else 0
        version_id = pub["publishedVersionId"] if pub else 0
        sql(f"""
            begin;
            delete from audit_log where tenant_id = 1 and exam_id = {exam_id};
            delete from assessment_answer where tenant_id = 1 and station_id in ({station_sql});
            delete from assessment where tenant_id = 1 and station_id in ({station_sql});
            delete from station_student where tenant_id = 1 and station_id in ({station_sql});
            delete from exam_cohort where tenant_id = 1 and exam_id = {exam_id};
            delete from station_examiner where tenant_id = 1 and station_id in ({station_sql});
            delete from station where tenant_id = 1 and id in ({station_sql});
            delete from exam where tenant_id = 1 and id = {exam_id};
            delete from checklist_draft where tenant_id = 1 and id = {draft_id};
            delete from criterion_option where tenant_id = 1 and checklist_id = {version_id};
            delete from criterion where tenant_id = 1 and checklist_id = {version_id};
            delete from checklist_version where tenant_id = 1 and id = {version_id};
            delete from cohort_student where tenant_id = 1 and cohort_id in ({cohort_sql});
            delete from cohort where tenant_id = 1 and id in ({cohort_sql});
            delete from student where tenant_id = 1 and id in ({student_sql});
            commit;
        """)
        for client in (coordinator, evaluator, visitor):
            client.session("logout", expected=204)
    print("OK: edição de aluno, validação de metadados, deduplicação multi-turma, sincronização em PREPARATION, imutabilidade pós-OPEN e RLS no PostgreSQL.")


if __name__ == "__main__":
    main()

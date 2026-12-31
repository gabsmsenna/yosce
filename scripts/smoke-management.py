#!/usr/bin/env python3
"""Verify that a coordinator can prepare a new exam and an evaluator can apply it."""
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
    coordinator.request("/institutions/2/management", expected=404)
    coordinator.request("/institutions/1/stations", expected=404)
    evaluator.request(management, expected=404)

    tag = "MGMT-" + secrets.token_hex(6)
    student = extra_student = draft = published = exam = station = cohort = empty_cohort = None
    try:
        student, _ = coordinator.request(management + "/students", "POST", {"name": tag, "registration": tag})
        coordinator.request(management + "/students", "POST", {"name": tag, "registration": tag}, expected=409)
        edited_name = f"{tag} Editado"
        edited_reg = f"{tag}-ED"
        edited, _ = coordinator.request(
            f"{management}/students/{student['id']}", "PUT", {"name": edited_name, "registration": edited_reg}
        )
        assert edited["name"] == edited_name and edited["registration"] == edited_reg and edited["code"] == student["code"]
        student = edited
        extra_student, _ = coordinator.request(
            management + "/students", "POST", {"name": f"{tag} Extra", "registration": f"{tag}-EX"}
        )
        cohorts_path = management + "/cohorts"
        evaluator.request(cohorts_path, expected=404)
        coordinator.request("/institutions/2/management/cohorts", expected=404)
        cohort_meta = {
            "name": tag,
            "academicTerm": "2026.2",
            "coursePeriod": 6,
            "code": "T-6P-A",
            "clinicalArea": "Clínica Médica",
            "subgroup": "Subgrupo A",
            "notes": "Turma de teste OSCE",
            "studentIds": [],
        }
        cohort, _ = coordinator.request(cohorts_path, "POST", cohort_meta)
        assert cohort["academicTerm"] == "2026.2" and cohort["coursePeriod"] == 6 and cohort["code"] == "T-6P-A"
        cohort_path = f"{cohorts_path}/{cohort['id']}"
        coordinator.request(cohorts_path, "POST", {**cohort_meta, "name": tag.lower()}, expected=409)
        coordinator.request(cohort_path, "PUT", {**cohort_meta, "studentIds": [101]}, expected=400)
        cohort, _ = coordinator.request(
            f"{cohort_path}/students", "POST", {"studentIds": [student["id"], extra_student["id"]]}
        )
        assert set(cohort["studentIds"]) == {student["id"], extra_student["id"]}
        cohort, _ = coordinator.request(f"{cohort_path}/students/{extra_student['id']}", "DELETE")
        assert cohort["studentIds"] == [student["id"]]
        assert cohort in coordinator.request(cohorts_path)[0]
        empty_cohort, _ = coordinator.request(
            cohorts_path, "POST", {"name": f"Vazia {tag}", "academicTerm": "2026.2", "coursePeriod": 5, "studentIds": []}
        )
        dashboard_path = "/institutions/1/stations/dashboard"
        assert all(item["student"]["id"] != student["id"]
                   for row in evaluator.request(dashboard_path)[0] for item in row["students"])
        checklist = {"title": tag, "criteria": [{"label": "Critério", "options": [
            {"label": "Não realizou", "points": 0}, {"label": "Realizou", "points": 2}]}]}
        draft, _ = coordinator.request(management + "/checklists", "POST", {"title": tag, "criteria": []})
        draft_path = f"{management}/checklists/{draft['id']}"
        coordinator.request(draft_path + "/publication", "PUT", expected=422)
        for criteria in (None, [None], [{"label": "Critério", "options": None}],
                         [{"label": "Critério", "options": [None]}]):
            coordinator.request(draft_path, "PUT", {**checklist, "criteria": criteria}, expected=422)
        for points, shown in ((1, "1 ponto"), (0, "0 pontos"), (0.5, "0,5 pontos")):
            duplicated = {**checklist, "criteria": [*checklist["criteria"], {"label": "Pontuação repetida", "options": [
                {"label": "Primeira", "points": points}, {"label": "Segunda", "points": points}]}]}
            for path, method in ((management + "/checklists", "POST"), (draft_path, "PUT")):
                problem, _ = coordinator.request(path, method, duplicated, expected=422)
                assert problem["detail"] == f"O critério 2 tem mais de uma opção com {shown}.", problem
        unchanged = coordinator.request(management)[0]["drafts"]
        assert sum(row["title"] == tag for row in unchanged) == 1
        assert next(row for row in unchanged if row["id"] == draft["id"]) == draft

        coordinator.request(draft_path, "PUT", {
            **checklist, "criteria": [{"label": "Critério", "options": [{"label": "Única opção", "points": 1}]}],
        })
        coordinator.request(draft_path + "/publication", "PUT", expected=422)
        current = coordinator.request(management)[0]["drafts"]
        assert next(row for row in current if row["id"] == draft["id"])["publishedVersionId"] is None

        coordinator.request(draft_path, "PUT", checklist)
        published, _ = coordinator.request(draft_path + "/publication", "PUT")
        coordinator.request(draft_path, "PUT", checklist, expected=409)

        exams_path = management + "/exams"
        coordinator.request(exams_path, "POST", {"title": tag}, expected=422)
        for invalid_ids in ([], [None], [0], [2], [empty_cohort["id"]], [cohort["id"], empty_cohort["id"]]):
            coordinator.request(exams_path, "POST", {"title": tag, "cohortIds": invalid_ids}, expected=422)
        assert not any(row["title"] == tag for row in coordinator.request(management)[0]["exams"])
        exam, _ = coordinator.request(exams_path, "POST", {"title": tag, "cohortIds": [cohort["id"]]})
        assert exam["cohortIds"] == [cohort["id"]] and exam["studentCount"] == 1
        assert exam["stationCount"] == 0
        assert exam["assessments"] == {"expected": 0, "finalized": 0, "absent": 0, "cancelled": 0}
        assert exam["latestPublication"] is None
        exam_path = f"{management}/exams/{exam['id']}"
        coordinator.request(exam_path + "/opening", "PUT", expected=422)
        config = {"title": tag, "checklistId": published["publishedVersionId"], "weight": 1,
                  "examinerIds": [1]}
        for weight in (None, -1, 0, 10000, 1.001):
            coordinator.request(exam_path + "/stations", "POST", {**config, "weight": weight}, expected=422)
        for examiner_ids in (None, [], [None], [0], [1] * 501, [2]):
            coordinator.request(exam_path + "/stations", "POST", {**config, "examinerIds": examiner_ids}, expected=422)
        overview = coordinator.request(management)[0]
        assert not any(row["examId"] == exam["id"] for row in overview["stations"])
        assert next(row for row in overview["exams"] if row["id"] == exam["id"])["status"] == "PREPARATION"
        coordinator.request(f"{cohorts_path}/{empty_cohort['id']}", "DELETE", expected=204)
        empty_cohort = None
        station, _ = coordinator.request(exam_path + "/stations", "POST", config)
        assert "cohortIds" not in station and station["studentCount"] == 1
        detail_path = f"{exam_path}/stations/{station['id']}"
        details, _ = coordinator.request(detail_path)
        assert details["id"] == station["id"] and details["title"] == tag
        assert details["weight"] == 1 and details["studentCount"] == 1
        assert details["checklist"] == {
            "id": published["publishedVersionId"], "title": tag, "version": 1, "criteria": checklist["criteria"],
        }
        assert [examiner["id"] for examiner in details["examiners"]] == config["examinerIds"]
        coordinator.request(f"{exams_path}/1/stations/{station['id']}", expected=404)
        evaluator.request(detail_path, expected=404)
        visitor.request(detail_path, expected=404)
        visitor.request(detail_path.replace("/institutions/1/", "/institutions/2/"), expected=404)
        coordinator.request(cohort_path, "DELETE", expected=409)
        station_path = f"/institutions/1/stations/{station['id']}"
        identification = {"code": student["code"]}
        evaluator.request(station_path + "/eligible-students", expected=409)
        evaluator.request(station_path + "/eligible-student", "POST", identification, expected=409)
        opened_exam, _ = coordinator.request(exam_path + "/opening", "PUT")
        assert opened_exam["status"] == "OPEN"
        assert opened_exam["stationCount"] == 1
        assert opened_exam["assessments"] == {"expected": 1, "finalized": 0, "absent": 0, "cancelled": 0}
        assert opened_exam["latestPublication"] is None
        coordinator.request(exam_path + "/stations", "POST", config, expected=409)
        visitor.request(station_path + "/eligible-student", "POST", identification, expected=404)
        matched, _ = evaluator.request(station_path + "/eligible-student", "POST", identification)
        assert matched["id"] == student["id"] and matched["name"] == edited_name
        assert evaluator.request(station_path + "/eligible-students")[0] == [dict(matched, availability="AVAILABLE", occurrenceKind=None)]
        path = f"{station_path}/assessments/{student['id']}"
        evaluator.request(path, "PUT", identification)
        evaluator.request(path + "/answers/1", "PUT", {"optionId": 2})
        final, _ = evaluator.request(path + "/finalization", "PUT")
        assert final["score"] == 10 and final["station"]["checklistId"] == published["publishedVersionId"]
        result = next(row for row in evaluator.request(dashboard_path)[0] if row["station"]["id"] == station["id"])
        assert result["criteriaCount"] == 1
        assert result["students"] == [{
            "student": matched, "finalizedAt": final["finalizedAt"], "ownDraft": False, "ownScore": 10,
            "cohorts": [{"id": cohort["id"], "name": tag}],
        }]
    finally:
        student_ids = ",".join(str(s["id"]) for s in (student, extra_student) if s) or "0"
        station_id = station["id"] if station else 0
        exam_id = exam["id"] if exam else 0
        draft_id = draft["id"] if draft else 0
        version_id = published["publishedVersionId"] if published else 0
        cohort_ids = ",".join(str(c["id"]) for c in (cohort, empty_cohort) if c) or "0"
        sql(f"""
            begin;
            delete from audit_log where tenant_id = 1 and exam_id = {exam_id};
            delete from assessment_answer where tenant_id = 1 and station_id = {station_id};
            delete from assessment where tenant_id = 1 and station_id = {station_id};
            delete from station_student where tenant_id = 1 and station_id = {station_id};
            delete from exam_cohort where tenant_id = 1 and exam_id = {exam_id};
            delete from station_examiner where tenant_id = 1 and station_id = {station_id};
            delete from station where tenant_id = 1 and id = {station_id};
            delete from exam where tenant_id = 1 and id = {exam_id};
            delete from checklist_draft where tenant_id = 1 and id = {draft_id};
            delete from criterion_option where tenant_id = 1 and checklist_id = {version_id};
            delete from criterion where tenant_id = 1 and checklist_id = {version_id};
            delete from checklist_version where tenant_id = 1 and id = {version_id};
            delete from cohort_student where tenant_id = 1 and cohort_id in ({cohort_ids});
            delete from cohort where tenant_id = 1 and id in ({cohort_ids});
            delete from student where tenant_id = 1 and id in ({student_ids});
            commit;
        """)
        for client in (coordinator, evaluator, visitor):
            client.session("logout", expected=204)
    print("OK: coordenação, isolamento, estudantes, turmas, publicação imutável, detalhes da estação, abertura e aplicação da prova.")


if __name__ == "__main__":
    main()

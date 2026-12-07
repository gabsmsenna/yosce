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
    student = draft = published = exam = station = None
    try:
        student, _ = coordinator.request(management + "/students", "POST", {"name": tag, "registration": tag})
        coordinator.request(management + "/students", "POST", {"name": tag, "registration": tag}, expected=409)
        checklist = {"title": tag, "criteria": [{"label": "Critério", "options": [
            {"label": "Não realizou", "points": 0}, {"label": "Realizou", "points": 2}]}]}
        draft, _ = coordinator.request(management + "/checklists", "POST", {"title": tag, "criteria": []})
        draft_path = f"{management}/checklists/{draft['id']}"
        coordinator.request(draft_path + "/publication", "PUT", expected=422)
        coordinator.request(draft_path, "PUT", checklist)
        published, _ = coordinator.request(draft_path + "/publication", "PUT")
        coordinator.request(draft_path, "PUT", checklist, expected=409)

        exam, _ = coordinator.request(management + "/exams", "POST", {"title": tag})
        exam_path = f"{management}/exams/{exam['id']}"
        coordinator.request(exam_path + "/opening", "PUT", expected=422)
        config = {"title": tag, "checklistId": published["publishedVersionId"], "weight": 1,
                  "examinerIds": [1], "studentIds": [student["id"]]}
        coordinator.request(exam_path + "/stations", "POST", {**config, "examinerIds": [2]}, expected=422)
        station, _ = coordinator.request(exam_path + "/stations", "POST", config)
        station_path = f"/institutions/1/stations/{station['id']}"
        identification = {"code": student["code"]}
        evaluator.request(station_path + "/eligible-students", expected=409)
        evaluator.request(station_path + "/eligible-student", "POST", identification, expected=409)
        coordinator.request(exam_path + "/opening", "PUT")
        coordinator.request(exam_path + "/stations", "POST", config, expected=409)
        visitor.request(station_path + "/eligible-student", "POST", identification, expected=404)
        matched, _ = evaluator.request(station_path + "/eligible-student", "POST", identification)
        assert matched["id"] == student["id"]
        assert evaluator.request(station_path + "/eligible-students")[0] == [matched]
        path = f"{station_path}/assessments/{student['id']}"
        evaluator.request(path, "PUT", identification)
        evaluator.request(path + "/answers/1", "PUT", {"optionId": 2})
        final, _ = evaluator.request(path + "/finalization", "PUT")
        assert final["score"] == 10 and final["station"]["checklistId"] == published["publishedVersionId"]
    finally:
        student_id = student["id"] if student else 0
        station_id = station["id"] if station else 0
        exam_id = exam["id"] if exam else 0
        draft_id = draft["id"] if draft else 0
        version_id = published["publishedVersionId"] if published else 0
        sql(f"""
            begin;
            delete from audit_log where tenant_id = 1 and exam_id = {exam_id};
            delete from assessment_answer where tenant_id = 1 and station_id = {station_id};
            delete from assessment where tenant_id = 1 and station_id = {station_id};
            delete from station_student where tenant_id = 1 and station_id = {station_id};
            delete from station_examiner where tenant_id = 1 and station_id = {station_id};
            delete from station where tenant_id = 1 and id = {station_id};
            delete from exam where tenant_id = 1 and id = {exam_id};
            delete from checklist_draft where tenant_id = 1 and id = {draft_id};
            delete from criterion_option where tenant_id = 1 and checklist_id = {version_id};
            delete from criterion where tenant_id = 1 and checklist_id = {version_id};
            delete from checklist_version where tenant_id = 1 and id = {version_id};
            delete from student where tenant_id = 1 and id = {student_id};
            commit;
        """)
        for client in (coordinator, evaluator, visitor):
            client.session("logout", expected=204)
    print("OK: coordenação, isolamento, cadastro, publicação imutável, abertura e aplicação da prova.")


if __name__ == "__main__":
    main()

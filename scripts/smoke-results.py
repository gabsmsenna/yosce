#!/usr/bin/env python3
"""Verify Slice 5: exam closing, reconciliation, weighted consolidation,
occurrences, motivated rectification, versioned publication, safe CSV export,
multi-tenant isolation, and append-only audit log."""
import csv
import io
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

    tag = "RES-" + secrets.token_hex(5)
    student_ok = student_partial = student_formula = student_absent = cohort = None
    draft_a = draft_b = pub_a = pub_b = exam = station_a = station_b = None
    try:
        # 1. Create four students (one with a formula-injection name to verify CSV safety)
        student_ok, _ = coordinator.request(management + "/students", "POST",
            {"name": f"Estudante Completo {tag}", "registration": f"{tag}-1"})
        student_partial, _ = coordinator.request(management + "/students", "POST",
            {"name": f"Estudante Parcial {tag}", "registration": f"{tag}-2"})
        student_formula, _ = coordinator.request(management + "/students", "POST",
            {"name": f"=HYPERLINK(\"http://evil\",\"{tag}\")", "registration": f"+{tag}-3"})
        student_absent, _ = coordinator.request(management + "/students", "POST",
            {"name": f"Estudante sem comparecimento {tag}", "registration": f"{tag}-4"})
        cohort, _ = coordinator.request(management + "/cohorts", "POST", {
            "name": f"Turma {tag}",
            "academicTerm": "2026.2",
            "coursePeriod": 8,
            "studentIds": [student_ok["id"], student_partial["id"], student_formula["id"], student_absent["id"]],
        })

        # 2. Publish two checklists (max 10 points each for exact RN-05/06 example: 7.00 and 8.00)
        def publish_checklist(title, max_pts, score_pts):
            draft, _ = coordinator.request(management + "/checklists", "POST", {
                "title": title,
                "criteria": [{
                    "label": "Desempenho clínico",
                    "options": [
                        {"label": "Zero", "points": 0},
                        {"label": "Alvo", "points": score_pts},
                        {"label": "Máximo", "points": max_pts},
                    ],
                }],
            })
            published, _ = coordinator.request(f"{management}/checklists/{draft['id']}/publication", "PUT")
            return draft, published

        draft_a, pub_a = publish_checklist(f"Checklist A {tag}", 10, 7)
        draft_b, pub_b = publish_checklist(f"Checklist B {tag}", 10, 8)

        # 3. Create exam with 2 stations (weights 2 and 1) and open it
        exam, _ = coordinator.request(management + "/exams", "POST", {"title": f"Prova {tag}", "cohortIds": [cohort["id"]]})
        exam_path = f"{management}/exams/{exam['id']}"
        station_a, _ = coordinator.request(exam_path + "/stations", "POST", {
            "title": "Estação A", "checklistId": pub_a["publishedVersionId"],
            "weight": 2, "examinerIds": [1],
        })
        station_b, _ = coordinator.request(exam_path + "/stations", "POST", {
            "title": "Estação B", "checklistId": pub_b["publishedVersionId"],
            "weight": 1, "examinerIds": [1],
        })

        # Cannot close or publish while in PREPARATION
        coordinator.request(exam_path + "/closing", "PUT", expected=409)
        coordinator.request(exam_path + "/publications", "POST", expected=409)
        coordinator.request(exam_path + "/opening", "PUT")

        # Cannot publish or export CSV while OPEN
        coordinator.request(exam_path + "/publications", "POST", expected=409)
        coordinator.request(exam_path + "/results.csv", expected=409)

        early_rectification = f"{exam_path}/stations/{station_a['id']}/students/{student_ok['id']}/rectifications"
        coordinator.request(early_rectification, "POST", {
            "answers": {"1": 3}, "reason": "A prova ainda está aberta",
        }, expected=409)

        # 4. Evaluator assesses students:
        # - student_ok: Station A = 7.00 (option 2), Station B = 8.00 (option 2) -> weighted (7*2 + 8*1)/3 = 7.33
        # - student_partial: Station A = draft only (option 2, NOT finalized), Station B = pending
        # - student_formula: Station A = 0.00 (option 1), Station B = 10.00 (option 3) -> weighted (0*2 + 10*1)/3 = 3.33
        def eval_station(station, student, option_id, finalize=True):
            path = f"/institutions/1/stations/{station['id']}/assessments/{student['id']}"
            evaluator.request(path, "PUT", {"code": student["code"]})
            evaluator.request(path + "/answers/1", "PUT", {"optionId": option_id})
            if finalize:
                evaluator.request(path + "/finalization", "PUT")

        eval_station(station_a, student_ok, 2, finalize=True)
        eval_station(station_b, student_ok, 2, finalize=True)
        eval_station(station_a, student_partial, 2, finalize=False)
        eval_station(station_a, student_formula, 1, finalize=True)
        eval_station(station_b, student_formula, 3, finalize=True)

        # 5. Close exam: drafts must be preserved and reported, new edits blocked
        closed, _ = coordinator.request(exam_path + "/closing", "PUT")
        assert closed["exam"]["status"] == "CLOSED"
        assert closed["counts"]["expected"] == 8
        assert closed["counts"]["finalized"] == 4
        assert closed["counts"]["drafts"] == 1
        assert closed["counts"]["pending"] == 3

        assert coordinator.request(exam_path + "/closing", "PUT")[0] == closed

        # Blocked after close
        evaluator.request(
            f"/institutions/1/stations/{station_a['id']}/assessments/{student_partial['id']}/finalization",
            "PUT", expected=409)

        # Record absence on student_partial Station B (must not become 0)
        results, _ = coordinator.request(
            f"{exam_path}/stations/{station_b['id']}/students/{student_partial['id']}/occurrence",
            "PUT", {"kind": "ABSENT", "reason": "Estudante não compareceu à estação B"})
        assert results["counts"]["absent"] == 1
        assert results["counts"]["pending"] == 2

        occurrence = f"{exam_path}/stations/{station_a['id']}/students/{student_absent['id']}/occurrence"
        for invalid_kind in (None, "", "PENDING"):
            coordinator.request(occurrence, "PUT", {"kind": invalid_kind, "reason": "Teste"}, expected=422)
        unchanged, _ = coordinator.request(exam_path + "/results")
        assert unchanged == results
        coordinator.request(occurrence, "PUT", {"kind": "CANCELLED", "reason": "Estação cancelada"})
        results, _ = coordinator.request(
            f"{exam_path}/stations/{station_b['id']}/students/{student_absent['id']}/occurrence",
            "PUT", {"kind": "ABSENT", "reason": "Estudante não compareceu"})
        assert results["counts"]["absent"] == 2
        assert results["counts"]["cancelled"] == 1
        assert results["counts"]["pending"] == 0

        draft_rectification = f"{exam_path}/stations/{station_a['id']}/students/{student_partial['id']}/rectifications"
        coordinator.request(draft_rectification, "POST", {
            "answers": {"1": 3}, "reason": "Tentativa de alterar um rascunho",
        }, expected=409)
        unchanged, _ = coordinator.request(exam_path + "/results")
        assert unchanged == results

        # Cannot record absence on already finalized station
        coordinator.request(
            f"{exam_path}/stations/{station_a['id']}/students/{student_ok['id']}/occurrence",
            "PUT", {"kind": "ABSENT", "reason": "Teste inválido"}, expected=409)

        # Check weighted consolidation
        by_student = {s["studentId"]: s for s in results["students"]}
        assert by_student[student_ok["id"]]["status"] == "COMPLETE"
        assert by_student[student_ok["id"]]["finalScore"] == 7.33
        assert by_student[student_partial["id"]]["status"] == "INCOMPLETE"
        assert by_student[student_partial["id"]]["finalScore"] is None
        assert by_student[student_formula["id"]]["status"] == "COMPLETE"
        assert by_student[student_formula["id"]]["finalScore"] == 3.33
        assert by_student[student_absent["id"]]["status"] == "ABSENT"
        assert by_student[student_absent["id"]]["finalScore"] is None
        collective, _ = coordinator.request(exam_path + "/collective-report")
        assert collective["absentStudents"] == 1
        assert [bucket["count"] for bucket in collective["distribution"]] == [0, 1, 0, 1, 0]

        # 6. Publish v1
        published_v1, _ = coordinator.request(exam_path + "/publications", "POST")
        assert published_v1["exam"]["status"] == "PUBLISHED"
        assert len(published_v1["publications"]) == 1
        assert published_v1["publications"][0]["version"] == 1
        assert published_v1["publications"][0]["revokedAt"] is None
        overview_v1 = next(row for row in coordinator.request(management)[0]["exams"] if row["id"] == exam["id"])
        assert overview_v1["stationCount"] == 2
        assert overview_v1["assessments"] == {"expected": 8, "finalized": 4, "absent": 2, "cancelled": 1}
        assert overview_v1["latestPublication"]["version"] == 1
        assert overview_v1["latestPublication"]["publishedAt"] is not None
        assert overview_v1["latestPublication"]["revokedAt"] is None

        # Repeating publication must return the current version without a new snapshot.
        assert coordinator.request(exam_path + "/publications", "POST")[0] == published_v1
        coordinator.request(exam_path + "/closing", "PUT", expected=409)
        coordinator.request(occurrence, "PUT", {"kind": "ABSENT", "reason": "Resultado publicado"}, expected=409)
        assert coordinator.request(exam_path + "/results")[0] == published_v1

        # 7. Rectify student_ok Station A after publication (7.00 -> 10.00):
        #    Must preserve previous score, revoke v1, and return exam to CLOSED!
        rect_path = f"{exam_path}/stations/{station_a['id']}/students/{student_ok['id']}/rectifications"
        coordinator.request(rect_path, "POST", {"answers": {"1": 3}, "reason": ""}, expected=422)
        rectified, _ = coordinator.request(rect_path, "POST", {
            "answers": {"1": 3},
            "reason": "Revisão colegiada confirmou execução integral do critério.",
        })
        assert rectified["score"] == 10.0
        assert rectified["examStatus"] == "CLOSED"
        assert len(rectified["rectifications"]) == 1
        assert rectified["rectifications"][0]["previousScore"] == 7.0
        assert rectified["rectifications"][0]["newScore"] == 10.0

        # Weighted score updated: (10*2 + 8*1)/3 = 9.33; needsRepublication = True
        after_rect, _ = coordinator.request(exam_path + "/results")
        assert after_rect["exam"]["status"] == "CLOSED"
        assert after_rect["needsRepublication"] is True
        assert after_rect["publications"][0]["revokedAt"] is not None
        overview_rect = next(row for row in coordinator.request(management)[0]["exams"] if row["id"] == exam["id"])
        assert overview_rect["status"] == "CLOSED"
        assert overview_rect["latestPublication"]["version"] == 1
        assert overview_rect["latestPublication"]["revokedAt"] is not None
        by_student_after = {s["studentId"]: s for s in after_rect["students"]}
        assert by_student_after[student_ok["id"]]["finalScore"] == 9.33
        collective, _ = coordinator.request(exam_path + "/collective-report")
        assert [bucket["count"] for bucket in collective["distribution"]] == [0, 1, 0, 0, 1]

        # 8. Republish v2
        published_v2, _ = coordinator.request(exam_path + "/publications", "POST")
        assert published_v2["exam"]["status"] == "PUBLISHED"
        assert published_v2["needsRepublication"] is False
        assert published_v2["publications"][0]["version"] == 2
        assert published_v2["publications"][0]["revokedAt"] is None
        overview_v2 = next(row for row in coordinator.request(management)[0]["exams"] if row["id"] == exam["id"])
        assert overview_v2["status"] == "PUBLISHED"
        assert overview_v2["latestPublication"]["version"] == 2
        assert overview_v2["latestPublication"]["revokedAt"] is None

        # 9. Export CSV and verify formula-injection neutralization and empty pending cells
        from urllib.request import Request
        req = Request(
            support["ORIGIN"] + "/api/v1" + exam_path + "/results.csv",
            headers={"Authorization": "Bearer " + coordinator.bearer},
            method="GET",
        )
        with coordinator.http.open(req) as resp:
            assert resp.status == 200
            csv_body = resp.read().decode("utf-8")

        rows = list(csv.reader(io.StringIO(csv_body)))
        assert rows[0][:5] == ["matricula", "estudante", "status", "versao_publicada", "nota_final"]
        rows_by_reg = {r[0]: r for r in rows[1:]}

        row_ok = rows_by_reg[f"{tag}-1"]
        assert row_ok[2] == "COMPLETE" and row_ok[3] == "2" and row_ok[4] == "9.33"

        row_partial = rows_by_reg[f"{tag}-2"]
        assert row_partial[2] == "INCOMPLETE" and row_partial[4] == "" and row_partial[5] == "" and row_partial[6] == ""

        # Formula injection neutralized with leading single quote
        row_formula = rows_by_reg[f"'+{tag}-3"]
        assert row_formula[1].startswith("'=")

        # 10. Audit log contains all expected events and is isolated from non-coordinators/other tenants
        events, _ = coordinator.request(f"{management}/audit-log?examId={exam['id']}")
        event_types = {e["eventType"] for e in events}
        assert sum(e["eventType"] == "EXAM_CLOSED" for e in events) == 1
        assert sum(e["eventType"] == "EXAM_PUBLISHED" for e in events) == 2
        for required_event in (
            "EXAM_OPENED", "EXAM_CLOSED", "OCCURRENCE_RECORDED",
            "ASSESSMENT_RECTIFIED", "EXAM_PUBLISHED", "RESULTS_EXPORTED_CSV",
        ):
            assert required_event in event_types, f"Missing audit event {required_event}"

        evaluator.request(f"{management}/audit-log", expected=404)
        visitor.request(f"{management}/exams/{exam['id']}/results", expected=404)

        # 11. Verify PostgreSQL append-only protection on audit_log for easyosce_runtime
        audit_id = events[0]["id"]
        update_blocked = sql(f"""
            begin;
            set local role easyosce_runtime;
            select set_config('osce.tenant_id', '1', true);
            select set_config('osce.coordinator', 'true', true);
            do $$
            begin
                update audit_log set event_type = 'TAMPERED' where id = {audit_id};
                raise exception 'UPDATE_SHOULD_FAIL';
            exception when insufficient_privilege then
                null;
            end $$;
            do $$
            begin
                delete from audit_log where id = {audit_id};
                raise exception 'DELETE_SHOULD_FAIL';
            exception when insufficient_privilege then
                null;
            end $$;
            commit;
        """)
        assert "UPDATE_SHOULD_FAIL" not in update_blocked and "DELETE_SHOULD_FAIL" not in update_blocked
    finally:
        exam_id = exam["id"] if exam else 0
        cohort_id = cohort["id"] if cohort else 0
        station_ids = [s["id"] for s in (station_a, station_b) if s]
        station_sql = ",".join(str(i) for i in station_ids) or "0"
        student_ids = [s["id"] for s in (student_ok, student_partial, student_formula, student_absent) if s]
        student_sql = ",".join(str(i) for i in student_ids) or "0"
        draft_ids = [d["id"] for d in (draft_a, draft_b) if d]
        draft_sql = ",".join(str(i) for i in draft_ids) or "0"
        version_ids = [p["publishedVersionId"] for p in (pub_a, pub_b) if p]
        version_sql = ",".join(str(i) for i in version_ids) or "0"
        sql(f"""
            begin;
            delete from audit_log where tenant_id = 1 and exam_id = {exam_id};
            delete from exam_publication where tenant_id = 1 and exam_id = {exam_id};
            delete from assessment_rectification where tenant_id = 1 and station_id in ({station_sql});
            delete from station_student_occurrence where tenant_id = 1 and station_id in ({station_sql});
            delete from assessment_answer where tenant_id = 1 and station_id in ({station_sql});
            delete from assessment where tenant_id = 1 and station_id in ({station_sql});
            delete from station_student where tenant_id = 1 and station_id in ({station_sql});
            delete from exam_cohort where tenant_id = 1 and exam_id = {exam_id};
            delete from station_examiner where tenant_id = 1 and station_id in ({station_sql});
            delete from station where tenant_id = 1 and id in ({station_sql});
            delete from exam where tenant_id = 1 and id = {exam_id};
            delete from checklist_draft where tenant_id = 1 and id in ({draft_sql});
            delete from criterion_option where tenant_id = 1 and checklist_id in ({version_sql});
            delete from criterion where tenant_id = 1 and checklist_id in ({version_sql});
            delete from checklist_version where tenant_id = 1 and id in ({version_sql});
            delete from cohort_student where tenant_id = 1 and cohort_id = {cohort_id};
            delete from cohort where tenant_id = 1 and id = {cohort_id};
            delete from student where tenant_id = 1 and id in ({student_sql});
            commit;
        """)
        for client in (coordinator, evaluator, visitor):
            client.session("logout", expected=204)
    print("OK: encerramento, reconciliação, consolidação ponderada, ausência, retificação, publicação, CSV seguro e auditoria imutável.")


if __name__ == "__main__":
    main()

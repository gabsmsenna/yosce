#!/usr/bin/env python3
"""Verify Slice 6: institutional report visibility policy (RF-05), evaluator notes (RF-24),
collective report with denominators excluding drafts (RF-36), student history (RF-37),
and individual PDF generation honoring visibility policy and provenance (RF-35, RF-38)."""
import secrets
from pathlib import Path
from runpy import run_path
from urllib.request import Request

support = run_path(str(Path(__file__).with_name("smoke-authenticated.py")))
Client, PASSWORD, sql = (support[name] for name in ("Client", "PASSWORD", "sql"))


def main():
    coordinator, evaluator, visitor = Client(), Client(), Client()
    coordinator.session("login", {"email": "coordenador@example.test", "password": PASSWORD})
    evaluator.session("login", {"email": "avaliador@example.test", "password": PASSWORD})
    visitor.session("login", {"email": "visitante@example.test", "password": PASSWORD})
    management = "/institutions/1/management"

    tag = "RPT-" + secrets.token_hex(5)
    student_done = student_draft = cohort = draft = pub = exam = station = None
    try:
        # 1. Create two students, a cohort, and one published checklist
        student_done, _ = coordinator.request(management + "/students", "POST",
            {"name": f"Aluna Relatorio {tag}", "registration": f"{tag}-1"})
        student_draft, _ = coordinator.request(management + "/students", "POST",
            {"name": f"Aluno Rascunho {tag}", "registration": f"{tag}-2"})
        cohort, _ = coordinator.request(management + "/cohorts", "POST", {
            "name": f"Turma {tag}",
            "academicTerm": "2026.2",
            "coursePeriod": 9,
            "studentIds": [student_done["id"], student_draft["id"]],
        })
        draft, _ = coordinator.request(management + "/checklists", "POST", {
            "title": f"Checklist {tag}",
            "criteria": [{
                "label": f"Criterio Detalhado {tag}",
                "options": [
                    {"label": "Nao realizou", "points": 0},
                    {"label": "Parcial", "points": 5},
                    {"label": "Completo", "points": 10},
                ],
            }],
        })
        pub, _ = coordinator.request(f"{management}/checklists/{draft['id']}/publication", "PUT")

        exam, _ = coordinator.request(management + "/exams", "POST", {"title": f"Prova Relatorios {tag}"})
        exam_path = f"{management}/exams/{exam['id']}"
        station, _ = coordinator.request(exam_path + "/stations", "POST", {
            "title": f"Estacao Clinica {tag}",
            "checklistId": pub["publishedVersionId"],
            "weight": 2.5,
            "examinerIds": [1],
            "cohortIds": [cohort["id"]],
        })
        coordinator.request(exam_path + "/opening", "PUT")

        # 2. Evaluator assesses student_done with observation notes and finalizes; leaves student_draft in draft with notes
        note_done = f"Excelente postura clinica {tag}"
        note_draft = f"Rascunho privado nao pode vazar {tag}"
        path_done = f"/institutions/1/stations/{station['id']}/assessments/{student_done['id']}"
        evaluator.request(path_done, "PUT", {"code": student_done["code"]})
        ans_view, _ = evaluator.request(path_done + "/answers/1", "PUT", {"optionId": 2})
        notes_view, _ = evaluator.request(path_done + "/notes", "PUT", {"notes": note_done, "revision": ans_view["revision"]})
        assert notes_view["notes"] == note_done
        final_view, _ = evaluator.request(path_done + "/finalization", "PUT", {"revision": notes_view["revision"]})
        assert final_view["score"] == 5.0 and final_view["notes"] == note_done

        # Cannot edit notes after finalization
        evaluator.request(path_done + "/notes", "PUT", {"notes": "Alteracao indevida"}, expected=409)

        path_draft = f"/institutions/1/stations/{station['id']}/assessments/{student_draft['id']}"
        evaluator.request(path_draft, "PUT", {"code": student_draft["code"]})
        evaluator.request(path_draft + "/answers/1", "PUT", {"optionId": 3})
        evaluator.request(path_draft + "/notes", "PUT", {"notes": note_draft})

        # Cannot generate PDF while exam is OPEN
        coordinator.request(f"{exam_path}/students/{student_done['id']}/report.pdf", expected=409)

        # 3. Close and publish exam
        coordinator.request(exam_path + "/closing", "PUT")
        coordinator.request(exam_path + "/publications", "POST")

        # 4. Collective report: denominator must be 1 (draft excluded!), average = 5.00
        collective, _ = coordinator.request(exam_path + "/collective-report")
        assert collective["eligibleStudents"] == 2
        assert collective["completeStudents"] == 1
        assert collective["incompleteStudents"] == 1
        assert collective["completionRatePercent"] == 50.0
        assert collective["averageFinalScore"] == 5.0
        assert collective["stations"][0]["finalizedCount"] == 1
        assert collective["stations"][0]["expectedCount"] == 2
        assert collective["stations"][0]["criteria"][0]["denominator"] == 1
        assert collective["stations"][0]["criteria"][0]["averagePoints"] == 5.0

        # 5. Student history
        history, _ = coordinator.request(f"{management}/students/{student_done['id']}/history")
        assert history["studentId"] == student_done["id"]
        matching = [e for e in history["exams"] if e["examId"] == exam["id"]]
        assert len(matching) == 1 and matching[0]["finalScore"] == 5.0 and matching[0]["publishedVersion"] == 1

        # 6. Policy ON (show everything) -> PDF contains criteria, weight, notes, and non-signature provenance
        coordinator.request(management + "/report-policy", "PUT", {
            "showCriteria": True, "showWeights": True, "showObservations": True,
        })

        def fetch_pdf(student_id):
            req = Request(
                f"{support['ORIGIN']}/api/v1{exam_path}/students/{student_id}/report.pdf",
                headers={"Authorization": "Bearer " + coordinator.bearer},
                method="GET",
            )
            with coordinator.http.open(req) as resp:
                assert resp.status == 200
                assert "application/pdf" in resp.headers.get("Content-Type", "")
                raw = resp.read()
                assert raw.startswith(b"%PDF-1.4") and b"%%EOF" in raw
                return raw.decode("latin-1")

        pdf_full = fetch_pdf(student_done["id"])
        assert f"Criterio Detalhado {tag}" in pdf_full
        assert "peso 2.5" in pdf_full
        assert note_done in pdf_full
        assert "Nao constitui assinatura" in pdf_full

        # Draft student PDF must NEVER leak draft notes or draft score
        pdf_draft = fetch_pdf(student_draft["id"])
        assert note_draft not in pdf_draft
        assert "nao finalizada" in pdf_draft

        # 7. Policy OFF (hide criteria, weights, observations) -> PDF must omit all three!
        coordinator.request(management + "/report-policy", "PUT", {
            "showCriteria": False, "showWeights": False, "showObservations": False,
        })
        pdf_restricted = fetch_pdf(student_done["id"])
        assert f"Criterio Detalhado {tag}" not in pdf_restricted
        assert "peso 2.5" not in pdf_restricted
        assert note_done not in pdf_restricted
        assert "5,00 / 10,00" in pdf_restricted

        # 8. Audit log records policy update and PDF export; cross-tenant/non-coordinator blocked
        events, _ = coordinator.request(management + "/audit-log")
        types = {e["eventType"] for e in events}
        assert "REPORT_POLICY_UPDATED" in types
        assert "INDIVIDUAL_REPORT_PDF_EXPORTED" in types

        evaluator.request(management + "/report-policy", expected=404)
        visitor.request(exam_path + "/collective-report", expected=404)
        visitor.request(f"{management}/students/{student_done['id']}/history", expected=404)
    finally:
        # Restore default policy
        try:
            coordinator.request(management + "/report-policy", "PUT", {
                "showCriteria": True, "showWeights": True, "showObservations": True,
            })
        except Exception:
            pass
        exam_id = exam["id"] if exam else 0
        cohort_id = cohort["id"] if cohort else 0
        station_id = station["id"] if station else 0
        student_ids = ",".join(str(s["id"]) for s in (student_done, student_draft) if s) or "0"
        draft_id = draft["id"] if draft else 0
        version_id = pub["publishedVersionId"] if pub else 0
        sql(f"""
            begin;
            delete from audit_log where tenant_id = 1 and (exam_id = {exam_id} or event_type = 'REPORT_POLICY_UPDATED');
            delete from exam_publication where tenant_id = 1 and exam_id = {exam_id};
            delete from assessment_answer where tenant_id = 1 and station_id = {station_id};
            delete from assessment where tenant_id = 1 and station_id = {station_id};
            delete from station_student where tenant_id = 1 and station_id = {station_id};
            delete from station_cohort where tenant_id = 1 and station_id = {station_id};
            delete from station_examiner where tenant_id = 1 and station_id = {station_id};
            delete from station where tenant_id = 1 and id = {station_id};
            delete from exam where tenant_id = 1 and id = {exam_id};
            delete from checklist_draft where tenant_id = 1 and id = {draft_id};
            delete from criterion_option where tenant_id = 1 and checklist_id in ({version_id});
            delete from criterion where tenant_id = 1 and checklist_id in ({version_id});
            delete from checklist_version where tenant_id = 1 and id = {version_id};
            delete from cohort_student where tenant_id = 1 and cohort_id = {cohort_id};
            delete from cohort where tenant_id = 1 and id = {cohort_id};
            delete from student where tenant_id = 1 and id in ({student_ids});
            commit;
        """)
        for client in (coordinator, evaluator, visitor):
            client.session("logout", expected=204)
    print("OK: observações, política de visibilidade, relatório coletivo sem rascunhos, histórico e PDF individual.")


if __name__ == "__main__":
    main()

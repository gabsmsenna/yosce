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
    student_done = student_draft = student_low = student_boundary = cohort = draft = pub = exam = station = None
    try:
        # 1. Create a roster with completed, incomplete and boundary-score cases
        student_done, _ = coordinator.request(management + "/students", "POST",
            {"name": f"Aluna Relatorio {tag}", "registration": f"{tag}-1"})
        student_draft, _ = coordinator.request(management + "/students", "POST",
            {"name": f"Aluno Rascunho {tag}", "registration": f"{tag}-2"})
        student_low, _ = coordinator.request(management + "/students", "POST",
            {"name": f"Aluno Nota Zero {tag}", "registration": f"{tag}-3"})
        student_boundary, _ = coordinator.request(management + "/students", "POST",
            {"name": f"Aluno Nota Tres {tag}", "registration": f"{tag}-4"})
        cohort, _ = coordinator.request(management + "/cohorts", "POST", {
            "name": f"Turma {tag}",
            "academicTerm": "2026.2",
            "coursePeriod": 9,
            "studentIds": [student_done["id"], student_draft["id"], student_low["id"], student_boundary["id"]],
        })
        draft, _ = coordinator.request(management + "/checklists", "POST", {
            "title": f"Checklist {tag}",
            "criteria": [{
                "label": f"Criterio Detalhado {tag}",
                "options": [
                    {"label": "Nao realizou", "points": 0},
                    {"label": "Parcial", "points": 5},
                    {"label": "Completo", "points": 10},
                    {"label": "Parcial baixo", "points": 3},
                ],
            }],
        })
        pub, _ = coordinator.request(f"{management}/checklists/{draft['id']}/publication", "PUT")

        exam, _ = coordinator.request(management + "/exams", "POST", {"title": f"Prova Relatorios {tag}", "cohortIds": [cohort["id"]]})
        exam_path = f"{management}/exams/{exam['id']}"
        empty_report, _ = coordinator.request(exam_path + "/collective-report")
        assert empty_report["eligibleStudents"] == 0 and empty_report["completionRatePercent"] == 0
        assert empty_report["averageFinalScore"] is None and empty_report["stations"] == []
        assert all(bucket["count"] == 0 for bucket in empty_report["distribution"])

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

        station, _ = coordinator.request(exam_path + "/stations", "POST", {
            "title": f"Estacao Clinica {tag}",
            "checklistId": pub["publishedVersionId"],
            "weight": 2.5,
            "examinerIds": [1],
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

        for student, option, expected_score in ((student_low, 1, 0), (student_boundary, 4, 3)):
            path = f"/institutions/1/stations/{station['id']}/assessments/{student['id']}"
            evaluator.request(path, "PUT", {"code": student["code"]})
            evaluator.request(path + "/answers/1", "PUT", {"optionId": option})
            final, _ = evaluator.request(path + "/finalization", "PUT")
            assert final["score"] == expected_score and final["notes"] is None

        # Cannot generate PDF while exam is OPEN
        coordinator.request(f"{exam_path}/students/{student_done['id']}/report.pdf", expected=409)

        # 3. Close and publish exam
        coordinator.request(exam_path + "/closing", "PUT")
        pdf_unpublished = fetch_pdf(student_done["id"])
        assert "Conferencia interna" in pdf_unpublished and "nao publicada" in pdf_unpublished
        assert "5,00 / 10,00" in pdf_unpublished
        coordinator.request(exam_path + "/publications", "POST")

        # 4. Drafts stay out of score statistics; zero and the exact 3.00 boundary remain separate.
        collective, _ = coordinator.request(exam_path + "/collective-report")
        assert collective["eligibleStudents"] == 4
        assert collective["completeStudents"] == 3
        assert collective["incompleteStudents"] == 1
        assert collective["completionRatePercent"] == 75.0
        assert collective["averageFinalScore"] == 2.67
        assert [bucket["count"] for bucket in collective["distribution"]] == [1, 1, 1, 0, 0]
        assert collective["stations"][0]["finalizedCount"] == 3
        assert collective["stations"][0]["expectedCount"] == 4
        assert collective["stations"][0]["criteria"][0]["denominator"] == 3
        assert collective["stations"][0]["criteria"][0]["averagePoints"] == 2.67

        # 5. Student history
        history, _ = coordinator.request(f"{management}/students/{student_done['id']}/history")
        assert history["studentId"] == student_done["id"]
        matching = [e for e in history["exams"] if e["examId"] == exam["id"]]
        assert len(matching) == 1 and matching[0]["finalScore"] == 5.0 and matching[0]["publishedVersion"] == 1

        latest, _ = coordinator.request(management + "/students/latest-exams")
        by_student = {item["studentId"]: item for item in latest}
        assert by_student[student_done["id"]]["examId"] == exam["id"]
        assert by_student[student_done["id"]]["progress"] == "COMPLETE"
        assert by_student[student_done["id"]]["finalScore"] == 5.0
        assert by_student[student_draft["id"]]["progress"] == "IN_PROGRESS"
        assert by_student[student_draft["id"]]["finalScore"] is None

        # 6. Policy ON (show everything) -> PDF contains criteria, weight, notes, and non-signature provenance
        coordinator.request(management + "/report-policy", "PUT", {
            "showCriteria": True, "showWeights": True, "showObservations": True,
        })

        pdf_full = fetch_pdf(student_done["id"])
        assert f"Criterio Detalhado {tag}" in pdf_full
        assert "peso 2.5" in pdf_full
        assert note_done in pdf_full
        assert "Nao constitui assinatura" in pdf_full
        zero_pdf = fetch_pdf(student_low["id"])
        assert "Nota final: 0,00 / 10,00" in zero_pdf
        assert "Observacoes do examinador" not in zero_pdf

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

        # Rectification revokes publication, and the internal PDF keeps the new grade and history.
        station_results = f"{exam_path}/stations/{station['id']}/students"
        coordinator.request(f"{station_results}/{student_done['id']}/rectifications", "POST", {
            "answers": {"1": 3}, "reason": "Correcao aprovada pela banca",
        })
        rectified_pdf = fetch_pdf(student_done["id"])
        assert "Conferencia interna" in rectified_pdf
        assert "Nota final: 10,00 / 10,00" in rectified_pdf
        assert "Retificacoes registradas: 1" in rectified_pdf
        cancellation = "Estacao cancelada por indisponibilidade"
        coordinator.request(f"{station_results}/{student_draft['id']}/occurrence", "PUT", {
            "kind": "CANCELLED", "reason": cancellation,
        })
        cancelled_pdf = fetch_pdf(student_draft["id"])
        assert "Situacao na estacao: Cancelada" in cancelled_pdf
        assert cancellation in cancelled_pdf
        assert note_draft not in cancelled_pdf

        # 8. Audit log records policy update and PDF export; cross-tenant/non-coordinator blocked
        events, _ = coordinator.request(management + "/audit-log")
        types = {e["eventType"] for e in events}
        assert "REPORT_POLICY_UPDATED" in types
        assert "INDIVIDUAL_REPORT_PDF_EXPORTED" in types

        evaluator.request(management + "/report-policy", expected=404)
        evaluator.request(management + "/students/latest-exams", expected=404)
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
        student_ids = ",".join(str(s["id"]) for s in (student_done, student_draft, student_low, student_boundary) if s) or "0"
        draft_id = draft["id"] if draft else 0
        version_id = pub["publishedVersionId"] if pub else 0
        sql(f"""
            begin;
            delete from audit_log where tenant_id = 1 and (exam_id = {exam_id} or event_type = 'REPORT_POLICY_UPDATED');
            delete from exam_publication where tenant_id = 1 and exam_id = {exam_id};
            delete from assessment_rectification where tenant_id = 1 and station_id = {station_id};
            delete from station_student_occurrence where tenant_id = 1 and station_id = {station_id};
            delete from assessment_answer where tenant_id = 1 and station_id = {station_id};
            delete from assessment where tenant_id = 1 and station_id = {station_id};
            delete from station_student where tenant_id = 1 and station_id = {station_id};
            delete from exam_cohort where tenant_id = 1 and exam_id = {exam_id};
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

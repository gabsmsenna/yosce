#!/usr/bin/env python3
"""Verify the local authenticated slice over HTTPS using disposable student records."""
import argparse
import base64
import http.cookiejar
import json
import os
import secrets
import ssl
import subprocess
import uuid
from http.cookies import SimpleCookie
from urllib.error import HTTPError
from urllib.request import HTTPSHandler, HTTPCookieProcessor, Request, build_opener

ORIGIN = os.environ.get("OSCE_WEB_ORIGIN", "https://localhost:5173")
PASSWORD = os.environ.get("OSCE_FIXTURE_PASSWORD", "osce-avaliacao-demo")
SESSION_HEADERS = {"Origin": ORIGIN, "X-OSCE-Intent": "session"}


class Client:
    def __init__(self, cookies=True):
        ssl_context = ssl.create_default_context(cafile=os.environ.get("OSCE_TLS_CERT", ".local/localhost.crt"))
        handlers = [HTTPSHandler(context=ssl_context)]
        if cookies:
            handlers.append(HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.http = build_opener(*handlers)
        self.bearer = None
        self.claims = None

    def request(self, path, method="GET", body=None, expected=200, headers=None):
        request_headers = dict(headers or {})
        if self.bearer and not path.startswith("/auth/"):
            request_headers["Authorization"] = "Bearer " + self.bearer
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            request_headers["Content-Type"] = "application/json"
        request = Request(ORIGIN + "/api/v1" + path, data=data, headers=request_headers, method=method)
        try:
            response = self.http.open(request, timeout=8)
        except HTTPError as failure:
            response = failure
        with response:
            payload = response.read()
            assert response.code == expected, (method, path, response.code, payload)
            return json.loads(payload) if payload else None, response.headers

    def session(self, action, body=None, expected=200):
        result, headers = self.request("/auth/" + action, "POST", body, expected, SESSION_HEADERS)
        if expected == 200:
            self.bearer = result["accessToken"]
            claims = self.bearer.split(".")[1]
            self.claims = json.loads(base64.urlsafe_b64decode(claims + "=" * (-len(claims) % 4)))
            assert 0 < self.claims["exp"] - self.claims["iat"] <= 900
        return headers


def sql(source):
    completed = subprocess.run(
        ["docker", "compose", "exec", "-T", "postgres", "psql",
         "-U", "easyosce", "-d", "easyosce", "-v", "ON_ERROR_STOP=1", "-qAt"],
        input=source, text=True, check=True, capture_output=True,
    )
    return completed.stdout.splitlines()


def check_database_isolation():
    assert sql("""
        set role easyosce_runtime;
        select rolsuper = false and rolbypassrls = false from pg_roles where rolname = current_user;
        select count(*) from student;
        begin;
        select set_config('osce.tenant_id', '1', true);
        select min(tenant_id) = 1 and max(tenant_id) = 1 from student;
        rollback;
        select count(*) from student;
        begin;
        select set_config('osce.tenant_id', '2', true);
        select min(tenant_id) = 2 and max(tenant_id) = 2 from student;
        do $$
        begin
            begin
                insert into assessment (tenant_id, station_id, student_id, examiner_id, checklist_id)
                    values (1, 1, 1, 1, 1);
                raise exception 'escrita fora do tenant deveria falhar';
            exception when insufficient_privilege then
                null;
            end;
        end $$;
        commit;
        select count(*) from student;
    """) == ["t", "0", "1", "t", "0", "2", "t", "0"]


def check_session():
    client = Client()
    credentials = {"email": "avaliador@example.test", "password": PASSWORD}
    client.request("/institutions", expected=401)
    client.session("login", {**credentials, "password": "senha incorreta"}, 401)
    first = client.session("login", credentials)["Set-Cookie"]
    assert all(flag in first for flag in ("HttpOnly", "Secure", "SameSite=Strict"))
    old_cookie = SimpleCookie(first)["osce_refresh"].coded_value
    client.request("/auth/refresh", "POST", expected=403, headers={"Origin": ORIGIN})
    second = client.session("refresh")["Set-Cookie"]
    assert SimpleCookie(second)["osce_refresh"].coded_value != old_cookie
    client.request("/institutions")
    replay = Client(cookies=False)
    replay.request("/auth/refresh", "POST", expected=401,
                   headers={**SESSION_HEADERS, "Cookie": "osce_refresh=" + old_cookie})
    client.request("/institutions", expected=401)
    client.session("refresh", expected=401)
    client.session("login", credentials)
    session_id = uuid.UUID(client.claims["sid"])
    sql(f"update evaluator_session set expires_at = current_timestamp where id = '{session_id}';")
    client.session("refresh", expected=401)
    client.request("/institutions", expected=401)
    client.session("login", credentials)
    client.session("logout", expected=204)
    client.request("/institutions", expected=401)
    client.session("refresh", expected=401)

    for keep_signed_in in (False, True):
        choice = {**credentials, "keepSignedIn": keep_signed_in}
        cookie = SimpleCookie(client.session("login", choice)["Set-Cookie"])["osce_refresh"]
        assert bool(cookie["max-age"]) == keep_signed_in
        renewed = SimpleCookie(client.session("refresh")["Set-Cookie"])["osce_refresh"]
        assert bool(renewed["max-age"]) == keep_signed_in
        client.session("logout", expected=204)


def check_single_evaluator_institution():
    sql("""
        do $$
        declare
            violated_constraint text;
        begin
            update evaluator_membership
            set account_id = (select id from evaluator_account where email = 'avaliador@example.test')
            where account_id = (
                select id from evaluator_account where email = 'avaliador.horizonte@example.test'
            );
            raise exception 'a conta de avaliação aceitou uma segunda instituição';
        exception when unique_violation then
            get stacked diagnostics violated_constraint = constraint_name;
            if violated_constraint <> 'evaluator_membership_single_institution' then
                raise;
            end if;
        end $$;
    """)


def check_assessment():
    client = Client()
    client.session("login", {"email": "avaliador@example.test", "password": PASSWORD})
    visitor = Client()
    visitor.session("login", {"email": "visitante@example.test", "password": PASSWORD})
    assert [item["id"] for item in client.request("/institutions")[0]] == [1]
    assert [item["id"] for item in visitor.request("/institutions")[0]] == [2]
    client.request("/institutions/2/stations/dashboard", expected=404)
    visitor.request("/institutions/1/stations", expected=404)
    visitor.request("/institutions/1/stations/dashboard", expected=404)
    dashboard, _ = client.request("/institutions/1/stations/dashboard")
    assigned, _ = client.request("/institutions/1/stations")
    assert [row["station"] for row in dashboard] == assigned
    station = next(row for row in dashboard if row["station"]["id"] == 1)
    eligible, _ = client.request("/institutions/1/stations/1/eligible-students")
    assert [row["student"] for row in station["students"]] == [{key: row[key] for key in ("id", "name", "registration")} for row in eligible]
    assert station["criteriaCount"] > 0
    temp_id = 1_000_000_000 + secrets.randbelow(10**12)
    code = f"SMOKE-{temp_id}"
    prefix = "/institutions/1/stations/1"
    path = f"{prefix}/assessments/{temp_id}"
    sql(f"""
        begin;
        insert into student (tenant_id, id, registration, name, identification_code)
            values (1, {temp_id}, '{code}', 'Estudante sintético', '{code}');
        insert into station_student values (1, 1, {temp_id});
        commit;
    """)
    try:
        eligible, _ = client.request(prefix + "/eligible-students")
        assert {"id": temp_id, "name": "Estudante sintético", "registration": code,
                "availability": "AVAILABLE", "occurrenceKind": None} in eligible
        assert not any(student["registration"] == "DEMO-002" or student["id"] == 101 for student in eligible)
        visitor.request(prefix + "/eligible-students", expected=404)
        client.request(prefix + "/assessments/2", "PUT", expected=404)
        for unavailable in ("INEXISTENTE", "OSCE-K4P8", "OSCE-B6M2", None, "  ", "A" * 65):
            client.request(prefix + "/eligible-student", "POST", {"code": unavailable}, expected=404)
        student, _ = client.request(prefix + "/eligible-student", "POST", {"code": code.lower()})
        assert student["id"] == temp_id
        client.request(path, "PUT", {"code": "OSCE-A7K9"}, expected=404)
        client.request(path, expected=404)
        assert client.request(path, "PUT")[0]["student"]["id"] == temp_id
        client.request(path, "PUT", {"code": code})
        operation = {"baseRevision": 0, "position": 1, "optionId": 1}
        first_operation = path + "/draft-operations/" + str(uuid.uuid4())
        second_operation = path + "/draft-operations/" + str(uuid.uuid4())
        initial_draft, _ = client.request(path)
        for invalid_revision in (None, -1):
            client.request(first_operation, "PUT", {**operation, "baseRevision": invalid_revision}, expected=422)
        assert client.request(path)[0] == initial_draft
        assert client.request(first_operation, "PUT", operation)[0] == {"revision": 1}
        assert client.request(first_operation, "PUT", operation)[0] == {"revision": 1}
        synchronized, _ = client.request(path)
        for changed_operation in ({"optionId": 2}, {"baseRevision": 1}, {"position": 2}):
            client.request(first_operation, "PUT", {**operation, **changed_operation}, expected=409)
        assert client.request(path)[0] == synchronized
        client.request(second_operation, "PUT", {**operation, "position": 2}, expected=409)
        client.request(path + "/answers/1", "PUT", {"optionId": 1})
        client.session("refresh")
        assert client.request(path)[0]["answers"] == {"1": 1}
        client.request(path + "/finalization", "PUT", expected=422)
        draft, _ = client.request(path)
        annotated, _ = client.request(path + "/notes", "PUT", {"notes": "a" * 2000, "revision": draft["revision"]})
        assert len(annotated["notes"]) == 2000
        client.request(path + "/notes", "PUT", {"notes": "a" * 2001, "revision": annotated["revision"]}, expected=422)
        assert client.request(path)[0] == annotated
        cleared, _ = client.request(path + "/notes", "PUT", {"notes": "   ", "revision": annotated["revision"]})
        assert cleared["notes"] is None and cleared["answers"] == annotated["answers"]
        client.request(path + "/notes", "PUT", {"notes": "Desatualizada", "revision": annotated["revision"]}, expected=409)
        assert client.request(path)[0] == cleared
        client.request(path + "/answers/2", "PUT", {"optionId": 2})
        client.request(path + "/answers/3", "PUT", {"optionId": 3})
        client.request(path + "/finalization", "PUT", {"revision": 0}, expected=409)
        current = client.request(path)[0]["revision"]
        finalization = {"revision": current, "notes": " Observação do examinador "}
        client.request(path + "/finalization", "PUT", {**finalization, "notes": "a" * 2001}, expected=422)
        assert client.request(path)[0]["finalizedAt"] is None
        final = client.request(path + "/finalization", "PUT", finalization)[0]
        assert final["notes"] == "Observação do examinador"
        assert final["score"] == 5 and final == client.request(
            path + "/finalization", "PUT", {"revision": current})[0]
        client.request(path + "/answers/1", "PUT", {"optionId": 3}, expected=409)
        client.request(f"/institutions/2/stations/2/assessments/{temp_id}", expected=404)
        client.request(f"/institutions/2/stations/2/assessments/{temp_id}/answers/1",
                       "PUT", {"optionId": 1}, expected=404)
        assert sql(f"select examiner_id from assessment where tenant_id = 1 and student_id = {temp_id};") == ["1"]
    finally:
        sql(f"""
            begin;
            delete from assessment_answer where tenant_id = 1 and student_id = {temp_id};
            delete from assessment where tenant_id = 1 and student_id = {temp_id};
            delete from station_student where tenant_id = 1 and student_id = {temp_id};
            delete from student where tenant_id = 1 and id = {temp_id};
            commit;
        """)
        client.session("logout", expected=204)
        visitor.session("logout", expected=204)


def check_shared_finalized():
    author, colleague = Client(), Client()
    author.session("login", {"email": "avaliador.horizonte@example.test", "password": PASSWORD})
    colleague.session("login", {"email": "visitante@example.test", "password": PASSWORD})
    fixture = 1_000_000_000 + secrets.randbelow(10**12)
    code = f"SHARED-{fixture}"
    station = f"/institutions/2/stations/{fixture}"
    assessment = f"{station}/assessments/{fixture}"
    search = "/institutions/2/finalized-assessments/search"
    identification = {"code": code}
    sql(f"""
        begin;
        insert into station values (2, {fixture}, 2, 2, 'Estação de teste', 'NORMALIZED_10_V1');
        insert into student values (2, {fixture}, '{code}', 'Estudante sintético', '{code}');
        insert into station_examiner values (2, {fixture}, 2), (2, {fixture}, 3);
        insert into station_student values (2, {fixture}, {fixture});
        commit;
    """)
    try:
        def student_in_dashboard(client):
            rows, _ = client.request("/institutions/2/stations/dashboard")
            return next(row["students"][0] for row in rows if row["station"]["id"] == fixture)

        def availability(client):
            rows, _ = client.request(station + "/eligible-students")
            return rows[0]["availability"]

        assert availability(author) == "AVAILABLE"
        author.request(assessment, "PUT", identification)
        assert availability(author) == "OWN_DRAFT"
        assert availability(colleague) == "OTHER_EXAMINER"
        assert student_in_dashboard(author)["ownDraft"]
        assert not student_in_dashboard(colleague)["ownDraft"]
        assert colleague.request(search, "POST", identification)[0] == []
        colleague.request(assessment, expected=404)
        owned_problem, _ = colleague.request(assessment, "PUT", identification, expected=409)
        assert owned_problem.get("code") == "OWNED_BY_OTHER", owned_problem
        for position in range(1, 4):
            author.request(f"{assessment}/answers/{position}", "PUT", {"optionId": 2})
        final, _ = author.request(assessment + "/finalization", "PUT")
        assert availability(colleague) == "FINALIZED"
        assert student_in_dashboard(author)["ownScore"] == final["score"]
        colleague_summary = student_in_dashboard(colleague)
        assert colleague_summary["ownScore"] is None and colleague_summary["finalizedAt"]
        assert colleague.request(assessment, "PUT", identification)[0] == final
        sql(f"delete from station_examiner where tenant_id = 2 and station_id = {fixture} and examiner_id = 3;")
        colleague.request(station + "/eligible-students", expected=404)
        assert colleague.request(search, "POST", identification)[0][0]["stationId"] == fixture
        assert colleague.request(assessment)[0] == final
        colleague.request(assessment + "/answers/1", "PUT", {"optionId": 1}, expected=404)
        colleague.request(assessment + "/finalization", "PUT", expected=404)
        author.request("/institutions/1/finalized-assessments/search", "POST", identification, expected=404)
        author.request(assessment.replace("/institutions/2", "/institutions/1"), expected=404)
    finally:
        sql(f"""
            begin;
            delete from assessment_answer where tenant_id = 2 and station_id = {fixture};
            delete from assessment where tenant_id = 2 and station_id = {fixture};
            delete from station_student where tenant_id = 2 and station_id = {fixture};
            delete from station_examiner where tenant_id = 2 and station_id = {fixture};
            delete from station where tenant_id = 2 and id = {fixture};
            delete from student where tenant_id = 2 and id = {fixture};
            commit;
        """)
        author.session("logout", expected=204)
        colleague.session("logout", expected=204)


def check_offline_submission():
    client = Client()
    client.session("login", {"email": "avaliador@example.test", "password": PASSWORD})
    visitor = Client()
    visitor.session("login", {"email": "visitante@example.test", "password": PASSWORD})
    temp_id = 1_000_000_000 + secrets.randbelow(10**12)
    code = f"OFFLINE-{temp_id}"
    prefix = "/institutions/1/stations/1"
    sql(f"""
        begin;
        insert into student (tenant_id, id, registration, name, identification_code)
            values (1, {temp_id}, '{code}', 'Estudante offline', '{code}');
        insert into station_student values (1, 1, {temp_id});
        commit;
    """)
    try:
        visitor.request(prefix + "/offline-pack", expected=404)
        pack, _ = client.request(prefix + "/offline-pack")
        assert pack["station"]["id"] == 1
        assert len(pack["criteria"]) > 0
        entry = next(item for item in pack["students"] if item["student"]["id"] == temp_id)
        assert entry["availability"] == "AVAILABLE"
        assert "identificationCode" not in entry["student"]
        answers = {str(criterion["position"]): criterion["options"][0]["id"] for criterion in pack["criteria"]}
        submission_id = str(uuid.uuid4())
        sub_path = f"{prefix}/assessments/{temp_id}/offline-submissions/{submission_id}"
        payload = {
            "checklistId": pack["station"]["checklistId"],
            "checklistVersion": pack["station"]["version"],
            "baseRevision": 0,
            "pendingOperationIds": [],
            "answers": answers,
            "notes": " Concluída offline ",
            "clientFinalizedAt": "2026-12-29T18:00:00Z",
        }
        submitted, _ = client.request(sub_path, "PUT", payload)
        assert submitted["finalizedAt"] is not None
        assert submitted["notes"] == "Concluída offline"
        assert submitted["score"] == 0
        replayed, _ = client.request(sub_path, "PUT", payload)
        assert replayed == submitted
        mutated_answers = dict(answers)
        mutated_answers[str(pack["criteria"][0]["position"])] = pack["criteria"][0]["options"][-1]["id"]
        conflict, _ = client.request(sub_path, "PUT", {**payload, "answers": mutated_answers}, expected=409)
        assert conflict.get("code") == "REVISION_CONFLICT", conflict
        visitor.request(sub_path, "PUT", payload, expected=404)
    finally:
        sql(f"""
            begin;
            delete from assessment_offline_submission where tenant_id = 1 and student_id = {temp_id};
            delete from assessment_answer where tenant_id = 1 and student_id = {temp_id};
            delete from assessment where tenant_id = 1 and student_id = {temp_id};
            delete from station_student where tenant_id = 1 and student_id = {temp_id};
            delete from student where tenant_id = 1 and id = {temp_id};
            commit;
        """)
        client.session("logout", expected=204)
        visitor.session("logout", expected=204)


def check_local_defaults():
    for role in ("avaliador", "coordenador"):
        client = Client()
        client.session("login", {"email": f"{role}@example.test", "password": PASSWORD})
        try:
            institutions, _ = client.request("/institutions")
            assert institutions == [{
                "id": 1, "name": "Uniosce",
                "canEvaluate": role == "avaliador", "canCoordinate": role == "coordenador",
            }], institutions
        finally:
            client.session("logout", expected=204)
    for email in ("avaliador.horizonte@example.test", "visitante@example.test"):
        Client().session("login", {"email": email, "password": PASSWORD}, expected=401)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local-default", action="store_true", help="Confere os dois acessos padrão da Uniosce.")
    if parser.parse_args().local_default:
        check_local_defaults()
        print("OK: avaliador e coordenador com acesso exclusivo à Uniosce no ambiente padrão.")
        return
    check_database_isolation()
    check_single_evaluator_institution()
    check_session()
    check_assessment()
    check_offline_submission()
    check_shared_finalized()
    print("OK: sessão, isolamento, rascunho privado, autoria e consulta institucional de avaliações finalizadas.")


if __name__ == "__main__":
    main()

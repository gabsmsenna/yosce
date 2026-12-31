#!/usr/bin/env python3
"""Exercise the local demo API against PostgreSQL without changing the demo student's record."""
import json
import os
import secrets
import subprocess
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

BASE = os.environ.get("OSCE_DEMO_API", "http://127.0.0.1:8080") + "/api/v1/stations"


def sql(statement):
    subprocess.run(
        ["docker", "compose", "exec", "-T", "postgres", "psql",
         "-U", "easyosce", "-d", "easyosce", "-v", "ON_ERROR_STOP=1", "-q"],
        input=statement, text=True, check=True,
    )


def api(path="", method="GET", body=None, expected=200):
    headers = {"X-OSCE-Demo": "1", "Content-Type": "application/json"}
    data = None if body is None else json.dumps(body).encode()
    request = Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urlopen(request, timeout=5) as response:
            status, result = response.status, json.load(response)
    except HTTPError as response:
        status, result = response.code, json.load(response)
    assert status == expected, (path, status, result)
    return result


def assert_availability(student_id, expected):
    student = next(row for row in api("/1/eligible-students") if row["id"] == student_id)
    assert student["availability"] == expected, student
    assert student["occurrenceKind"] is None


def check_score(student_id, options, expected_score):
    registration = f"SMOKE-{student_id}"
    path = f"/1/assessments/{student_id}"
    student = api("/1/eligible-student?" + urlencode({"registration": registration}))
    assert student["id"] == student_id
    assert_availability(student_id, "AVAILABLE")
    api(path, expected=404)
    draft = api(path, "PUT")
    assert_availability(student_id, "OWN_DRAFT")
    assert draft["answers"] == {} and draft["score"] is None
    api(path + "/finalization", "PUT", expected=422)
    api(path + "/answers/1", "PUT", {"optionId": 999}, expected=422)
    first = api(path + "/answers/1", "PUT", {"optionId": options[0]})
    assert first["answers"] == {"1": options[0]}
    assert api(path)["answers"] == first["answers"]
    api(path + "/finalization", "PUT", expected=422)

    for position, option in enumerate(options[1:], start=2):
        api(f"{path}/answers/{position}", "PUT", {"optionId": option})
    result = api(path + "/finalization", "PUT")
    assert result["score"] == expected_score and result["finalizedAt"]
    assert_availability(student_id, "FINALIZED")
    assert result["station"]["version"] == 1
    assert api(path + "/finalization", "PUT") == result
    api(path + "/answers/1", "PUT", {"optionId": 1}, expected=409)
    assert api(path) == result


def main():
    assert api()[0]["status"] == "OPEN"
    api("/1/eligible-student?registration=DEMO-002", expected=404)
    api("/1/assessments/2", "PUT", expected=404)
    student_ids = [1_000_000_000 + secrets.randbelow(10**12) for _ in range(3)]
    students = ", ".join(f"(1, {i}, 'SMOKE-{i}', 'Estudante sintético')" for i in student_ids)
    links = ", ".join(f"(1, 1, {i})" for i in student_ids)
    ids = ", ".join(map(str, student_ids))
    sql(f"begin; insert into student values {students}; insert into station_student values {links}; commit;")
    try:
        cases = [([1, 1, 1], 0), ([1, 2, 3], 5), ([3, 3, 3], 10)]
        for student_id, (options, score) in zip(student_ids, cases, strict=True):
            check_score(student_id, options, score)
    finally:
        sql(f"""
            begin;
            delete from assessment_answer where tenant_id = 1 and station_id = 1 and student_id in ({ids});
            delete from assessment where tenant_id = 1 and station_id = 1 and student_id in ({ids});
            delete from station_student where tenant_id = 1 and station_id = 1 and student_id in ({ids});
            delete from student where tenant_id = 1 and id in ({ids});
            commit;
        """)
    print("OK: elegibilidade, retomada, opções inválidas, completude, notas 0/5/10 e registro final imutável.")


if __name__ == "__main__":
    main()

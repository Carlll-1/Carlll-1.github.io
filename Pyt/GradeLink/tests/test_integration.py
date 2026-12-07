import requests
from conftest import connect


def lms_grade(servers, course, student_no):
    conn = connect(servers.lms_db)
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM grades WHERE course_code = %s AND student_no = %s",
                    (course, student_no))
        row = cur.fetchone()
    conn.close()
    return row


def lms_batches(servers, course):
    conn = connect(servers.lms_db)
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM batches WHERE course_code = %s ORDER BY id",
                    (course,))
        rows = cur.fetchall()
    conn.close()
    return rows


def sis_grade_count(servers, student_no, course):
    conn = connect(servers.sis_db)
    with conn.cursor() as cur:
        cur.execute("SELECT COUNT(*) AS n FROM grades WHERE student_no = %s AND course_code = %s",
                    (student_no, course))
        n = cur.fetchone()["n"]
    conn.close()
    return n


def post_sis(servers, body, key=None):
    headers = {}
    if key is not None:
        headers["X-API-Key"] = key
    return requests.post(servers.sis_url + "/api/grades", json=body, headers=headers)


def test_tc01_sis_health(servers):
    res = requests.get(servers.sis_url + "/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_tc02_missing_api_key(servers):
    body = {"batch_ref": "T-02", "course_code": "IT101", "term": "2026-1",
            "grades": [{"student_no": "2023-00001", "grade": "1.50"}]}
    res = post_sis(servers, body)
    assert res.status_code == 401


def test_tc03_wrong_api_key(servers):
    body = {"batch_ref": "T-03", "course_code": "IT101", "term": "2026-1",
            "grades": [{"student_no": "2023-00001", "grade": "1.50"}]}
    res = post_sis(servers, body, key="wrong-key")
    assert res.status_code == 401


def test_tc04_missing_fields(servers):
    body = {"batch_ref": "T-04", "course_code": "IT101"}
    res = post_sis(servers, body, key=servers.api_key)
    assert res.status_code == 400


def test_tc05_invalid_grade_value(servers):
    body = {"batch_ref": "T-05", "course_code": "IT101", "term": "2026-1",
            "grades": [{"student_no": "2023-00002", "grade": "4.00"}]}
    res = post_sis(servers, body, key=servers.api_key)
    assert res.status_code == 201
    assert res.json()["rejected"][0]["reason"] == "invalid grade value"


def test_tc06_student_not_enrolled(servers):
    body = {"batch_ref": "T-06", "course_code": "IT102", "term": "2026-1",
            "grades": [{"student_no": "2023-00002", "grade": "2.00"}]}
    res = post_sis(servers, body, key=servers.api_key)
    assert res.json()["rejected"][0]["reason"] == "student not enrolled in this course"


def test_tc07_dropped_student(servers):
    body = {"batch_ref": "T-07", "course_code": "IT101", "term": "2026-1",
            "grades": [{"student_no": "2023-00005", "grade": "2.00"}]}
    res = post_sis(servers, body, key=servers.api_key)
    assert res.json()["rejected"][0]["reason"] == "student is not active"


def test_tc08_duplicate_batch(servers):
    body = {"batch_ref": "T-08", "course_code": "IT102", "term": "2026-1",
            "grades": [{"student_no": "2023-00004", "grade": "1.25"}]}
    first = post_sis(servers, body, key=servers.api_key)
    second = post_sis(servers, body, key=servers.api_key)
    assert first.status_code == 201
    assert second.status_code == 200
    assert second.json()["duplicate"] is True
    assert sis_grade_count(servers, "2023-00004", "IT102") == 1


def test_tc09_end_to_end_release(servers):
    s = requests.Session()
    form = {"grade_2023-00001": "1.25", "grade_2023-00002": "1.75",
            "grade_2023-00003": "2.50", "grade_2023-00005": "3.00"}
    s.post(servers.lms_url + "/course/IT101", data=form)
    assert lms_grade(servers, "IT101", "2023-00001")["status"] == "DRAFT"

    s.post(servers.lms_url + "/course/IT101/submit")
    assert lms_grade(servers, "IT101", "2023-00001")["status"] == "RELEASED"
    assert lms_grade(servers, "IT101", "2023-00002")["status"] == "RELEASED"
    assert lms_grade(servers, "IT101", "2023-00003")["status"] == "RELEASED"
    assert lms_batches(servers, "IT101")[-1]["status"] == "SENT"

    res = requests.get(servers.sis_url + "/api/students/2023-00001/grades",
                       headers={"X-API-Key": servers.api_key})
    grades = {g["course_code"]: g["grade"] for g in res.json()}
    assert grades["IT101"] == "1.25"


def test_tc10_rejected_shows_in_lms(servers):
    row = lms_grade(servers, "IT101", "2023-00005")
    assert row["status"] == "REJECTED"
    assert row["remarks"] == "student is not active"


def test_tc11_student_not_in_sis(servers):
    s = requests.Session()
    s.post(servers.lms_url + "/course/IT102", data={"grade_2023-00001": "1.00", "grade_2023-00099": "2.00"})
    s.post(servers.lms_url + "/course/IT102/submit")
    assert lms_grade(servers, "IT102", "2023-00001")["status"] == "RELEASED"
    row = lms_grade(servers, "IT102", "2023-00099")
    assert row["status"] == "REJECTED"
    assert row["remarks"] == "student not found"


def test_tc12_portal_shows_grades(servers):
    res = requests.post(servers.sis_url + "/portal", data={"student_no": "2023-00001"})
    assert res.status_code == 200
    assert "Juan Dela Cruz" in res.text
    assert "IT101" in res.text
    assert "1.25" in res.text


def test_tc13_released_grade_locked(servers):
    s = requests.Session()
    s.post(servers.lms_url + "/course/IT101", data={"grade_2023-00001": "5.00"})
    row = lms_grade(servers, "IT101", "2023-00001")
    assert row["grade"] == "1.25"
    assert row["status"] == "RELEASED"


def test_tc14_sis_down_then_resend(servers):
    s = requests.Session()
    s.post(servers.lms_url + "/course/IT102", data={"grade_2023-00004": "1.50"})
    servers.stop_sis()

    s.post(servers.lms_url + "/course/IT102/submit")
    batch = lms_batches(servers, "IT102")[-1]
    assert batch["status"] == "PENDING"
    assert batch["attempts"] == 3
    assert lms_grade(servers, "IT102", "2023-00004")["status"] == "PENDING"

    servers.start_sis()
    s.post(servers.lms_url + "/batches/" + batch["batch_ref"] + "/resend")
    batch = lms_batches(servers, "IT102")[-1]
    assert batch["status"] == "SENT"
    assert lms_grade(servers, "IT102", "2023-00004")["status"] == "RELEASED"


def test_tc15_invalid_payload_shapes(servers):
    res = requests.post(servers.sis_url + "/api/grades", json=["not", "an", "object"],
                        headers={"X-API-Key": servers.api_key})
    assert res.status_code == 400
    body = {"batch_ref": "T-15", "course_code": "IT101", "term": "2026-1", "grades": ["bad record"]}
    res = post_sis(servers, body, key=servers.api_key)
    assert res.status_code == 201
    assert res.json()["rejected"][0]["reason"] == "invalid record"


def test_tc16_unknown_student_api(servers):
    res = requests.get(servers.sis_url + "/api/students/2099-99999/grades",
                       headers={"X-API-Key": servers.api_key})
    assert res.status_code == 404


def test_tc17_blank_grade_is_not_draft(servers):
    s = requests.Session()
    s.post(servers.lms_url + "/course/IT102", data={"grade_2023-00099": ""})
    assert lms_grade(servers, "IT102", "2023-00099") is None


def test_tc18_new_submit_replaces_pending_batch(servers):
    s = requests.Session()
    s.post(servers.lms_url + "/course/IT101", data={"grade_2023-00005": "2.00"})
    servers.stop_sis()
    s.post(servers.lms_url + "/course/IT101/submit")
    old = lms_batches(servers, "IT101")[-1]
    assert old["status"] == "PENDING"

    servers.start_sis()
    s.post(servers.lms_url + "/course/IT101/submit")
    batches = lms_batches(servers, "IT101")
    assert batches[-2]["batch_ref"] == old["batch_ref"]
    assert batches[-2]["status"] == "SUPERSEDED"
    assert batches[-1]["status"] == "SENT"
    assert lms_grade(servers, "IT101", "2023-00005")["status"] == "REJECTED"


def test_tc19_logs_and_home_pages(servers):
    res = requests.get(servers.sis_url + "/admin/logs")
    assert res.status_code == 200
    assert "student is not active" in res.text
    res = requests.get(servers.lms_url + "/")
    assert res.status_code == 200
    assert "ONLINE" in res.text


def test_tc20_add_faculty_and_subject(servers):
    s = requests.Session()
    s.post(servers.lms_url + "/faculty", data={"name": "Prof. Santos"})
    res = s.post(servers.lms_url + "/faculty", data={"name": "Prof. Santos"})
    assert "already exists" in res.text
    res = s.post(servers.lms_url + "/subjects", data={"code": "it103", "title": "Data Structures", "faculty": "Prof. Santos"})
    assert "Subject IT103 added." in res.text
    res = s.post(servers.lms_url + "/subjects", data={"code": "IT104", "title": "Networking", "faculty": "Nobody"})
    assert "not found" in res.text
    res = s.post(servers.lms_url + "/subjects", data={"code": "IT/105", "title": "Bad", "faculty": "Prof. Santos"})
    assert "Subject code must be" in res.text
    assert "Data Structures" in s.get(servers.lms_url + "/subjects").text


def test_tc21_add_student_end_to_end(servers):
    s = requests.Session()
    res = s.post(servers.sis_url + "/admin/students",
                 data={"student_no": "2023-00006", "name": "Liza Ramos", "program": "bsit", "status": "ACTIVE"})
    assert "Student Liza Ramos added." in res.text
    res = s.post(servers.sis_url + "/admin/students",
                 data={"student_no": "2023-6", "name": "Bad Number", "program": "BSIT", "status": "ACTIVE"})
    assert "must look like" in res.text
    res = s.post(servers.sis_url + "/admin/enrollments",
                 data={"student_no": "2023-00006", "course_code": "IT103", "term": "2026-1"})
    assert "enrolled in IT103" in res.text

    lms = requests.Session()
    res = lms.post(servers.lms_url + "/course/IT103/students", data={"student_no": "2023-00006", "name": "Liza Ramos"})
    assert "Student Liza Ramos added to IT103." in res.text
    res = lms.post(servers.lms_url + "/course/IT103/students", data={"student_no": "2023-00006", "name": "Liza Ramos"})
    assert "already in this class" in res.text

    lms.post(servers.lms_url + "/course/IT103", data={"grade_2023-00006": "1.50"})
    lms.post(servers.lms_url + "/course/IT103/submit")
    assert lms_grade(servers, "IT103", "2023-00006")["status"] == "RELEASED"


def test_tc22_import_class_list_from_sis(servers):
    s = requests.Session()
    s.post(servers.sis_url + "/admin/students",
           data={"student_no": "2023-00007", "name": "Paolo Cruz", "program": "BSIT", "status": "ACTIVE"})
    s.post(servers.sis_url + "/admin/enrollments", data={"student_no": "2023-00007", "course_code": "IT103", "term": "2026-1"})

    res = requests.post(servers.lms_url + "/course/IT103/sync")
    assert "1 new student(s) imported from the SIS (2 enrolled in IT103)." in res.text
    assert "Paolo Cruz" in res.text
    res = requests.post(servers.lms_url + "/course/IT103/sync")
    assert "0 new student(s) imported" in res.text

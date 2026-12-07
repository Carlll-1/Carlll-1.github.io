import os
import re
import time
import uuid
from datetime import datetime
import pymysql
import requests
from flask import Flask, request, render_template, redirect, url_for, flash, g

app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY", "lms-dev-key")

DB_HOST = os.environ.get("DB_HOST", "127.0.0.1")
DB_PORT = int(os.environ.get("DB_PORT", 3306))
DB_USER = os.environ.get("DB_USER", "root")
DB_PASSWORD = os.environ.get("DB_PASSWORD", "")
DB_NAME = os.environ.get("LMS_DB", "gradelink_lms")
SIS_URL = os.environ.get("SIS_URL", "http://localhost:5002")
API_KEY = os.environ.get("API_KEY", "gradelink-secret-key")
MAX_RETRIES = int(os.environ.get("MAX_RETRIES", 3))
RETRY_DELAY = float(os.environ.get("RETRY_DELAY", 1))
TERM = "2026-1"
STUDENT_NO_PATTERN = re.compile(r"^\d{4}-\d{5}$")
COURSE_CODE_PATTERN = re.compile(r"^[A-Z0-9-]{2,20}$")
GRADE_OPTIONS = ["", "1.00", "1.25", "1.50", "1.75", "2.00", "2.25", "2.50", "2.75", "3.00", "5.00", "INC", "DRP"]


class Database:
    def __init__(self, database=DB_NAME):
        self.conn = pymysql.connect(host=DB_HOST, port=DB_PORT, user=DB_USER, password=DB_PASSWORD,
                                    database=database, charset="utf8mb4",
                                    cursorclass=pymysql.cursors.DictCursor)

    def execute(self, sql, params=()):
        cur = self.conn.cursor()
        cur.execute(sql, params)
        return cur

    def executemany(self, sql, rows):
        cur = self.conn.cursor()
        cur.executemany(sql, rows)
        return cur

    def commit(self):
        self.conn.commit()

    def close(self):
        self.conn.close()


def get_db():
    if "db" not in g:
        g.db = Database()
    return g.db


@app.teardown_appcontext
def close_db(e):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    server = Database(database=None)
    server.execute("CREATE DATABASE IF NOT EXISTS `" + DB_NAME + "` CHARACTER SET utf8mb4")
    server.close()

    db = Database()
    db.execute("""CREATE TABLE IF NOT EXISTS faculty (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL UNIQUE)""")
    db.execute("""CREATE TABLE IF NOT EXISTS courses (
        code VARCHAR(20) PRIMARY KEY,
        title VARCHAR(255),
        faculty VARCHAR(255))""")
    db.execute("""CREATE TABLE IF NOT EXISTS class_list (
        course_code VARCHAR(20),
        student_no VARCHAR(20),
        name VARCHAR(255),
        PRIMARY KEY (course_code, student_no))""")
    db.execute("""CREATE TABLE IF NOT EXISTS grades (
        course_code VARCHAR(20),
        student_no VARCHAR(20),
        term VARCHAR(20),
        grade VARCHAR(10),
        status VARCHAR(20) DEFAULT 'DRAFT',
        remarks VARCHAR(255),
        batch_ref VARCHAR(50),
        PRIMARY KEY (course_code, student_no, term))""")
    db.execute("""CREATE TABLE IF NOT EXISTS batches (
        id INT AUTO_INCREMENT UNIQUE,
        batch_ref VARCHAR(50) PRIMARY KEY,
        course_code VARCHAR(20),
        term VARCHAR(20),
        status VARCHAR(20),
        attempts INT DEFAULT 0,
        created_at VARCHAR(20),
        last_error VARCHAR(255))""")
    db.execute("ALTER TABLE grades ADD COLUMN IF NOT EXISTS batch_ref VARCHAR(50)")
    db.execute("ALTER TABLE batches ADD COLUMN IF NOT EXISTS id INT AUTO_INCREMENT UNIQUE")

    count = db.execute("SELECT COUNT(*) AS n FROM courses").fetchone()["n"]
    if count == 0:
        db.executemany("INSERT INTO courses VALUES (%s,%s,%s)", [
            ("IT101", "Introduction to Computing", "Prof. Garcia"),
            ("IT102", "Computer Programming 1", "Prof. Garcia"),
        ])
        db.executemany("INSERT INTO class_list VALUES (%s,%s,%s)", [
            ("IT101", "2023-00001", "Juan Dela Cruz"),
            ("IT101", "2023-00002", "Maria Santos"),
            ("IT101", "2023-00003", "Jose Reyes"),
            ("IT101", "2023-00005", "Mark Villanueva"),
            ("IT102", "2023-00001", "Juan Dela Cruz"),
            ("IT102", "2023-00004", "Ana Bautista"),
            ("IT102", "2023-00099", "Carlo Mendoza"),
        ])
    db.execute("""INSERT IGNORE INTO faculty (name)
                  SELECT DISTINCT faculty FROM courses WHERE faculty IS NOT NULL AND faculty != ''""")
    db.commit()
    db.close()


def send_to_sis(payload):
    last_error = None
    attempts = 0
    for i in range(MAX_RETRIES):
        attempts += 1
        try:
            res = requests.post(SIS_URL + "/api/grades", json=payload,
                                headers={"X-API-Key": API_KEY}, timeout=5)
            if res.status_code in (200, 201):
                return True, res.json(), attempts, None
            if res.status_code < 500:
                return False, {}, attempts, "SIS returned " + str(res.status_code)
            last_error = "SIS returned " + str(res.status_code)
        except requests.exceptions.RequestException:
            last_error = "cannot connect to SIS"
        except ValueError:
            last_error = "SIS sent an invalid response"
        time.sleep(RETRY_DELAY * (i + 1))
    return False, None, attempts, last_error


def sis_online():
    try:
        return requests.get(SIS_URL + "/api/health", timeout=1).status_code == 200
    except requests.exceptions.RequestException:
        return False


def process_batch(db, batch_ref):
    batch = db.execute("SELECT * FROM batches WHERE batch_ref = %s", (batch_ref,)).fetchone()
    rows = db.execute("""SELECT student_no, grade FROM grades
                         WHERE batch_ref = %s AND status IN ('DRAFT', 'PENDING')""",
                      (batch_ref,)).fetchall()
    if len(rows) == 0:
        db.execute("UPDATE batches SET status = 'CANCELLED', last_error = %s WHERE batch_ref = %s",
                   ("no grades left in this batch", batch_ref))
        db.commit()
        return "cancelled", "no grades left in this batch"
    course = db.execute("SELECT * FROM courses WHERE code = %s", (batch["course_code"],)).fetchone()

    payload = {
        "batch_ref": batch_ref,
        "course_code": batch["course_code"],
        "term": batch["term"],
        "faculty": course["faculty"],
        "grades": [{"student_no": r["student_no"], "grade": r["grade"]} for r in rows],
    }

    ok, result, attempts, error = send_to_sis(payload)
    total_attempts = batch["attempts"] + attempts

    if ok:
        for s in result.get("accepted", []):
            db.execute("UPDATE grades SET status = 'RELEASED', remarks = '' WHERE course_code = %s AND student_no = %s AND term = %s",
                       (batch["course_code"], s, batch["term"]))
        for r in result.get("rejected", []):
            db.execute("UPDATE grades SET status = 'REJECTED', remarks = %s WHERE course_code = %s AND student_no = %s AND term = %s",
                       (r["reason"], batch["course_code"], r["student_no"], batch["term"]))
        db.execute("UPDATE batches SET status = 'SENT', attempts = %s, last_error = NULL WHERE batch_ref = %s",
                   (total_attempts, batch_ref))
        db.commit()
        return "sent", result

    if result is not None:
        db.execute("UPDATE grades SET status = 'DRAFT', batch_ref = NULL WHERE batch_ref = %s AND status IN ('DRAFT', 'PENDING')",
                   (batch_ref,))
        db.execute("UPDATE batches SET status = 'FAILED', attempts = %s, last_error = %s WHERE batch_ref = %s",
                   (total_attempts, error, batch_ref))
        db.commit()
        return "failed", error

    db.execute("UPDATE grades SET status = 'PENDING' WHERE batch_ref = %s AND status IN ('DRAFT', 'PENDING')",
               (batch_ref,))
    db.execute("UPDATE batches SET status = 'PENDING', attempts = %s, last_error = %s WHERE batch_ref = %s",
               (total_attempts, error, batch_ref))
    db.commit()
    return "pending", error


@app.route("/")
def index():
    db = get_db()
    courses = db.execute("SELECT * FROM courses").fetchall()
    batches = db.execute("SELECT * FROM batches ORDER BY id DESC").fetchall()
    return render_template("index.html", courses=courses, batches=batches, sis_up=sis_online())


@app.route("/course/<code>", methods=["GET", "POST"])
def course(code):
    db = get_db()
    course = db.execute("SELECT * FROM courses WHERE code = %s", (code,)).fetchone()
    if course is None:
        return "Course not found", 404

    if request.method == "POST":
        students = db.execute("SELECT * FROM class_list WHERE course_code = %s", (code,)).fetchall()
        for s in students:
            grade = request.form.get("grade_" + s["student_no"])
            if grade is None or grade not in GRADE_OPTIONS:
                continue
            existing = db.execute("SELECT grade, status FROM grades WHERE course_code = %s AND student_no = %s AND term = %s",
                                  (code, s["student_no"], TERM)).fetchone()
            if existing and existing["status"] == "RELEASED":
                continue
            if existing and existing["grade"] == grade and existing["status"] in ("DRAFT", "PENDING"):
                continue
            if grade == "":
                db.execute("DELETE FROM grades WHERE course_code = %s AND student_no = %s AND term = %s",
                           (code, s["student_no"], TERM))
                continue
            db.execute("""INSERT INTO grades (course_code, student_no, term, grade, status, remarks, batch_ref)
                          VALUES (%s,%s,%s,%s, 'DRAFT', '', NULL)
                          ON DUPLICATE KEY UPDATE grade = VALUES(grade), status = 'DRAFT', remarks = '', batch_ref = NULL""",
                       (code, s["student_no"], TERM, grade))
        db.commit()
        flash("Grades saved as draft.")
        return redirect(url_for("course", code=code))

    rows = db.execute("""SELECT c.student_no, c.name, g.grade, g.status, g.remarks
                         FROM class_list c
                         LEFT JOIN grades g ON g.student_no = c.student_no
                         AND g.course_code = c.course_code AND g.term = %s
                         WHERE c.course_code = %s
                         ORDER BY c.name""", (TERM, code)).fetchall()
    return render_template("course.html", course=course, rows=rows, options=GRADE_OPTIONS, term=TERM)


@app.route("/course/<code>/submit", methods=["POST"])
def submit(code):
    db = get_db()
    count = db.execute("""SELECT COUNT(*) AS n FROM grades WHERE course_code = %s AND term = %s
                          AND status IN ('DRAFT', 'PENDING') AND grade != ''""", (code, TERM)).fetchone()["n"]
    if count == 0:
        flash("No draft grades to submit.")
        return redirect(url_for("course", code=code))

    batch_ref = "B-" + datetime.now().strftime("%Y%m%d") + "-" + uuid.uuid4().hex[:8].upper()
    db.execute("""UPDATE batches SET status = 'SUPERSEDED', last_error = %s
                  WHERE course_code = %s AND term = %s AND status = 'PENDING'""",
               ("replaced by " + batch_ref, code, TERM))
    db.execute("INSERT INTO batches (batch_ref, course_code, term, status, attempts, created_at) VALUES (%s,%s,%s,%s,%s,%s)",
               (batch_ref, code, TERM, "NEW", 0, datetime.now().strftime("%Y-%m-%d %H:%M:%S")))
    db.execute("""UPDATE grades SET batch_ref = %s WHERE course_code = %s AND term = %s
                  AND status IN ('DRAFT', 'PENDING') AND grade != ''""", (batch_ref, code, TERM))
    db.commit()

    status, info = process_batch(db, batch_ref)
    if status == "sent":
        flash("Batch " + batch_ref + " sent. Accepted: " + str(len(info["accepted"])) +
              ", Rejected: " + str(len(info["rejected"])))
    elif status == "pending":
        flash("SIS is not reachable (" + str(info) + "). Batch " + batch_ref + " saved as PENDING, try resend later.")
    else:
        flash("Batch failed: " + str(info))
    return redirect(url_for("course", code=code))


@app.route("/batches/<batch_ref>/resend", methods=["POST"])
def resend(batch_ref):
    db = get_db()
    batch = db.execute("SELECT * FROM batches WHERE batch_ref = %s", (batch_ref,)).fetchone()
    if batch is None or batch["status"] != "PENDING":
        flash("Batch cannot be resent.")
        return redirect(url_for("index"))
    status, info = process_batch(db, batch_ref)
    if status == "sent":
        flash("Batch " + batch_ref + " resent successfully. Accepted: " + str(len(info.get("accepted", []))) +
              ", Rejected: " + str(len(info.get("rejected", []))))
    else:
        flash("Resend failed: " + str(info))
    return redirect(url_for("index"))


@app.route("/faculty", methods=["GET", "POST"])
def faculty():
    db = get_db()
    if request.method == "POST":
        name = request.form.get("name", "").strip()
        if name == "":
            flash("Faculty name is required.")
        elif len(name) > 255:
            flash("Faculty name is too long.")
        elif db.execute("SELECT 1 FROM faculty WHERE name = %s", (name,)).fetchone():
            flash("Faculty " + name + " already exists.")
        else:
            db.execute("INSERT INTO faculty (name) VALUES (%s)", (name,))
            db.commit()
            flash("Faculty " + name + " added.")
        return redirect(url_for("faculty"))

    rows = db.execute("""SELECT f.name, COUNT(c.code) AS courses FROM faculty f
                         LEFT JOIN courses c ON c.faculty = f.name
                         GROUP BY f.id, f.name ORDER BY f.name""").fetchall()
    return render_template("faculty.html", faculty=rows)


@app.route("/subjects", methods=["GET", "POST"])
def subjects():
    db = get_db()
    if request.method == "POST":
        code = request.form.get("code", "").strip().upper()
        title = request.form.get("title", "").strip()
        faculty_name = request.form.get("faculty", "").strip()
        if code == "" or title == "" or faculty_name == "":
            flash("Subject code, title and faculty are required.")
        elif not COURSE_CODE_PATTERN.match(code):
            flash("Subject code must be 2-20 letters, numbers or dashes (e.g. IT103).")
        elif len(title) > 255:
            flash("Subject title is too long.")
        elif db.execute("SELECT 1 FROM courses WHERE code = %s", (code,)).fetchone():
            flash("Subject " + code + " already exists.")
        elif db.execute("SELECT 1 FROM faculty WHERE name = %s", (faculty_name,)).fetchone() is None:
            flash("Faculty " + faculty_name + " not found. Add the faculty first.")
        else:
            db.execute("INSERT INTO courses (code, title, faculty) VALUES (%s,%s,%s)", (code, title, faculty_name))
            db.commit()
            flash("Subject " + code + " added.")
        return redirect(url_for("subjects"))

    courses = db.execute("""SELECT c.code, c.title, c.faculty, COUNT(l.student_no) AS students
                            FROM courses c LEFT JOIN class_list l ON l.course_code = c.code
                            GROUP BY c.code, c.title, c.faculty ORDER BY c.code""").fetchall()
    faculty_list = db.execute("SELECT name FROM faculty ORDER BY name").fetchall()
    return render_template("subjects.html", courses=courses, faculty=faculty_list)


@app.route("/course/<code>/students", methods=["POST"])
def add_student(code):
    db = get_db()
    course = db.execute("SELECT * FROM courses WHERE code = %s", (code,)).fetchone()
    if course is None:
        return "Course not found", 404

    student_no = request.form.get("student_no", "").strip()
    name = request.form.get("name", "").strip()
    if not STUDENT_NO_PATTERN.match(student_no):
        flash("Student number must look like 2023-00001.")
    elif name == "":
        flash("Student name is required.")
    elif len(name) > 255:
        flash("Student name is too long.")
    elif db.execute("SELECT 1 FROM class_list WHERE course_code = %s AND student_no = %s",
                    (code, student_no)).fetchone():
        flash("Student " + student_no + " is already in this class.")
    else:
        db.execute("INSERT INTO class_list (course_code, student_no, name) VALUES (%s,%s,%s)",
                   (code, student_no, name))
        db.commit()
        flash("Student " + name + " added to " + code + ".")
    return redirect(url_for("course", code=code))


@app.route("/course/<code>/sync", methods=["POST"])
def sync_students(code):
    db = get_db()
    course = db.execute("SELECT * FROM courses WHERE code = %s", (code,)).fetchone()
    if course is None:
        return "Course not found", 404

    try:
        res = requests.get(SIS_URL + "/api/courses/" + code + "/students", params={"term": TERM},
                           headers={"X-API-Key": API_KEY}, timeout=5)
        res.raise_for_status()
        students = res.json()
    except (requests.exceptions.RequestException, ValueError):
        flash("Cannot load the class list from the SIS. Make sure the SIS is running.")
        return redirect(url_for("course", code=code))

    added = 0
    for st in students:
        cur = db.execute("INSERT IGNORE INTO class_list (course_code, student_no, name) VALUES (%s,%s,%s)",
                         (code, st["student_no"], st["name"]))
        added += cur.rowcount
    db.commit()
    flash(str(added) + " new student(s) imported from the SIS (" + str(len(students)) + " enrolled in " + code + ").")
    return redirect(url_for("course", code=code))


try:
    init_db()
except pymysql.err.OperationalError as e:
    raise SystemExit("Cannot connect to MySQL at " + DB_HOST + ":" + str(DB_PORT) +
                     ". Start MySQL in the XAMPP Control Panel. (" + str(e) + ")")

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5001))
    app.run(host="0.0.0.0", port=port, debug=False)

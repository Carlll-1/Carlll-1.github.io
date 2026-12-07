import os
import re
import json
from datetime import datetime
import pymysql
from flask import Flask, request, jsonify, render_template, redirect, url_for, flash, g

app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY", "sis-dev-key")

DB_HOST = os.environ.get("DB_HOST", "127.0.0.1")
DB_PORT = int(os.environ.get("DB_PORT", 3306))
DB_USER = os.environ.get("DB_USER", "root")
DB_PASSWORD = os.environ.get("DB_PASSWORD", "")
DB_NAME = os.environ.get("SIS_DB", "gradelink_sis")
API_KEY = os.environ.get("API_KEY", "gradelink-secret-key")
STUDENT_NO_PATTERN = re.compile(r"^\d{4}-\d{5}$")
COURSE_CODE_PATTERN = re.compile(r"^[A-Z0-9-]{2,20}$")
TERM_PATTERN = re.compile(r"^\d{4}-\d$")
STUDENT_STATUSES = ["ACTIVE", "DROPPED"]
DEFAULT_TERM = "2026-1"
VALID_GRADES = ["1.00", "1.25", "1.50", "1.75", "2.00", "2.25", "2.50", "2.75", "3.00", "5.00", "INC", "DRP"]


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

    def rollback(self):
        self.conn.rollback()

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
    db.execute("""CREATE TABLE IF NOT EXISTS students (
        student_no VARCHAR(20) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        program VARCHAR(20),
        status VARCHAR(20) DEFAULT 'ACTIVE')""")
    db.execute("""CREATE TABLE IF NOT EXISTS enrollments (
        student_no VARCHAR(20),
        course_code VARCHAR(20),
        term VARCHAR(20),
        PRIMARY KEY (student_no, course_code, term))""")
    db.execute("""CREATE TABLE IF NOT EXISTS grades (
        student_no VARCHAR(20),
        course_code VARCHAR(20),
        term VARCHAR(20),
        grade VARCHAR(10),
        batch_ref VARCHAR(50),
        released_at VARCHAR(20),
        PRIMARY KEY (student_no, course_code, term))""")
    db.execute("""CREATE TABLE IF NOT EXISTS batches (
        batch_ref VARCHAR(50) PRIMARY KEY,
        course_code VARCHAR(20),
        term VARCHAR(20),
        faculty VARCHAR(255),
        received_at VARCHAR(20),
        accepted INT,
        rejected INT,
        response TEXT)""")

    count = db.execute("SELECT COUNT(*) AS n FROM students").fetchone()["n"]
    if count == 0:
        students = [
            ("2023-00001", "Juan Dela Cruz", "BSIT", "ACTIVE"),
            ("2023-00002", "Maria Santos", "BSIT", "ACTIVE"),
            ("2023-00003", "Jose Reyes", "BSIT", "ACTIVE"),
            ("2023-00004", "Ana Bautista", "BSCS", "ACTIVE"),
            ("2023-00005", "Mark Villanueva", "BSIT", "DROPPED"),
        ]
        db.executemany("INSERT INTO students VALUES (%s,%s,%s,%s)", students)
        enrollments = [
            ("2023-00001", "IT101", "2026-1"),
            ("2023-00002", "IT101", "2026-1"),
            ("2023-00003", "IT101", "2026-1"),
            ("2023-00001", "IT102", "2026-1"),
            ("2023-00004", "IT102", "2026-1"),
        ]
        db.executemany("INSERT INTO enrollments VALUES (%s,%s,%s)", enrollments)
    db.commit()
    db.close()


def find_batch(db, batch_ref):
    old = db.execute("SELECT response FROM batches WHERE batch_ref = %s", (batch_ref,)).fetchone()
    if old is None:
        return None
    result = json.loads(old["response"])
    result["duplicate"] = True
    return result


def check_api_key():
    key = request.headers.get("X-API-Key")
    return key == API_KEY


def validate_record(db, rec, course_code, term):
    student_no = str(rec.get("student_no", "")).strip()
    grade = str(rec.get("grade", "")).strip().upper()

    if student_no == "":
        return "missing student_no"
    if grade not in VALID_GRADES:
        return "invalid grade value"

    student = db.execute("SELECT * FROM students WHERE student_no = %s", (student_no,)).fetchone()
    if student is None:
        return "student not found"
    if student["status"] != "ACTIVE":
        return "student is not active"

    enrolled = db.execute(
        "SELECT 1 FROM enrollments WHERE student_no = %s AND course_code = %s AND term = %s",
        (student_no, course_code, term)).fetchone()
    if enrolled is None:
        return "student not enrolled in this course"
    return None


@app.route("/api/health")
def health():
    return jsonify({"status": "ok", "system": "SIS"})


@app.route("/api/grades", methods=["POST"])
def receive_grades():
    if not check_api_key():
        return jsonify({"error": "unauthorized"}), 401

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "invalid json"}), 400

    batch_ref = data.get("batch_ref")
    course_code = data.get("course_code")
    term = data.get("term")
    faculty = str(data.get("faculty") or "")
    records = data.get("grades")

    for field in (batch_ref, course_code, term):
        if not isinstance(field, str) or field.strip() == "":
            return jsonify({"error": "missing required fields"}), 400
    if not isinstance(records, list) or len(records) == 0:
        return jsonify({"error": "missing required fields"}), 400
    batch_ref = batch_ref.strip()
    course_code = course_code.strip()
    term = term.strip()

    db = get_db()

    old = find_batch(db, batch_ref)
    if old is not None:
        return jsonify(old), 200

    accepted = []
    rejected = []
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    for rec in records:
        if not isinstance(rec, dict):
            rejected.append({"student_no": None, "reason": "invalid record"})
            continue
        error = validate_record(db, rec, course_code, term)
        if error:
            rejected.append({"student_no": rec.get("student_no"), "reason": error})
            continue
        student_no = str(rec["student_no"]).strip()
        grade = str(rec["grade"]).strip().upper()
        db.execute("""INSERT INTO grades (student_no, course_code, term, grade, batch_ref, released_at)
                      VALUES (%s,%s,%s,%s,%s,%s)
                      ON DUPLICATE KEY UPDATE grade = VALUES(grade), batch_ref = VALUES(batch_ref),
                      released_at = VALUES(released_at)""",
                   (student_no, course_code, term, grade, batch_ref, now))
        accepted.append(student_no)

    result = {
        "batch_ref": batch_ref,
        "accepted": accepted,
        "rejected": rejected,
        "duplicate": False,
    }
    try:
        db.execute("INSERT INTO batches VALUES (%s,%s,%s,%s,%s,%s,%s,%s)",
                   (batch_ref, course_code, term, faculty, now, len(accepted), len(rejected), json.dumps(result)))
        db.commit()
    except pymysql.err.IntegrityError:
        db.rollback()
        return jsonify(find_batch(db, batch_ref)), 200
    return jsonify(result), 201


@app.route("/api/students/<student_no>/grades")
def student_grades_api(student_no):
    if not check_api_key():
        return jsonify({"error": "unauthorized"}), 401
    db = get_db()
    student = db.execute("SELECT 1 FROM students WHERE student_no = %s", (student_no,)).fetchone()
    if student is None:
        return jsonify({"error": "student not found"}), 404
    rows = db.execute("SELECT course_code, term, grade, released_at FROM grades WHERE student_no = %s ORDER BY term, course_code",
                      (student_no,)).fetchall()
    return jsonify([dict(r) for r in rows])


@app.route("/api/courses/<course_code>/students")
def course_students_api(course_code):
    if not check_api_key():
        return jsonify({"error": "unauthorized"}), 401
    term = request.args.get("term", DEFAULT_TERM)
    db = get_db()
    rows = db.execute("""SELECT s.student_no, s.name, s.status FROM enrollments e
                         JOIN students s ON s.student_no = e.student_no
                         WHERE e.course_code = %s AND e.term = %s ORDER BY s.name""",
                      (course_code, term)).fetchall()
    return jsonify([dict(r) for r in rows])


@app.route("/")
def home():
    return redirect(url_for("portal"))


@app.route("/portal", methods=["GET", "POST"])
def portal():
    student = None
    grades = []
    error = None
    if request.method == "POST":
        student_no = request.form.get("student_no", "").strip()
        db = get_db()
        student = db.execute("SELECT * FROM students WHERE student_no = %s", (student_no,)).fetchone()
        if student is None:
            error = "Student number not found."
        else:
            grades = db.execute("SELECT * FROM grades WHERE student_no = %s ORDER BY term, course_code",
                                (student_no,)).fetchall()
    return render_template("portal.html", student=student, grades=grades, error=error)


@app.route("/admin/logs")
def logs():
    db = get_db()
    batches = db.execute("SELECT * FROM batches ORDER BY received_at DESC").fetchall()
    for b in batches:
        b["rejected_list"] = json.loads(b["response"]).get("rejected", [])
    return render_template("logs.html", batches=batches)


@app.route("/admin/students", methods=["GET", "POST"])
def students():
    db = get_db()
    if request.method == "POST":
        student_no = request.form.get("student_no", "").strip()
        name = request.form.get("name", "").strip()
        program = request.form.get("program", "").strip().upper()
        status = request.form.get("status", "ACTIVE")
        if not STUDENT_NO_PATTERN.match(student_no):
            flash("Student number must look like 2023-00001.")
        elif name == "" or program == "":
            flash("Student name and program are required.")
        elif len(name) > 255 or len(program) > 20:
            flash("Name or program is too long.")
        elif status not in STUDENT_STATUSES:
            flash("Invalid student status.")
        elif db.execute("SELECT 1 FROM students WHERE student_no = %s", (student_no,)).fetchone():
            flash("Student " + student_no + " already exists.")
        else:
            db.execute("INSERT INTO students (student_no, name, program, status) VALUES (%s,%s,%s,%s)",
                       (student_no, name, program, status))
            db.commit()
            flash("Student " + name + " added.")
        return redirect(url_for("students"))

    rows = db.execute("""SELECT s.student_no, s.name, s.program, s.status,
                         GROUP_CONCAT(CONCAT(e.course_code, ' (', e.term, ')')
                                      ORDER BY e.term, e.course_code SEPARATOR ', ') AS courses
                         FROM students s LEFT JOIN enrollments e ON e.student_no = s.student_no
                         GROUP BY s.student_no, s.name, s.program, s.status
                         ORDER BY s.student_no""").fetchall()
    return render_template("students.html", students=rows, statuses=STUDENT_STATUSES, term=DEFAULT_TERM)


@app.route("/admin/enrollments", methods=["POST"])
def enroll():
    db = get_db()
    student_no = request.form.get("student_no", "").strip()
    course_code = request.form.get("course_code", "").strip().upper()
    term = request.form.get("term", "").strip()
    if db.execute("SELECT 1 FROM students WHERE student_no = %s", (student_no,)).fetchone() is None:
        flash("Student " + student_no + " not found.")
    elif not COURSE_CODE_PATTERN.match(course_code):
        flash("Subject code must be 2-20 letters, numbers or dashes (e.g. IT103).")
    elif not TERM_PATTERN.match(term):
        flash("Term must look like 2026-1.")
    elif db.execute("SELECT 1 FROM enrollments WHERE student_no = %s AND course_code = %s AND term = %s",
                    (student_no, course_code, term)).fetchone():
        flash("Student " + student_no + " is already enrolled in " + course_code + " for " + term + ".")
    else:
        db.execute("INSERT INTO enrollments (student_no, course_code, term) VALUES (%s,%s,%s)",
                   (student_no, course_code, term))
        db.commit()
        flash("Student " + student_no + " enrolled in " + course_code + " (" + term + ").")
    return redirect(url_for("students"))


try:
    init_db()
except pymysql.err.OperationalError as e:
    raise SystemExit("Cannot connect to MySQL at " + DB_HOST + ":" + str(DB_PORT) +
                     ". Start MySQL in the XAMPP Control Panel. (" + str(e) + ")")

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5002))
    app.run(host="0.0.0.0", port=port, debug=False)

# GradeLink - LMS to SIS Grade Release Integration

Final project for Systems Integration. GradeLink connects two separate systems:

- **LMS Gradebook (System A)** - faculty encode grades per course and submit them.
- **Student Information System (System B)** - receives the grades through a REST API, validates them, stores the official record and shows them in the Student Portal.

Each system has its own Flask app and its own MySQL database (XAMPP). They only talk through HTTP/JSON.

## Features

- Faculty can save grades as draft and submit them to the SIS in one batch
- SIS API is protected with an API key (`X-API-Key` header)
- SIS validates each grade (student exists, student is active, enrolled in the course, valid grade value)
- Accepted grades become RELEASED, rejected grades show the reason in the LMS
- Duplicate batches are ignored using a unique `batch_ref`
- If the SIS is down, the LMS retries 3 times then saves the batch as PENDING so it can be resent later
- Submitting again while a batch is PENDING replaces it (old batch becomes SUPERSEDED)
- LMS home page shows whether the SIS is online
- Released grades are locked in the LMS
- Student Portal for viewing released grades
- Integration Logs page in the SIS, with the reason for each rejected grade
- LMS: add faculty (`/faculty`), add subjects (`/subjects`) and add students to a class list (on each gradebook page)
- LMS: import the students enrolled in a subject from the SIS with one button
- SIS: add students and enroll them in subjects (`/admin/students`)

## Project Structure

```
gradelink/
  lms/              LMS Gradebook (port 5001)
  sis/              SIS + Student Portal (port 5002)
  tests/            integration test cases (pytest)
  docs/
    diagrams/       architecture diagrams
    test_results.txt
  database.sql      creates both MySQL databases
```

## How to Run

Start **MySQL** in the XAMPP Control Panel first (default user `root`, no password, port 3306).

The apps create their databases automatically. To create them manually, import `database.sql` in phpMyAdmin (Import tab).

Open two terminals.

```
cd sis
pip install -r requirements.txt
python app.py
```

```
cd lms
pip install -r requirements.txt
python app.py
```

Then open:

- LMS Gradebook: http://localhost:5001
- Student Portal: http://localhost:5002/portal
- SIS Integration Logs: http://localhost:5002/admin/logs
- LMS Subjects / Faculty: http://localhost:5001/subjects, http://localhost:5001/faculty
- SIS Students: http://localhost:5002/admin/students

Both apps create and seed their MySQL database on first run (`gradelink_lms` and `gradelink_sis`, visible in phpMyAdmin). Drop those two databases to reset.

## Environment Variables

| Variable | App | Default |
|---|---|---|
| API_KEY | both | gradelink-secret-key |
| SIS_URL | lms | http://localhost:5002 |
| MAX_RETRIES | lms | 3 |
| RETRY_DELAY | lms | 1 (seconds) |
| DB_HOST | both | 127.0.0.1 |
| DB_PORT | both | 3306 |
| DB_USER | both | root |
| DB_PASSWORD | both | (empty) |
| LMS_DB / SIS_DB | lms / sis | gradelink_lms / gradelink_sis |
| PORT | both | 5001 / 5002 |
| SECRET_KEY | lms | lms-dev-key |

## API

### POST /api/grades (SIS)

Header: `X-API-Key: gradelink-secret-key`

```json
{
  "batch_ref": "B-20261204-1A2B3C4D",
  "course_code": "IT101",
  "term": "2026-1",
  "faculty": "Prof. Garcia",
  "grades": [
    {"student_no": "2023-00001", "grade": "1.25"},
    {"student_no": "2023-00005", "grade": "3.00"}
  ]
}
```

Response `201 Created`:

```json
{
  "batch_ref": "B-20261204-1A2B3C4D",
  "accepted": ["2023-00001"],
  "rejected": [{"student_no": "2023-00005", "reason": "student is not active"}],
  "duplicate": false
}
```

| Status | Meaning |
|---|---|
| 201 | new batch processed |
| 200 | batch_ref already received, same result returned with duplicate = true |
| 400 | invalid JSON or missing fields |
| 401 | missing or wrong API key |

### GET /api/students/{student_no}/grades (SIS)

Returns the released grades of a student. Needs the API key. Returns 404 if the student does not exist.

### GET /api/courses/{course_code}/students?term=2026-1 (SIS)

Returns the students enrolled in a subject (used by the LMS class list import). Needs the API key.

### GET /api/health (SIS)

Returns `{"status": "ok"}`.

## Sample Data

| Student No. | Name | SIS Status | Notes |
|---|---|---|---|
| 2023-00001 | Juan Dela Cruz | ACTIVE | IT101, IT102 |
| 2023-00002 | Maria Santos | ACTIVE | IT101 |
| 2023-00003 | Jose Reyes | ACTIVE | IT101 |
| 2023-00004 | Ana Bautista | ACTIVE | IT102 |
| 2023-00005 | Mark Villanueva | DROPPED | in LMS IT101 class list, will be rejected |
| 2023-00099 | Carlo Mendoza | not in SIS | in LMS IT102 class list, will be rejected |

## Running the Tests

```
pip install -r tests/requirements.txt flask
python -m pytest tests -v
```

XAMPP MySQL must be running. The tests start both apps on ports 5101 and 5102 using the temporary databases `gradelink_test_lms` and `gradelink_test_sis` (dropped after the run), so they do not touch your local data.

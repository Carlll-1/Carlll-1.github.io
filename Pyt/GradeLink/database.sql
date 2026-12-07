CREATE DATABASE IF NOT EXISTS gradelink_lms CHARACTER SET utf8mb4;
USE gradelink_lms;

CREATE TABLE IF NOT EXISTS faculty (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS courses (
    code VARCHAR(20) PRIMARY KEY,
    title VARCHAR(255),
    faculty VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS class_list (
    course_code VARCHAR(20),
    student_no VARCHAR(20),
    name VARCHAR(255),
    PRIMARY KEY (course_code, student_no)
);

CREATE TABLE IF NOT EXISTS grades (
    course_code VARCHAR(20),
    student_no VARCHAR(20),
    term VARCHAR(20),
    grade VARCHAR(10),
    status VARCHAR(20) DEFAULT 'DRAFT',
    remarks VARCHAR(255),
    batch_ref VARCHAR(50),
    PRIMARY KEY (course_code, student_no, term)
);

CREATE TABLE IF NOT EXISTS batches (
    id INT AUTO_INCREMENT UNIQUE,
    batch_ref VARCHAR(50) PRIMARY KEY,
    course_code VARCHAR(20),
    term VARCHAR(20),
    status VARCHAR(20),
    attempts INT DEFAULT 0,
    created_at VARCHAR(20),
    last_error VARCHAR(255)
);

INSERT IGNORE INTO courses VALUES
    ('IT101', 'Introduction to Computing', 'Prof. Garcia'),
    ('IT102', 'Computer Programming 1', 'Prof. Garcia');

INSERT IGNORE INTO class_list VALUES
    ('IT101', '2023-00001', 'Juan Dela Cruz'),
    ('IT101', '2023-00002', 'Maria Santos'),
    ('IT101', '2023-00003', 'Jose Reyes'),
    ('IT101', '2023-00005', 'Mark Villanueva'),
    ('IT102', '2023-00001', 'Juan Dela Cruz'),
    ('IT102', '2023-00004', 'Ana Bautista'),
    ('IT102', '2023-00099', 'Carlo Mendoza');

INSERT IGNORE INTO faculty (name) VALUES ('Prof. Garcia');

CREATE DATABASE IF NOT EXISTS gradelink_sis CHARACTER SET utf8mb4;
USE gradelink_sis;

CREATE TABLE IF NOT EXISTS students (
    student_no VARCHAR(20) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    program VARCHAR(20),
    status VARCHAR(20) DEFAULT 'ACTIVE'
);

CREATE TABLE IF NOT EXISTS enrollments (
    student_no VARCHAR(20),
    course_code VARCHAR(20),
    term VARCHAR(20),
    PRIMARY KEY (student_no, course_code, term)
);

CREATE TABLE IF NOT EXISTS grades (
    student_no VARCHAR(20),
    course_code VARCHAR(20),
    term VARCHAR(20),
    grade VARCHAR(10),
    batch_ref VARCHAR(50),
    released_at VARCHAR(20),
    PRIMARY KEY (student_no, course_code, term)
);

CREATE TABLE IF NOT EXISTS batches (
    batch_ref VARCHAR(50) PRIMARY KEY,
    course_code VARCHAR(20),
    term VARCHAR(20),
    faculty VARCHAR(255),
    received_at VARCHAR(20),
    accepted INT,
    rejected INT,
    response TEXT
);

INSERT IGNORE INTO students VALUES
    ('2023-00001', 'Juan Dela Cruz', 'BSIT', 'ACTIVE'),
    ('2023-00002', 'Maria Santos', 'BSIT', 'ACTIVE'),
    ('2023-00003', 'Jose Reyes', 'BSIT', 'ACTIVE'),
    ('2023-00004', 'Ana Bautista', 'BSCS', 'ACTIVE'),
    ('2023-00005', 'Mark Villanueva', 'BSIT', 'DROPPED');

INSERT IGNORE INTO enrollments VALUES
    ('2023-00001', 'IT101', '2026-1'),
    ('2023-00002', 'IT101', '2026-1'),
    ('2023-00003', 'IT101', '2026-1'),
    ('2023-00001', 'IT102', '2026-1'),
    ('2023-00004', 'IT102', '2026-1');

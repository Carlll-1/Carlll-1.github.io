import os
import sys
import time
import subprocess
import pymysql
import requests
import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIS_PORT = 5102
LMS_PORT = 5101
API_KEY = "test-key-123"
DB_HOST = os.environ.get("DB_HOST", "127.0.0.1")
DB_PORT = int(os.environ.get("DB_PORT", 3306))
DB_USER = os.environ.get("DB_USER", "root")
DB_PASSWORD = os.environ.get("DB_PASSWORD", "")


def connect(database=None):
    return pymysql.connect(host=DB_HOST, port=DB_PORT, user=DB_USER, password=DB_PASSWORD,
                           database=database, cursorclass=pymysql.cursors.DictCursor, autocommit=True)


def drop_databases(*names):
    conn = connect()
    with conn.cursor() as cur:
        for name in names:
            cur.execute("DROP DATABASE IF EXISTS `" + name + "`")
    conn.close()


class Servers:
    def __init__(self):
        self.sis_db = "gradelink_test_sis"
        self.lms_db = "gradelink_test_lms"
        drop_databases(self.sis_db, self.lms_db)
        self.sis_url = "http://127.0.0.1:" + str(SIS_PORT)
        self.lms_url = "http://127.0.0.1:" + str(LMS_PORT)
        self.api_key = API_KEY
        self.sis = None
        self.lms = None

    def wait(self, url):
        for i in range(50):
            try:
                requests.get(url, timeout=1)
                return
            except requests.exceptions.RequestException:
                time.sleep(0.2)
        raise Exception("server did not start: " + url)

    def start_sis(self):
        env = dict(os.environ, PORT=str(SIS_PORT), SIS_DB=self.sis_db, API_KEY=API_KEY)
        self.sis = subprocess.Popen([sys.executable, "app.py"], cwd=os.path.join(ROOT, "sis"), env=env,
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.wait(self.sis_url + "/api/health")

    def stop_sis(self):
        if self.sis:
            self.sis.terminate()
            self.sis.wait()
            self.sis = None

    def start_lms(self):
        env = dict(os.environ, PORT=str(LMS_PORT), LMS_DB=self.lms_db, API_KEY=API_KEY,
                   SIS_URL=self.sis_url, MAX_RETRIES="3", RETRY_DELAY="0.2")
        self.lms = subprocess.Popen([sys.executable, "app.py"], cwd=os.path.join(ROOT, "lms"), env=env,
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.wait(self.lms_url + "/")

    def stop_all(self):
        self.stop_sis()
        if self.lms:
            self.lms.terminate()
            self.lms.wait()
        drop_databases(self.sis_db, self.lms_db)


@pytest.fixture(scope="session")
def servers():
    s = Servers()
    s.start_sis()
    s.start_lms()
    yield s
    s.stop_all()

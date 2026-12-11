"""Check the packaged app with a disposable H2 database. Requires Python 3.9+."""
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from urllib.error import HTTPError
from urllib.request import Request, urlopen, ProxyHandler, build_opener

JAR = Path(__file__).resolve().parents[1] / "app" / "tutor-crm.jar"
from test_login import setup


def run():
    with tempfile.TemporaryDirectory(prefix="tutor-crm-check-") as directory:
        root = Path(directory)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        base = f"http://127.0.0.1:{port}"
        env = dict(os.environ, PORT=str(port), SERVER_ADDRESS="127.0.0.1", CRM_DEMO="false",
                   DB_URL=f"jdbc:h2:file:{root / 'check'};MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;WRITE_DELAY=0",
                   DB_USER="sa", DB_PASSWORD="", SPRING_PROFILES_ACTIVE="default")
        opener, auth, sign_in = setup(root,base)
        env.update(auth)
        log = open(root / "server.log", "w+")

        def start():
            process = subprocess.Popen(["java", f"-Djava.io.tmpdir={root}", "-jar", str(JAR)],
                                       cwd=root, env=env, stdout=log, stderr=log)
            for _ in range(200):
                if process.poll() is not None:
                    log.seek(0)
                    raise RuntimeError(log.read()[-6000:])
                try:
                    with opener.open(base + "/login", timeout=1): pass
                    sign_in()
                    with opener.open(base + "/api/config", timeout=1) as response:
                        config = json.load(response)
                    return process, config
                except (OSError, HTTPError):
                    time.sleep(0.1)
            process.terminate()
            process.wait(timeout=10)
            raise RuntimeError("Server did not start in time")

        def request(path, method="GET", data=None, status=200):
            body = None if data is None else json.dumps(data).encode()
            req = Request(base + path, data=body, method=method, headers={"Content-Type": "application/json"})
            try:
                response = opener.open(req, timeout=10)
            except HTTPError as error:
                response = error
            with response:
                assert response.status == status, (path, response.status, response.read().decode())
                raw = response.read()
                return json.loads(raw) if raw else None

        process, config = start()
        try:
            with opener.open(base + "/") as response:
                html = response.read().decode()
                assert 'id="root"' in html
            for asset in re.findall(r'(?:src|href)="(/assets/[^\"]+)"', html):
                with opener.open(base + asset) as response:
                    assert response.status == 200 and len(response.read()) > 100
            assert request("/api/students") == []
            student = request("/api/students", "POST", {"fullName": "HTTP ученик", "grade": "9", "goal": "ОГЭ", "price": 750.25, "active": True}, 201)
            sid = student["id"]
            request(f"/api/students/{sid}/topics", "POST", {"title": "Уравнения", "homework": "Задачи 1–5"}, 201)
            request(f"/api/students/{sid}/topics", "POST", {"title": "Функции", "homework": "Построить графики"}, 201)
            yesterday = datetime.fromisoformat(config["today"]).replace(hour=16, tzinfo=ZoneInfo(config["zone"])) - timedelta(days=1)
            data = {"studentId": sid, "startsAt": yesterday.isoformat(), "endsAt": (yesterday + timedelta(hours=1)).isoformat(), "price": 750.25, "topic": "", "notes": "Проверка"}
            lesson = request("/api/lessons", "POST", data, 201)
            request("/api/lessons", "POST", data, 409)
            request(f"/api/students/{sid}", "PUT", {"fullName": "HTTP ученик", "grade": "9", "goal": "ОГЭ", "price": 1000, "active": True})
            request("/api/payments", "POST", {"studentId": sid, "paidOn": config["today"], "amount": 2000, "comment": "Аванс"}, 201)
            request(f"/api/lessons/{lesson['id']}/complete", "POST", {"finishTopic": True, "homework": None})
            request(f"/api/lessons/{lesson['id']}/complete", "POST", {"finishTopic": True, "homework": None})
            after = request("/api/students")[0]
            assert after["balance"] == 1249.75 and after["homework"] == "Построить графики", after
            stats = request(f"/api/stats?from={yesterday.date()}&to={config['today']}")
            assert stats["received"] == 2000 and stats["charged"] == 750.25 and stats["completedLessons"] == 1, stats
            process.terminate()
            process.wait(timeout=10)
            process, _ = start()
            assert request("/api/students")[0]["balance"] == 1249.75
            assert len(request("/api/payments")) == 1
            assert request("/api/lessons")[0]["status"] == "COMPLETED"
            print("PASS: packaged HTML/assets, API, validation/conflicts, payment, price snapshot, idempotent completion, topic transition, statistics, H2 restart persistence")
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=10)
            log.close()


if __name__ == "__main__":
    run()

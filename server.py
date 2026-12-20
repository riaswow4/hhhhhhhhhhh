#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
server.py - خادم محلي خفيف لربط سيستم محل الخضار والفاكهة بملف SQLite في مسار ثابت دائماً
بدون أي مكتبات خارجية (يعمل على Windows / Linux / Android Pydroid 3)
"""

import http.server
import json
import os
import shutil
import threading
import urllib.parse
import webbrowser
from datetime import datetime

# =========================================================
# إعدادات المسار الثابت (يمكنك تغيير المسار لأي مكان على جهازك)
# =========================================================
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
HOST = "127.0.0.1"
PORT = 8080

# المسار الثابت لملف SQLite (مثال مخصص على ويندوز: r"D:\POS_Data\fruit_veg_store.db")
DB_FIXED_PATH = os.path.join(BASE_DIR, "data", "fruit_veg_store.db")

DB_LOCK = threading.Lock()


class POSRequestHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def send_json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/db":
            qs = urllib.parse.parse_qs(parsed.query)
            action = qs.get("action", ["ping"])[0]

            if action == "ping":
                exists = os.path.exists(DB_FIXED_PATH)
                self.send_json(200, {
                    "ok": True,
                    "mode": "python",
                    "path": DB_FIXED_PATH,
                    "exists": exists,
                    "size": os.path.getsize(DB_FIXED_PATH) if exists else 0,
                    "updated_at": datetime.fromtimestamp(os.path.getmtime(DB_FIXED_PATH)).isoformat() if exists else None
                })
                return

            if action == "load":
                with DB_LOCK:
                    if not os.path.exists(DB_FIXED_PATH) or os.path.getsize(DB_FIXED_PATH) == 0:
                        self.send_response(204)
                        self.send_header("Cache-Control", "no-store")
                        self.end_headers()
                        return
                    with open(DB_FIXED_PATH, "rb") as f:
                        data = f.read()
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return

            self.send_json(400, {"ok": False, "error": "Unknown action"})
            return

        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/db":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b""

            if len(raw) < 100 or not raw.startswith(b"SQLite format 3\x00"):
                self.send_json(400, {"ok": False, "error": "بيانات SQLite 3 غير صالحة"})
                return

            os.makedirs(os.path.dirname(os.path.abspath(DB_FIXED_PATH)), exist_ok=True)
            with DB_LOCK:
                if os.path.exists(DB_FIXED_PATH):
                    shutil.copy2(DB_FIXED_PATH, DB_FIXED_PATH + ".bak")
                tmp_path = DB_FIXED_PATH + ".tmp"
                with open(tmp_path, "wb") as f:
                    f.write(raw)
                os.replace(tmp_path, DB_FIXED_PATH)

            self.send_json(200, {
                "ok": True,
                "size": len(raw),
                "path": DB_FIXED_PATH,
                "saved_at": datetime.now().isoformat()
            })
            return

        self.send_json(404, {"ok": False, "error": "Not found"})


def main():
    os.makedirs(os.path.dirname(os.path.abspath(DB_FIXED_PATH)), exist_ok=True)
    server = http.server.ThreadingHTTPServer((HOST, PORT), POSRequestHandler)
    url = f"http://{HOST}:{PORT}/index.html"
    print("=" * 60)
    print("  نظام محل الخضار والفاكهة يعمل الآن (SQLite مسار ثابت)")
    print(f"  الرابط       : {url}")
    print(f"  مسار القاعدة : {DB_FIXED_PATH}")
    print("  لإغلاق الخادم اضغط Ctrl+C")
    print("=" * 60)
    try:
        webbrowser.open(url)
    except Exception:
        pass
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nتم إيقاف الخادم بأمان.")
        server.server_close()


if __name__ == "__main__":
    main()

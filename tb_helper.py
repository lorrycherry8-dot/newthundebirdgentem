"""
SimpliAxis -> Thunderbird helper (runs on YOUR PC, Windows).

Start it once (double-click start_tb_helper.bat). Keep the window open / minimised.
The Email Generator page then opens a Thunderbird compose window directly:
From, CC, Subject and the template body are filled in. No copy / paste.
Uses only the Python standard library.
"""
import json, os, shutil, subprocess, sys
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = 5055
ALLOWED_FROM = {"hello@simpliaxis.com"}   # only this sender can be used

CANDIDATES = [
    os.path.expandvars(r"%ProgramFiles%\Mozilla Thunderbird\thunderbird.exe"),
    os.path.expandvars(r"%ProgramFiles(x86)%\Mozilla Thunderbird\thunderbird.exe"),
    os.path.expandvars(r"%LocalAppData%\Programs\Mozilla Thunderbird\thunderbird.exe"),
    "/usr/bin/thunderbird", "/Applications/Thunderbird.app/Contents/MacOS/thunderbird",
]

def find_tb():
    tp = os.environ.get("TB_PATH")
    if tp and os.path.exists(tp): return tp
    return shutil.which("thunderbird") or next((p for p in CANDIDATES if os.path.exists(p)), None)

def clean(v):                      # values sit inside '...' in Thunderbird's -compose string
    return str(v or "").replace("'", "&#39;").replace("\r", "").replace("\n", " ")

def compose(d):
    tb = find_tb()
    if not tb:
        raise RuntimeError("thunderbird.exe not found. Set TB_PATH env variable.")
    frm = str(d.get("from", "")).strip()
    if frm not in ALLOWED_FROM:
        raise RuntimeError("Sender not allowed.")
    arg = (f"from='{clean(frm)}',to='{clean(d.get('to'))}',cc='{clean(d.get('cc'))}',"
           f"subject='{clean(d.get('subject')).replace('&#39;', chr(8217))}',"
           f"format='html',body='{clean(d.get('html'))}'")
    subprocess.Popen([tb, "-compose", arg])

class H(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
    def _json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_OPTIONS(self): self._json(204, {})
    def do_GET(self):     self._json(200, {"ok": True, "thunderbird": bool(find_tb())})
    def do_POST(self):
        try:
            n = int(self.headers.get("Content-Length", 0))
            compose(json.loads(self.rfile.read(n) or b"{}"))
            self._json(200, {"ok": True})
        except Exception as e:
            self._json(500, {"ok": False, "error": str(e)})
    def log_message(self, *a): pass

if __name__ == "__main__":
    print(f"SimpliAxis Thunderbird helper running on http://127.0.0.1:{PORT}  (Thunderbird: {find_tb()})")
    print("Keep this window open. Close it to stop.")
    HTTPServer(("127.0.0.1", PORT), H).serve_forever()

"""End-to-end check against a deployed API. Usage: python scripts/e2e_check.py <api_url> <video.mp4> <source_lang> [content_type]

Creates a video record, uploads through the presigned URL, starts processing, polls status, prints the recipe.
Uses only the standard library.
"""
import json
import mimetypes
import sys
import time
import urllib.request
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")


def call(method, url, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


api, video, lang = sys.argv[1].rstrip("/"), Path(sys.argv[2]), sys.argv[3]
ctype = sys.argv[4] if len(sys.argv) > 4 else (mimetypes.guess_type(video.name)[0] or "video/mp4")
payload = video.read_bytes()

status, created = call("POST", f"{api}/videos", {
    "filename": video.name, "contentType": ctype, "sizeBytes": len(payload),
    "sourceLanguage": lang, "outputLanguage": "en"})
print("create:", status, {k: v for k, v in created.items() if k != "uploadUrl"})
if status != 201:
    sys.exit(1)
vid = created["videoId"]

put = urllib.request.Request(created["uploadUrl"], data=payload, method="PUT", headers=created["uploadHeaders"])
with urllib.request.urlopen(put, timeout=300) as r:
    print("upload:", r.status)

print("start:", call("POST", f"{api}/videos/{vid}/start"))
last = None
t0 = time.time()
while time.time() - t0 < 900:
    _, st = call("GET", f"{api}/videos/{vid}")
    if st.get("status") != last:
        print(f"[{time.time() - t0:5.0f}s] status:", st.get("status"), st.get("error", ""))
        last = st.get("status")
    if last in ("COMPLETED", "FAILED"):
        break
    time.sleep(4)

if last == "COMPLETED":
    status, result = call("GET", f"{api}/videos/{vid}/recipe")
    print("recipe http:", status)
    print(json.dumps({"transcript": result["transcript"], "recipe": result["recipe"],
                      "frames": [{k: v for k, v in f.items() if k != "url"} for f in result["frames"]]},
                     ensure_ascii=False, indent=2))
sys.exit(0 if last == "COMPLETED" else 2)

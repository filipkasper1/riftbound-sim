"""Generate extra ElevenLabs sound packs from design/sfx-packs.json, then trim + normalise them.
Raw: data/sfx_raw/<pack>/<name>.mp3   Processed: data/sfx/<pack>/<name>.mp3
The ElevenLabs key is injected by the network proxy (never stored here).
Usage: python3 data/gen_sfx_packs.py [pack] [name,name]   (existing raw files are skipped unless names are given)"""
import json, os, sys, subprocess, re, urllib.request
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACKS = json.load(open(f"{ROOT}/design/sfx-packs.json"))
VARIANTS = {"card": 2, "hit": 2}
want_pack = sys.argv[1] if len(sys.argv) > 1 else None
only = set(sys.argv[2].split(",")) if len(sys.argv) > 2 else None

def gen(job):
    pack, fn, dur, prompt = job
    if os.path.exists(fn) and not only: return
    body = json.dumps({"text": prompt, "duration_seconds": max(0.5, dur), "prompt_influence": 0.6}).encode()
    req = urllib.request.Request("https://api.elevenlabs.io/v1/sound-generation", data=body, headers={"Content-Type": "application/json", "Accept": "audio/mpeg"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=120) as r: open(fn, "wb").write(r.read())
            print("ok", fn, os.path.getsize(fn)); return
        except Exception as e:
            print("ERR", fn, e, getattr(e, "read", lambda: b"")()[:200])

def process(src, dst, dur):
    # trim leading silence, cap length, short fade-out, then peak-normalise to -1 dBFS, mono 64k
    base = f"silenceremove=start_periods=1:start_threshold=-50dB,atrim=0:{dur + 0.6:.2f}"
    out = subprocess.run(["ffmpeg", "-hide_banner", "-i", src, "-af", base + ",volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
    peak = float(re.search(r"max_volume: (-?[\d.]+) dB", out).group(1))
    length = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src], capture_output=True, text=True).stdout or dur)
    end = min(length, dur + 0.6)
    af = f"{base},afade=t=out:st={max(0, end - 0.12):.2f}:d=0.12,volume={-1 - peak:.2f}dB"
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", src, "-af", af, "-ac", "1", "-b:a", "64k", dst], check=True)

jobs = []
for pack, spec in PACKS.items():
    if want_pack and pack != want_pack: continue
    os.makedirs(f"{ROOT}/data/sfx_raw/{pack}", exist_ok=True); os.makedirs(f"{ROOT}/data/sfx/{pack}", exist_ok=True)
    for name, (dur, prompt) in spec["sounds"].items():
        if only and name not in only: continue
        for v in range(1 if f"{name}-2" in spec["sounds"] or "-" in name else VARIANTS.get(name, 1)):
            stem = name if v == 0 else f"{name}-{v + 1}"
            jobs.append((pack, f"{ROOT}/data/sfx_raw/{pack}/{stem}.mp3", dur, prompt))
with ThreadPoolExecutor(4) as ex: list(ex.map(gen, jobs))
for pack, fn, dur, _ in jobs:
    if os.path.exists(fn): process(fn, fn.replace("/sfx_raw/", "/sfx/"), dur)
print("done", len(jobs))

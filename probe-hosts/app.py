import base64, hashlib, io, json, os, pathlib, platform, shutil, socket, stat, subprocess, sys, tempfile, time, urllib.request, zipfile
V = "159.0.8154.112"
WIN, MAC = os.name == "nt", sys.platform == "darwin"
PLAT = "win64" if WIN else ("mac-arm64" if platform.machine() == "arm64" else "mac-x64") if MAC else "linux64"
HOST = r'''
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#ifdef _WIN32
#include <windows.h>
#include <process.h>
#define getpid _getpid
static void nap(int ms) { Sleep(ms); }
static double now(void) { FILETIME f; GetSystemTimePreciseAsFileTime(&f); return (((unsigned long long)f.dwHighDateTime << 32) + f.dwLowDateTime) / 1e7 - 11644473600.0; }
#else
#include <unistd.h>
#include <sys/time.h>
static void nap(int ms) { usleep(ms * 1000); }
static double now(void) { struct timeval t; gettimeofday(&t, 0); return t.tv_sec + t.tv_usec / 1e6; }
#endif
int main(int argc, char** argv) {
  char path[2048]; FILE* f; char buffer[256];
  snprintf(path, sizeof path, "%s/%d.log", getenv("PROBE_LOGS"), (int)getpid());
  f = fopen(path, "w"); fprintf(f, "kind %s\n", argv[0]); fflush(f);
  while (fread(buffer, 1, 1, stdin) == 1) {}
  fprintf(f, "eof %.3f\n", now()); fflush(f);
  if (strstr(argv[0], "saver")) { nap(1000); fprintf(f, "saved %.3f\n", now()); fflush(f); }
  if (strstr(argv[0], "stubborn")) nap(45000);
  return 0;
}
'''
work = pathlib.Path(tempfile.mkdtemp(prefix="hosts-")).resolve()
def alive(pid):
    if WIN:
        import ctypes
        k = ctypes.windll.kernel32; h = k.OpenProcess(0x100000, False, pid)
        if not h: return False
        r = k.WaitForSingleObject(h, 0); k.CloseHandle(h); return r == 258
    out = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
    return bool(out) and not out.startswith("Z")
LABEL = os.environ.get("PROBE_LABEL", "0.2.53")
def pipes_of(data):
    f = data / "ardia.pipes"
    try: text = f.read_text(errors="replace")
    except FileNotFoundError: return []
    except OSError as e: print(f"row: note {LABEL} ardia.pipes can't be read yet: {e!r} winerror {e.winerror}", flush=True); return []
    slots = [l.strip().lower() for l in text.splitlines() if len(l.strip()) == 32]
    names = [n for n in os.listdir(r"\\.\pipe\\") if n.lower().startswith("ardia-control-")]
    found = [n for slot in slots for n in names if n.lower().endswith("-" + slot)]
    return found + [n for n in names if found and n.lower() == found[0][:-33].lower()]
def connect(data):
    end = time.time() + 20; refused = []
    while True:
        for n, name in enumerate(pipes_of(data)):
            try:
                pipe = open("\\\\.\\pipe\\" + name, "r+b", buffering=0)
                if refused: print(f"row: note {LABEL} connected to slot {n} after {len(refused)} refusals, first: {refused[0]}", flush=True)
                return pipe
            except OSError as e: refused.append(f"slot {n} {e!r} winerror {e.winerror}")
        if time.time() > end: raise RuntimeError(f"every slot refused for 20 s: {refused[-4:]}")
        time.sleep(0.2)
def ask(pipe, i, method, params):
    pipe.write((json.dumps({"id": i, "method": method, "params": params}) + "\n").encode()); line = b""
    while not line.endswith(b"\n"):
        c = pipe.read(1)
        if not c: break
        line += c
    return line.decode(errors="replace").strip()[:140]
def tree():
    q = "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress"
    return {p["ProcessId"]: p for p in json.loads(subprocess.run(["powershell", "-NoProfile", "-Command", q], capture_output=True, text=True, encoding="utf-8", errors="replace").stdout)}
def setup(kinds, live):
    d = pathlib.Path(tempfile.mkdtemp(dir=work)); profile, logs, ext = d / "p", d / "logs", d / "ext"
    for x in (profile, logs, ext): x.mkdir()
    key = base64.b64encode(hashlib.sha512(b"probe").digest() * 3).decode()
    ident = "".join(chr(ord("a") + int(c, 16)) for c in hashlib.sha256(base64.b64decode(key)).hexdigest()[:32])
    names = [f"probe.{k}" for k in kinds]
    (ext / "manifest.json").write_text(json.dumps({"manifest_version": 3, "name": "probe", "version": "1", "key": key, "permissions": ["nativeMessaging"], "background": {"service_worker": "b.js"}}))
    end = "setTimeout(() => ports.forEach(p => p.disconnect()), 6000); setInterval(() => chrome.runtime.getPlatformInfo(), 5000);" if live else ""
    (ext / "b.js").write_text(f"globalThis.ports = {json.dumps(names)}.map(n => {{ const p = chrome.runtime.connectNative(n); p.onDisconnect.addListener(() => console.log(chrome.runtime.lastError)); return p; }}); {end}")
    for k in set(kinds):
        exe = d / (k + ".exe"); shutil.copy(work / "host.exe", exe); path = exe
        if k.startswith("bat"): path = d / (k + ".bat"); path.write_text(f'@echo off\r\n"{exe}"\r\n')
        m = d / f"probe.{k}.json"; m.write_text(json.dumps({"name": f"probe.{k}", "description": "probe", "path": str(path), "type": "stdio", "allowed_origins": [f"chrome-extension://{ident}/"]}))
        for app in ("Google\\Chrome", "Google\\Chrome for Testing", "Chromium"):
            subprocess.run(["reg", "add", f"HKCU\\Software\\{app}\\NativeMessagingHosts\\probe.{k}", "/ve", "/t", "REG_SZ", "/d", str(m), "/f"], capture_output=True)
    return d, profile, logs, ext
def cpu():
    import ctypes
    v = [ctypes.c_ulonglong() for _ in range(3)]; ctypes.windll.kernel32.GetSystemTimes(*map(ctypes.byref, v)); return [x.value for x in v]
def busy(a, b):
    idle, kernel, user = (y - x for x, y in zip(a, b)); return 100 * (1 - idle / max(1, kernel + user))
def run(app, kinds, how, marks=(0, 1, 3, 6)):
    d, _, logs, ext = setup(kinds, how == "live"); data = d / "data"; data.mkdir()
    env = dict(os.environ, PROBE_LOGS=str(logs), ARDIA_BACKGROUND="1", ARDIA_DATA_DIR=str(data), ARDIA_REMOTE_DEBUGGING_PORT=str(9400 + os.getpid() % 500))
    p = subprocess.Popen([str(app), "--no-onboarding", f"--load-extension={ext}", "--disable-features=DisableLoadExtensionCommandLineSwitch"], env=env, stdout=open(d / "out.txt", "w"), stderr=subprocess.STDOUT)
    end = time.time() + 45; name = None
    while time.time() < end and (len(list(logs.glob("*.log"))) < len(kinds) or not name):
        name = name or pipes_of(data); time.sleep(0.05)
        if p.poll() is not None: raise RuntimeError(f"Ardia ended with {p.returncode}: " + (d / "out.txt").read_text(errors="replace")[-300:])
    pids = [int(l.stem) for l in logs.glob("*.log")]; what = "+".join(f"{kinds.count(k)} {k}" for k in sorted(set(kinds))) or "none"
    if len(pids) < len(kinds) or not name: 
        said = [l for f in [d / "out.txt", *data.rglob("*.log")] for l in f.read_text(errors="replace").splitlines() if any(w in l.lower() for w in ("test gate", "extension", "native", "error"))]
        print("row: log", *[l[:220] for l in said[:14]], sep="\nrow:   ", flush=True); p.kill(); p.wait(30)
        raise RuntimeError(f"started {len(pids)} of {len(kinds)}, pipe {bool(name)}")
    if how == "quit":
        time.sleep(3)
        with connect(data) as pipe:
            hello = ask(pipe, 1, "hello", {"protocol": 4}); c0 = cpu(); time.sleep(1); c1 = cpu(); t0 = time.time(); said = ask(pipe, 2, "quit", {})
        p.wait(60); took = time.time() - t0; load = f"cpu {busy(c0, c1):.0f}% before {busy(c1, cpu()):.0f}% during"
        if '"error"' in hello + said: print("row: control", hello, said, flush=True)
    else:
        end = time.time() + 20
        while time.time() < end and sum("eof " in l.read_text() for l in logs.glob("*.log")) < len(pids): time.sleep(0.05)
        took = 0; load = ""
    base = time.time(); at = []
    for mark in marks:
        while time.time() < base + mark: time.sleep(0.02)
        at.append(sum(map(alive, pids)))
    saved = sum("saved" in l.read_text() for l in logs.glob("*.log"))
    print(f"row: {LABEL:8} {how:4} {what:14} started {len(pids)} " + (f"quit {took:.2f}s " if how == "quit" else f"Ardia {'runs' if p.poll() is None else 'GONE'} ") + f"{load} alive after {'/'.join(map(str, marks))}s {'/'.join(map(str, at))}" + (f" saved {saved}/{len(kinds)}" if "saver" in kinds else ""), flush=True)
    if p.poll() is None: p.kill(); p.wait(30)
    for pid in pids: subprocess.run(["taskkill", "/F", "/PID", str(pid)], capture_output=True)
print("row:", platform.platform(), PLAT, flush=True)
(work / "host.c").write_text(HOST)
subprocess.run([shutil.which("gcc") or shutil.which("cc") or shutil.which("clang"), "host.c", "-o", "host.exe" if WIN else "host"], cwd=work, check=True)
app = pathlib.Path(os.environ["PROBE_APP"]); broken = []
if os.environ.get("PROBE_QUITS"):
    sides = [part.split("=", 1) for part in os.environ["PROBE_QUITS"].split(";")]
    for n in range(int(os.environ["PROBE_ROUNDS"])):
        for kinds in (["stubborn"] * 7, []):
            for LABEL, path in sides if n % 2 else sides[::-1]:
                try: run(pathlib.Path(path), kinds, "quit", (0,))
                except Exception as e: broken.append(LABEL); print(f"row: failed {LABEL} {kinds} {e!r}"[:600], flush=True)
    sys.exit(1 if broken else 0)
for _ in range(int(os.environ.get("PROBE_ROUNDS", "2"))):
    for how, kinds in (("quit", []), ("quit", ["stubborn"]), ("quit", ["stubborn"] * 7), ("quit", ["good"] * 7), ("quit", ["saver"] * 7), ("live", ["stubborn"]), ("quit", ["batstubborn"]), ("live", ["batstubborn"])):
        try: run(app, kinds, how)
        except Exception as e: broken.append(how); print(f"row: failed {LABEL} {how} {kinds} {e!r}"[:600], flush=True)
sys.exit(1 if broken else 0)

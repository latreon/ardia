import importlib.machinery, importlib.util, os, pathlib, re, subprocess
ROOT = pathlib.Path(__file__).resolve().parents[3]
loader = importlib.machinery.SourceFileLoader("film", str(ROOT / "scripts/agent/film-android"))
film = importlib.util.module_from_spec(importlib.util.spec_from_loader("film", loader)); loader.exec_module(film)
film.OUT.mkdir(parents=True, exist_ok=True)
sdk = pathlib.Path(os.environ["ANDROID_HOME"])
os.environ.update(JAVA_HOME=os.environ["JAVA_HOME_17_X64"], ARDIA_MOBILE_PROFILE="mobile-ci")
film.run(["sudo", "rm", "-rf", "/usr/share/dotnet", "/opt/ghc"])
film.install_sdk(sdk, "35")
film.run([ROOT / "scripts/mobile/build-android-core.sh", "--abi", "x86_64", "--host"], film.OUT / "core.log", cwd=ROOT)
out = pathlib.Path(os.environ["RUNNER_TEMP"]) / "out"
def gradle(*tests):
    ran = subprocess.run(["./gradlew", "--console=plain", "-Pardia.core.abis=x86_64", "-Pardia.core.prebuilt=true", f"-PardiaBuildRoot={out}", "-x", "buildArdiaCore", ":app:testDebugUnitTest", "--rerun", *[w for t in tests for w in ("--tests", t)]], cwd=ROOT / "apps/android", capture_output=True, text=True)
    said = ran.stdout + ran.stderr
    lines = [l for l in said.splitlines() if re.search(r"FAILED|^e: |AssertionError|at SearchPull|expected|w: .*Search|went wrong|BUILD", l)]
    return ran.returncode, "\n".join(lines[:30]), said
TEST = ROOT / "apps/android/app/src/test/kotlin/com/ardia/android/ui/SearchPullTest.kt"
SHEET = ROOT / "apps/android/app/src/main/kotlin/com/ardia/android/ui/SearchSheet.kt"
def go(name, *tests):
    code, lines, said = gradle(*tests)
    print(f"== {name}: exit {code}", "\n" + "\n".join(l for l in lines.splitlines() if "w: " not in l and "BUILD" not in l), flush=True)
def planted(name, path, old, new, times=1):
    kept = path.read_text(); assert kept.count(old) == 1, name
    path.write_text(kept.replace(old, new))
    for turn in range(times): go(f"{name} {turn + 1}", "*SearchPullTest")
    path.write_text(kept)
for turn in range(6): go(f"as is {turn + 1}", "*SearchPullTest", "*AdaptiveLayoutTest", "*SuggestionListTest", "*SearchMorphTest")
planted("no cleanup", TEST, "    @After\n", "", 4)
planted("density captured once", SHEET, "    val screen by rememberUpdatedState(LocalDensity.current)\n", "    val screen = LocalDensity.current\n")
planted("pull restarted", SHEET, "    return remember(serial) {\n", "    return remember(serial, screen) {\n")

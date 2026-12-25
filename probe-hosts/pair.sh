#!/usr/bin/env bash
set -euo pipefail
rounds=${1:-4}; T=$(cygpath -u "$RUNNER_TEMP"); D=$(cygpath -u "$AGENT_DOWNLOADS"); py=$(command -v python3 || command -v python); v=0.2.53
u=https://github.com/ardia-browser/ardia/releases/download
mkdir -p "$T/bins" "$T/zip" "$T/e-main" "$T/e-new"
command -v zstd > /dev/null || choco install -y zstandard --no-progress > /dev/null
export PATH="/c/ProgramData/chocolatey/bin:$PATH"
(curl -fsSL --retry 3 -o "$T/setup.exe" "$u/v$v/Ardia-$v-windows-x64-setup.exe"; MSYS_NO_PATHCONV=1 "$T/setup.exe" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOICONS "/DIR=$(cygpath -w "$T/ardia")") & a=$!
(curl -fsSL --retry 3 -o "$T/zip/e.zip" "$u/windows-engine-5ebe22ced4b1/ardia-chromium-win-x64.zip"; echo "e49518b7796cfb0f2b01cd49d5a8eaa5e6f099422c5a554be01e85950e669218  $T/zip/e.zip" | sha256sum -c --quiet; cd "$T/e-main"; 7z x -y "$(cygpath -w "$T/zip/e.zip")" > /dev/null) & b=$!
zstd -q -d "$(find "$D" -name ardia_app_host.dll.zst | head -1)" -o "$T/bins/ardia_app_host.dll"
sides=main; new=$(find "$D" -name ardia-chromium-win-x64.zip | head -1)
if [ -n "$new" ]; then sides="main new"; (cd "$T/e-new"; 7z x -y "$(cygpath -w "$new")" > /dev/null); fi
wait $a; wait $b
for side in $sides; do
  e=$(dirname "$(find "$T/e-$side" -name chrome.dll | head -1)")
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/assemble-gpui.ps1 -Engine "$(cygpath -w "$e")" -AppDll "$(cygpath -w "$T/bins/ardia_app_host.dll")" -Out "$(cygpath -w "$T/app-$side")" -NoUboSeed -TestBuild -LauncherName Ardia.exe > "$T/assemble-$side.txt" 2>&1 || { tail -20 "$T/assemble-$side.txt"; exit 1; }
  mkdir -p "$T/app-$side/Resources"; rm -rf "${T:?}/app-$side/Resources/Extensions"; cp -R "$T/ardia/Resources/Extensions" "$T/app-$side/Resources/Extensions"
  : > "$T/app-$side/Ardia.test-build"
  echo "row: side $side: app $(sha256sum "$T/app-$side/ArdiaApp.dll" | cut -c1-12) engine $(sha256sum "$T/app-$side/chrome.dll" | cut -c1-12) knows the helper: $(grep -ac 'n.a.t.i.v.e.-.h.o.s.t.s.-.e.n.d\|native-hosts-end' "$T/app-$side/Ardia.exe" || true)"
done
if [ "${2:-}" = quits ]; then
  export PROBE_QUITS="main=$(cygpath -w "$T/app-main/Ardia.exe");new=$(cygpath -w "$T/app-new/Ardia.exe")" PROBE_APP=. PROBE_ROUNDS=$rounds
  exec "$py" probe-hosts/app.py
fi
for round in $(seq 1 "$rounds"); do
  order=$sides; [ $((round % 2)) = 1 ] || order=$(echo "$sides" | awk '{for (i = NF; i; i--) printf "%s ", $i}')
  for side in $order; do PROBE_ROUNDS=1 PROBE_LABEL="$side#$round" PROBE_APP="$(cygpath -w "$T/app-$side/Ardia.exe")" "$py" probe-hosts/app.py || bad=1; done
done
exit "${bad:-0}"

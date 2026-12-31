#!/bin/bash
# A built app → its database check and the pictures of its screens: ci/simulator.sh <MyGarage.app> <folder for what comes out>; `wake` — only start the simulator
set -euo pipefail
udid=$(xcrun simctl list devices available -j | node -e '
  const all = Object.entries(JSON.parse(require("fs").readFileSync(0, "utf8")).devices).filter(([r]) => r.includes("iOS")).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
  const it = all.reverse().flatMap(([r, l]) => l.map((d) => ({ ...d, r }))).find((d) => d.name === "iPhone 17");
  console.error(it.name, it.r); console.log(it.udid);')
xcrun simctl boot "$udid" 2> /dev/null || true
[ "$1" = wake ] && exit 0
app=$1 out=$2 id=${APP:-app.mygarage.iphone}
mkdir -p "$out"
xcrun simctl bootstatus "$udid" -b > /dev/null
xcrun simctl status_bar "$udid" override --time 9:41 --batteryState charged --batteryLevel 100 || true
xcrun simctl install "$udid" "$app"
docs="$(xcrun simctl get_app_container "$udid" "$id" data)/Documents"

failed() {
  echo "::error::$1"
  cat "$docs/error.json" "$docs/check.json" "$docs/server.json" "$docs/server-after.json" 2>/dev/null || true
  xcrun simctl io "$udid" screenshot "$out/failed.png" || true
  xcrun simctl spawn "$udid" log show --last 12m --style compact --predicate 'process == "MyGarage"' 2>/dev/null | grep -iE "error|fault|exception|javascript" | tail -60 || true
  xcrun simctl spawn "$udid" log show --last 12m --style compact --predicate 'process == "nsurlsessiond"' 2>/dev/null | grep -iE "mygarage|fatal|exception|entitle|crash" | head -15 | cut -c1-500 || true
  find ~/Library/Logs/DiagnosticReports -name 'nsurlsessiond*' -mmin -30 2>/dev/null | head -1 | xargs -I{} head -c 5000 {} || true
  find ~/Library/Logs/DiagnosticReports -name 'MyGarage*' -mmin -15 -exec head -c 6000 {} \; 2>/dev/null || true
  exit 1
}
# waits <file> <word in it> <seconds>
waits() {
  for ((i = 0; i < $3; i++)); do
    [ -f "$docs/error.json" ] && failed "the app threw an error"
    grep -q "$2" "$docs/$1" 2>/dev/null && return 0
    sleep 1
  done
  failed "$1: nothing in $3 s"
}

echo "── the database: Hermes and expo-sqlite"
xcrun simctl launch "$udid" "$id"
waits check.json '"done": true' 420
cp "$docs/check.json" "$out/"
cat "$docs/check.json"
grep -q '"ok": true' "$docs/check.json" || failed "the check of the database did not pass"

shot() { # <name> <screens over the tabs> [light|dark]
  xcrun simctl terminate "$udid" "$id" 2>/dev/null || true
  xcrun simctl ui "$udid" appearance "${3:-light}"
  rm -f "$docs/ready.json"
  echo "$2" > "$docs/open.txt"
  xcrun simctl launch "$udid" "$id" > /dev/null
  waits ready.json '"jobs"' 90
  sleep 4
  xcrun simctl io "$udid" screenshot "$out/$1.png" 2> /dev/null
}
shot board ""
echo; echo "── started again, the demo on the screen"
cat "$docs/ready.json"; cp "$docs/ready.json" "$out/"
node -e 'const { restart: r } = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); if (!r || JSON.stringify(r.left) !== JSON.stringify(r.found)) { console.error("::error::not everything outlived the restart", r); process.exit(1); }' "$docs/ready.json"
shot board-dark "" dark
shot parts "Parts"
shot parts-dark "Parts" dark
shot sheet "Parts Amount"
shot sheet-dark "Parts Amount" dark
shot more "More"
shot connect "More Connect"
shot connect-dark "More Connect" dark

echo; echo "── the garage's server: one started here, with invented data; its codes stay between it and the app"
port=8797
node ci/server.mjs "$(mktemp -d)" $port > /dev/null &
trap "kill $! 2> /dev/null || true" EXIT
xcrun simctl terminate "$udid" "$id" 2> /dev/null || true
rm -f "$docs/open.txt"
echo $port > "$docs/server.txt"
xcrun simctl launch "$udid" "$id" > /dev/null
waits server.json '"done": true' 600
cat "$docs/server.json"; cp "$docs/server.json" "$out/"
grep -q '"ok": true' "$docs/server.json" || failed "the check with the server did not pass"
xcrun simctl terminate "$udid" "$id"
# As with the battery gone just after the last sync: SQLite's log, not copied into the file yet, is lost. All of it is to be there again.
ls -l "$docs/SQLite" | awk '{ print $5, $9 }'
sqlite3 "$docs/SQLite/ExpoSQLiteStorage" "select 'the cursor kept: ' || json_extract(value, '\$.cursor') from storage where key = 'mygarage.sync.state'" || true
rm -f "$docs/SQLite/garage.db-wal" "$docs/SQLite/garage.db-shm"
# The app closed, the other device changes a job; started again, the app takes it by itself.
node -e '
  const k = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).about.left.one;
  fetch(`http://127.0.0.1:${process.argv[2]}/edit`, { method: "POST", body: JSON.stringify({ t: "orders", k, set: { mileageKm: 555 } }) }).then((r) => process.exit(r.ok ? 0 : 1));' "$docs/server.json" $((port + 2))
shot server "More Server"
waits server-after.json '"ok"' 60
cat "$docs/server-after.json"; cp "$docs/server-after.json" "$out/"
grep -q '"ok": true' "$docs/server-after.json" || failed "after the restart"
echo; echo "── put away, stopped, without a network while it sends"
rm -f "$docs/open.txt"
node ci/away.mjs "$udid" "$id" "$docs" $port || failed "put away while it sends"
cp "$docs/away-result.json" "$out/"
rm -f "$docs/away.txt"
shot server-dark "More Server" dark
shot address "More Server Connect"

# The pictures once more, small, in the log: for whoever reads the run through the API alone, where the store of artifacts is out of reach.
for f in "$out"/*.png; do
  sips -s format jpeg -s formatOptions 60 -Z 1400 "$f" --out "$RUNNER_TEMP/small.jpg" > /dev/null
  echo "::group::picture $(basename "$f" .png)"
  echo "PICTURE $(basename "$f" .png) $(base64 -i "$RUNNER_TEMP/small.jpg" | tr -d '\n')"
  echo "::endgroup::"
done

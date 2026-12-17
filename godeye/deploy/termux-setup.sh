#!/data/data/com.termux/files/usr/bin/bash
# GodEye on Android: run the server on the phone itself, inside Termux, non-stop.
# Install Termux from F-Droid or GitHub (the Play Store build is outdated). Easiest:
#   curl -fsSL https://raw.githubusercontent.com/michaelonidba-code/primetech/main/godeye/deploy/get-godeye-termux.sh | bash
set -e
cd "$(dirname "$0")/.."
ROOT="$PWD"

echo "==> Installing Node.js"
pkg update -y
pkg install -y nodejs-lts || pkg install -y nodejs
pkg install -y termux-api >/dev/null 2>&1 || true   # wake lock and notifications (also install the Termux:API app)

echo "==> Installing GodEye dependencies"
npm install --omit=dev

mkdir -p data
if [ ! -f config/godeye.json ]; then
  cp config/godeye.example.json config/godeye.json
  echo "==> Created config/godeye.json (edit it to add providers)"
fi

# The runner: keeps the phone awake and starts GodEye again within 5 seconds if it stops.
cat > data/run-godeye.sh <<RUN
#!/data/data/com.termux/files/usr/bin/sh
echo \$\$ > "$ROOT/data/runner.pid"
termux-wake-lock 2>/dev/null
[ -f "\$HOME/.godeye-env" ] && . "\$HOME/.godeye-env"
cd "$ROOT"
while true; do
  node server/index.js >> data/godeye.log 2>&1
  sleep 5
done
RUN
chmod +x data/run-godeye.sh

# Updating: stop the copy that is running now.
if [ -f data/runner.pid ]; then
  old=$(cat data/runner.pid)
  pkill -P "$old" 2>/dev/null || true
  kill "$old" 2>/dev/null || true
  rm -f data/runner.pid
fi

# Start at boot (needs the Termux:Boot app, opened once).
read -r -p "Start GodEye automatically when the phone starts? (needs the Termux:Boot app) [Y/n] " boot || boot=Y
if [ "$boot" != "n" ] && [ "$boot" != "N" ]; then
  mkdir -p ~/.termux/boot
  printf '#!/data/data/com.termux/files/usr/bin/sh\nexec "%s/data/run-godeye.sh"\n' "$ROOT" > ~/.termux/boot/godeye
  chmod +x ~/.termux/boot/godeye
  echo "==> GodEye will start when the phone starts."
fi

nohup "$ROOT/data/run-godeye.sh" >/dev/null 2>&1 &
for i in $(seq 1 40); do [ -f data/secrets.json ] && break; sleep 0.5; done

echo
echo "==> GodEye is running and restarts by itself if it stops."
PORT=$(node -e "try{console.log(require('./config/godeye.json').port||7777)}catch{console.log(7777)}")
echo "    Open http://localhost:$PORT in Chrome on this phone."
[ -f data/secrets.json ] && echo "    Access key: $(node -e "console.log(require('./data/secrets.json').ownerToken)")"
echo "    API keys: put lines like  export ANTHROPIC_API_KEY=...  in ~/.godeye-env, then run this setup again."
echo "    Android settings > Apps > Termux > Battery > Unrestricted, so Android does not stop it."
echo "    Your Claude skills: in GodEye, Systems > Skills > Import .zip."

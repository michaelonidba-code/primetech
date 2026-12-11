#!/data/data/com.termux/files/usr/bin/bash
# GodEye on Android: run the server on the phone itself, inside Termux.
# Install Termux from F-Droid or GitHub (the Play Store build is outdated), then:
#   pkg install git && git clone <your repo> && cd primetech/godeye && bash deploy/termux-setup.sh
set -e
cd "$(dirname "$0")/.."

echo "==> Installing Node.js"
pkg update -y
pkg install -y nodejs-lts || pkg install -y nodejs

echo "==> Installing GodEye dependencies"
npm install --omit=dev

if [ ! -f config/godeye.json ]; then
  cp config/godeye.example.json config/godeye.json
  echo "==> Created config/godeye.json (edit it to add providers)"
fi

# Keep Android from suspending Termux while GodEye works.
termux-wake-lock || true

# Optional: start GodEye when the phone boots (needs the Termux:Boot app, opened once).
read -r -p "Start GodEye automatically when the phone boots? [y/N] " boot
if [ "$boot" = "y" ] || [ "$boot" = "Y" ]; then
  mkdir -p ~/.termux/boot
  cat > ~/.termux/boot/godeye <<BOOT
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
cd "$PWD" && node server/index.js >> data/godeye.log 2>&1
BOOT
  chmod +x ~/.termux/boot/godeye
  echo "==> Boot script written to ~/.termux/boot/godeye"
fi

echo
echo "==> Starting GodEye. Open http://localhost:7777 in Chrome on this phone."
echo "    Put API keys in env vars first, e.g.: export ANTHROPIC_API_KEY=..."
echo "    Also: Android Settings > Apps > Termux > Battery > Unrestricted, so it is not killed."
exec node server/index.js

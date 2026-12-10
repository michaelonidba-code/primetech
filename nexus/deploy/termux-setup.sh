#!/data/data/com.termux/files/usr/bin/bash
# NEXUS on Android: run the server on the phone itself, inside Termux.
# Install Termux from F-Droid or GitHub (the Play Store build is outdated), then:
#   pkg install git && git clone <your repo> && cd primetech/nexus && bash deploy/termux-setup.sh
set -e
cd "$(dirname "$0")/.."

echo "==> Installing Node.js"
pkg update -y
pkg install -y nodejs-lts || pkg install -y nodejs

echo "==> Installing NEXUS dependencies"
npm install --omit=dev

if [ ! -f config/nexus.json ]; then
  cp config/nexus.example.json config/nexus.json
  echo "==> Created config/nexus.json (edit it to add providers)"
fi

# Keep Android from suspending Termux while NEXUS works.
termux-wake-lock || true

# Optional: start NEXUS when the phone boots (needs the Termux:Boot app, opened once).
read -r -p "Start NEXUS automatically when the phone boots? [y/N] " boot
if [ "$boot" = "y" ] || [ "$boot" = "Y" ]; then
  mkdir -p ~/.termux/boot
  cat > ~/.termux/boot/nexus <<BOOT
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
cd "$PWD" && node server/index.js >> data/nexus.log 2>&1
BOOT
  chmod +x ~/.termux/boot/nexus
  echo "==> Boot script written to ~/.termux/boot/nexus"
fi

echo
echo "==> Starting NEXUS. Open http://localhost:7777 in Chrome on this phone."
echo "    Put API keys in env vars first, e.g.: export ANTHROPIC_API_KEY=..."
echo "    Also: Android Settings > Apps > Termux > Battery > Unrestricted, so it is not killed."
exec node server/index.js

#!/data/data/com.termux/files/usr/bin/bash
# Claude OS on Android: run the server on the phone itself, inside Termux.
# Install Termux from F-Droid or GitHub (the Play Store build is outdated), then:
#   pkg install git && git clone <your repo> && cd primetech/claude-os && bash deploy/termux-setup.sh
set -e
cd "$(dirname "$0")/.."

echo "==> Installing Node.js"
pkg update -y
pkg install -y nodejs-lts || pkg install -y nodejs

echo "==> Installing Claude OS dependencies"
npm install --omit=dev

if [ ! -f config/claude-os.json ]; then
  cp config/claude-os.example.json config/claude-os.json
  echo "==> Created config/claude-os.json (edit it to add providers)"
fi

# Keep Android from suspending Termux while Claude OS works.
termux-wake-lock || true

# Optional: start Claude OS when the phone boots (needs the Termux:Boot app, opened once).
read -r -p "Start Claude OS automatically when the phone boots? [y/N] " boot
if [ "$boot" = "y" ] || [ "$boot" = "Y" ]; then
  mkdir -p ~/.termux/boot
  cat > ~/.termux/boot/claude-os <<BOOT
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
cd "$PWD" && node server/index.js >> data/claude-os.log 2>&1
BOOT
  chmod +x ~/.termux/boot/claude-os
  echo "==> Boot script written to ~/.termux/boot/claude-os"
fi

echo
echo "==> Starting Claude OS. Open http://localhost:7777 in Chrome on this phone."
echo "    Put API keys in env vars first, e.g.: export ANTHROPIC_API_KEY=..."
echo "    Also: Android Settings > Apps > Termux > Battery > Unrestricted, so it is not killed."
exec node server/index.js

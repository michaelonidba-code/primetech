#!/data/data/com.termux/files/usr/bin/bash
# GodEye for Android, in one line. In Termux (from F-Droid, not the Play Store):
#   curl -fsSL https://raw.githubusercontent.com/michaelonidba-code/primetech/main/godeye/deploy/get-godeye-termux.sh | bash
# Running it again updates GodEye. Your data (config, data, vault) stays in ~/GodEye/primetech/godeye.
set -e
pkg install -y git >/dev/null 2>&1 || { pkg update -y && pkg install -y git; }
mkdir -p ~/GodEye
if [ -d ~/GodEye/primetech/.git ]; then
  echo "==> Updating GodEye"
  git -C ~/GodEye/primetech pull --ff-only
else
  echo "==> Downloading GodEye"
  git clone --depth 1 https://github.com/michaelonidba-code/primetech.git ~/GodEye/primetech
fi
# Your own skills repository, if you cloned it next to GodEye: bring it up to date too.
if [ -d ~/GodEye/claude-skills/.git ]; then
  echo "==> Updating your skills"
  git -C ~/GodEye/claude-skills pull --ff-only || echo "    Could not update ~/GodEye/claude-skills; GodEye keeps the skills it has."
fi
exec bash ~/GodEye/primetech/godeye/deploy/termux-setup.sh < /dev/tty

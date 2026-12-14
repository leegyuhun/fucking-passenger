#!/usr/bin/env bash
# Installs and (re)starts the dev server as a systemd user service that survives logout and reboot.
set -e
cd "$(dirname "$0")/.."
mkdir -p ~/.config/systemd/user
cp deploy/fucking-passenger-dev.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable fucking-passenger-dev.service
systemctl --user restart fucking-passenger-dev.service
loginctl enable-linger "$USER" || true
sleep 2
systemctl --user --no-pager status fucking-passenger-dev.service | head -5

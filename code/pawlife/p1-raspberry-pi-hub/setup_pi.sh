#!/usr/bin/env bash
# PawLife Senior · set up the Raspberry Pi hub (run once on the Pi:  bash setup_pi.sh)
#   1. Mosquitto MQTT broker, open to the ESP32 boards on the home Wi-Fi
#   2. a bridge that copies pawlife/coco-demo/# to the public test broker, so the p5.js dashboard still works
#   3. hub.py as a service that starts on boot and restarts if it stops
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"

echo "== installing Mosquitto and Python =="
sudo apt-get update -y
sudo apt-get install -y mosquitto mosquitto-clients python3-venv

echo "== configuring Mosquitto =="
sudo tee /etc/mosquitto/conf.d/pawlife.conf >/dev/null <<'CONF'
# PawLife Senior: accept the ESP32 boards on the home network (test set-up, no passwords yet)
listener 1883 0.0.0.0
allow_anonymous true

# Copy the prototype topics out to the public test broker so the p5.js dashboard can read them.
# Simulated / test data only. Delete this block and nothing leaves the home.
connection pawlife-dashboard
address broker.hivemq.com:1883
clientid pawlife-hub-bridge
topic pawlife/coco-demo/# out 0
CONF
sudo systemctl enable mosquitto
sudo systemctl restart mosquitto

echo "== installing the hub =="
python3 -m venv "$HERE/.venv"
"$HERE/.venv/bin/pip" install -q -r "$HERE/requirements.txt"

sudo tee /etc/systemd/system/pawlife-hub.service >/dev/null <<UNIT
[Unit]
Description=PawLife Senior hub
After=network-online.target mosquitto.service
Wants=network-online.target

[Service]
WorkingDirectory=$HERE
Environment=PAWLIFE_BROKER=localhost
Environment=PYTHONUNBUFFERED=1
ExecStart=$HERE/.venv/bin/python $HERE/hub.py
Restart=always
User=$USER

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now pawlife-hub

echo
echo "Done. The Pi's address for the ESP32 (MQTT_HOST):"
hostname -I | awk '{print "  " $1}'
echo "Watch the hub:            journalctl -u pawlife-hub -f"
echo "Watch everything on MQTT: mosquitto_sub -t 'pawlife/#' -v"

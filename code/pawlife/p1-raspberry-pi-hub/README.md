# Raspberry Pi hub

The hub is the brain of the system. It receives everything the ESP32 sends, stores it,
learns the dog's normal, and decides **normal / watch / check / urgent** for the app.

```
Wokwi ESP32  ->  broker.hivemq.com  ->  Pi hub (hub.py)  ->  broker.hivemq.com  ->  p5.js dashboard
                 pawlife/coco-demo/state, /event          pawlife/coco-demo/alert
```

## Set up on the Pi 4

```bash
# on your Mac: copy the folder to the Pi (change the user name / address if yours differ)
scp -r ~/Desktop/pawlife-prototype/pi pi@raspberrypi.local:~/pawlife-hub

# on the Pi
ssh pi@raspberrypi.local
cd ~/pawlife-hub
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python3 hub.py
```

You should see `[hub] connected to broker.hivemq.com`. When the Wokwi simulation runs,
each event and every change of level is printed, and the dashboard shows
"decided by the Raspberry Pi hub". Stop the hub and, after two minutes, the dashboard says the hub
is offline and makes the decision itself.

No Pi to hand? `hub.py` also runs on the Mac with the same commands.

## What the hub stores (`pawlife.db`, SQLite)

| table | what |
|---|---|
| `readings` | every state message, once a second |
| `events` | drinks, meals, refills, bed in/out, door |
| `days` | one row per day: water, food, sleep, night exits, door trips, temperature, weight, night movement, coughs, barks, activity, highest resting breathing, family notes |
| `alerts` | every change of level, with the reasons |

## How it decides

- Until it has **7 days** of data, the normal is a default for a 15 kg dog (750 ml of water, 4 trips outside, 2 night exits).
- After that, the normal is the **median of the last 28 days**, so it is this dog's own normal.
- Water normal rises 3% for every degree above 22 °C.
- One signal 25% above normal → **watch**. Two or more → **check**.
- Door open for 10 s while the dog is not in bed → **urgent**.

## Later

When the real ESP32 boards are on the home Wi-Fi, install Mosquitto on the Pi
(`sudo apt install mosquitto`), point the boards and `BROKER` in `hub.py` at the Pi,
and nothing leaves the home.

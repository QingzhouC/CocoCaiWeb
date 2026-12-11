"""
PawLife Senior · Raspberry Pi hub (prototype 1)

The "brain" between the sensors and the app:
  1. store    every message from the ESP32 goes into SQLite
  2. events   (the ESP32 already turns weight into events; the hub keeps a log)
  3. baseline this dog's normal, learned from past days (defaults until it has 7 days)
  4. decide   normal / watch / check / urgent, published for the app

Prototype 1 data path:
  Wokwi ESP32 -> broker.hivemq.com -> this hub -> broker.hivemq.com -> p5.js dashboard
Later, with real ESP32 boards on the home Wi-Fi, set BROKER to "localhost" (Mosquitto on the Pi).

Run:  python3 hub.py
"""

import json
import sqlite3
import statistics
import time
from datetime import date, datetime

import paho.mqtt.client as mqtt

# ---------- settings ----------
import os
BROKER = os.environ.get("PAWLIFE_BROKER", "broker.hivemq.com")   # on the Pi: localhost (Mosquitto)
PORT = 1883
BASE = "pawlife/coco-demo"
DB_PATH = "pawlife.db"

DOG_KG = 15                         # used until the dog has a learned normal
DEFAULT_NORMAL = {"water_ml": DOG_KG * 50, "door_opens": 4, "bed_exits": 2, "night_moves": 1, "coughs": 1}
BREATHING_LIMIT = 30                # breaths per minute at rest; vets treat above 30 as raised
TOO_COLD_C = 10                     # senior dogs feel the cold more; resting is comfortable from about 7 °C
TOO_HOT_C = 27                      # about the top of the comfortable resting range
EMPTY_BOWL_G = 50                   # less than this in the water bowl counts as empty
DAYS_TO_LEARN = 7                   # days of data before the learned normal is used
WINDOW_DAYS = 28                    # rolling window for the learned normal
DRIFT = 1.25                        # 25% above normal counts as a change
URGENT_DOOR_SECONDS = 10            # door open this long while the dog is not in bed

# ---------- storage ----------
db = sqlite3.connect(DB_PATH, check_same_thread=False)
db.executescript("""
CREATE TABLE IF NOT EXISTS readings (ts REAL, data TEXT);
CREATE TABLE IF NOT EXISTS events   (ts REAL, type TEXT, value REAL, unit TEXT);
CREATE TABLE IF NOT EXISTS days     (day TEXT PRIMARY KEY, water_ml REAL, food_g REAL, sleep_min REAL,
                                     bed_exits INTEGER, door_opens INTEGER, temp_c REAL, dog_kg REAL,
                                     night_moves INTEGER, coughs INTEGER, barks INTEGER,
                                     activity_min INTEGER, breath_max INTEGER, notes INTEGER);
CREATE TABLE IF NOT EXISTS alerts   (ts REAL, level TEXT, text TEXT, signals TEXT);
""")

state = {}
door_open_since = None
last_level = None
last_publish = 0


def learned_normal():
    """Median of the last WINDOW_DAYS days; defaults until there are DAYS_TO_LEARN days."""
    rows = db.execute(
        "SELECT water_ml, door_opens, bed_exits, night_moves, coughs FROM days WHERE day < ? ORDER BY day DESC LIMIT ?",
        (date.today().isoformat(), WINDOW_DAYS)).fetchall()
    if len(rows) < DAYS_TO_LEARN:
        return dict(DEFAULT_NORMAL), f"default ({len(rows)}/{DAYS_TO_LEARN} days learned)"
    return {
        "water_ml": statistics.median(r[0] for r in rows),
        "door_opens": statistics.median(r[1] for r in rows),
        "bed_exits": statistics.median(r[2] for r in rows),
        "night_moves": statistics.median(r[3] for r in rows),
        "coughs": statistics.median(r[4] for r in rows),
    }, f"learned from {len(rows)} days"


def decide(s):
    normal, source = learned_normal()
    # hot days need more water: +3% for every degree above 22 °C
    water_normal = normal["water_ml"] * (1 + 0.03 * max(0, s.get("temp_c", 22) - 22))
    signals = []
    if s.get("water_today_ml", 0) > water_normal * DRIFT:
        signals.append(f"drinking {s['water_today_ml']:.0f} ml, normal is about {water_normal:.0f} ml")
    if s.get("door_opens", 0) > normal["door_opens"]:
        signals.append(f"{s['door_opens']} trips outside, normal is {normal['door_opens']:.0f}")
    if s.get("bed_exits", 0) > normal["bed_exits"]:
        signals.append(f"left the bed {s['bed_exits']} times, normal is {normal['bed_exits']:.0f}")
    if s.get("night_moves", 0) > normal["night_moves"]:
        signals.append(f"moving around at night {s['night_moves']} times, normal is {normal['night_moves']:.0f}")
    if s.get("in_bed") and s.get("breath_bpm", 0) > BREATHING_LIMIT:
        signals.append(f"breathing {s['breath_bpm']} times a minute at rest, above {BREATHING_LIMIT}")
    if s.get("coughs", 0) > normal["coughs"] + 2:
        signals.append(f"coughed {s['coughs']} times today")
    context = []
    if s.get("notes"):
        context.append(f"a family member noted something {s['notes']} time(s)")
    if s.get("temp_c", 0) > 26:
        context.append(f"warm room ({s['temp_c']:.0f} °C), water normal raised")

    temp = s.get("temp_c", 0) if s.get("temp_valid") else None
    kind = "routine"
    if door_open_since and not s.get("in_bed") and time.time() - door_open_since > URGENT_DOOR_SECONDS:
        level, text, signals, kind = "urgent", "The front door is open and the dog is not in its bed.", [], "door"
    elif temp is not None and temp > TOO_HOT_C and s.get("water_g", 0) < EMPTY_BOWL_G:
        level, kind = "urgent", "heat"
        text = f"Too hot at home ({temp:.0f} °C) and the water bowl is empty. Bobo needs water now."
    elif temp is not None and temp > TOO_HOT_C:
        level, kind = "check", "heat"
        text = f"Too hot at home: {temp:.0f} °C. Make sure Bobo has water and a cool place to lie."
    elif temp is not None and temp < TOO_COLD_C:
        level, kind = "check", "cold"
        text = f"Too cold at home: {temp:.0f} °C. Bobo may need a blanket or the heating on."
    elif len(signals) >= 2:
        level, text = "check", "Several signals agree. It may be worth calling the vet."
    elif len(signals) == 1:
        level, text = "watch", "One thing has drifted from normal. Nothing to do yet."
    else:
        level, text = "normal", "A normal day."
    return {"level": level, "text": text, "signals": signals, "context": context, "kind": kind,
            "normal": {"water_ml": round(water_normal), "door_opens": normal["door_opens"],
                       "bed_exits": normal["bed_exits"], "night_moves": normal["night_moves"],
                       "source": source},
            "decided_by": "raspberry-pi-hub", "ts": time.time()}


def save_daily(s):
    row = db.execute("SELECT breath_max FROM days WHERE day = ?", (date.today().isoformat(),)).fetchone()
    breath_max = max(row[0] or 0 if row else 0, s.get("breath_bpm", 0))
    db.execute("INSERT OR REPLACE INTO days VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
               (date.today().isoformat(), s.get("water_today_ml", 0), s.get("food_today_g", 0),
                s.get("sleep_min", 0), s.get("bed_exits", 0), s.get("door_opens", 0),
                s.get("temp_c"), s.get("dog_kg"), s.get("night_moves", 0), s.get("coughs", 0),
                s.get("barks", 0), s.get("activity_min", 0), breath_max, s.get("notes", 0)))


# ---------- MQTT ----------
def on_connect(client, userdata, flags, reason_code, properties=None):
    print(f"[hub] connected to {BROKER} ({reason_code})")
    client.subscribe(f"{BASE}/state")
    client.subscribe(f"{BASE}/event")


def on_message(client, userdata, msg):
    global state, door_open_since, last_level, last_publish
    try:
        data = json.loads(msg.payload)
    except ValueError:
        return
    now = time.time()

    if msg.topic.endswith("/event"):
        db.execute("INSERT INTO events VALUES (?,?,?,?)",
                   (now, data.get("type"), data.get("value"), data.get("unit")))
        db.commit()
        print(f"[hub] event   {data.get('type'):<13} {data.get('value')} {data.get('unit')}")
        return

    # state message, once a second
    state = data
    if state.get("door_open"):
        door_open_since = door_open_since or now
    else:
        door_open_since = None
    db.execute("INSERT INTO readings VALUES (?,?)", (now, msg.payload.decode()))
    save_daily(state)

    verdict = decide(state)
    key = (verdict["level"], verdict["text"])
    changed = key != last_level
    if changed:
        db.execute("INSERT INTO alerts VALUES (?,?,?,?)",
                   (now, verdict["level"], verdict["text"], json.dumps(verdict["signals"])))
        print(f"[hub] {datetime.now():%H:%M:%S}  {verdict['level'].upper():<7} {verdict['text']}")
        for sgn in verdict["signals"]:
            print(f"        · {sgn}")
        last_level = key
    db.commit()

    if changed or now - last_publish > 1:
        client.publish(f"{BASE}/alert", json.dumps(verdict), retain=True)
        last_publish = now


def main():
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"pawlife-hub-{int(time.time())}")
    client.on_connect = on_connect
    client.on_message = on_message
    client.connect(BROKER, PORT, keepalive=30)
    print("[hub] PawLife Senior hub running. Ctrl+C to stop.")
    client.loop_forever()


if __name__ == "__main__":
    main()

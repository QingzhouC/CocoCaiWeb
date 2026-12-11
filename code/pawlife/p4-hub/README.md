# PawLife Senior: wired hub prototype (no Wi-Fi)

One ESP32-S3 is the central hub, and every sensor is wired straight to it. The hub sends 50 lines of data a second to your laptop over the USB cable. `dashboard/index.html` reads them in Chrome and shows them live. **No Wi-Fi is used anywhere.**

```
Heart rate (collar) ─┐
Motion PIR (door)  ──┤
Door touch (TTP223) ┼──► ESP32-S3 hub ──USB──► Laptop · Chrome dashboard
Temp & humidity    ──┘
```

## 1. Wiring

Share one 3V3 and one GND across all sensors on a breadboard.

| Sensor | Its wire | Goes to ESP32-S3 | XIAO ESP32-S3 label |
|---|---|---|---|
| DFRobot heart rate SEN0203 (**set the switch on the board to A**) | + / − / signal | 3V3 / GND / **GPIO1** | D0 |
| DFRobot PIR SEN0018 | + / − / signal | 3V3 / GND / **GPIO2** | D1 |
| Keyes TTP223 touch module (door) | VCC / GND / SIG | 3V3 / GND / **GPIO4** | D3 |
| Grove DHT11 | red / black / yellow (leave white unconnected) | 3V3 / GND / **GPIO5** | D4 |

**Door (TTP223):** stick the touch module next to the door. **Tap once = door opens, tap again = door closes.** The dashboard shows the door swing. Don't touch it while the board powers up, because it calibrates itself then.

If the PIR keeps triggering on 3V3, power it from 5V instead. Its signal is still safe for the board.

## 2. Upload the code (Arduino IDE)

1. Board: `XIAO_ESP32S3`, or `ESP32S3 Dev Module` for the larger board.
2. **Tools → USB CDC On Boot → Enabled.** Without this, the hub sends no data.
3. Libraries: `DHT sensor library` (Adafruit) and `Adafruit Unified Sensor`.
4. Upload `pawlife_hub/pawlife_hub.ino`.
5. Open the Serial Monitor at 115200 and check that lines like `D,12345,2051,0,0,0,1,22.0,48.0` keep scrolling. **Then close the Serial Monitor.** Only one program can use the port at a time.

## 3. Open the visualization

Open `dashboard/index.html` in **Chrome** (double-clicking the file works, and it works offline because p5 is bundled). Click **Connect hub (USB)** and choose the ESP32 port (usually `usbmodem…`).

When it's working, the top pill turns green and shows `● LIVE · 50 readings/s · … received`. The blue dots on the map flow along the wires to the hub and then to the laptop, so you can see the data arriving all the time.

If the board fails on the day, click **Demo data**. It runs on fake data, and the pill clearly says DEMO. Keys: O opens/closes the door, M triggers movement, H heats the room, F takes the finger off/on.

## 4. Rules (in `dashboard/sketch.js`)

| What happens | Alert |
|---|---|
| Door open **and** PIR detects movement at the door | 🔴 Urgent: "Milo may have gone out". Click the banner or press space to clear it once checked |
| Door open for more than 20 s | Notice: front door left open |
| Temperature at or above the "Hot alert" slider | Notice: room is getting hot |
| Temperature at or below 16 °C | Notice: room is cold |
| Heart rate above the "High heart rate" slider for 8 s | Notice: heart rate higher than usual |

## 5. Setting up the scene (tabletop model, quickest option)

- Use a shoebox or an A3 board for the room. Cut a door in one wall and hinge it with tape. Stick the TTP223 touch module on the wall beside the door.
- Stick the **PIR** on the wall right next to the door, facing the doorway.
- Stick the **DHT11** high on a wall (the thermometer).
- Put the paper dog bed and **Milo** in the corner. Tape the **heart rate sensor** to Milo's collar. In the demo, rest a fingertip on it as a stand-in. This also matches the "no animal until the logic works" principle.
- Put the ESP32 and breadboard in the centre inside the "HUB" box. Tape the sensor wires along the floor to the box, and run the USB cable from the box to the laptop.
- Note: a PIR senses heat, so the paper Milo can't trigger it on its own. The **warm hand** moving Milo past the door is what triggers it, which is fine for the demo.

## 6. One-minute demo flow

1. Point at the green LIVE pill and the moving dots: "The hub is receiving 50 readings a second, and no Wi-Fi is used."
2. Rest a finger on the heart sensor. The waveform and bpm appear after 3–4 beats.
3. Pinch the DHT11 or breathe on it. The temperature rises slowly. Before the demo, set the Hot slider about 1 °C above room temperature so the alert definitely shows.
4. Tap the touch module (door opens), then move Milo out through the door by hand. The banner turns red: **Milo may have gone out**. Tap again to close the door, then click the banner to clear it.
5. Tap to open the door, don't move, and wait 20 s to show the "door left open" alert.

## 7. Troubleshooting

- **No data scrolling**: check USB CDC On Boot = Enabled. On the larger board, try the other USB-C port.
- **Connect error / port busy**: close the Arduino Serial Monitor.
- **bpm stays at --**: check the board switch is on A. Press your finger lightly and keep it still for a few seconds.
- **PIR keeps going off in the first minute**: it needs 30–60 s to warm up after power-on.
- **Door doesn't respond / opens and closes by itself**: check SIG is on GPIO4. Unplug and replug the USB, without touching the module while it powers up.
- **Temperature shows --**: check the yellow wire is on GPIO5. The sensor updates every 2 s.

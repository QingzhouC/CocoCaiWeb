// PawLife Senior · prototype 1, extended (Wokwi simulation)
// One ESP32-S3 stands in for all the nodes in the home. Readings and events go out over MQTT
// to the Raspberry Pi hub and the p5.js dashboard.
//
// Play with it while it runs:
//   load cells (water / food / bed)  set a full bowl, then lower it slowly: each step counts as drinking / eating;
//                                    raising it again is a refill. Bed above 5 kg = dog in bed
//   DHT22                            room temperature: below 10 °C too cold, above 27 °C too hot
//   slide switch                     front door open / closed
//   PIR living room / hallway        click to trigger movement
//   MPU6050 (collar)                 drag a slider = the dog is moving; let go and it settles after ~3 s
//   potentiometer (breathing)        breaths per minute while the dog is in bed
//   photoresistor                    turn the light down = night
//   buttons                          bark, cough, "I noticed something"

#include <WiFi.h>
#include <Wire.h>
#include <PubSubClient.h>
#include "HX711.h"
#include "DHT.h"

// ---------- settings ----------
const char* WIFI_SSID   = "Wokwi-GUEST";
const char* MQTT_HOST   = "broker.hivemq.com";   // public test broker: simulated data only
const int   MQTT_PORT   = 1883;
const char* TOPIC_STATE = "pawlife/coco-demo/state";
const char* TOPIC_EVENT = "pawlife/coco-demo/event";
const int   MINUTES_PER_TICK = 1;                // demo clock: one reading = one minute

// ---------- pins ----------
const int WATER_DT = 4,  WATER_SCK = 5;    // 5 kg load cell, water bowl
const int FOOD_DT  = 6,  FOOD_SCK  = 7;    // 5 kg load cell, food bowl
const int BED_DT   = 15, BED_SCK   = 16;   // 50 kg load cells, bed
const int DHT_PIN  = 17;                   // room climate (SHT40 in the real build)
const int DOOR_PIN = 18;                   // reed switch, front door
const int SDA_PIN  = 8,  SCL_PIN   = 9;    // MPU6050 on the collar (real build: Bluetooth)
const int BREATH_PIN = 1;                  // breathing radar, simulated by a potentiometer
const int DARK_PIN   = 3;                  // light sensor DO: HIGH when it is dark
const int PIR_LIVING = 12, PIR_HALL = 13;  // presence radars (LD2410C in the real build)
const int BARK_BTN = 14, COUGH_BTN = 21;   // sound classifier output (microphone in the real build)
const int NOTE_BTN = 47;                   // observation button for a family member

const float COUNTS_PER_GRAM = 0.42;        // Wokwi HX711: 5 kg -> 0..2100
const float COUNTS_PER_KG   = 420.0;       // Wokwi HX711: 50 kg -> 0..21000
const uint8_t MPU = 0x68;
const float TOO_COLD_C = 10.0;             // senior dogs feel the cold more; rest is comfortable from about 7 °C
const float TOO_HOT_C  = 27.0;             // about the top of the comfortable resting range
const float EMPTY_BOWL_G = 50.0;           // below this the water bowl counts as empty

HX711 water, food, bed;
DHT dht(DHT_PIN, DHT22);
WiFiClient net;
PubSubClient mqtt(net);

// ---------- state ----------
float waterG = 0, foodG = 0, bedKg = 0, tempC = 0, hum = 0;
float waterTodayMl = 0, foodTodayG = 0, dogWeightKg = 0;
bool inBed = false, doorOpen = false, dark = false, breathHigh = false;
int drinks = 0, meals = 0, bedExits = 0, sleepMin = 0, doorOpens = 0;
int activityMin = 0, nightMoves = 0, barks = 0, coughs = 0, notes = 0, breathBpm = 0;
bool pirL = false, pirH = false, barkPrev = false, coughPrev = false, notePrev = false;
const char* lastRoom = "none";
float motion = 0;
int movingHold = 0;
bool tempValid = false;
const char* tempState = "ok";             // "ok", "too_cold", "too_hot"
bool hotNoWater = false;

// a bowl: what it weighed after the last counted change, and the drink / meal in progress
struct Bowl { float ref; float session; int quiet; float prev; };
Bowl waterBowl = {0, 0, 0, 0}, foodBowl = {0, 0, 0, 0};
unsigned long lastTick = 0;
bool first = true;

void publishEvent(const char* type, float value, const char* unit) {
  char msg[160];
  snprintf(msg, sizeof(msg), "{\"type\":\"%s\",\"value\":%.1f,\"unit\":\"%s\",\"ms\":%lu}",
           type, value, unit, millis());
  mqtt.publish(TOPIC_EVENT, msg);
  Serial.printf("event  %-14s %.1f %s\n", type, value, unit);
}

// collar: read the accelerometer over I2C and return how much it changed since the last reading (in g).
// A dog that stops moving reads the same every time, so the change drops to zero whatever the angle.
float lastAx = 0, lastAy = 0, lastAz = 0;
bool firstMotion = true;
float readMotion() {
  Wire.beginTransmission(MPU); Wire.write(0x3B); Wire.endTransmission(false);
  Wire.requestFrom(MPU, (uint8_t)6);
  if (Wire.available() < 6) return 0;
  int16_t ax = (Wire.read() << 8) | Wire.read();
  int16_t ay = (Wire.read() << 8) | Wire.read();
  int16_t az = (Wire.read() << 8) | Wire.read();
  float x = ax / 16384.0, y = ay / 16384.0, z = az / 16384.0;
  float change = firstMotion ? 0 : sqrt(sq(x - lastAx) + sq(y - lastAy) + sq(z - lastAz));
  lastAx = x; lastAy = y; lastAz = z; firstMotion = false;
  return change;
}

void connectWiFi() {
  Serial.print("Wi-Fi");
  WiFi.begin(WIFI_SSID, "", 6);
  while (WiFi.status() != WL_CONNECTED) { delay(250); Serial.print("."); }
  Serial.println(" connected");
}

void connectMQTT() {
  while (!mqtt.connected()) {
    String id = "pawlife-esp32-" + String((uint32_t)esp_random(), HEX);
    Serial.print("MQTT ");
    if (mqtt.connect(id.c_str())) Serial.println("connected");
    else { Serial.printf("failed (%d), retrying\n", mqtt.state()); delay(2000); }
  }
}

// Count what leaves a bowl, even when it goes down slowly in small steps.
// Every drop of at least minStep is added to today's total and to the current drink / meal.
// When the bowl stays still for 3 readings, the drink / meal ends and is reported as one event.
void trackBowl(Bowl &b, float w, float minStep, float refillStep, float &today, int &count,
               const char* doneType, const char* refillType, const char* liftType, const char* unit) {
  if (w - b.prev <= -400) {                               // sudden big drop: bowl lifted or spilled
    publishEvent(liftType, b.prev - w, "g");
    b.ref = w; b.session = 0; b.quiet = 0;
  } else if (b.ref - w >= minStep) {                      // eaten or drunk since the last count
    float step = b.ref - w;
    today += step; b.session += step; b.ref = w; b.quiet = 0;
  } else if (w - b.ref >= refillStep) {                   // filled up
    if (b.session > 0) { count++; publishEvent(doneType, b.session, unit); b.session = 0; }
    publishEvent(refillType, w - b.ref, "g");
    b.ref = w; b.quiet = 0;
  } else {
    if (w > b.ref) b.ref = w;                             // tiny rise: just follow it
    if (b.session > 0 && ++b.quiet >= 3) {                // still for 3 readings: the drink / meal is over
      count++; publishEvent(doneType, b.session, unit); b.session = 0; b.quiet = 0;
    }
  }
  b.prev = w;
}

bool pressed(int pin, bool &prev) {          // true once per press
  bool now = digitalRead(pin) == LOW;
  bool edge = now && !prev; prev = now; return edge;
}

void setup() {
  Serial.begin(115200);
  Serial.println("PawLife Senior · prototype 1 (extended)");

  water.begin(WATER_DT, WATER_SCK); water.set_scale(COUNTS_PER_GRAM);
  food.begin(FOOD_DT, FOOD_SCK);    food.set_scale(COUNTS_PER_GRAM);
  bed.begin(BED_DT, BED_SCK);       bed.set_scale(COUNTS_PER_KG);
  dht.begin();
  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.beginTransmission(MPU); Wire.write(0x6B); Wire.write(0); Wire.endTransmission();  // wake MPU6050
  pinMode(DOOR_PIN, INPUT_PULLUP);
  pinMode(DARK_PIN, INPUT);
  pinMode(PIR_LIVING, INPUT); pinMode(PIR_HALL, INPUT);
  pinMode(BARK_BTN, INPUT_PULLUP); pinMode(COUGH_BTN, INPUT_PULLUP); pinMode(NOTE_BTN, INPUT_PULLUP);

  connectWiFi();
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(1024);
  connectMQTT();
}

void loop() {
  if (!mqtt.connected()) connectMQTT();
  mqtt.loop();

  // buttons are checked every pass so a short press is never missed
  if (pressed(BARK_BTN, barkPrev))   { barks++;  publishEvent("bark", barks, "count"); }
  if (pressed(COUGH_BTN, coughPrev)) { coughs++; publishEvent("cough", coughs, "count"); }
  if (pressed(NOTE_BTN, notePrev))   { notes++;  publishEvent("observation", notes, "count"); }

  if (millis() - lastTick < 1000) { delay(10); return; }
  lastTick = millis();

  // 1 · read every sensor
  waterG = max(0.0f, water.get_units(1));
  foodG  = max(0.0f, food.get_units(1));
  bedKg  = max(0.0f, bed.get_units(1));
  static int tick = 0;
  if (tick++ % 3 == 0) {                               // DHT22 needs 2 s between reads
    float t = dht.readTemperature(), h = dht.readHumidity();
    if (!isnan(t) && !isnan(h)) { tempC = t; hum = h; tempValid = true; }
    else Serial.println("DHT: no reading");
  }
  bool doorNow = digitalRead(DOOR_PIN) == HIGH;
  dark = digitalRead(DARK_PIN) == HIGH;
  motion = readMotion();
  bool pirLNow = digitalRead(PIR_LIVING) == HIGH, pirHNow = digitalRead(PIR_HALL) == HIGH;

  if (first) {
    waterBowl = {waterG, 0, 0, waterG}; foodBowl = {foodG, 0, 0, foodG};
    doorOpen = doorNow; first = false;
  }

  // 2 · turn readings into events
  trackBowl(waterBowl, waterG, 5, 50, waterTodayMl, drinks, "drink", "water_refill", "water_lifted", "ml");
  trackBowl(foodBowl,  foodG,  3, 30, foodTodayG,  meals,  "eat",   "food_refill",  "food_lifted",  "g");

  // room temperature: warn once when it crosses a limit, and once when it is back to normal
  if (tempValid) {
    const char* now = tempC < TOO_COLD_C ? "too_cold" : tempC > TOO_HOT_C ? "too_hot" : "ok";
    if (strcmp(now, tempState) != 0) publishEvent(strcmp(now, "ok") == 0 ? "temp_ok" : now, tempC, "C");
    tempState = now;
    bool hnw = strcmp(now, "too_hot") == 0 && waterG < EMPTY_BOWL_G;
    if (hnw && !hotNoWater) publishEvent("hot_no_water", tempC, "C");
    hotNoWater = hnw;
  }

  bool bedNow = bedKg > 5.0;
  if (bedNow && !inBed)           { dogWeightKg = bedKg; publishEvent("into_bed", bedKg, "kg"); }
  if (!bedNow && inBed)           { bedExits++; publishEvent("left_bed", sleepMin, "min"); }
  inBed = bedNow;
  if (inBed) sleepMin += MINUTES_PER_TICK;

  if (doorNow && !doorOpen)       { doorOpens++; publishEvent("door_open", doorOpens, "count"); }
  if (!doorNow && doorOpen)       { publishEvent("door_closed", 0, ""); }
  doorOpen = doorNow;

  // presence: which room moved last, and movement at night while the dog is out of bed
  if (pirLNow && !pirL) { lastRoom = "living room"; if (dark && !inBed) { nightMoves++; publishEvent("night_move", nightMoves, "count"); } }
  if (pirHNow && !pirH) { lastRoom = "hallway";     if (dark && !inBed) { nightMoves++; publishEvent("night_move", nightMoves, "count"); } }
  pirL = pirLNow; pirH = pirHNow;

  // collar: moving while the reading keeps changing, and for 3 readings after, then still
  if (motion > 0.05) movingHold = 3; else if (movingHold > 0) movingHold--;
  bool moving = movingHold > 0;
  if (moving) activityMin += MINUTES_PER_TICK;

  // breathing: only meaningful while the dog is lying in bed
  breathBpm = inBed ? map(analogRead(BREATH_PIN), 0, 4095, 10, 40) : 0;
  bool high = inBed && breathBpm > 30;
  if (high && !breathHigh) publishEvent("breathing_high", breathBpm, "bpm");
  breathHigh = high;


  // 3 · publish one state message per reading
  char msg[900];
  snprintf(msg, sizeof(msg),
    "{\"water_g\":%.0f,\"food_g\":%.0f,\"bed_kg\":%.1f,\"in_bed\":%s,\"temp_c\":%.1f,\"hum\":%.0f,"
    "\"door_open\":%s,\"water_today_ml\":%.0f,\"food_today_g\":%.0f,\"drinks\":%d,\"meals\":%d,"
    "\"bed_exits\":%d,\"sleep_min\":%d,\"door_opens\":%d,\"dog_kg\":%.1f,"
    "\"dark\":%s,\"room\":\"%s\",\"pir_living\":%s,\"pir_hall\":%s,\"night_moves\":%d,"
    "\"motion_g\":%.2f,\"moving\":%s,\"activity_min\":%d,\"breath_bpm\":%d,\"barks\":%d,\"coughs\":%d,\"notes\":%d,"
    "\"drinking_now_ml\":%.0f,\"eating_now_g\":%.0f,\"temp_valid\":%s,\"temp_state\":\"%s\",\"hot_no_water\":%s}",
    waterG, foodG, bedKg, inBed ? "true" : "false", tempC, hum, doorOpen ? "true" : "false",
    waterTodayMl, foodTodayG, drinks, meals, bedExits, sleepMin, doorOpens, dogWeightKg,
    dark ? "true" : "false", lastRoom, pirLNow ? "true" : "false", pirHNow ? "true" : "false", nightMoves,
    motion, moving ? "true" : "false", activityMin, breathBpm, barks, coughs, notes,
    waterBowl.session, foodBowl.session, tempValid ? "true" : "false", tempState, hotNoWater ? "true" : "false");
  mqtt.publish(TOPIC_STATE, msg);
}

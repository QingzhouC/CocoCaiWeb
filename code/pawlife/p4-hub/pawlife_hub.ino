/*
  PawLife Senior: wired hub prototype (no Wi-Fi)
  ------------------------------------------------
  One ESP32-S3 is the central hub. Every sensor is wired straight to it.
  The hub sends one line of data 50 times a second over the USB cable.
  The p5.js page (hardware/dashboard) reads it in Chrome with Web Serial.

  Pins (GPIO numbers; XIAO ESP32-S3 labels in brackets)
    Heart rate  DFRobot SEN0203, switch set to "A" (analog)  -> GPIO1 (D0)
    Motion PIR  DFRobot SEN0018                              -> GPIO2 (D1)
    Door sensor  Keyes TTP223 touch module (SIG)            -> GPIO4 (D3)
                 tap once = door opens, tap again = door closes
    Temp & humidity  Grove DHT11                             -> GPIO5 (D4)
  All sensors: VCC -> 3V3, GND -> GND (share them on a breadboard).

  Output line (one every 20 ms):
    D,ms,heartRaw,bpm,beats,pir,door,tempC,humidity
    door: 1 = open, 0 = closed      pir: 1 = movement
  TTP223: don't touch it while the board powers up (it calibrates for ~0.5 s).
  Library: "DHT sensor library" by Adafruit (+ "Adafruit Unified Sensor").
  Arduino IDE: Tools > USB CDC On Boot > Enabled (needed for XIAO / native USB).
*/

#include <DHT.h>

const int PIN_HEART = 1;
const int PIN_PIR   = 2;
const int PIN_DOOR  = 4;
const int PIN_DHT   = 5;

DHT dht(PIN_DHT, DHT11);

const uint32_t SAMPLE_MS = 20;      // 50 lines per second
uint32_t lastSample = 0;
uint32_t lastDht = 0;
float tempC = NAN;
float hum = NAN;

// ---- heart beat detection on the analog waveform ----
float envMax = 0, envMin = 4095;    // slowly-decaying envelope
bool above = false;
uint32_t lastBeat = 0;
uint32_t intervals[4] = {0, 0, 0, 0};
int nIntervals = 0, iInterval = 0;
int bpm = 0;
unsigned long beatCount = 0;
const float MIN_AMPLITUDE = 80;     // smaller swings = no finger / no signal

// ---- door: TTP223 touch module, each tap toggles open / closed ----
int touchReading = LOW, touchStable = LOW;
uint32_t touchChangedAt = 0;
int doorOpen = 0;

void setup() {
  Serial.begin(115200);
  pinMode(PIN_PIR, INPUT);
  pinMode(PIN_DOOR, INPUT);         // TTP223 drives the pin: HIGH while touched
  analogReadResolution(12);         // 0..4095
  dht.begin();
  delay(300);
  Serial.println("# PawLife hub ready");
}

void updateHeart(int raw, uint32_t now) {
  // envelope follows peaks quickly and relaxes slowly
  if (raw > envMax) envMax = raw; else envMax -= (envMax - envMin) * 0.01f;
  if (raw < envMin) envMin = raw; else envMin += (envMax - envMin) * 0.01f;
  float amp = envMax - envMin;
  float upper = envMin + 0.6f * amp;
  float lower = envMin + 0.4f * amp;

  if (!above && raw > upper && amp > MIN_AMPLITUDE && now - lastBeat > 300) {
    above = true;
    uint32_t gap = now - lastBeat;
    lastBeat = now;
    beatCount++;
    if (gap < 2000) {               // ignore the first beat after a pause
      intervals[iInterval] = gap;
      iInterval = (iInterval + 1) % 4;
      if (nIntervals < 4) nIntervals++;
      uint32_t sum = 0;
      for (int i = 0; i < nIntervals; i++) sum += intervals[i];
      bpm = (int)(60000UL * nIntervals / sum);
    }
  } else if (above && raw < lower) {
    above = false;
  }
  if (now - lastBeat > 3000) {      // no beat for 3 s = no signal
    bpm = 0;
    nIntervals = 0;
  }
}

void loop() {
  uint32_t now = millis();

  // DHT11 is slow: read it every 2 s
  if (now - lastDht >= 2000) {
    lastDht = now;
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (!isnan(t)) tempC = t;
    if (!isnan(h)) hum = h;
  }

  if (now - lastSample < SAMPLE_MS) return;
  lastSample = now;

  int raw = analogRead(PIN_HEART);
  updateHeart(raw, now);

  int pir = digitalRead(PIN_PIR) == HIGH ? 1 : 0;

  int r = digitalRead(PIN_DOOR);
  if (r != touchReading) { touchReading = r; touchChangedAt = now; }
  if (now - touchChangedAt > 40 && touchStable != touchReading) {
    touchStable = touchReading;
    if (touchStable == HIGH) doorOpen = !doorOpen;   // new tap -> flip the door
  }

  Serial.printf("D,%lu,%d,%d,%lu,%d,%d,%.1f,%.1f\n",
                (unsigned long)now, raw, bpm, beatCount, pir, doorOpen, tempC, hum);
}

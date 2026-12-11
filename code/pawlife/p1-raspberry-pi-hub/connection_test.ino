// PawLife Senior · ESP32 <-> Raspberry Pi connection test
// No sensors needed. The ESP32 joins the home Wi-Fi, connects to Mosquitto on the Pi,
// sends a reading every 2 seconds (with made-up values), and listens for the hub's decision.
// If the serial monitor shows "hub says: ..." the whole loop ESP32 -> Pi -> ESP32 works.
//
// Before uploading, fill in the three settings below.
// Board: your ESP32 board (e.g. "XIAO_ESP32C3"), Serial Monitor at 115200 baud.
// Library: PubSubClient (Library Manager).

#include <WiFi.h>
#include <PubSubClient.h>

// ---------- fill these in ----------
const char* WIFI_SSID     = "YOUR_WIFI_NAME";      // a normal home Wi-Fi or phone hotspot (2.4 GHz)
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* MQTT_HOST     = "192.168.1.50";        // the Pi's address, printed at the end of setup_pi.sh
// ------------------------------------

const char* TOPIC_STATE = "pawlife/coco-demo/state";
const char* TOPIC_TEST  = "pawlife/coco-demo/test";
const char* TOPIC_ALERT = "pawlife/coco-demo/alert";

WiFiClient net;
PubSubClient mqtt(net);
unsigned long lastSend = 0;
int counter = 0;
float waterToday = 0;

void onMessage(char* topic, byte* payload, unsigned int len) {
  String msg; for (unsigned int i = 0; i < len; i++) msg += (char)payload[i];
  int a = msg.indexOf("\"level\": \""), b = msg.indexOf("\"text\": \"");
  String level = a >= 0 ? msg.substring(a + 10, msg.indexOf('"', a + 10)) : "?";
  String text  = b >= 0 ? msg.substring(b + 9,  msg.indexOf('"', b + 9))  : msg;
  Serial.printf("hub says: %s · %s\n", level.c_str(), text.c_str());
}

void connectWiFi() {
  Serial.printf("Wi-Fi: joining %s", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED) {
    delay(300); Serial.print(".");
    if (millis() - start > 20000) { Serial.println("\nWi-Fi: still not connected, check the name/password (and that it is 2.4 GHz)"); start = millis(); }
  }
  Serial.printf("\nWi-Fi: connected, ESP32 address %s\n", WiFi.localIP().toString().c_str());
}

void connectMQTT() {
  while (!mqtt.connected()) {
    Serial.printf("MQTT: connecting to the Pi at %s:1883 ... ", MQTT_HOST);
    String id = "pawlife-esp32-" + String((uint32_t)ESP.getEfuseMac(), HEX);
    if (mqtt.connect(id.c_str())) {
      Serial.println("connected");
      mqtt.subscribe(TOPIC_ALERT);
      mqtt.publish(TOPIC_TEST, "{\"hello\":\"from the ESP32\"}");
    } else {
      Serial.printf("failed (state %d). Is the Pi on, on the same Wi-Fi, and the address right?\n", mqtt.state());
      delay(3000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\nPawLife Senior · ESP32 <-> Raspberry Pi connection test");
  connectWiFi();
  mqtt.setServer(MQTT_HOST, 1883);
  mqtt.setBufferSize(1024);
  mqtt.setCallback(onMessage);
  connectMQTT();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) connectWiFi();
  if (!mqtt.connected()) connectMQTT();
  mqtt.loop();

  if (millis() - lastSend > 2000) {
    lastSend = millis();
    counter++;
    waterToday += random(0, 30);                  // pretend the dog drinks a little now and then
    char msg[400];
    snprintf(msg, sizeof(msg),
      "{\"water_g\":%d,\"food_g\":250,\"bed_kg\":0,\"in_bed\":false,\"temp_c\":%.1f,\"hum\":45,"
      "\"temp_valid\":true,\"door_open\":false,\"water_today_ml\":%.0f,\"drinks\":%d,\"door_opens\":0,"
      "\"bed_exits\":0,\"test_counter\":%d,\"rssi\":%d}",
      800 - (int)waterToday % 700, 21.0 + random(0, 20) / 10.0, waterToday, counter / 5, counter, WiFi.RSSI());
    bool ok = mqtt.publish(TOPIC_STATE, msg);
    Serial.printf("sent #%d to the Pi %s (Wi-Fi signal %d dBm)\n", counter, ok ? "ok" : "FAILED", WiFi.RSSI());
  }
}

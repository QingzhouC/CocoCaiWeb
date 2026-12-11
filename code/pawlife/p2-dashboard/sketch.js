// PawLife Senior · live dashboard (p5.js)
// Listens over MQTT to the Wokwi ESP32. The rules run here for now and will move onto the hub ESP32.
// Interact: switch who is looking (top right) · click a tile to chart it · hover a sensor on the plan.

const BROKER = "wss://broker.hivemq.com:8884/mqtt";
const TOPIC = "pawlife/coco-demo/#";
const DOG = "Milo";

// this dog's normal (prototype values; the hub will learn them from weeks of data)
const DOG_KG = 15;
const NORMAL = { water_ml: DOG_KG * 50, door_opens: 4, bed_exits: 2, night_moves: 1, coughs: 1 };
const BREATHING_LIMIT = 30;
const TOO_COLD_C = 10, TOO_HOT_C = 27, EMPTY_BOWL_G = 50;

let s = null, lastMsg = 0, connected = false;
let hub = null, hubAt = 0;
let events = [], hist = [], doorOpenSince = null;
let role = "carer", metric = "water_today_ml";
let buttons = [], hotspots = [];

const C = { bg: "#fafafa", ink: "#111", muted: "#8c8c8c", line: "#e4e4e4", card: "#fff",
            pink: "#e07a95", hl: "#fbe1e8", orange: "#ee8b5f", blue: "#6f9fd8", green: "#a9c98a",
            brown: "#b98a5e", night: "#e9ecf5", ok: "#5aa469", watch: "#e0b43a", check: "#e07a5f", urgent: "#d94848" };
const LEVEL_COLOR = { normal: C.ok, watch: C.watch, check: C.check, urgent: C.urgent, waiting: C.muted };
const ROLES = [["carer", "main carer"], ["teen", "teenager"], ["child", "child"], ["grand", "grandparent"]];

const LABELS = { drink: "drank", eat: "ate", water_refill: "water bowl refilled", food_refill: "food bowl refilled",
  water_lifted: "water bowl lifted", food_lifted: "food bowl lifted", into_bed: "got into bed",
  left_bed: "left the bed", door_open: "front door opened", door_closed: "front door closed",
  night_move: "moving around at night", breathing_high: "fast breathing at rest", bark: "barked",
  cough: "coughed", observation: "family note added", too_hot: "room too hot", too_cold: "room too cold",
  temp_ok: "room temperature back to normal", hot_no_water: "too hot and no water in the bowl" };

// tiles: label, state key, unit, how "normal" is described, normal value for the chart
const TILES = [
  ["water today", "water_today_ml", "ml", nm => "normal ≈ " + round(nm.water_ml) + " ml", nm => nm.water_ml],
  ["food today", "food_today_g", "g", () => "eaten today", null],
  ["sleep", "sleep_min", "min", () => "1 reading = 1 min", null],
  ["night exits", "bed_exits", "", nm => "normal ≤ " + nm.bed_exits, nm => nm.bed_exits],
  ["trips outside", "door_opens", "", nm => "normal ≤ " + nm.door_opens, nm => nm.door_opens],
  ["weight", "dog_kg", "kg", () => "from the bed", null],
  ["breathing", "breath_bpm", "/min", () => "at rest, raised > 30", () => BREATHING_LIMIT],
  ["activity", "activity_min", "min", () => "from the collar", null],
  ["night movement", "night_moves", "", nm => "normal ≤ " + (nm.night_moves || 1), nm => nm.night_moves || 1],
  ["barks", "barks", "", () => "sound counter", null],
  ["coughs", "coughs", "", () => "sound counter", nm => (nm.coughs || 1) + 2],
  ["family notes", "notes", "", () => "observation button", null]
];

function setup() {
  createCanvas(980, 770);
  textFont("Helvetica");
  const client = mqtt.connect(BROKER, { clientId: "pawlife-p5-" + floor(random(1e6)), reconnectPeriod: 2000 });
  client.on("connect", () => { connected = true; client.subscribe(TOPIC); });
  client.on("close", () => (connected = false));
  client.on("message", (topic, payload) => {
    let d; try { d = JSON.parse(payload.toString()); } catch (e) { return; }
    if (topic.endsWith("/state")) {
      s = d; lastMsg = millis();
      hist.push(d); if (hist.length > 240) hist.shift();
      if (d.door_open) { if (doorOpenSince === null) doorOpenSince = millis(); } else doorOpenSince = null;
    } else if (topic.endsWith("/alert")) {
      hub = d; hubAt = millis();
    } else if (topic.endsWith("/event")) {
      events.unshift(Object.assign({}, d, { at: new Date() })); events = events.slice(0, 9);
    }
  });
}

function normals() { return hub && hub.normal ? Object.assign({}, NORMAL, hub.normal) : NORMAL; }

// ---------- the decision: normal / watch / check / urgent ----------
function assess() {
  if (!s) return { level: "waiting", text: "Waiting for the Wokwi simulation…", signals: [], context: [] };
  const water = NORMAL.water_ml * (1 + 0.03 * max(0, s.temp_c - 22));
  const sg = [];
  if (s.water_today_ml > water * 1.25) sg.push("drinking " + round(s.water_today_ml) + " ml, normal is about " + round(water) + " ml");
  if (s.door_opens > NORMAL.door_opens) sg.push(s.door_opens + " trips outside, normal is " + NORMAL.door_opens);
  if (s.bed_exits > NORMAL.bed_exits) sg.push("left the bed " + s.bed_exits + " times, normal is " + NORMAL.bed_exits);
  if (s.night_moves > NORMAL.night_moves) sg.push("moving around at night " + s.night_moves + " times, normal is " + NORMAL.night_moves);
  if (s.in_bed && s.breath_bpm > BREATHING_LIMIT) sg.push("breathing " + s.breath_bpm + " times a minute at rest, above " + BREATHING_LIMIT);
  if (s.coughs > NORMAL.coughs + 2) sg.push("coughed " + s.coughs + " times today");
  if (doorOpenSince !== null && !s.in_bed && millis() - doorOpenSince > 10000)
    return { level: "urgent", text: "The front door is open and the dog is not in its bed.", signals: [], context: [], kind: "door" };
  const t = s.temp_valid ? s.temp_c : null;
  if (t !== null && t > TOO_HOT_C && s.water_g < EMPTY_BOWL_G)
    return { level: "urgent", text: "Too hot at home (" + round(t) + " °C) and the water bowl is empty. " + DOG + " needs water now.", signals: sg, context: [], kind: "heat" };
  if (t !== null && t > TOO_HOT_C)
    return { level: "check", text: "Too hot at home: " + round(t) + " °C. Make sure " + DOG + " has water and a cool place to lie.", signals: sg, context: [], kind: "heat" };
  if (t !== null && t < TOO_COLD_C)
    return { level: "check", text: "Too cold at home: " + round(t) + " °C. " + DOG + " may need a blanket or the heating on.", signals: sg, context: [], kind: "cold" };
  if (sg.length >= 2) return { level: "check", text: "Several signals agree. It may be worth calling the vet.", signals: sg, context: [] };
  if (sg.length === 1) return { level: "watch", text: "One thing has drifted from normal. Nothing to do yet.", signals: sg, context: [] };
  return { level: "normal", text: "A normal day.", signals: [], context: [] };
}

function draw() {
  background(C.bg);
  buttons = []; hotspots = [];
  const live = s && millis() - lastMsg < 60000;
  noStroke(); fill(C.ink); textSize(22); textStyle(BOLD); textAlign(LEFT, BASELINE);
  text("PawLife Senior", 30, 44);
  textStyle(NORMAL); textSize(13); fill(C.muted);
  text("prototype 2 · Wokwi ESP32-S3 → MQTT → this dashboard", 30, 64);
  fill(live ? C.ok : connected ? C.watch : C.urgent); circle(32, 80, 8);
  fill(C.muted); textSize(11); text(live ? "receiving data" : connected ? "broker connected, waiting for data" : "connecting…", 42, 84);
  drawRoleSwitch(width - 30, 30);

  drawHome(30, 100, 470, 330);
  drawStatus(520, 100, 430, 186);
  drawEvents(520, 300, 430, 130);
  drawTiles(30, 446, 920, 62);
  drawChart(30, 600, 920, 150);
  drawTooltip();
  cursor(buttons.some(b => inside(b)) ? HAND : ARROW);
}

function inside(b) { return mouseX > b.x && mouseX < b.x + b.w && mouseY > b.y && mouseY < b.y + b.h; }
function mousePressed() { buttons.forEach(b => { if (inside(b)) b.go(); }); }

function card(x, y, w, h, title) {
  fill(C.card); stroke(C.line); strokeWeight(1); rect(x, y, w, h, 12);
  noStroke(); fill(C.muted); textSize(12); textAlign(LEFT, BASELINE); text(title, x + 16, y + 24);
}

// ---------- who is looking ----------
function drawRoleSwitch(right, y) {
  textSize(12); let x = right;
  for (let i = ROLES.length - 1; i >= 0; i--) {
    const [key, label] = ROLES[i];
    const w = textWidth(label) + 24; x -= w;
    const on = role === key;
    stroke(on ? C.ink : C.line); fill(on ? C.ink : C.card); rect(x, y, w, 28, 14);
    noStroke(); fill(on ? "#fff" : C.ink); textAlign(CENTER, CENTER); text(label, x + w / 2, y + 14);
    buttons.push({ x: x, y: y, w: w, h: 28, go: () => (role = key) });
    x -= 6;
  }
  noStroke(); fill(C.muted); textAlign(RIGHT, BASELINE); textSize(11);
  text("viewing as", x - 4, y + 18);
  textAlign(LEFT, BASELINE);
}

// ---------- home ----------
function drawHome(x, y, w, h) {
  const st = s || {};
  card(x, y, w, h, st.dark ? "the home · night" : "the home · day");
  const L = x + 20, T = y + 40, R = x + w - 20, B = y + h - 20;
  if (st.dark) { noStroke(); fill(C.night); rect(L, T, R - L, B - T); }
  stroke(C.ink); strokeWeight(3); noFill(); rect(L, T, R - L, B - T);
  line(x + 300, T, x + 300, y + 180);
  line(L, y + 230, x + 180, y + 230); line(x + 240, y + 230, R, y + 230);
  line(x + 300, y + 230, x + 300, B);
  noStroke(); fill(C.muted); textSize(11); textAlign(LEFT, BASELINE);
  text("living room", L + 8, T + 16); text("kitchen", x + 310, T + 16); text("hallway", L + 8, y + 246);

  // sensors on the plan (hover for details)
  sensor(L + 10, T + 30, st.pir_living, "presence radar · living room", "LD2410C", [st.pir_living ? "movement now" : "no movement", "last seen: " + (st.room || "–")]);
  sensor(L + 10, y + 258, st.pir_hall, "presence radar · hallway", "LD2410C", [st.pir_hall ? "movement now" : "no movement", "night movements: " + (st.night_moves || 0)]);
  sensor(R - 12, T + 12, st.dark, "light sensor", "photoresistor", [st.dark ? "dark: night mode" : "light: day mode"]);
  sensor(x + 318, y + 192, st.temp_valid && (st.temp_c > TOO_HOT_C || st.temp_c < TOO_COLD_C), "room climate", "SHT40 (DHT22 in Wokwi)", [nf(st.temp_c || 0, 1, 1) + " °C, " + round(st.hum || 0) + "% humidity", "too cold below " + TOO_COLD_C + " °C, too hot above " + TOO_HOT_C + " °C"]);
  sensor(L + 70, y + 230 + 50, false, "observation button", "button by the front door", ["notes today: " + (st.notes || 0)]);

  // front door
  const dx = x + 340, dy = B;
  strokeWeight(4); stroke(st.door_open ? C.urgent : C.ink);
  if (st.door_open) line(dx, dy, dx + 30, dy - 30); else line(dx, dy, dx + 60, dy);
  sensor(dx + 70, dy - 8, st.door_open, "front door sensor", "MC-38 reed switch", [st.door_open ? "open" : "closed", "trips outside today: " + (st.door_opens || 0)]);
  noStroke(); fill(st.door_open ? C.urgent : C.muted); textAlign(CENTER); textSize(11);
  text(st.door_open ? "door open" : "front door", dx + 30, dy - 36);

  // bed, breathing pulse
  const bx = x + 110, by = y + 135;
  stroke(C.blue); strokeWeight(2); fill(st.in_bed ? C.hl : C.card); ellipse(bx, by, 150, 80);
  if (st.in_bed && st.breath_bpm) {
    const phase = (sin(TWO_PI * (st.breath_bpm / 60) * millis() / 1000) + 1) / 2;
    noFill(); stroke(st.breath_bpm > BREATHING_LIMIT ? C.urgent : C.pink); strokeWeight(2);
    ellipse(bx, by - 4, 52 + phase * 16, 46 + phase * 14);
    noStroke(); fill(st.breath_bpm > BREATHING_LIMIT ? C.urgent : C.ink); textSize(12); textAlign(CENTER);
    text(st.breath_bpm + " breaths / min", bx, by - 48);
  }
  noStroke(); fill(C.muted); textSize(11); textAlign(CENTER);
  text(st.in_bed ? "in bed · " + nf(st.bed_kg || 0, 1, 1) + " kg" : "dog bed, empty", bx, by + 56);
  sensor(bx + 70, by + 30, st.in_bed, "smart bed", "4 × 50 kg load cells + HX711, breathing radar", [st.in_bed ? "in bed, " + nf(st.bed_kg || 0, 1, 1) + " kg" : "empty", "sleep: " + (st.sleep_min || 0) + " min, night exits: " + (st.bed_exits || 0)]);

  // the dog
  let px = x + 230, py = y + 120;
  if (st.in_bed) { px = bx; py = by - 4; }
  else if (st.room === "hallway") { px = x + 150; py = y + 285; }
  drawDog(px, py, !!st.moving, !st.in_bed);
  hotspots.push({ x: px, y: py, r: 22, title: DOG + "'s collar", hw: "XIAO nRF52840 Sense (MPU6050 in Wokwi)",
    lines: [st.moving ? "moving (change " + nf(st.motion_g || 0, 1, 2) + " g)" : "still", "active today: " + (st.activity_min || 0) + " min"] });

  // bowls
  bowl(x + 345, y + 100, st.water_g || 0, 1000, C.blue, "water", "ml");
  bowl(x + 415, y + 100, st.food_g || 0, 400, C.brown, "food", "g");
  hotspots.push({ x: x + 345, y: y + 100, r: 28, title: "water bowl", hw: "5 kg load cell + HX711",
    lines: [round(st.water_g || 0) + " ml in the bowl", "drunk today: " + round(st.water_today_ml || 0) + " ml in " + (st.drinks || 0) + " drinks",
             st.drinking_now_ml > 0 ? "drinking now: " + round(st.drinking_now_ml) + " ml so far" : "not drinking now"] });
  hotspots.push({ x: x + 415, y: y + 100, r: 28, title: "food bowl", hw: "5 kg load cell + HX711",
    lines: [round(st.food_g || 0) + " g in the bowl", "eaten today: " + round(st.food_today_g || 0) + " g in " + (st.meals || 0) + " meals",
             st.eating_now_g > 0 ? "eating now: " + round(st.eating_now_g) + " g so far" : "not eating now"] });
  noStroke(); textAlign(CENTER); textSize(11);
  if (st.drinking_now_ml > 0) { fill(C.blue); text("drinking… " + round(st.drinking_now_ml) + " ml", x + 345, y + 174); }
  if (st.eating_now_g > 0) { fill(C.brown); text("eating… " + round(st.eating_now_g) + " g", x + 415, y + 174); }
  const hot = st.temp_valid && st.temp_c > TOO_HOT_C, cold = st.temp_valid && st.temp_c < TOO_COLD_C;
  textAlign(LEFT); textSize(12); fill(hot ? C.urgent : cold ? C.blue : C.ink);
  text(st.temp_valid ? nf(st.temp_c, 1, 1) + " °C · " + round(st.hum || 0) + "%" : "– °C", x + 330, y + 196);
  if (hot || cold) { textStyle(BOLD); text(hot ? "too hot" : "too cold", x + 330, y + 212); textStyle(NORMAL); }
  if (hot && st.water_g < EMPTY_BOWL_G) { fill(C.urgent); textSize(11); textAlign(CENTER); text("bowl empty!", x + 345, y + 174); }
  textAlign(LEFT);
  fill(C.muted); textSize(10.5); text("hover a dot or the dog for details", L + 4, B + 14);
}

function sensor(cx, cy, on, title, hw, lines) {
  const hover = dist(mouseX, mouseY, cx, cy) < 10;
  noStroke(); fill(on ? C.orange : hover ? C.pink : "#d6d6d6"); circle(cx, cy, hover ? 12 : 9);
  hotspots.push({ x: cx, y: cy, r: 10, title: title, hw: hw, lines: lines });
}

function bowl(cx, cy, amount, full, col, label, unit) {
  const r = 26, level = constrain(amount / full, 0, 1);
  stroke(C.line); strokeWeight(1); fill(C.card); circle(cx, cy, r * 2);
  noStroke(); fill(col); circle(cx, cy, r * 2 * sqrt(level));
  fill(C.ink); textSize(12); textAlign(CENTER); text(round(amount) + " " + unit, cx, cy + r + 18);
  fill(C.muted); textSize(11); text(label, cx, cy + r + 32);
}

function drawDog(cx, cy, moving, label) {
  const wob = moving ? sin(frameCount * 0.4) * 3 : 0;
  push(); translate(cx + wob, cy);
  noStroke(); fill("#c0763b"); ellipse(0, 0, 36, 30);
  ellipse(-15, -8, 12, 20); ellipse(15, -8, 12, 20);
  fill(C.ink); circle(-6, -2, 4); circle(6, -2, 4); circle(0, 5, 5);
  stroke(C.urgent); strokeWeight(3); noFill(); arc(0, 10, 22, 10, 0.3, PI - 0.3);
  pop();
  if (!label) return;
  noStroke(); fill(moving ? C.orange : C.muted); textSize(10.5); textAlign(CENTER);
  text(moving ? "collar: moving" : "collar: still", cx, cy + 30);
}

function drawTooltip() {
  const h = hotspots.find(p => dist(mouseX, mouseY, p.x, p.y) < p.r);
  if (!h) return;
  textSize(12);
  const lines = [h.hw].concat(h.lines);
  const w = max(textWidth(h.title) + 10, ...lines.map(l => textWidth(l))) + 24;
  const bh = 30 + lines.length * 17;
  let tx = mouseX + 14, ty = mouseY + 14;
  if (tx + w > width - 10) tx = mouseX - w - 14;
  if (ty + bh > height - 10) ty = mouseY - bh - 14;
  stroke(C.line); fill(C.card); rect(tx, ty, w, bh, 10);
  noStroke(); fill(C.ink); textStyle(BOLD); textAlign(LEFT, BASELINE); text(h.title, tx + 12, ty + 20); textStyle(NORMAL);
  lines.forEach((l, i) => { fill(i === 0 ? C.pink : C.ink); text(l, tx + 12, ty + 38 + i * 17); });
}

// ---------- the message, worded for whoever is looking ----------
function messageFor(a) {
  const st = s || {};
  const tasks = [];
  if (s && st.water_g < 200) tasks.push("fill " + DOG + "'s water bowl");
  if (s && st.food_g < 50) tasks.push("top up the food bowl");
  if (role === "carer") return a;
  if (role === "teen") {
    if (a.level === "urgent" || a.kind === "heat" || a.kind === "cold")             // safety and comfort reach teens too,
      return Object.assign({}, a, { signals: tasks.length ? ["your job: " + tasks.join(", ")] : [], context: [] });   // health details stay with adults
    const quiet = a.level === "check" ? "Your parents have been told about a change. Nothing to do right now." : "All good at home.";
    return { level: a.level === "check" ? "watch" : a.level, text: quiet,
             signals: tasks.length ? ["your job: " + tasks.join(", ")] : ["no jobs right now"], context: [] };
  }
  if (role === "child") {
    const good = [];
    if (st.drinks) good.push(DOG + " had " + st.drinks + " drinks today");
    if (st.sleep_min) good.push(DOG + " had a good rest");
    if (st.activity_min) good.push(DOG + " played for " + st.activity_min + " minutes");
    let hello = tasks.length ? "Can you help " + DOG + "? Please " + tasks[0] + "." : "Thank you for looking after " + DOG + "!";
    if (a.kind === "heat") hello = "It's very warm today. Can you ask a grown-up to give " + DOG + " fresh water?";
    if (a.kind === "cold") hello = "It's chilly today! Maybe " + DOG + " would like a blanket.";
    return { level: "normal", text: hello,
             signals: good.slice(0, 3), context: [], child: true };
  }
  // grandparent: plain words, big text, how to add a note
  const plain = { normal: "Everything looks normal today.", watch: "Something small has changed. No need to do anything.",
                  check: "Some things have changed. The family has been told.", urgent: "The front door is open and " + DOG + " may be outside.", waiting: "Waiting for the home to connect." };
  const said = (a.kind === "heat" || a.kind === "cold" || a.kind === "door") ? a.text : plain[a.level];
  return { level: a.level, text: said, signals: [], context: ["noticed something? press the green button by the door (" + (st.notes || 0) + " today)"], big: true };
}

function drawStatus(x, y, w, h) {
  const fromHub = hub && millis() - hubAt < 120000;
  const a = messageFor(fromHub ? hub : assess());
  card(x, y, w, h, "today · " + ROLES.find(r => r[0] === role)[1] + " view");
  noStroke(); fill(fromHub ? C.ok : C.muted); textSize(11); textAlign(RIGHT, BASELINE);
  text(fromHub ? "decided by the hub" : "rules running in the dashboard", x + w - 16, y + 24);
  const pill = a.child ? "hello!" : a.level;
  fill(a.child ? C.pink : LEVEL_COLOR[a.level] || C.muted); rect(x + 16, y + 38, 92, 28, 14);
  fill("#fff"); textSize(13); textStyle(BOLD); textAlign(CENTER, CENTER); text(pill, x + 62, y + 52);
  textStyle(NORMAL); fill(C.ink); textAlign(LEFT, TOP); textSize(a.big ? 20 : 14);
  text(a.text, x + 120, y + 40, w - 136, a.big ? 80 : 44);
  textSize(a.big ? 15 : 12); let ly = y + (a.big ? 128 : 84);
  fill(C.ink); (a.signals || []).slice(0, 3).forEach(t => { text("· " + t, x + 16, ly, w - 32); ly += a.big ? 22 : 18; });
  fill(C.muted); (a.context || []).slice(0, 2).forEach(t => { text("· " + t, x + 16, ly, w - 32); ly += a.big ? 22 : 18; });
  textAlign(LEFT, BASELINE);
}

function drawEvents(x, y, w, h) {
  card(x, y, w, h, "what just happened");
  textSize(12); textAlign(LEFT, BASELINE);
  const hidden = ["breathing_high", "cough", "night_move", "hot_no_water"];
  const list = role === "child" ? events.filter(e => !hidden.includes(e.type)) : events;
  if (!list.length) { fill(C.muted); text("Move a slider, press a button or flip the door in Wokwi.", x + 16, y + 50); return; }
  list.slice(0, 5).forEach((e, i) => {
    const t = e.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const withValue = ["drink", "eat", "water_refill", "food_refill", "breathing_high"].includes(e.type);
    const v = e.unit === "C" ? " " + round(e.value) + " °C" : withValue ? " " + round(e.value) + " " + e.unit : "";
    fill(C.muted); text(t, x + 16, y + 48 + i * 17);
    fill(C.ink); text((LABELS[e.type] || e.type) + v, x + 90, y + 48 + i * 17);
  });
}

// ---------- numbers (click a tile to chart it) ----------
function drawTiles(x, y, w, h) {
  const st = s || {}, nm = normals();
  const tw = (w - 5 * 12) / 6;
  TILES.forEach((t, i) => {
    const [label, key, unit, note] = t;
    const tx = x + (i % 6) * (tw + 12), ty = y + floor(i / 6) * (h + 10);
    const on = metric === key, b = { x: tx, y: ty, w: tw, h: h, go: () => (metric = key) };
    const hover = inside(b);
    let v = st[key];
    if (key === "breath_bpm" && !st.in_bed) v = null;
    if (key === "dog_kg" && !v) v = null;
    const shown = v === null || v === undefined ? "–" : (key === "dog_kg" ? nf(v, 1, 1) : round(v)) + (unit ? " " + unit : "");
    fill(on ? C.hl : C.card); stroke(on ? C.pink : hover ? C.muted : C.line); strokeWeight(on ? 1.5 : 1); rect(tx, ty, tw, h, 12); noStroke();
    fill(C.muted); textSize(11); textAlign(LEFT, BASELINE); text(label, tx + 14, ty + 19);
    fill(C.ink); textSize(19); textStyle(BOLD); text(shown, tx + 14, ty + 43); textStyle(NORMAL);
    fill(C.muted); textSize(10.5); text(note(nm), tx + 14, ty + 57);
    buttons.push(b);
  });
}

function drawChart(x, y, w, h) {
  const t = TILES.find(t => t[1] === metric);
  card(x, y, w, h, t[0] + " over the last " + hist.length + " readings · click another tile to change");
  const px = x + 50, py = y + 40, pw = w - 80, ph = h - 60;
  const vals = hist.map(d => (metric === "breath_bpm" && !d.in_bed) ? null : (d[metric] || 0));
  const normal = t[4] ? t[4](normals()) : null;
  const maxV = max(1, normal ? normal * 1.4 : 0, ...vals.filter(v => v !== null)) * 1.1;
  stroke(C.line); strokeWeight(1);
  for (let i = 0; i <= 4; i++) {
    const v = maxV * i / 4, yy = py + ph - (v / maxV) * ph; line(px, yy, px + pw, yy);
    noStroke(); fill(C.muted); textSize(10.5); textAlign(RIGHT, CENTER); text(round(v), px - 8, yy); stroke(C.line);
  }
  if (normal) {
    const yy = py + ph - (normal / maxV) * ph;
    stroke(C.pink); strokeWeight(1); drawingContext.setLineDash([5, 4]); line(px, yy, px + pw, yy); drawingContext.setLineDash([]);
    noStroke(); fill(C.pink); textSize(10.5); textAlign(RIGHT, BASELINE); text(metric === "breath_bpm" ? "raised above" : "normal", px + pw, yy - 4);
  }
  noFill(); stroke(C.blue); strokeWeight(2);
  let drawing = false;
  vals.forEach((v, i) => {
    const xx = px + (vals.length > 1 ? i / (vals.length - 1) : 0) * pw;
    if (v === null) { if (drawing) { endShape(); drawing = false; } return; }
    if (!drawing) { beginShape(); drawing = true; }
    vertex(xx, py + ph - (v / maxV) * ph);
  });
  if (drawing) endShape();
  if (!hist.length) { noStroke(); fill(C.muted); textSize(12); textAlign(CENTER, CENTER); text("no data yet", x + w / 2, y + h / 2); }
  textAlign(LEFT, BASELINE);
}

// PawLife Senior: live hub dashboard (no Wi-Fi)
// The ESP32-S3 hub sends "D,ms,heartRaw,bpm,beats,pir,door,tempC,hum" 50x a second over USB.
// Chrome / Edge read it with Web Serial. "Demo data" makes fake data if the board is not here.
// Demo keys: O = door open/close, M = movement, H = heat the room, F = finger off/on the heart sensor.

const CFG = {
  DOOR_OPEN_WARN_S: 20,   // door open this long with no movement -> warning
  TEMP_COLD: 16,          // at or below -> cold warning
  HR_HIGH_HOLD_S: 8,      // heart rate above the slider for this long -> warning
  STALE_MS: 1500,         // no data for this long -> "check cable"
};

const VW = 1280, VH = 680;              // virtual canvas; scaled to fit the window
let sc = 1, ox = 0, oy = 0;

const C = {
  bg: '#F6F3EE', card: '#FFFFFF', ink: '#1F2A33', muted: '#6B7680', line: '#E3DED6',
  rust: '#B4532A', rustSoft: '#F6E3DA', blue: '#4F7FA8', blueSoft: '#DCE9F3', green: '#2F8F5B',
  wood: '#E9DFD0', dog: '#B98A5E', dogDark: '#7A5636',
};

const HEART_N = 250;                    // 5 s of waveform at 50 Hz
const S = {
  source: 'none',                       // 'serial' | 'demo' | 'none'
  heart: [], bpm: 0, lastBeats: -1, beatFlash: 0,
  pir: 0, door: 0, temp: NaN, hum: NaN,
  tempHist: [], lastEnvPush: 0,
  timeline: [], lastTl: 0,
  pktTimes: [], lastPacket: 0, total: 0,
  doorOpenedAt: 0, escape: false, escapeAt: 0, hrHighSince: 0,
  log: [], prev: { door: null, pir: null, signal: null, keys: '' },
  doorAngle: 0, hubBlink: 0,
};

let packets = [];
let port = null, reader = null;
let hotSlider, hrSlider, statusEl, connectBtn, demoBtn;
let demo = { acc: 0, phase: 0, bpm: 78, beats: 0, door: 0, pirUntil: 0, nextMotion: 0, heatOn: false, heat: 0, noFinger: false };
let alerts = [];

// wires from each sensor to the hub (virtual coordinates)
const WIRES = {
  pir:   [[150, 262], [215, 262], [215, 318], [295, 318]],
  door:  [[118, 392], [250, 392], [250, 348], [295, 348]],
  temp:  [[360, 128], [360, 298]],
  heart: [[488, 452], [488, 333], [425, 333]],
  usb:   [[360, 362], [360, 598]],
};

// ---------------------------------------------------------------- setup / draw
function setup() {
  const st = document.getElementById('stage');
  const cnv = createCanvas(st.clientWidth, st.clientHeight);
  cnv.parent('stage');
  fitView();
  textFont('Helvetica');

  hotSlider = document.getElementById('hot');
  hrSlider = document.getElementById('hr');
  statusEl = document.getElementById('status');
  connectBtn = document.getElementById('connect');
  demoBtn = document.getElementById('demo');
  hotSlider.oninput = () => document.getElementById('hotv').textContent = hotSlider.value;
  hrSlider.oninput = () => document.getElementById('hrv').textContent = hrSlider.value;
  connectBtn.onclick = connectSerial;
  demoBtn.onclick = toggleDemo;
  if (!('serial' in navigator)) {
    connectBtn.disabled = true;
    setStatus('No Web Serial here: open this page in Chrome or Edge', 'stale');
  }
  addLog('Dashboard ready. Plug in the hub and press Connect.', 'info');
}

function windowResized() {
  const st = document.getElementById('stage');
  resizeCanvas(st.clientWidth, st.clientHeight);
  fitView();
}

function fitView() {
  sc = min(width / VW, height / VH);
  ox = (width - VW * sc) / 2;
  oy = (height - VH * sc) / 2;
}

function draw() {
  const now = millis();
  if (S.source === 'demo') runDemo(deltaTime);

  recordHistory(now);
  alerts = evalRules(now);
  logTransitions(now);
  if (frameCount % 6 === 0) updateStatus(now);

  background(C.bg);
  push();
  translate(ox, oy);
  scale(sc);
  drawBanner(now);
  drawMap(now);
  drawHeartCard(now);
  drawEnvCard();
  drawDoorCard(now);
  drawLogCard();
  pop();

  S.beatFlash = max(0, S.beatFlash - deltaTime / 350);
  S.hubBlink = max(0, S.hubBlink - deltaTime / 120);
}

// ---------------------------------------------------------------- data in
function ingest(d) {
  const now = millis();
  S.lastPacket = now;
  S.total++;
  S.pktTimes.push(now);
  while (S.pktTimes.length && now - S.pktTimes[0] > 1000) S.pktTimes.shift();

  S.heart.push(d.raw);
  if (S.heart.length > HEART_N) S.heart.shift();
  S.bpm = d.bpm;
  if (S.lastBeats >= 0 && d.beats !== S.lastBeats && d.bpm > 0) { S.beatFlash = 1; spawn('heart'); }
  S.lastBeats = d.beats;

  if (d.pir !== S.pir) spawn('pir');
  if (d.door !== S.door) spawn('door');
  S.pir = d.pir;
  S.door = d.door;
  if (!isNaN(d.temp)) { if (d.temp !== S.temp) spawn('temp'); S.temp = d.temp; }
  if (!isNaN(d.hum)) S.hum = d.hum;

  if (S.total % 10 === 0) spawn('heart');
  if (S.total % 5 === 0) spawn('usb');
  if (S.total % 50 === 0) { spawn('pir'); spawn('door'); spawn('temp'); }
  S.hubBlink = 1;
}

function handleLine(line) {
  if (line.startsWith('#')) { addLog('Hub: ' + line.slice(1).trim(), 'info'); return; }
  if (!line.startsWith('D,')) return;
  const p = line.split(',');
  if (p.length < 9) return;
  const d = {
    raw: Number(p[2]), bpm: Number(p[3]), beats: Number(p[4]),
    pir: Number(p[5]), door: Number(p[6]), temp: parseFloat(p[7]), hum: parseFloat(p[8]),
  };
  if (isNaN(d.raw)) return;
  ingest(d);
}

async function connectSerial() {
  if (!('serial' in navigator)) return;
  try {
    port = await navigator.serial.requestPort();
  } catch (e) {
    addLog('No port chosen. Is the board plugged in with a data USB cable?', 'warn');
    setStatus('No port chosen', 'stale');
    return;
  }
  try {
    await port.open({ baudRate: 115200 });
  } catch (e) {
    addLog('Port busy: close the Arduino Serial Monitor, then Connect again', 'urgent');
    setStatus('Port busy: close Arduino Serial Monitor', 'stale');
    return;
  }
  S.source = 'serial';
  S.lastPacket = millis();
  connectBtn.disabled = true;
  demoBtn.disabled = true;
  addLog('Hub connected over USB', 'info');

  const decoder = new TextDecoderStream();
  port.readable.pipeTo(decoder.writable).catch(() => {});
  reader = decoder.readable.getReader();
  let buf = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        handleLine(buf.slice(0, i).trim());
        buf = buf.slice(i + 1);
      }
      if (buf.length > 4000) buf = '';
    }
  } catch (e) {
    addLog('Hub disconnected: check the USB cable', 'urgent');
  }
  S.source = 'none';
  connectBtn.disabled = false;
  demoBtn.disabled = false;
}

function toggleDemo() {
  if (S.source === 'serial') return;
  if (S.source === 'demo') {
    S.source = 'none';
    demoBtn.textContent = 'Demo data';
    addLog('Demo data stopped', 'info');
  } else {
    S.source = 'demo';
    demo.nextMotion = millis() + 12000;
    demoBtn.textContent = 'Stop demo';
    addLog('Demo data started (keys: O door, M motion, H heat, F finger)', 'info');
  }
}

// ---------------------------------------------------------------- demo data
function runDemo(dt) {
  demo.acc += min(dt, 200);
  while (demo.acc >= 20) { demo.acc -= 20; demoSample(); }
}

function demoSample() {
  const now = millis();
  demo.phase += (demo.bpm / 60) * 0.02;
  if (demo.phase >= 1) {
    demo.phase -= 1;
    if (!demo.noFinger) demo.beats++;
    demo.bpm = constrain(demo.bpm + random(-2, 2), 66, 92);
  }
  const ph = demo.phase;
  let raw = 1900 + 700 * Math.exp(-Math.pow((ph - 0.12) / 0.05, 2))
                 + 220 * Math.exp(-Math.pow((ph - 0.38) / 0.08, 2)) + random(-25, 25);
  if (demo.noFinger) raw = 600 + random(-8, 8);

  if (now > demo.nextMotion) { demo.pirUntil = now + 2500; demo.nextMotion = now + random(20000, 40000); }
  demo.heat = demo.heatOn ? min(demo.heat + 0.006, 9) : max(demo.heat - 0.003, 0);
  const temp = Math.round((21.5 + demo.heat + 0.3 * Math.sin(now / 20000)) * 10) / 10;

  ingest({
    raw, bpm: demo.noFinger ? 0 : Math.round(demo.bpm), beats: demo.beats,
    pir: now < demo.pirUntil ? 1 : 0, door: demo.door,
    temp, hum: Math.round(45 + demo.heat * 0.8),
  });
}

function keyPressed() {
  if (key === ' ') { clearEscape(); return false; }
  if (S.source !== 'demo') return;
  const k = key.toLowerCase();
  if (k === 'o') demo.door = demo.door ? 0 : 1;
  if (k === 'm') demo.pirUntil = millis() + 3000;
  if (k === 'h') demo.heatOn = !demo.heatOn;
  if (k === 'f') demo.noFinger = !demo.noFinger;
}

function mousePressed() {
  const vx = (mouseX - ox) / sc, vy = (mouseY - oy) / sc;
  if (S.escape && vx > 20 && vx < 1260 && vy > 14 && vy < 66) clearEscape();
}

function clearEscape() {
  if (!S.escape) return;
  S.escape = false;
  addLog('Checked: Milo is home. Alert cleared.', 'info');
}

// ---------------------------------------------------------------- rules
function evalRules(now) {
  if (S.source === 'none' && now - S.lastPacket > CFG.STALE_MS) return [];
  const hot = Number(hotSlider.value), hrHigh = Number(hrSlider.value);

  if (S.door) { if (!S.doorOpenedAt) S.doorOpenedAt = now; } else S.doorOpenedAt = 0;

  // Rule 1: door open + movement at the door = Milo may have gone out
  if (S.door && S.pir && !S.escape) {
    S.escape = true;
    S.escapeAt = now;
  }
  if (S.bpm > hrHigh) { if (!S.hrHighSince) S.hrHighSince = now; } else S.hrHighSince = 0;

  const out = [];
  if (S.escape) {
    out.push({
      key: 'escape', level: 'urgent', title: 'Milo may have gone out',
      body: S.door ? 'Front door is open and something moved at the door. Click here once you have checked.'
                   : 'Door is closed again. Check Milo is inside, then click here.',
    });
  }
  if (S.door && !S.escape && now - S.doorOpenedAt > CFG.DOOR_OPEN_WARN_S * 1000) {
    out.push({ key: 'door', level: 'warn', title: 'Front door left open',
      body: 'Open for ' + floor((now - S.doorOpenedAt) / 1000) + ' s' });
  }
  if (!isNaN(S.temp) && S.temp >= hot) {
    out.push({ key: 'hot', level: 'warn', title: 'Room is getting hot',
      body: S.temp.toFixed(1) + ' °C: check Milo has water and shade' });
  }
  if (!isNaN(S.temp) && S.temp <= CFG.TEMP_COLD) {
    out.push({ key: 'cold', level: 'warn', title: 'Room is cold',
      body: S.temp.toFixed(1) + ' °C: older dogs feel the cold more' });
  }
  if (S.hrHighSince && now - S.hrHighSince > CFG.HR_HIGH_HOLD_S * 1000) {
    out.push({ key: 'hr', level: 'warn', title: 'Heart rate higher than usual',
      body: S.bpm + ' bpm for more than ' + CFG.HR_HIGH_HOLD_S + ' s while resting' });
  }
  return out;
}

function logTransitions(now) {
  if (S.source === 'none' && now - S.lastPacket > CFG.STALE_MS) return;
  if (S.prev.door !== null && S.door !== S.prev.door) addLog(S.door ? 'Door opened' : 'Door closed', 'info');
  if (S.prev.pir !== null && S.pir !== S.prev.pir && S.pir) addLog('Movement at the door', 'info');
  const signal = S.bpm > 0;
  if (S.prev.signal !== null && signal !== S.prev.signal) {
    addLog(signal ? 'Heart signal found' : 'Heart signal lost (sensor not touching)', 'info');
  }
  const keys = alerts.map(a => a.key).join(',');
  for (const a of alerts) {
    if (!S.prev.keys.split(',').includes(a.key)) addLog((a.level === 'urgent' ? 'ALERT: ' : 'Notice: ') + a.title, a.level);
  }
  S.prev = { door: S.door, pir: S.pir, signal, keys };
}

function addLog(text, level) {
  const d = new Date();
  const t = nf(d.getHours(), 2) + ':' + nf(d.getMinutes(), 2) + ':' + nf(d.getSeconds(), 2);
  S.log.unshift({ t, text, level });
  if (S.log.length > 7) S.log.pop();
}

function recordHistory(now) {
  const receiving = now - S.lastPacket < CFG.STALE_MS && S.source !== 'none';
  if (now - S.lastTl > 250) {
    S.lastTl = now;
    S.timeline.push({ door: receiving ? S.door : -1, pir: receiving ? S.pir : -1 });
    if (S.timeline.length > 240) S.timeline.shift();
  }
  if (now - S.lastEnvPush > 2000 && receiving && !isNaN(S.temp)) {
    S.lastEnvPush = now;
    S.tempHist.push(S.temp);
    if (S.tempHist.length > 120) S.tempHist.shift();
  }
}

function updateStatus(now) {
  if (!('serial' in navigator) && S.source !== 'demo') return;
  const rate = S.pktTimes.length;
  const age = now - S.lastPacket;
  if (S.source === 'serial') {
    if (age > CFG.STALE_MS) setStatus(S.total === 0
      ? 'Connected, but no data: set USB CDC On Boot = Enabled and re-upload'
      : 'No data for ' + (age / 1000).toFixed(0) + ' s: check cable / board', 'stale');
    else setStatus('● LIVE · ' + rate + ' readings/s · ' + S.total.toLocaleString() + ' received', 'live');
  } else if (S.source === 'demo') {
    setStatus('● DEMO DATA · ' + rate + ' readings/s (not the real sensors)', 'demo');
  } else {
    setStatus('Not connected', 'off');
  }
}

function setStatus(text, cls) {
  if (statusEl.textContent !== text) statusEl.textContent = text;
  statusEl.className = 'pill ' + cls;
}

// ---------------------------------------------------------------- packets on wires
function spawn(wire) {
  packets.push({ wire, p: 0 });
  if (packets.length > 120) packets.shift();
}

function wirePoint(pts, f) {
  let total = 0;
  const segs = [];
  for (let i = 1; i < pts.length; i++) {
    const l = dist(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    segs.push(l);
    total += l;
  }
  let d = f * total;
  for (let i = 0; i < segs.length; i++) {
    if (d <= segs[i]) {
      const t = d / segs[i];
      return [lerp(pts[i][0], pts[i + 1][0], t), lerp(pts[i][1], pts[i + 1][1], t)];
    }
    d -= segs[i];
  }
  return pts[pts.length - 1];
}

// ---------------------------------------------------------------- drawing helpers
function card(x, y, w, h, title) {
  noStroke();
  fill(C.card);
  rect(x, y, w, h, 14);
  stroke(C.line);
  noFill();
  rect(x, y, w, h, 14);
  noStroke();
  fill(C.muted);
  textSize(13);
  textStyle(BOLD);
  textAlign(LEFT, TOP);
  text(title.toUpperCase(), x + 18, y + 14);
  textStyle(NORMAL);
}

function chip(x, y, label, on, onColor) {
  textSize(14);
  textStyle(BOLD);
  const w = textWidth(label) + 26;
  noStroke();
  fill(on ? onColor : C.blueSoft);
  rect(x, y, w, 28, 14);
  fill(on ? '#fff' : C.ink);
  textAlign(CENTER, CENTER);
  text(label, x + w / 2, y + 14);
  textStyle(NORMAL);
  return w;
}

function receivingNow() {
  return S.source !== 'none' && millis() - S.lastPacket < CFG.STALE_MS;
}

// ---------------------------------------------------------------- banner
function drawBanner(now) {
  const x = 20, y = 14, w = 1240, h = 52;
  noStroke();
  if (alerts.length) {
    const a = alerts[0];
    const urgent = a.level === 'urgent';
    const pulse = urgent ? 0.75 + 0.25 * sin(now / 180) : 1;
    fill(urgent ? color(180, 83, 42, 255 * pulse) : color(C.rustSoft));
    rect(x, y, w, h, 12);
    fill(urgent ? '#fff' : C.rust);
    textAlign(LEFT, CENTER);
    textSize(20);
    textStyle(BOLD);
    text((urgent ? '⚠  ' : '●  ') + a.title, x + 20, y + h / 2);
    const tw = textWidth((urgent ? '⚠  ' : '●  ') + a.title);
    textStyle(NORMAL);
    textSize(15);
    text(a.body, x + 40 + tw, y + h / 2);
    if (alerts.length > 1) {
      textAlign(RIGHT, CENTER);
      text('+' + (alerts.length - 1) + ' more', x + w - 20, y + h / 2);
    }
  } else {
    fill(C.blueSoft);
    rect(x, y, w, h, 12);
    fill(C.ink);
    textAlign(LEFT, CENTER);
    textSize(18);
    const msg = receivingNow() ? 'All as usual · the hub is listening to every sensor'
                               : (S.source === 'serial' ? 'Waiting for data from the hub…' : 'Not connected · press "Connect hub (USB)" or "Demo data"');
    text('●  ' + msg, x + 20, y + h / 2);
  }
}

// ---------------------------------------------------------------- room map
function drawMap(now) {
  card(20, 80, 600, 586, 'Home map · wired sensors → ESP32-S3 hub');
  const live = receivingNow();

  // outside strip + room
  noStroke();
  fill('#EFEBE4');
  rect(34, 110, 76, 440, 8);
  fill(C.muted);
  textSize(11);
  textAlign(CENTER, CENTER);
  push();
  translate(72, 200);
  rotate(-HALF_PI);
  text('OUTSIDE', 0, 0);
  pop();
  stroke(C.ink);
  strokeWeight(4);
  noFill();
  line(110, 110, 600, 110);
  line(600, 110, 600, 550);
  line(600, 550, 110, 550);
  line(110, 550, 110, 392);
  line(110, 300, 110, 110);

  // door leaf
  const target = S.door ? 1 : 0;
  S.doorAngle = lerp(S.doorAngle, target, 0.15);
  const a = S.doorAngle * radians(55);
  const hx = 110, hy = 300, L = 92;
  stroke(S.door ? C.rust : C.ink);
  strokeWeight(5);
  line(hx, hy, hx - L * sin(a), hy + L * cos(a));
  strokeWeight(1);

  // door touch sensor
  noStroke();
  fill(S.door ? C.rust : '#B9B4AA');
  rect(104, 386, 12, 12, 2);
  fill(C.muted);
  textSize(11);
  textAlign(LEFT, CENTER);
  text('Door sensor (touch: tap = open / close)', 124, 406);

  // PIR cone
  const pirOn = live && S.pir;
  noStroke();
  fill(pirOn ? color(180, 83, 42, 70 + 40 * sin(now / 120)) : color(79, 127, 168, 28));
  arc(130, 262, 300, 300, radians(15), radians(100), PIE);
  fill(pirOn ? C.rust : C.ink);
  rect(118, 254, 24, 16, 4);
  fill(C.muted);
  textAlign(LEFT, CENTER);
  text('Motion (PIR)', 124, 240);

  // temp sensor
  fill(C.ink);
  rect(346, 112, 28, 16, 3);
  fill(C.muted);
  textAlign(LEFT, CENTER);
  text('Temp & humidity', 382, 132);
  fill(C.ink);
  textSize(13);
  textStyle(BOLD);
  text(isNaN(S.temp) ? '-- °C' : S.temp.toFixed(1) + ' °C', 382, 150);
  textStyle(NORMAL);

  // bed + Milo
  noStroke();
  fill(C.wood);
  ellipse(500, 478, 170, 100);
  fill('#F3ECE1');
  ellipse(500, 478, 136, 74);
  fill(C.dog);
  ellipse(510, 482, 92, 46);
  ellipse(460, 470, 40, 34);
  fill(C.dogDark);
  ellipse(448, 458, 14, 22);
  ellipse(470, 456, 14, 20);
  // collar + heart sensor
  const ring = S.beatFlash;
  if (live && S.bpm > 0) {
    noFill();
    stroke(180, 83, 42, 200 * ring);
    strokeWeight(2);
    circle(488, 470, 14 + 30 * (1 - ring));
    strokeWeight(1);
  }
  noStroke();
  fill(live && S.bpm > 0 ? C.rust : C.ink);
  circle(488, 470, 12);
  fill(C.muted);
  textSize(11);
  textAlign(CENTER, TOP);
  text('Bed · heart sensor on collar', 500, 532);
  textAlign(LEFT, CENTER);
  text('Milo', 540, 450);

  // wires
  for (const k in WIRES) {
    const pts = WIRES[k];
    stroke(k === 'usb' ? '#9AA3AB' : '#C9C2B6');
    strokeWeight(k === 'usb' ? 3 : 2);
    noFill();
    beginShape();
    for (const p of pts) vertex(p[0], p[1]);
    endShape();
  }
  strokeWeight(1);

  // data packets travelling to the hub
  noStroke();
  for (const pk of packets) {
    pk.p += deltaTime / 650;
    const [px, py] = wirePoint(WIRES[pk.wire], pk.p);
    const hot = (pk.wire === 'pir' && S.pir) || (pk.wire === 'door' && S.door);
    fill(hot ? C.rust : C.blue);
    circle(px, py, pk.wire === 'usb' ? 7 : 8);
  }
  packets = packets.filter(pk => pk.p < 1);

  // hub
  fill(C.ink);
  rect(295, 298, 130, 64, 10);
  fill(255);
  textAlign(CENTER, CENTER);
  textSize(14);
  textStyle(BOLD);
  text('ESP32-S3', 360, 320);
  textStyle(NORMAL);
  textSize(11);
  text('central hub', 360, 340);
  fill(live ? lerpColor(color('#1E5E3D'), color('#57E39A'), S.hubBlink) : color('#555'));
  circle(410, 310, 8);

  // laptop
  fill('#fff');
  stroke(C.ink);
  rect(300, 598, 120, 46, 6);
  noStroke();
  fill(C.ink);
  textSize(11);
  text('Laptop · this page', 360, 614);
  fill(C.muted);
  text('USB cable, no Wi-Fi', 360, 630);
}

// ---------------------------------------------------------------- heart
function drawHeartCard(now) {
  const x = 640, y = 80, w = 620, h = 196;
  card(x, y, w, h, 'Heart · collar sensor (finger as stand-in)');
  const live = receivingNow();
  const gx = x + 18, gy = y + 42, gw = 380, gh = 138;
  noStroke();
  fill('#FAF8F5');
  rect(gx, gy, gw, gh, 8);

  if (S.heart.length > 2) {
    let lo = Infinity, hi = -Infinity;
    for (const v of S.heart) { lo = min(lo, v); hi = max(hi, v); }
    if (hi - lo < 60) { const m = (hi + lo) / 2; lo = m - 30; hi = m + 30; }
    stroke(live && S.bpm > 0 ? C.rust : '#A9A39A');
    strokeWeight(2);
    noFill();
    beginShape();
    for (let i = 0; i < S.heart.length; i++) {
      const px = gx + (i / (HEART_N - 1)) * gw;
      const py = gy + gh - 10 - ((S.heart[i] - lo) / (hi - lo)) * (gh - 20);
      vertex(px, py);
    }
    endShape();
    strokeWeight(1);
  }
  noStroke();
  fill(C.muted);
  textSize(11);
  textAlign(RIGHT, TOP);
  text('raw signal · last 5 s · 50 readings per second', x + w - 18, y + 14);

  // bpm
  const bx = x + 430;
  const s = 1 + 0.25 * S.beatFlash;
  push();
  translate(bx + 22, y + 82);
  scale(s);
  noStroke();
  fill(live && S.bpm > 0 ? C.rust : '#C9C2B6');
  drawHeartShape(0, 0, 30);
  pop();
  fill(C.ink);
  textAlign(LEFT, BASELINE);
  textSize(54);
  textStyle(BOLD);
  const bpmText = live && S.bpm > 0 ? String(S.bpm) : '--';
  text(bpmText, bx + 50, y + 104);
  const bpmW = textWidth(bpmText);
  textStyle(NORMAL);
  textSize(16);
  fill(C.muted);
  text('bpm', bx + 58 + bpmW, y + 104);
  textSize(13);
  textAlign(LEFT, TOP);
  let note;
  if (!live) note = 'No data yet';
  else if (S.bpm === 0) note = 'No signal: rest a finger\non the sensor';
  else if (S.bpm > Number(hrSlider.value)) note = 'Higher than usual';
  else note = 'Resting · as usual';
  fill(S.bpm > Number(hrSlider.value) ? C.rust : C.ink);
  text(note, bx, y + 128);
}

function drawHeartShape(cx, cy, r) {
  beginShape();
  for (let t = 0; t < TWO_PI; t += 0.1) {
    const hx = 16 * pow(sin(t), 3);
    const hy = -(13 * cos(t) - 5 * cos(2 * t) - 2 * cos(3 * t) - cos(4 * t));
    vertex(cx + hx * r / 17, cy + hy * r / 17);
  }
  endShape(CLOSE);
}

// ---------------------------------------------------------------- temperature
function drawEnvCard() {
  const x = 640, y = 286, w = 620, h = 120;
  card(x, y, w, h, 'Room · temperature & humidity (DHT11)');
  const live = receivingNow();
  const hot = Number(hotSlider.value);
  fill(!isNaN(S.temp) && (S.temp >= hot || S.temp <= CFG.TEMP_COLD) ? C.rust : C.ink);
  textAlign(LEFT, BASELINE);
  textSize(40);
  textStyle(BOLD);
  text(isNaN(S.temp) || !live ? '--' : S.temp.toFixed(1), x + 18, y + 92);
  const tw = textWidth(isNaN(S.temp) || !live ? '--' : S.temp.toFixed(1));
  textStyle(NORMAL);
  textSize(16);
  fill(C.muted);
  text('°C', x + 24 + tw, y + 92);
  fill(C.ink);
  textSize(26);
  text(isNaN(S.hum) || !live ? '-- %' : round(S.hum) + ' %', x + 150, y + 92);
  fill(C.muted);
  textSize(11);
  text('humidity', x + 150, y + 106);

  // sparkline with hot threshold
  const gx = x + 260, gy = y + 38, gw = 340, gh = 70;
  noStroke();
  fill('#FAF8F5');
  rect(gx, gy, gw, gh, 8);
  const lo = min(15, ...S.tempHist.concat([hot - 4])) , hi = max(...S.tempHist.concat([hot + 1]));
  const yOf = v => gy + gh - 6 - ((v - lo) / (hi - lo)) * (gh - 12);
  stroke(C.rust);
  drawingContext.setLineDash([4, 4]);
  line(gx + 4, yOf(hot), gx + gw - 4, yOf(hot));
  drawingContext.setLineDash([]);
  noStroke();
  fill(C.rust);
  textSize(10);
  textAlign(RIGHT, BOTTOM);
  text('hot alert ' + hot + ' °C', gx + gw - 6, yOf(hot) - 2);
  if (S.tempHist.length > 1) {
    stroke(C.blue);
    strokeWeight(2);
    noFill();
    beginShape();
    for (let i = 0; i < S.tempHist.length; i++) vertex(gx + 4 + (i / 119) * (gw - 8), yOf(S.tempHist[i]));
    endShape();
    strokeWeight(1);
  }
  noStroke();
  fill(C.muted);
  textAlign(LEFT, BOTTOM);
  text('last 4 min', gx + 8, gy + gh - 3);
}

// ---------------------------------------------------------------- door + motion
function drawDoorCard(now) {
  const x = 640, y = 416, w = 620, h = 120;
  card(x, y, w, h, 'Front door · touch sensor + motion (PIR)');
  const live = receivingNow();
  let cx = x + 18;
  cx += chip(cx, y + 40, live ? (S.door ? 'Door OPEN' : 'Door closed') : 'Door --', live && S.door, C.rust) + 10;
  chip(cx, y + 40, live ? (S.pir ? 'Movement' : 'No movement') : 'Motion --', live && S.pir, C.rust);

  // 60 s timeline
  const gx = x + 18, gw = w - 36, ly = [y + 80, y + 98];
  fill(C.muted);
  textSize(10);
  textAlign(RIGHT, CENTER);
  noStroke();
  const n = S.timeline.length;
  for (let lane = 0; lane < 2; lane++) {
    fill('#F1EEE9');
    rect(gx + 46, ly[lane], gw - 46, 12, 3);
    fill(C.muted);
    text(lane === 0 ? 'door' : 'motion', gx + 40, ly[lane] + 6);
  }
  const bw = (gw - 46) / 240;
  for (let i = 0; i < n; i++) {
    const e = S.timeline[i];
    const px = gx + 46 + (240 - n + i) * bw;
    if (e.door === 1) { fill(C.rust); rect(px, ly[0], bw + 0.5, 12); }
    if (e.pir === 1) { fill(C.rust); rect(px, ly[1], bw + 0.5, 12); }
  }
  fill(C.muted);
  textAlign(RIGHT, TOP);
  text('last 60 s → now', x + w - 18, y + 14);
  text('Rule: door open + movement → "Milo may have gone out"', x + w - 18, y + 48);
}

// ---------------------------------------------------------------- event log
function drawLogCard() {
  const x = 640, y = 546, w = 620, h = 120;
  card(x, y, w, h, 'Event log');
  textAlign(LEFT, TOP);
  textSize(12);
  for (let i = 0; i < min(S.log.length, 5); i++) {
    const e = S.log[i];
    fill(C.muted);
    text(e.t, x + 18, y + 36 + i * 16);
    fill(e.level === 'urgent' ? C.rust : e.level === 'warn' ? '#8A4B12' : C.ink);
    textStyle(e.level === 'urgent' ? BOLD : NORMAL);
    text(e.text, x + 84, y + 36 + i * 16);
    textStyle(NORMAL);
  }
}

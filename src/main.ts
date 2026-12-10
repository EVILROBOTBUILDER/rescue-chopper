const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const ctx = canvas.getContext('2d')!;
const ui = document.querySelector<HTMLDivElement>('#ui')!;

ui.innerHTML = `
  <section id="title" class="screen">
    <div class="card">
      <p class="kicker">ORIGINAL-CODE ARCADE RESCUE FLIGHT</p>
      <h1><span class="a">RESCUE</span> <span class="b">CHOPPER</span></h1>
      <div class="rule"></div>
      <p class="lede">Fly the valley. Land by the stranded crews, load up to ten, then bring them home to the lit pad before the fuel runs dry.</p>
      <div class="controls">
        <div><b>MOVE / TILT</b> <kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> or <kbd>WASD</kbd></div>
        <div><b>NOSE CANNON</b> <kbd>SPACE</kbd> or <kbd>F</kbd></div>
        <div><b>PAUSE</b> <kbd>P</kbd> <b>MUTE</b> <kbd>M</kbd></div>
        <div><b>TOUCH</b> on-screen pad (left / right / lift / drop / fire)</div>
      </div>
      <button id="start" class="btn">START RESCUE RUN</button>
      <p class="hint">Best score: <span id="titleBest">0</span> · Tanks shoot · Jets ram · Pad refuel only</p>
    </div>
  </section>
  <div id="hud" class="hidden">
    <div class="stats">
      <div class="stat"><span>SCORE</span><b id="score">000000</b></div>
      <div class="stat"><span>BEST</span><b id="best">000000</b></div>
      <div class="stat"><span>WAVE</span><b id="wave" class="amber">1</b></div>
      <div class="stat"><span>RESCUED</span><b id="rescued">0/7</b></div>
      <div class="stat"><span>CARGO</span><b id="cargo" class="amber">0/10</b></div>
      <div class="stat"><span>CHOPPERS</span><b id="lives" class="rose">3</b></div>
    </div>
    <div class="hud-actions">
      <button id="pauseBtn" class="icon" title="Pause (P)">II</button>
      <button id="muteBtn" class="icon" title="Mute (M)">ON</button>
    </div>
  </div>
  <div id="fuelPanel" class="fuel hidden">FUEL <span id="fuelText">100%</span><div class="fuel-track"><div id="fuelFill"></div></div></div>
  <div id="banner" class="banner hidden"><h2 id="bannerTitle"></h2><p id="bannerSub"></p></div>
  <div class="touch">
    <div class="pad">
      <button data-key="left">←</button><button data-key="up">↑</button><button data-key="right">→</button>
      <button data-key="down">↓</button><button data-key="fire" class="fire">✦</button>
    </div>
  </div>
`;

function byId<T extends HTMLElement>(id: string): T {
  return ui.querySelector<T>(`#${id}`)!;
}

const title = byId<HTMLElement>('title');
const titleBest = byId<HTMLElement>('titleBest');
const hud = byId<HTMLElement>('hud');
const scoreEl = byId<HTMLElement>('score');
const bestEl = byId<HTMLElement>('best');
const waveEl = byId<HTMLElement>('wave');
const rescuedEl = byId<HTMLElement>('rescued');
const cargoEl = byId<HTMLElement>('cargo');
const livesEl = byId<HTMLElement>('lives');
const fuelPanel = byId<HTMLElement>('fuelPanel');
const fuelText = byId<HTMLElement>('fuelText');
const fuelFill = byId<HTMLElement>('fuelFill');
const banner = byId<HTMLElement>('banner');
const bannerTitle = byId<HTMLElement>('bannerTitle');
const bannerSub = byId<HTMLElement>('bannerSub');
const muteBtn = byId<HTMLButtonElement>('muteBtn');

const W = 1280;
const H = 720;
const WORLD = 3840;
const GROUND = 612;
const PAD_X = 3590;
const CAPACITY = 10;
const BEST_KEY = 'rescuechopper-best';
const CAMPS = [430, 1260, 2130, 2900];

type Mode = 'title' | 'playing' | 'paused' | 'respawn' | 'gameover';

interface Heli {
  x: number; y: number; vx: number; vy: number; tilt: number; face: number;
  hp: number; fireCd: number; pickupCd: number; deliverCd: number; invuln: number; onGround: boolean;
}
interface Tank { x: number; home: number; dir: number; speed: number; cd: number; hp: number; flash: number }
interface Shell { x: number; y: number; vx: number; vy: number; life: number; friendly: boolean; damage: number }
interface Jet { x: number; y: number; vx: number; hp: number; flash: number }
interface Survivor { x: number; phase: number; waved: boolean; taken: boolean }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
interface Popup { x: number; y: number; text: string; life: number; color: string }
interface Cloud { x: number; y: number; s: number; a: number }

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
const groundAt = (x: number): number => x > PAD_X - 190 ? GROUND : GROUND + Math.sin(x * 0.0045) * 8 + Math.sin(x * 0.013) * 4;

function makeHeli(): Heli {
  return {
    x: PAD_X, y: groundAt(PAD_X) - 18, vx: 0, vy: 0, tilt: 0, face: -1,
    hp: 100, fireCd: 0, pickupCd: 0, deliverCd: 0, invuln: 2, onGround: true,
  };
}

class Synth {
  context: AudioContext | null = null;
  rotor: OscillatorNode | null = null;
  rotorGain: GainNode | null = null;
  muted = false;

  ensure(): void {
    if (this.context) {
      if (this.context.state === 'suspended') void this.context.resume();
      return;
    }
    const ac = new AudioContext();
    const osc = ac.createOscillator();
    const filter = ac.createBiquadFilter();
    const gain = ac.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    gain.gain.value = 0;
    osc.connect(filter).connect(gain).connect(ac.destination);
    osc.start();
    this.context = ac;
    this.rotor = osc;
    this.rotorGain = gain;
  }

  setRotor(throttle: number, active: boolean): void {
    if (!this.context || !this.rotor || !this.rotorGain) return;
    const now = this.context.currentTime;
    this.rotor.frequency.setTargetAtTime(48 + throttle * 58, now, 0.08);
    this.rotorGain.gain.setTargetAtTime(active && !this.muted ? 0.012 + throttle * 0.018 : 0, now, 0.08);
  }

  tone(freq: number, dur: number, type: OscillatorType, vol: number, to?: number): void {
    const ac = this.context;
    if (!ac || this.muted) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    const now = ac.currentTime;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), now + dur);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain).connect(ac.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  shot(): void { this.tone(760, 0.11, 'square', 0.075, 110); }
  ding(): void {
    this.tone(880, 0.16, 'sine', 0.11, 1180);
    window.setTimeout(() => this.tone(1320, 0.22, 'sine', 0.09), 95);
  }

  boom(big: boolean): void {
    const ac = this.context;
    if (!ac || this.muted) return;
    const dur = big ? 0.55 : 0.22;
    const len = Math.floor(ac.sampleRate * dur);
    const buffer = ac.createBuffer(1, len, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource();
    const filter = ac.createBiquadFilter();
    const gain = ac.createGain();
    const now = ac.currentTime;
    src.buffer = buffer;
    filter.type = 'lowpass';
    filter.frequency.value = big ? 620 : 1100;
    gain.gain.setValueAtTime(big ? 0.22 : 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter).connect(gain).connect(ac.destination);
    src.start(now);
  }
}

const synth = new Synth();
const held = new Set<string>();
const down = (...keys: string[]): boolean => keys.some(k => held.has(k));

let mode: Mode = 'title';
let time = 0;
let camX = PAD_X - W * 0.5;
let rotorSpin = 0;
let shake = 0;
let score = 0;
let best = Number(localStorage.getItem(BEST_KEY) || 0) || 0;
let lives = 3;
let wave = 1;
let target = 7;
let delivered = 0;
let cargo = 0;
let fuel = 100;
let respawnT = 0;
let jetTimer = 8;
let bannerTimer = 0;
let heli = makeHeli();
let tanks: Tank[] = [];
let shells: Shell[] = [];
let jets: Jet[] = [];
let survivors: Survivor[] = [];
let particles: Particle[] = [];
let popups: Popup[] = [];
const clouds: Cloud[] = Array.from({ length: 22 }, () => ({ x: rand(-200, WORLD + 500), y: rand(65, 360), s: rand(0.6, 1.8), a: rand(0.12, 0.3) }));

titleBest.textContent = String(best);
bestEl.textContent = String(best).padStart(6, '0');

function addScore(points: number): void {
  score += points;
  if (score > best) {
    best = score;
    localStorage.setItem(BEST_KEY, String(best));
    titleBest.textContent = String(best);
  }
}

function popup(x: number, y: number, text: string, color: string): void {
  popups.push({ x, y, text, color, life: 1.4 });
}

function explode(x: number, y: number, count: number, color: string): void {
  for (let i = 0; i < count; i++) {
    const a = rand(0, Math.PI * 2);
    const speed = rand(35, 240);
    particles.push({
      x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed - 40,
      life: rand(0.35, 0.9), max: 0.9, color, size: rand(2, 6),
    });
  }
}

function showBanner(head: string, sub: string, seconds = 0): void {
  bannerTitle.textContent = head;
  bannerSub.textContent = sub;
  banner.classList.remove('hidden');
  bannerTimer = seconds;
}
function hideBanner(): void {
  banner.classList.add('hidden');
  bannerTimer = 0;
}

function spawnWave(): void {
  target = 5 + wave * 2;
  delivered = 0;
  const total = target + 3;
  survivors = [];
  for (let i = 0; i < total; i++) {
    survivors.push({ x: clamp(CAMPS[i % CAMPS.length] + rand(-95, 95), 70, WORLD - 70), phase: rand(0, 6.3), waved: false, taken: false });
  }
  const spots = [760, 1430, 2180, 2760, 3270, 520];
  const count = Math.min(2 + wave, 6);
  tanks = [];
  for (let i = 0; i < count; i++) {
    tanks.push({
      x: spots[i], home: spots[i], dir: i % 2 === 0 ? 1 : -1,
      speed: 24 + wave * 4 + rand(-4, 6), cd: rand(0.7, 2.3), hp: wave > 2 ? 3 : 2, flash: 0,
    });
  }
  jets = [];
  shells = [];
  jetTimer = rand(6, 11);
}

function startGame(): void {
  synth.ensure();
  mode = 'playing';
  score = 0;
  lives = 3;
  wave = 1;
  fuel = 100;
  cargo = 0;
  heli = makeHeli();
  particles = [];
  popups = [];
  camX = clamp(PAD_X - W * 0.5, 0, WORLD - W);
  spawnWave();
  title.classList.add('hidden');
  hud.classList.remove('hidden');
  fuelPanel.classList.remove('hidden');
  showBanner('RESCUE RUN 1', 'Bring the crews home before fuel runs out', 2.1);
}

function loseHeli(reason: string): void {
  if (mode !== 'playing') return;
  synth.boom(true);
  explode(heli.x, heli.y, 46, '#ffb34f');
  shake = 13;
  lives--;
  cargo = 0;
  if (lives <= 0) {
    mode = 'gameover';
    hud.classList.add('hidden');
    fuelPanel.classList.add('hidden');
    showBanner('CHOPPER LOST', `${reason} · final score ${score} · click or press ENTER to fly again`);
  } else {
    mode = 'respawn';
    respawnT = 1.9;
    showBanner('CHOPPER DOWN', `${reason} · ${lives} choppers left`, 1.7);
  }
}

function damageHeli(amount: number, reason: string): void {
  if (heli.invuln > 0 || mode !== 'playing') return;
  heli.hp -= amount;
  heli.invuln = 0.55;
  shake = 8;
  synth.boom(false);
  popup(heli.x, heli.y - 30, `-${amount} HULL`, '#ff6b86');
  if (heli.hp <= 0) loseHeli(reason);
}

function deliverCargo(): void {
  const count = cargo;
  if (count <= 0) return;
  const points = count * 220 + Math.round(fuel) * 2;
  addScore(points);
  delivered += count;
  let extra = '';
  if (count >= 4 && lives < 6) {
    lives++;
    extra = ' · EXTRA CHOPPER';
  }
  cargo = 0;
  fuel = 100;
  heli.deliverCd = 0.9;
  synth.ding();
  popup(PAD_X, GROUND - 105, `+${points}`, '#ffcf63');
  if (delivered >= target) {
    wave++;
    addScore(wave * 1000);
    showBanner(`VALLEY ${wave - 1} CLEARED`, `Wave ${wave} incoming · +${wave * 1000} bonus${extra}`, 2.6);
    spawnWave();
    fuel = 100;
  } else {
    showBanner('CARGO DELIVERED', `${count} survivors home · fuel full${extra}`, 1.4);
  }
}

function spawnJet(): void {
  const fromLeft = Math.random() < 0.5;
  jets.push({
    x: fromLeft ? -90 : WORLD + 90, y: rand(130, 350),
    vx: (fromLeft ? 1 : -1) * rand(350, 470), hp: 2, flash: 0,
  });
}

function updateEffects(dt: number): void {
  rotorSpin += dt * 34;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 210 * dt;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
  for (let i = popups.length - 1; i >= 0; i--) {
    popups[i].y -= 26 * dt;
    popups[i].life -= dt;
    if (popups[i].life <= 0) popups.splice(i, 1);
  }
  shake = Math.max(0, shake - 25 * dt);
  if (bannerTimer > 0) {
    bannerTimer -= dt;
    if (bannerTimer <= 0 && mode === 'playing') hideBanner();
  }
}

function update(dt: number): void {
  time += dt;
  updateEffects(dt);
  if (mode === 'title') {
    camX = (camX + dt * 9) % (WORLD - W);
    synth.setRotor(0, false);
    return;
  }
  if (mode === 'respawn') {
    respawnT -= dt;
    synth.setRotor(0, false);
    if (respawnT <= 0) {
      heli = makeHeli();
      fuel = 100;
      shells = [];
      jets = [];
      jetTimer = rand(6, 10);
      camX = clamp(PAD_X - W * 0.5, 0, WORLD - W);
      mode = 'playing';
      hideBanner();
    }
    return;
  }
  if (mode !== 'playing') {
    synth.setRotor(0, false);
    return;
  }

  const left = down('ArrowLeft', 'KeyA', 'left');
  const right = down('ArrowRight', 'KeyD', 'right');
  const lift = down('ArrowUp', 'KeyW', 'up');
  const drop = down('ArrowDown', 'KeyS', 'down');
  const fire = down('Space', 'KeyF', 'fire');
  if (left !== right) heli.face = left ? -1 : 1;

  heli.vx += ((right ? 1 : 0) - (left ? 1 : 0)) * 390 * dt;
  heli.vx *= Math.pow(0.34, dt);
  heli.vx = clamp(heli.vx, -270, 270);
  heli.vy += 215 * dt;
  if (lift) heli.vy -= 455 * dt;
  if (drop) heli.vy += 280 * dt;
  heli.vy *= Math.pow(0.52, dt);
  heli.vy = clamp(heli.vy, -300, 380);
  heli.x = clamp(heli.x + heli.vx * dt, 45, WORLD - 45);
  heli.y += heli.vy * dt;
  heli.tilt += (clamp(-heli.vx / 750 + (right ? 0.18 : 0) - (left ? 0.18 : 0), -0.4, 0.4) - heli.tilt) * Math.min(1, dt * 7);

  const gy = groundAt(heli.x) - 18;
  if (heli.y >= gy) {
    if (heli.vy > 145) {
      loseHeli('HARD LANDING');
      return;
    }
    heli.y = gy;
    heli.vy = 0;
    heli.vx *= Math.pow(0.025, dt);
    heli.onGround = true;
  } else {
    heli.onGround = false;
  }

  heli.invuln = Math.max(0, heli.invuln - dt);
  heli.fireCd = Math.max(0, heli.fireCd - dt);
  heli.pickupCd = Math.max(0, heli.pickupCd - dt);
  heli.deliverCd = Math.max(0, heli.deliverCd - dt);

  fuel -= (1.15 + (lift ? 2.7 : 0) + Math.abs(heli.vx) / 260 * 0.7) * dt;
  if (fuel <= 0) {
    fuel = 0;
    loseHeli('OUT OF FUEL');
    return;
  }

  const onPad = heli.onGround && Math.abs(heli.x - PAD_X) < 105 && Math.abs(heli.vx) < 60;
  if (onPad) {
    fuel = clamp(fuel + 46 * dt, 0, 100);
    if (cargo > 0 && heli.deliverCd <= 0) deliverCargo();
  }

  if (fire && heli.fireCd <= 0) {
    shells.push({
      x: heli.x + heli.face * 33, y: heli.y + 2,
      vx: heli.face * 620 + heli.vx * 0.3, vy: heli.vy * 0.15,
      life: 1.3, friendly: true, damage: 1,
    });
    heli.fireCd = 0.13;
    synth.shot();
  }

  for (const s of survivors) {
    if (!s.taken && !s.waved && Math.abs(s.x - heli.x) < 235 && Math.abs(groundAt(s.x) - heli.y) < 190) s.waved = true;
  }
  if (heli.onGround && Math.abs(heli.vx) < 75 && cargo < CAPACITY && heli.pickupCd <= 0) {
    const found = survivors.find(s => !s.taken && Math.abs(s.x - heli.x) < 105);
    if (found) {
      found.taken = true;
      cargo++;
      heli.pickupCd = 0.22;
      addScore(30);
      synth.ding();
      popup(found.x, groundAt(found.x) - 72, 'ABOARD!', '#79f4c6');
    }
  }

  for (const t of tanks) {
    t.x += t.dir * t.speed * dt;
    if (t.x > t.home + 90) { t.x = t.home + 90; t.dir = -1; }
    if (t.x < t.home - 90) { t.x = t.home - 90; t.dir = 1; }
    t.flash = Math.max(0, t.flash - dt);
    t.cd -= dt;
    const dx = heli.x - t.x;
    const dy = heli.y - (groundAt(t.x) - 30);
    if (t.cd <= 0 && Math.abs(dx) < 540 && Math.abs(dy) < 300) {
      const len = Math.max(1, Math.hypot(dx, dy));
      shells.push({
        x: t.x + Math.sign(dx) * 18, y: groundAt(t.x) - 33,
        vx: dx / len * 330, vy: dy / len * 330 - 18,
        life: 2.7, friendly: false, damage: 22,
      });
      t.cd = Math.max(0.75, rand(1.5, 2.6) - wave * 0.09);
      synth.tone(190, 0.09, 'square', 0.035, 85);
    }
  }

  jetTimer -= dt;
  if (jetTimer <= 0) {
    spawnJet();
    jetTimer = Math.max(5.5, rand(9, 14) - wave * 0.35);
  }
  for (let i = jets.length - 1; i >= 0; i--) {
    const j = jets[i];
    j.x += j.vx * dt;
    j.flash = Math.max(0, j.flash - dt);
    if (j.x < -140 || j.x > WORLD + 140) {
      jets.splice(i, 1);
      continue;
    }
    if (Math.abs(j.x - heli.x) < 48 && Math.abs(j.y - heli.y) < 28 && heli.invuln <= 0) {
      explode(j.x, j.y, 20, '#ffcf63');
      jets.splice(i, 1);
      damageHeli(58, 'JET COLLISION');
      if (mode !== 'playing') return;
    }
  }

  for (let i = shells.length - 1; i >= 0; i--) {
    const s = shells[i];
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    if (!s.friendly) s.vy += 32 * dt;
    s.life -= dt;
    let remove = s.life <= 0 || s.x < 0 || s.x > WORLD || s.y < 0 || s.y > groundAt(s.x) + 12;
    if (!remove && s.friendly) {
      for (let ji = jets.length - 1; ji >= 0; ji--) {
        const j = jets[ji];
        if (Math.abs(s.x - j.x) < 30 && Math.abs(s.y - j.y) < 16) {
          j.hp -= s.damage;
          j.flash = 0.12;
          explode(s.x, s.y, 6, '#ffcf63');
          if (j.hp <= 0) {
            addScore(280);
            explode(j.x, j.y, 26, '#ffb34f');
            jets.splice(ji, 1);
            popup(j.x, j.y - 24, '+280', '#ffcf63');
          }
          remove = true;
          break;
        }
      }
      if (!remove) {
        for (let ti = tanks.length - 1; ti >= 0; ti--) {
          const t = tanks[ti];
          if (Math.abs(s.x - t.x) < 27 && Math.abs(s.y - (groundAt(t.x) - 25)) < 20) {
            t.hp -= s.damage;
            t.flash = 0.14;
            explode(s.x, s.y, 5, '#ffcf63');
            if (t.hp <= 0) {
              addScore(200);
              explode(t.x, groundAt(t.x) - 14, 24, '#ffb34f');
              tanks.splice(ti, 1);
              popup(t.x, groundAt(t.x) - 60, '+200', '#ffcf63');
            }
            remove = true;
            break;
          }
        }
      }
    } else if (!remove && Math.abs(s.x - heli.x) < 27 && Math.abs(s.y - heli.y) < 19) {
      damageHeli(s.damage, 'TANK SHELL');
      remove = true;
      if (mode !== 'playing') return;
    }
    if (remove) shells.splice(i, 1);
  }

  const camTarget = clamp(heli.x - W * 0.46, 0, WORLD - W);
  camX += (camTarget - camX) * Math.min(1, dt * 4.5);
  synth.setRotor(lift ? 1 : 0.35, true);
  updateHud();
}

function updateHud(): void {
  scoreEl.textContent = String(score).padStart(6, '0');
  bestEl.textContent = String(best).padStart(6, '0');
  waveEl.textContent = String(wave);
  rescuedEl.textContent = `${Math.min(delivered, target)}/${target}`;
  cargoEl.textContent = `${cargo}/${CAPACITY}`;
  livesEl.textContent = String(lives);
  fuelText.textContent = `${Math.ceil(fuel)}%`;
  fuelFill.style.width = `${clamp(fuel, 0, 100)}%`;
  fuelFill.style.background = fuel < 22 ? '#ff6b86' : fuel < 45 ? '#ffcf63' : '#79f4c6';
}

function drawSky(): void {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#08162c');
  grad.addColorStop(0.48, '#2b4c68');
  grad.addColorStop(0.78, '#b46f58');
  grad.addColorStop(1, '#e8ad6e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  const sx = 980 - camX * 0.025;
  const glow = ctx.createRadialGradient(sx, 300, 12, sx, 300, 170);
  glow.addColorStop(0, 'rgba(255,224,150,.75)');
  glow.addColorStop(1, 'rgba(255,180,100,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(sx, 300, 170, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe1a0';
  ctx.beginPath();
  ctx.arc(sx, 300, 36, 0, Math.PI * 2);
  ctx.fill();
}

function drawClouds(): void {
  for (const c of clouds) {
    let x = c.x - camX * 0.18;
    if (x < -340) x += WORLD + 900;
    if (x > W + 340) x -= WORLD + 900;
    if (x < -260 || x > W + 260) continue;
    ctx.fillStyle = `rgba(226,240,255,${c.a})`;
    const s = c.s;
    ctx.beginPath();
    ctx.ellipse(x, c.y, 54 * s, 14 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(x - 32 * s, c.y + 5 * s, 35 * s, 10 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 28 * s, c.y + 4 * s, 40 * s, 11 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawHills(factor: number, base: number, amp: number, color: string, phase: number): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let sx = 0; sx <= W; sx += 12) {
    const wx = sx + camX * factor;
    const y = base + Math.sin(wx * 0.0026 + phase) * amp + Math.sin(wx * 0.0067 + phase * 2) * amp * 0.35;
    ctx.lineTo(sx, y);
  }
  ctx.lineTo(W, H);
  ctx.fill();
}

function drawTerrain(): void {
  ctx.fillStyle = '#1d352b';
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, groundAt(camX));
  for (let sx = 0; sx <= W; sx += 9) ctx.lineTo(sx, groundAt(sx + camX));
  ctx.lineTo(W, H);
  ctx.fill();
  ctx.strokeStyle = '#527d4f';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let sx = 0; sx <= W; sx += 9) {
    const y = groundAt(sx + camX);
    if (sx === 0) ctx.moveTo(sx, y); else ctx.lineTo(sx, y);
  }
  ctx.stroke();
  ctx.fillStyle = '#2d5138';
  for (let wx = Math.floor(camX / 74) * 74; wx < camX + W + 74; wx += 74) {
    const x = wx - camX;
    const y = groundAt(wx);
    ctx.fillRect(x, y + 12, 34, 5);
    ctx.fillRect(x + 20, y + 22, 18, 4);
  }
}

function drawCamp(x: number): void {
  const sx = x - camX;
  if (sx < -140 || sx > W + 140) return;
  const gy = groundAt(x);
  ctx.fillStyle = 'rgba(0,0,0,.22)';
  ctx.beginPath();
  ctx.ellipse(sx, gy + 5, 92, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 3; i++) {
    const tx = sx - 58 + i * 58;
    ctx.fillStyle = i === 1 ? '#b37a4c' : '#8d6242';
    ctx.beginPath();
    ctx.moveTo(tx, gy - 40);
    ctx.lineTo(tx - 30, gy);
    ctx.lineTo(tx + 30, gy);
    ctx.fill();
    ctx.fillStyle = '#3a2b22';
    ctx.fillRect(tx - 7, gy - 18, 14, 18);
  }
  const flick = 7 + Math.sin(time * 9 + x) * 3;
  ctx.fillStyle = '#ffb54f';
  ctx.beginPath();
  ctx.moveTo(sx + 100, gy - flick);
  ctx.lineTo(sx + 92, gy);
  ctx.lineTo(sx + 108, gy);
  ctx.fill();
  ctx.fillStyle = '#5f4430';
  ctx.fillRect(sx + 98, gy - 2, 5, 4);
  ctx.fillStyle = 'rgba(255,207,99,.8)';
  ctx.font = 'bold 12px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('CAMP', sx, gy - 52);
}

function drawBase(): void {
  const sx = PAD_X - camX;
  if (sx < -330 || sx > W + 330) return;
  const gy = groundAt(PAD_X);
  ctx.fillStyle = '#273c46';
  ctx.fillRect(sx - 285, gy - 128, 180, 128);
  ctx.fillStyle = '#385562';
  ctx.beginPath();
  ctx.moveTo(sx - 300, gy - 128);
  ctx.lineTo(sx - 195, gy - 178);
  ctx.lineTo(sx - 90, gy - 128);
  ctx.fill();
  ctx.fillStyle = '#13212a';
  ctx.fillRect(sx - 250, gy - 92, 110, 92);
  ctx.fillStyle = '#ffcf63';
  ctx.fillRect(sx - 232, gy - 76, 74, 6);
  ctx.fillStyle = '#304a52';
  ctx.fillRect(sx - 140, gy - 8, 280, 12);
  ctx.fillStyle = '#1d2f36';
  ctx.fillRect(sx - 130, gy - 4, 260, 6);
  ctx.strokeStyle = '#e6f2f5';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(sx - 34, gy - 30);
  ctx.lineTo(sx - 34, gy - 4);
  ctx.moveTo(sx + 34, gy - 30);
  ctx.lineTo(sx + 34, gy - 4);
  ctx.moveTo(sx - 34, gy - 17);
  ctx.lineTo(sx + 34, gy - 17);
  ctx.stroke();
  for (let i = -1; i <= 1; i += 2) {
    ctx.fillStyle = Math.floor(time * 3) % 2 === 0 ? '#79f4c6' : '#2c745c';
    ctx.beginPath();
    ctx.arc(sx + i * 126, gy - 13, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#c85f4f';
  for (let i = 0; i < 3; i++) ctx.fillRect(sx + 150 + i * 20, gy - 32, 15, 32);
  ctx.strokeStyle = '#fff0b8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(sx + 205, gy - 130);
  ctx.lineTo(sx + 205, gy - 35);
  ctx.stroke();
  ctx.fillStyle = '#ffcf63';
  ctx.beginPath();
  ctx.moveTo(sx + 205, gy - 130);
  ctx.lineTo(sx + 253, gy - 116);
  ctx.lineTo(sx + 205, gy - 101);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,207,99,.9)';
  ctx.font = 'bold 13px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('HOME PAD · REFUEL', sx + 20, gy - 48);
}

function drawSurvivors(): void {
  for (const s of survivors) {
    if (s.taken) continue;
    const sx = s.x - camX;
    if (sx < -40 || sx > W + 40) continue;
    const gy = groundAt(s.x);
    const bob = Math.sin(time * 4 + s.phase) * 1.5;
    ctx.strokeStyle = '#ffe0a3';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sx, gy - 28 + bob, 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(sx, gy - 23 + bob);
    ctx.lineTo(sx, gy - 8);
    if (s.waved) {
      ctx.moveTo(sx, gy - 20 + bob);
      ctx.lineTo(sx - 12, gy - 32 + bob);
      ctx.moveTo(sx, gy - 20 + bob);
      ctx.lineTo(sx + 12, gy - 32 + bob);
    } else {
      ctx.moveTo(sx, gy - 20 + bob);
      ctx.lineTo(sx - 8, gy - 10);
      ctx.moveTo(sx, gy - 20 + bob);
      ctx.lineTo(sx + 8, gy - 10);
    }
    ctx.stroke();
  }
}

function drawTanks(): void {
  for (const t of tanks) {
    const sx = t.x - camX;
    if (sx < -90 || sx > W + 90) continue;
    const gy = groundAt(t.x);
    ctx.fillStyle = '#17231d';
    ctx.fillRect(sx - 29, gy - 9, 58, 11);
    ctx.fillStyle = t.flash > 0 ? '#ffe5a1' : '#54644a';
    ctx.fillRect(sx - 24, gy - 25, 48, 17);
    ctx.fillStyle = '#394936';
    ctx.fillRect(sx - 18, gy - 33, 29, 10);
    const angle = clamp(Math.atan2(heli.y - (gy - 30), heli.x - t.x), -0.55, 0.15);
    ctx.save();
    ctx.translate(sx + 4, gy - 29);
    ctx.rotate(angle);
    ctx.fillStyle = '#6c7a57';
    ctx.fillRect(0, -3, 35, 6);
    ctx.restore();
    ctx.fillStyle = '#ff6b86';
    ctx.fillRect(sx - 20, gy - 28, 7, 5);
  }
}

function drawJets(): void {
  for (const j of jets) {
    const sx = j.x - camX;
    if (sx < -100 || sx > W + 100) continue;
    ctx.save();
    ctx.translate(sx, j.y);
    if (j.vx < 0) ctx.scale(-1, 1);
    ctx.fillStyle = j.flash > 0 ? '#fff1c4' : '#667f8c';
    ctx.beginPath();
    ctx.moveTo(30, 0);
    ctx.lineTo(-8, -7);
    ctx.lineTo(-19, -18);
    ctx.lineTo(-15, -4);
    ctx.lineTo(-29, 0);
    ctx.lineTo(-15, 4);
    ctx.lineTo(-19, 18);
    ctx.lineTo(-8, 7);
    ctx.fill();
    ctx.fillStyle = '#ffcf63';
    ctx.beginPath();
    ctx.moveTo(-28, -3);
    ctx.lineTo(-46 - Math.sin(time * 30) * 8, 0);
    ctx.lineTo(-28, 3);
    ctx.fill();
    ctx.restore();
  }
}

function drawShells(): void {
  for (const s of shells) {
    const sx = s.x - camX;
    if (sx < -20 || sx > W + 20) continue;
    ctx.strokeStyle = s.friendly ? '#ffe389' : '#ff6b86';
    ctx.lineWidth = s.friendly ? 3 : 4;
    ctx.beginPath();
    ctx.moveTo(sx, s.y);
    ctx.lineTo(sx - Math.sign(s.vx) * 15, s.y - s.vy * 0.025);
    ctx.stroke();
  }
}

function drawHeli(): void {
  const sx = heli.x - camX;
  ctx.fillStyle = 'rgba(0,0,0,.25)';
  ctx.beginPath();
  ctx.ellipse(sx, groundAt(heli.x) + 3, 38, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(sx, heli.y);
  ctx.rotate(heli.tilt);
  ctx.scale(heli.face, 1);
  if (heli.invuln > 0 && Math.floor(time * 18) % 2 === 0) ctx.globalAlpha = 0.5;
  ctx.strokeStyle = '#c9d8c5';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-20, 17);
  ctx.lineTo(-25, 25);
  ctx.lineTo(25, 25);
  ctx.lineTo(20, 17);
  ctx.stroke();
  ctx.fillStyle = '#4c6a45';
  ctx.fillRect(-32, -8, 54, 14);
  ctx.beginPath();
  ctx.moveTo(18, -8);
  ctx.quadraticCurveTo(35, -6, 39, 1);
  ctx.quadraticCurveTo(33, 6, 18, 6);
  ctx.fill();
  ctx.fillStyle = '#79a05d';
  ctx.beginPath();
  ctx.moveTo(-28, -9);
  ctx.lineTo(-60, -5);
  ctx.lineTo(-60, 1);
  ctx.lineTo(-28, 4);
  ctx.fill();
  ctx.fillStyle = '#3d5940';
  ctx.beginPath();
  ctx.moveTo(-59, -5);
  ctx.lineTo(-72, -22);
  ctx.lineTo(-64, -4);
  ctx.fill();
  ctx.fillStyle = '#9fd8e6';
  ctx.beginPath();
  ctx.moveTo(5, -8);
  ctx.quadraticCurveTo(20, -9, 25, -2);
  ctx.lineTo(5, 2);
  ctx.fill();
  ctx.fillStyle = '#ffcf63';
  ctx.fillRect(-20, -5, 14, 3);
  ctx.fillStyle = '#29392f';
  ctx.fillRect(31, -2, 15, 5);
  ctx.strokeStyle = 'rgba(220,238,220,.45)';
  ctx.lineWidth = 4;
  const blade = Math.abs(Math.cos(rotorSpin)) * 42;
  ctx.beginPath();
  ctx.moveTo(-blade, -26);
  ctx.lineTo(blade, -26);
  ctx.stroke();
  ctx.strokeStyle = '#d5e4d2';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(0, -26);
  ctx.stroke();
  ctx.fillStyle = '#03111b';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(String(cargo), 2, 3);
  ctx.restore();
}

function drawParticles(): void {
  for (const p of particles) {
    const sx = p.x - camX;
    if (sx < -20 || sx > W + 20) continue;
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color;
    ctx.fillRect(sx, p.y, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function drawPopups(): void {
  ctx.textAlign = 'center';
  ctx.font = 'bold 16px ui-monospace, monospace';
  for (const p of popups) {
    const sx = p.x - camX;
    if (sx < -140 || sx > W + 140) continue;
    ctx.globalAlpha = clamp(p.life / 1.4, 0, 1);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, sx, p.y);
  }
  ctx.globalAlpha = 1;
}

function drawHint(): void {
  if (mode !== 'playing') return;
  const near = survivors.find(s => !s.taken && Math.abs(s.x - heli.x) < 105);
  if (near && heli.onGround && cargo < CAPACITY) {
    ctx.fillStyle = '#79f4c6';
    ctx.font = 'bold 14px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('LAND HELD · CREW BOARDING', heli.x - camX, heli.y - 52);
  } else if (Math.abs(heli.x - PAD_X) < 130 && heli.onGround && cargo === 0 && fuel < 95) {
    ctx.fillStyle = '#ffcf63';
    ctx.font = 'bold 14px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('REFUELING', PAD_X - camX, groundAt(PAD_X) - 60);
  }
}

function draw(): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  if (shake > 0) ctx.translate(rand(-shake, shake), rand(-shake, shake));
  drawSky();
  drawClouds();
  drawHills(0.2, 505, 62, '#33516a', 0.4);
  drawHills(0.45, 558, 42, '#254350', 1.7);
  drawHills(0.72, 592, 24, '#1e3a32', 3.1);
  drawTerrain();
  for (const x of CAMPS) drawCamp(x);
  drawBase();
  drawSurvivors();
  drawTanks();
  drawJets();
  drawShells();
  drawHeli();
  drawParticles();
  drawPopups();
  drawHint();
  ctx.restore();
}

byId<HTMLButtonElement>('start').addEventListener('click', startGame);
canvas.addEventListener('click', () => {
  if (mode === 'title' || mode === 'gameover') startGame();
  else if (mode === 'playing') synth.ensure();
});
byId<HTMLButtonElement>('pauseBtn').addEventListener('click', () => togglePause());
muteBtn.addEventListener('click', () => toggleMute());

function togglePause(): void {
  if (mode === 'playing') {
    mode = 'paused';
    showBanner('PAUSED', 'Press P or tap II to resume');
  } else if (mode === 'paused') {
    mode = 'playing';
    hideBanner();
  }
}
function toggleMute(): void {
  synth.muted = !synth.muted;
  muteBtn.textContent = synth.muted ? 'OFF' : 'ON';
  synth.setRotor(0.35, mode === 'playing');
}

window.addEventListener('keydown', e => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  if (!e.repeat) {
    if (e.code === 'KeyP') togglePause();
    if (e.code === 'KeyM') toggleMute();
    if (e.code === 'Enter' && (mode === 'title' || mode === 'gameover')) startGame();
  }
  held.add(e.code);
});
window.addEventListener('keyup', e => held.delete(e.code));
window.addEventListener('blur', () => held.clear());
canvas.addEventListener('contextmenu', e => e.preventDefault());

ui.querySelectorAll<HTMLButtonElement>('[data-key]').forEach(button => {
  const key = button.dataset.key;
  if (!key) return;
  const press = (e: PointerEvent): void => {
    e.preventDefault();
    held.add(key);
    button.classList.add('held');
    button.setPointerCapture(e.pointerId);
    if (mode === 'title' || mode === 'gameover') startGame();
  };
  const release = (): void => {
    held.delete(key);
    button.classList.remove('held');
  };
  button.addEventListener('pointerdown', press);
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
});

if (new URLSearchParams(location.search).has('shot')) {
  (window as unknown as { __rc: unknown }).__rc = {
    start: startGame,
    state: () => ({ mode, score, wave, cargo, fuel, lives, heliX: heli.x, tanks: tanks.length }),
    demo: (): void => {
      startGame();
      score = 0;
      addScore(4820);
      wave = 2;
      target = 9;
      cargo = 6;
      fuel = 63;
      delivered = 4;
      lives = 4;
      heli = makeHeli();
      heli.x = 2210;
      heli.y = groundAt(2210) - 72;
      heli.vx = 155;
      heli.vy = -12;
      heli.face = 1;
      heli.invuln = 0;
      tanks = [
        { x: 2530, home: 2530, dir: -1, speed: 32, cd: 0, hp: 2, flash: 0 },
        { x: 1840, home: 1840, dir: 1, speed: 30, cd: 0.4, hp: 2, flash: 0 },
        { x: 3050, home: 3050, dir: -1, speed: 34, cd: 1.2, hp: 3, flash: 0 },
      ];
      for (const s of survivors) {
        if (s.x > 1750 && s.x < 2500) s.waved = true;
        if (s.x > 2000 && s.x < 2250) s.taken = true;
      }
      shells.push(
        { x: 2500, y: groundAt(2530) - 34, vx: -285, vy: -112, life: 2, friendly: false, damage: 22 },
        { x: 1910, y: groundAt(1840) - 34, vx: 255, vy: -96, life: 2, friendly: false, damage: 22 },
      );
      jets.push({ x: 2400, y: 245, vx: -380, hp: 2, flash: 0 });
      camX = clamp(heli.x - W * 0.46, 0, WORLD - W);
      hideBanner();
      updateHud();
    },
  };
}

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
updateHud();
requestAnimationFrame(frame);

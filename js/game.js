const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const miniCanvas = document.getElementById("minimap");
const mctx = miniCanvas.getContext("2d");

const hud = document.getElementById("hud");
const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlay-title");
const overlayDesc = document.getElementById("overlay-desc");
const startBtn = document.getElementById("start-btn");
const muteBtn = document.getElementById("mute-btn");

const aliveCountEl = document.getElementById("alive-count");
const killCountEl = document.getElementById("kill-count");
const rankTextEl = document.getElementById("rank-text");
const hpTextEl = document.getElementById("hp-text");
const hpBarEl = document.getElementById("hp-bar");
const weaponNameEl = document.getElementById("weapon-name");
const ammoTextEl = document.getElementById("ammo-text");
const reloadHintEl = document.getElementById("reload-hint");

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener("resize", resize);
resize();

// --- Sound Engine (Web Audio API) ---
let audioCtx = null;
let muted = false;
muteBtn.addEventListener("click", () => {
  muted = !muted;
  muteBtn.textContent = muted ? "音效：關" : "音效：開";
});

function playGunshot(type, volumeScale = 1) {
  if (muted) return;
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === "suspended") audioCtx.resume();

  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  const noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.12, audioCtx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  const noise = audioCtx.createBufferSource();
  noise.buffer = noiseBuffer;
  const filter = audioCtx.createBiquadFilter();
  filter.type = "lowpass";

  if (type === "ar") {
    filter.frequency.setValueAtTime(1600, now);
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.08);
    gain.gain.setValueAtTime(0.18 * volumeScale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
  } else if (type === "sg") {
    filter.frequency.setValueAtTime(900, now);
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.16);
    gain.gain.setValueAtTime(0.28 * volumeScale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
  } else {
    filter.frequency.setValueAtTime(2200, now);
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(35, now + 0.22);
    gain.gain.setValueAtTime(0.32 * volumeScale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
  }

  osc.type = "triangle";
  osc.connect(gain);
  noise.connect(filter);
  filter.connect(gain);
  gain.connect(audioCtx.destination);

  osc.start(now);
  osc.stop(now + 0.25);
  noise.start(now);
  noise.stop(now + 0.12);
}

// --- Game Constants ---
const WORLD_SIZE = 2400;
const TOTAL_FIGHTERS = 23;
const WEAPONS = [
  { id: "ar", name: "[1] 突擊步槍", mag: 30, fireRate: 115, reload: 1300, damage: 18, speed: 980, spread: 0.055, pellets: 1, range: 680, auto: true, color: "#ffd87a" },
  { id: "sg", name: "[2] 霰彈槍",   mag: 8,  fireRate: 620, reload: 1500, damage: 13, speed: 820, spread: 0.26,  pellets: 6, range: 300, auto: false, color: "#ffab5e" },
  { id: "sr", name: "[3] 狙擊步槍", mag: 5,  fireRate: 950, reload: 1850, damage: 68, speed: 1550, spread: 0.006, pellets: 1, range: 1100, auto: false, color: "#fff0b3" }
];

// --- State ---
let running = false;
let lastTime = 0;
let screenShake = 0;
const keys = {};
const mouse = { x: 0, y: 0, down: false, justPressed: false };
const camera = { x: 0, y: 0 };

let obstacles = [];
let fighters = [];
let bullets = [];
let particles = [];
let shells = [];
let player = null;

// --- Map Generation ---
function createMap() {
  obstacles = [];
  const colors = ["#7b6b53", "#4e5d52", "#8e4d3b", "#5c6268"];
  const fixed = [
    { x: 420, y: 380, w: 180, h: 60, type: "container", color: "#4e5d52" },
    { x: 1100, y: 1120, w: 200, h: 160, type: "concrete", color: "#8a7f6c" },
    { x: 1700, y: 420, w: 70, h: 210, type: "container", color: "#8e4d3b" },
    { x: 520, y: 1720, w: 220, h: 70, type: "container", color: "#5c6268" },
    { x: 1680, y: 1680, w: 160, h: 90, type: "concrete", color: "#8a7f6c" }
  ];
  obstacles.push(...fixed);

  for (let i = 0; i < 48; i++) {
    const w = Math.random() < 0.5 ? 70 + Math.random() * 110 : 50 + Math.random() * 40;
    const h = Math.random() < 0.5 ? 45 + Math.random() * 45 : 70 + Math.random() * 90;
    const x = 140 + Math.random() * (WORLD_SIZE - w - 280);
    const y = 140 + Math.random() * (WORLD_SIZE - h - 280);
    const overlaps = obstacles.some(o =>
      x < o.x + o.w + 70 && x + w + 70 > o.x && y < o.y + o.h + 70 && y + h + 70 > o.y
    );
    if (!overlaps) {
      obstacles.push({
        x, y, w, h,
        color: colors[Math.floor(Math.random() * colors.length)]
      });
    }
  }
}

function circleRectCollide(cx, cy, r, rect) {
  const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy < r * r;
}

function findSpawnPoint() {
  for (let tries = 0; tries < 200; tries++) {
    const x = 120 + Math.random() * (WORLD_SIZE - 240);
    const y = 120 + Math.random() * (WORLD_SIZE - 240);
    const hitWall = obstacles.some(o => circleRectCollide(x, y, 28, o));
    if (!hitWall) return { x, y };
  }
  return { x: WORLD_SIZE / 2, y: WORLD_SIZE / 2 };
}

function makeFighter(id, isPlayer, name) {
  const pos = findSpawnPoint();
  const weaponIndex = isPlayer ? 0 : Math.floor(Math.random() * WEAPONS.length);
  return {
    id,
    name,
    isPlayer,
    x: pos.x,
    y: pos.y,
    r: 17,
    angle: Math.random() * Math.PI * 2,
    speed: isPlayer ? 255 : 210 + Math.random() * 30,
    hp: 100,
    maxHp: 100,
    alive: true,
    kills: 0,
    weaponIndex,
    ammo: WEAPONS.map(w => w.mag),
    lastShot: 0,
    reloadingUntil: 0,
    muzzleFlash: 0,
    aiStrafeDir: Math.random() < 0.5 ? 1 : -1,
    aiChangeTimer: 1 + Math.random() * 2,
    uniformColor: isPlayer ? "#3e6b48" : ["#7c694d", "#5e6553", "#6d5b4b", "#565a5e"][id % 4],
    helmetColor: isPlayer ? "#2d4c34" : "#4a463c"
  };
}

function startGame() {
  createMap();
  bullets = [];
  particles = [];
  shells = [];
  fighters = [];

  player = makeFighter(0, true, "你");
  fighters.push(player);
  for (let i = 1; i < TOTAL_FIGHTERS; i++) {
    fighters.push(makeFighter(i, false, `戰士-${i}`));
  }

  running = true;
  overlay.style.display = "none";
  hud.style.display = "block";
  lastTime = performance.now();
  updateHUD();
  requestAnimationFrame(loop);
}

// --- Input ---
window.addEventListener("keydown", e => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  if (!running || !player.alive) return;
  if (k === "1") switchWeapon(0);
  if (k === "2") switchWeapon(1);
  if (k === "3") switchWeapon(2);
  if (k === "r") startReload(player);
});
window.addEventListener("keyup", e => { keys[e.key.toLowerCase()] = false; });
window.addEventListener("mousemove", e => { mouse.x = e.clientX; mouse.y = e.clientY; });
window.addEventListener("mousedown", e => {
  if (e.button === 0) {
    mouse.down = true;
    mouse.justPressed = true;
  }
});
window.addEventListener("mouseup", e => { if (e.button === 0) mouse.down = false; });
window.addEventListener("wheel", e => {
  if (!running || !player.alive) return;
  const dir = e.deltaY > 0 ? 1 : -1;
  switchWeapon((player.weaponIndex + dir + WEAPONS.length) % WEAPONS.length);
});
startBtn.addEventListener("click", startGame);

function switchWeapon(idx) {
  if (player.weaponIndex === idx) return;
  player.weaponIndex = idx;
  player.reloadingUntil = 0;
  updateHUD();
}

function startReload(f) {
  const w = WEAPONS[f.weaponIndex];
  if (f.reloadingUntil > 0 || f.ammo[f.weaponIndex] >= w.mag) return;
  f.reloadingUntil = performance.now() + w.reload;
}

function fireWeapon(f, now) {
  const w = WEAPONS[f.weaponIndex];
  if (f.reloadingUntil > now) return;
  if (f.ammo[f.weaponIndex] <= 0) {
    startReload(f);
    return;
  }
  if (now - f.lastShot < w.fireRate) return;

  f.lastShot = now;
  f.ammo[f.weaponIndex]--;
  f.muzzleFlash = 0.06;

  const dist = Math.hypot(f.x - player.x, f.y - player.y);
  if (dist < 1100) {
    playGunshot(w.id, f.isPlayer ? 1 : Math.max(0.08, 1 - dist / 1100) * 0.55);
  }

  if (f.isPlayer) {
    screenShake = Math.min(8, screenShake + (w.id === "sr" ? 6 : w.id === "sg" ? 4.5 : 1.8));
  }

  const ejectAngle = f.angle + Math.PI / 2 + (Math.random() - 0.5) * 0.4;
  shells.push({
    x: f.x + Math.cos(f.angle) * 8,
    y: f.y + Math.sin(f.angle) * 8,
    vx: Math.cos(ejectAngle) * (80 + Math.random() * 50),
    vy: Math.sin(ejectAngle) * (80 + Math.random() * 50),
    angle: Math.random() * Math.PI,
    life: 0.7
  });

  for (let i = 0; i < w.pellets; i++) {
    const spread = (Math.random() - 0.5) * w.spread;
    const a = f.angle + spread;
    const muzzleX = f.x + Math.cos(f.angle) * 26;
    const muzzleY = f.y + Math.sin(f.angle) * 26;
    bullets.push({
      x: muzzleX,
      y: muzzleY,
      vx: Math.cos(a) * w.speed,
      vy: Math.sin(a) * w.speed,
      damage: w.damage,
      ownerId: f.id,
      distLeft: w.range,
      color: w.color
    });
  }

  if (f.ammo[f.weaponIndex] <= 0) startReload(f);
}

function spawnSparks(x, y, count, color = "#ffd27d") {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const spd = 60 + Math.random() * 190;
    particles.push({
      x, y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      r: 1.5 + Math.random() * 2.5,
      life: 0.18 + Math.random() * 0.18,
      maxLife: 0.36,
      color
    });
  }
}

function moveWithCollision(f, dx, dy) {
  const nx = Math.max(f.r, Math.min(WORLD_SIZE - f.r, f.x + dx));
  if (!obstacles.some(o => circleRectCollide(nx, f.y, f.r, o))) f.x = nx;

  const ny = Math.max(f.r, Math.min(WORLD_SIZE - f.r, f.y + dy));
  if (!obstacles.some(o => circleRectCollide(f.x, ny, f.r, o))) f.y = ny;
}

// --- Update ---
function update(dt, now) {
  screenShake = Math.max(0, screenShake - dt * 24);

  for (const f of fighters) {
    if (!f.alive) continue;
    if (f.muzzleFlash > 0) f.muzzleFlash -= dt;

    if (f.reloadingUntil > 0 && now >= f.reloadingUntil) {
      f.ammo[f.weaponIndex] = WEAPONS[f.weaponIndex].mag;
      f.reloadingUntil = 0;
    }

    if (f.isPlayer) {
      let mx = 0, my = 0;
      if (keys["w"] || keys["arrowup"]) my -= 1;
      if (keys["s"] || keys["arrowdown"]) my += 1;
      if (keys["a"] || keys["arrowleft"]) mx -= 1;
      if (keys["d"] || keys["arrowright"]) mx += 1;
      if (mx !== 0 || my !== 0) {
        const len = Math.hypot(mx, my);
        moveWithCollision(f, (mx / len) * f.speed * dt, (my / len) * f.speed * dt);
      }

      const worldMouseX = mouse.x + camera.x;
      const worldMouseY = mouse.y + camera.y;
      f.angle = Math.atan2(worldMouseY - f.y, worldMouseX - f.x);

      const w = WEAPONS[f.weaponIndex];
      if ((w.auto && mouse.down) || (!w.auto && mouse.justPressed)) {
        fireWeapon(f, now);
      }
    } else {
      let target = null;
      let minDist = Infinity;
      for (const other of fighters) {
        if (!other.alive || other.id === f.id) continue;
        const d = Math.hypot(other.x - f.x, other.y - f.y);
        if (d < minDist) { minDist = d; target = other; }
      }
      if (target) {
        const desiredAngle = Math.atan2(target.y - f.y, target.x - f.x);
        f.angle = desiredAngle;

        f.aiChangeTimer -= dt;
        if (f.aiChangeTimer <= 0) {
          f.aiStrafeDir *= -1;
          f.aiChangeTimer = 0.8 + Math.random() * 1.8;
        }

        const strafe = desiredAngle + (Math.PI / 2) * f.aiStrafeDir;
        let moveX = Math.cos(strafe) * 0.7;
        let moveY = Math.sin(strafe) * 0.7;
        if (minDist > 340) {
          moveX += Math.cos(desiredAngle) * 0.8;
          moveY += Math.sin(desiredAngle) * 0.8;
        } else if (minDist < 150) {
          moveX -= Math.cos(desiredAngle) * 0.6;
          moveY -= Math.sin(desiredAngle) * 0.6;
        }
        const len = Math.hypot(moveX, moveY) || 1;
        moveWithCollision(f, (moveX / len) * f.speed * dt, (moveY / len) * f.speed * dt);

        if (minDist < WEAPONS[f.weaponIndex].range * 0.92 && Math.random() < 0.08) {
          fireWeapon(f, now);
        }
      }
    }
  }

  mouse.justPressed = false;

  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    const stepX = b.vx * dt;
    const stepY = b.vy * dt;
    b.x += stepX;
    b.y += stepY;
    b.distLeft -= Math.hypot(stepX, stepY);

    let remove = b.distLeft <= 0 || b.x < 0 || b.x > WORLD_SIZE || b.y < 0 || b.y > WORLD_SIZE;

    if (!remove && obstacles.some(o => b.x > o.x && b.x < o.x + o.w && b.y > o.y && b.y < o.y + o.h)) {
      spawnSparks(b.x, b.y, 5, "#d8c7a3");
      remove = true;
    }

    if (!remove) {
      for (const f of fighters) {
        if (!f.alive || f.id === b.ownerId) continue;
        if (Math.hypot(b.x - f.x, b.y - f.y) < f.r + 3) {
          f.hp -= b.damage;
          spawnSparks(b.x, b.y, 7, "#ffcf66");
          if (f.hp <= 0) {
            f.hp = 0;
            f.alive = false;
            spawnSparks(f.x, f.y, 16, "#b8a98a");
            const killer = fighters.find(k => k.id === b.ownerId);
            if (killer) killer.kills++;
          }
          remove = true;
          break;
        }
      }
    }

    if (remove) bullets.splice(i, 1);
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }

  for (let i = shells.length - 1; i >= 0; i--) {
    const s = shells[i];
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.vx *= 0.88;
    s.vy *= 0.88;
    s.life -= dt;
    if (s.life <= 0) shells.splice(i, 1);
  }

  camera.x = player.x - canvas.width / 2 + (Math.random() - 0.5) * screenShake;
  camera.y = player.y - canvas.height / 2 + (Math.random() - 0.5) * screenShake;

  updateHUD();

  const aliveCount = fighters.filter(f => f.alive).length;
  if (!player.alive) {
    endGame(false, aliveCount + 1);
  } else if (aliveCount === 1) {
    endGame(true, 1);
  }
}

function endGame(won, rank) {
  running = false;
  overlay.style.display = "flex";
  overlayTitle.textContent = won ? "任務勝利！第 1 名" : `戰敗 - 第 ${rank} 名`;
  overlayDesc.textContent = `本場擊敗敵人數：${player.kills} 名。要再來一場 23 人荒漠對戰嗎？`;
  startBtn.textContent = "再玩一局";
}

function updateHUD() {
  const alive = fighters.filter(f => f.alive).length;
  aliveCountEl.textContent = alive;
  killCountEl.textContent = player.kills;
  rankTextEl.textContent = player.alive ? `#${alive}` : "淘汰";
  hpTextEl.textContent = Math.ceil(player.hp);
  hpBarEl.style.width = `${Math.max(0, (player.hp / player.maxHp) * 100)}%`;

  const w = WEAPONS[player.weaponIndex];
  weaponNameEl.textContent = w.name;
  ammoTextEl.textContent = `${player.ammo[player.weaponIndex]} / ${w.mag}`;
  reloadHintEl.textContent = player.reloadingUntil > performance.now() ? "換彈中..." : "";
}

// --- Render ---
function draw() {
  ctx.fillStyle = "#b79d74";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(-camera.x, -camera.y);

  ctx.fillStyle = "#48453f";
  ctx.fillRect(0, WORLD_SIZE / 2 - 90, WORLD_SIZE, 180);
  ctx.fillRect(WORLD_SIZE / 2 - 90, 0, 180, WORLD_SIZE);

  ctx.strokeStyle = "rgba(255, 224, 150, 0.35)";
  ctx.setLineDash([28, 22]);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, WORLD_SIZE / 2);
  ctx.lineTo(WORLD_SIZE, WORLD_SIZE / 2);
  ctx.moveTo(WORLD_SIZE / 2, 0);
  ctx.lineTo(WORLD_SIZE / 2, WORLD_SIZE);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = "#3a3226";
  ctx.lineWidth = 10;
  ctx.strokeRect(0, 0, WORLD_SIZE, WORLD_SIZE);

  for (const s of shells) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);
    ctx.fillStyle = "#d9b355";
    ctx.fillRect(-3, -1.5, 6, 3);
    ctx.restore();
  }

  for (const o of obstacles) {
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.fillRect(o.x + 8, o.y + 8, o.w, o.h);
    ctx.fillStyle = o.color;
    ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 2;
    ctx.strokeRect(o.x, o.y, o.w, o.h);
  }

  for (const b of bullets) {
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - b.vx * 0.018, b.y - b.vy * 0.018);
    ctx.stroke();
  }

  for (const f of fighters) {
    if (!f.alive) continue;
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.angle);

    ctx.fillStyle = "#2b2b2b";
    ctx.fillRect(8, 3, 22, 5);

    if (f.muzzleFlash > 0) {
      ctx.fillStyle = "#ffdf7e";
      ctx.beginPath();
      ctx.arc(33, 5.5, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = f.uniformColor;
    ctx.beginPath();
    ctx.arc(0, 0, f.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#1f1d18";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = f.helmetColor;
    ctx.beginPath();
    ctx.arc(-2, 0, f.r * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (!f.isPlayer && f.hp < f.maxHp) {
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(f.x - 18, f.y - 28, 36, 5);
      ctx.fillStyle = "#d9534f";
      ctx.fillRect(f.x - 18, f.y - 28, 36 * (f.hp / f.maxHp), 5);
    }
  }

  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  drawMinimap();
}

function drawMinimap() {
  const s = miniCanvas.width / WORLD_SIZE;
  mctx.clearRect(0, 0, miniCanvas.width, miniCanvas.height);

  mctx.fillStyle = "#5f5747";
  for (const o of obstacles) {
    mctx.fillRect(o.x * s, o.y * s, Math.max(2, o.w * s), Math.max(2, o.h * s));
  }

  for (const f of fighters) {
    if (!f.alive) continue;
    mctx.fillStyle = f.isPlayer ? "#6ee36e" : "#e36e6e";
    mctx.beginPath();
    mctx.arc(f.x * s, f.y * s, f.isPlayer ? 3.5 : 2, 0, Math.PI * 2);
    mctx.fill();
  }
}

function loop(now) {
  if (!running) return;
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  update(dt, now);
  draw();
  requestAnimationFrame(loop);
}
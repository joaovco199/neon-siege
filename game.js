'use strict';

// ============================================================
// CONSTANTS
// ============================================================
const VIRTUAL_W = 320;
const VIRTUAL_H = 240;
const SCALE = 3;
const BULLET_SPEED = 200;
const PLAYER_SPEED = 85;
const FIRE_RATE = 0.12;
const GUN_LENGTH = 8;
const MAX_LEVEL = 5;

// ============================================================
// CANVAS SETUP
// ============================================================
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
canvas.width = VIRTUAL_W * SCALE;
canvas.height = VIRTUAL_H * SCALE;
ctx.scale(SCALE, SCALE);
ctx.imageSmoothingEnabled = false;

let bgPattern = null;
function createBgPattern() {
  const oc = document.createElement('canvas');
  oc.width = 16; oc.height = 16;
  const octx = oc.getContext('2d');
  octx.fillStyle = '#06060F';
  octx.fillRect(0, 0, 16, 16);
  octx.fillStyle = '#0B0B1E';
  octx.fillRect(0, 0, 16, 1);
  octx.fillRect(0, 0, 1, 16);
  bgPattern = ctx.createPattern(oc, 'repeat');
}

// ============================================================
// GAME STATE
// ============================================================
let gameState = 'MENU';
let menuSelection = 0;
let menuScreen = 'main'; // 'main', 'instructions', 'highscores'
let levelCompleteTimer = 0;
let gameOverTimer = 4.0;
let lastTime = 0;
let victory = false;
let paused = false;
let menuAnimTimer = 0;
let player = null;

// ============================================================
// INPUT MANAGER
// ============================================================
const Input = {
  keys: {},
  mouse: { x: VIRTUAL_W / 2, y: VIRTUAL_H / 2, down: false, clicked: false },

  init() {
    window.addEventListener('keydown', e => {
      const prevent = ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'];
      if (prevent.includes(e.code)) e.preventDefault();
      if (!this.keys[e.code]) {
        this.keys[e.code] = true;
        this.onKeyPress(e.code);
      }
    });
    window.addEventListener('keyup', e => { this.keys[e.code] = false; });
    canvas.addEventListener('mousemove', e => {
      const rect = canvas.getBoundingClientRect();
      this.mouse.x = (e.clientX - rect.left) / SCALE;
      this.mouse.y = (e.clientY - rect.top) / SCALE;
    });
    canvas.addEventListener('mousedown', e => {
      if (e.button === 0) { this.mouse.down = true; this.mouse.clicked = true; }
    });
    canvas.addEventListener('mouseup', e => {
      if (e.button === 0) this.mouse.down = false;
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
  },

  onKeyPress(code) {
    if (gameState === 'MENU') {
      if (code === 'ArrowUp') {
        menuSelection = Math.max(0, menuSelection - 1);
      }
      if (code === 'ArrowDown') {
        const max = menuScreen === 'main' ? 2 : 0;
        menuSelection = Math.min(max, menuSelection + 1);
      }
      if (code === 'Enter' || code === 'Space') handleMenuSelect();
      if (code === 'Escape' && menuScreen !== 'main') {
        menuScreen = 'main'; menuSelection = 0;
      }
    } else if (gameState === 'PLAYING') {
      if (code === 'Escape' || code === 'KeyP') paused = !paused;
    } else if (gameState === 'GAME_OVER') {
      if ((code === 'Enter' || code === 'Space') && gameOverTimer < 2.5) {
        menuScreen = 'main'; menuSelection = 0; gameState = 'MENU';
      }
    } else if (gameState === 'LEVEL_COMPLETE') {
      // auto-advances
    }
  },

  consumeClick() {
    const c = this.mouse.clicked;
    this.mouse.clicked = false;
    return c;
  },

  isDown(code) { return !!this.keys[code]; }
};

function handleMenuSelect() {
  if (menuScreen === 'main') {
    if (menuSelection === 0) startGame();
    else if (menuSelection === 1) { menuScreen = 'instructions'; menuSelection = 0; }
    else if (menuSelection === 2) { menuScreen = 'highscores'; menuSelection = 0; }
  } else {
    menuScreen = 'main'; menuSelection = 0;
  }
}

// ============================================================
// HIGH SCORES
// ============================================================
const HighScores = {
  load() {
    try { return JSON.parse(localStorage.getItem('neonSiegeScores') || '[]'); }
    catch(e) { return []; }
  },
  save(score) {
    const scores = this.load();
    scores.push({ score, date: Date.now() });
    scores.sort((a, b) => b.score - a.score);
    scores.splice(5);
    try { localStorage.setItem('neonSiegeScores', JSON.stringify(scores)); }
    catch(e) {}
  }
};

// ============================================================
// SCORE
// ============================================================
const Score = {
  value: 0,
  multiplier: 1,
  comboTimer: 0,
  comboCount: 0,
  displayMultiplier: 0,
  displayTimer: 0,

  reset() {
    this.value = 0; this.multiplier = 1;
    this.comboTimer = 0; this.comboCount = 0;
    this.displayTimer = 0;
  },

  addKill(type) {
    const base = { grunt: 100, flanker: 150, tank: 300 };
    this.comboCount++;
    this.comboTimer = 2.0;
    if (this.comboCount >= 5) this.multiplier = 3;
    else if (this.comboCount >= 3) this.multiplier = 2;
    else this.multiplier = 1;
    const pts = (base[type] || 100) * this.multiplier;
    this.value += pts;
    if (this.multiplier > 1) { this.displayMultiplier = this.multiplier; this.displayTimer = 1.2; }
    return pts;
  },

  update(dt) {
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) { this.comboCount = 0; this.multiplier = 1; }
    }
    if (this.displayTimer > 0) this.displayTimer -= dt;
  }
};

// ============================================================
// EFFECTS MANAGER
// ============================================================
const Effects = {
  particles: [],
  muzzleFlashes: [],
  screenFlash: 0,
  hitNumbers: [],

  reset() {
    this.particles = []; this.muzzleFlashes = [];
    this.screenFlash = 0; this.hitNumbers = [];
  },

  spawnExplosion(x, y, color, count = 10) {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.8;
      const speed = 25 + Math.random() * 55;
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color,
        life: 0.4 + Math.random() * 0.4,
        maxLife: 0.8,
        size: 1 + (Math.random() < 0.4 ? 1 : 0),
      });
    }
  },

  spawnHitSpark(x, y) {
    for (let i = 0; i < 4; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 35 + Math.random() * 30;
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: '#FFFFFF',
        life: 0.12, maxLife: 0.12, size: 1,
      });
    }
  },

  spawnMuzzleFlash(x, y, angle) {
    const bx = x + Math.cos(angle) * GUN_LENGTH;
    const by = y + Math.sin(angle) * GUN_LENGTH;
    this.muzzleFlashes.push({ x: bx, y: by, life: 0.07, maxLife: 0.07 });
  },

  spawnScreenFlash() { this.screenFlash = 0.12; },

  spawnHitNumber(x, y, text) {
    this.hitNumbers.push({ x, y, text, life: 0.9, maxLife: 0.9, vy: -18 });
  },

  update(dt) {
    this.particles = this.particles.filter(p => {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= (1 - 5 * dt); p.vy *= (1 - 5 * dt);
      p.life -= dt;
      return p.life > 0;
    });
    this.muzzleFlashes = this.muzzleFlashes.filter(f => { f.life -= dt; return f.life > 0; });
    if (this.screenFlash > 0) this.screenFlash -= dt;
    this.hitNumbers = this.hitNumbers.filter(n => {
      n.y += n.vy * dt; n.life -= dt; return n.life > 0;
    });
  },

  render(ctx) {
    // Particles
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x - p.size / 2), Math.round(p.y - p.size / 2), p.size, p.size);
    }
    ctx.globalAlpha = 1;

    // Muzzle flashes
    for (const f of this.muzzleFlashes) {
      const alpha = f.life / f.maxLife;
      const r = alpha * 5;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#FF8800';
      ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFFF44';
      ctx.beginPath(); ctx.arc(f.x, f.y, r * 0.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(f.x, f.y, r * 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Hit numbers
    ctx.font = 'bold 6px monospace';
    for (const n of this.hitNumbers) {
      ctx.globalAlpha = Math.min(1, n.life / n.maxLife * 2);
      ctx.fillStyle = n.text.includes('HP') ? '#00FF88' : '#FFFF44';
      ctx.fillText(n.text, Math.round(n.x - 10), Math.round(n.y));
    }
    ctx.globalAlpha = 1;

    // Screen flash (damage)
    if (this.screenFlash > 0) {
      ctx.globalAlpha = Math.min(0.4, this.screenFlash * 3.5);
      ctx.fillStyle = '#FF0000';
      ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
      ctx.globalAlpha = 1;
    }
  }
};

// ============================================================
// BULLET MANAGER
// ============================================================
const BulletManager = {
  pool: [],

  init() {
    this.pool = Array.from({ length: 200 }, () => ({
      alive: false, x: 0, y: 0, vx: 0, vy: 0,
      team: 'player', damage: 1, life: 0, trail: []
    }));
  },

  reset() { this.pool.forEach(b => { b.alive = false; b.trail = []; }); },

  spawn(x, y, angle, team = 'player', damage = 1, speed = BULLET_SPEED) {
    const b = this.pool.find(b => !b.alive);
    if (!b) return;
    b.alive = true;
    b.x = x; b.y = y;
    b.vx = Math.cos(angle) * speed;
    b.vy = Math.sin(angle) * speed;
    b.team = team; b.damage = damage;
    b.life = 2.0; b.trail = [];
  },

  update(dt) {
    for (const b of this.pool) {
      if (!b.alive) continue;
      b.trail.unshift({ x: b.x, y: b.y });
      if (b.trail.length > 5) b.trail.pop();
      b.x += b.vx * dt; b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < -12 || b.x > VIRTUAL_W + 12 || b.y < -12 || b.y > VIRTUAL_H + 12) {
        b.alive = false; continue;
      }
      if (b.team === 'player') {
        for (const e of EnemyManager.enemies) {
          if (!e.alive) continue;
          if (aabb(b.x, b.y, 2, 2, e.x, e.y, e.hw * 2, e.hh * 2)) {
            e.takeDamage(b.damage, b.x, b.y);
            b.alive = false;
            break;
          }
        }
      }
    }
  },

  render(ctx) {
    ctx.lineWidth = 1;
    for (const b of this.pool) {
      if (!b.alive) continue;
      // Trail
      for (let i = 0; i < b.trail.length - 1; i++) {
        const alpha = (1 - i / b.trail.length) * 0.55;
        ctx.strokeStyle = `rgba(255,255,120,${alpha})`;
        ctx.beginPath();
        ctx.moveTo(b.trail[i].x, b.trail[i].y);
        ctx.lineTo(b.trail[i + 1].x, b.trail[i + 1].y);
        ctx.stroke();
      }
      // Bullet dot
      ctx.fillStyle = '#FFFF88';
      ctx.fillRect(Math.round(b.x - 1), Math.round(b.y - 1), 2, 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(Math.round(b.x), Math.round(b.y), 1, 1);
    }
  }
};

function aabb(ax, ay, aw, ah, bx, by, bw, bh) {
  return Math.abs(ax - bx) < (aw + bw) / 2 &&
         Math.abs(ay - by) < (ah + bh) / 2;
}

// ============================================================
// PLAYER
// ============================================================
class Player {
  constructor() {
    this.x = VIRTUAL_W / 2;
    this.y = VIRTUAL_H / 2;
    this.hw = 5; this.hh = 5;
    this.speed = PLAYER_SPEED;
    this.angle = 0;
    this.maxHealth = 100;
    this.health = 100;
    this.lives = 3;
    this.iFrames = 0;
    this.fireTimer = 0;
    this.alive = true;
    this.animTimer = 0;
    this.walkBob = 0;
    this.moving = false;
    this.shootFlash = 0;
    this.dieTimer = 0;
  }

  update(dt) {
    if (!this.alive) {
      this.dieTimer -= dt;
      return;
    }
    if (this.iFrames > 0) this.iFrames -= dt;

    let dx = 0, dy = 0;
    if (Input.isDown('ArrowLeft') || Input.isDown('KeyA')) dx -= 1;
    if (Input.isDown('ArrowRight') || Input.isDown('KeyD')) dx += 1;
    if (Input.isDown('ArrowUp') || Input.isDown('KeyW')) dy -= 1;
    if (Input.isDown('ArrowDown') || Input.isDown('KeyS')) dy += 1;

    this.moving = dx !== 0 || dy !== 0;
    if (this.moving) {
      const len = Math.hypot(dx, dy);
      this.x += (dx / len) * this.speed * dt;
      this.y += (dy / len) * this.speed * dt;
    }
    this.x = Math.max(this.hw + 1, Math.min(VIRTUAL_W - this.hw - 1, this.x));
    this.y = Math.max(this.hh + 1, Math.min(VIRTUAL_H - this.hh - 1, this.y));

    this.angle = Math.atan2(Input.mouse.y - this.y, Input.mouse.x - this.x);

    this.fireTimer -= dt;
    if (this.shootFlash > 0) this.shootFlash -= dt;
    if ((Input.mouse.down || Input.consumeClick()) && this.fireTimer <= 0) {
      this.fireTimer = FIRE_RATE;
      const tipX = this.x + Math.cos(this.angle) * GUN_LENGTH;
      const tipY = this.y + Math.sin(this.angle) * GUN_LENGTH;
      BulletManager.spawn(tipX, tipY, this.angle);
      Effects.spawnMuzzleFlash(this.x, this.y, this.angle);
      this.shootFlash = 0.08;
    }

    this.animTimer += dt;
    this.walkBob = this.moving ? Math.sin(this.animTimer * 11) * 1.5 : 0;
  }

  takeDamage(amount) {
    if (this.iFrames > 0 || !this.alive) return;
    this.health -= amount;
    this.iFrames = 1.5;
    Effects.spawnScreenFlash();
    if (this.health <= 0) {
      this.health = 0;
      this.lives--;
      if (this.lives <= 0) {
        this.alive = false;
        this.dieTimer = 1.5;
        Effects.spawnExplosion(this.x, this.y, '#44AAFF', 16);
        setTimeout(() => { if (gameState === 'PLAYING') triggerGameOver(false); }, 1500);
      } else {
        this.health = this.maxHealth;
        this.iFrames = 2.5;
        Effects.spawnExplosion(this.x, this.y, '#44AAFF', 8);
        Effects.spawnHitNumber(this.x, this.y - 10, 'LIFE LOST!');
      }
    }
  }

  render(ctx) {
    if (!this.alive) return;
    const blink = this.iFrames > 0 && Math.floor(this.iFrames * 10) % 2 === 0;
    if (blink) return;

    const bob = Math.round(this.walkBob);
    ctx.save();
    ctx.translate(Math.round(this.x), Math.round(this.y + bob));
    ctx.rotate(this.angle);

    // Shadow
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#000000';
    ctx.fillRect(-5, -4, 10, 10);
    ctx.globalAlpha = 1;

    // Gun barrel
    ctx.fillStyle = '#777777';
    ctx.fillRect(0, -1, 8, 2);
    ctx.fillStyle = '#AAAAAA';
    ctx.fillRect(1, -1, 6, 1);
    // Gun grip
    ctx.fillStyle = '#555555';
    ctx.fillRect(0, -2, 3, 4);

    // Body dark
    ctx.fillStyle = '#004477';
    ctx.fillRect(-5, -5, 10, 10);
    // Body main
    ctx.fillStyle = '#0077BB';
    ctx.fillRect(-4, -4, 9, 9);
    // Body highlight (top half)
    ctx.fillStyle = '#0099DD';
    ctx.fillRect(-4, -4, 8, 4);
    // Chest detail
    ctx.fillStyle = '#005599';
    ctx.fillRect(-2, 0, 4, 3);
    ctx.fillRect(-1, 1, 2, 1);

    // Visor glow
    ctx.fillStyle = this.shootFlash > 0 ? '#FFFFFF' : '#55EEFF';
    ctx.fillRect(0, -4, 4, 3);
    ctx.fillStyle = this.shootFlash > 0 ? '#AAFFFF' : '#AAEEFF';
    ctx.fillRect(1, -4, 2, 1);

    ctx.restore();
  }
}

// ============================================================
// ENEMY BASE CLASS
// ============================================================
function shadeColor(hex, amt) {
  const r = Math.max(0, Math.min(255, parseInt(hex.slice(1,3),16) + amt));
  const g = Math.max(0, Math.min(255, parseInt(hex.slice(3,5),16) + amt));
  const b = Math.max(0, Math.min(255, parseInt(hex.slice(5,7),16) + amt));
  return `#${r.toString(16).padStart(2,'0')}${g.toString(16).padStart(2,'0')}${b.toString(16).padStart(2,'0')}`;
}

class Enemy {
  constructor(x, y, type, color, hp, speed, hw, hh, damage) {
    this.x = x; this.y = y;
    this.type = type;
    this.color = color;
    this.darkColor = shadeColor(color, -50);
    this.hp = hp; this.maxHp = hp;
    this.speed = speed;
    this.hw = hw; this.hh = hh;
    this.damage = damage;
    this.angle = 0;
    this.alive = true;
    this.hitFlash = 0;
    this.animTimer = 0;
    this.walkBob = 0;
    this.contactCooldown = 0;
  }

  update(dt) {
    if (!this.alive) return;
    this.animTimer += dt;
    this.behavior(dt);
    this.walkBob = Math.sin(this.animTimer * 9) * 1;
    if (this.hitFlash > 0) this.hitFlash -= dt;
    if (this.contactCooldown > 0) this.contactCooldown -= dt;
    if (this.contactCooldown <= 0 && player && player.alive) {
      if (aabb(this.x, this.y, this.hw * 2, this.hh * 2, player.x, player.y, player.hw * 2, player.hh * 2)) {
        player.takeDamage(this.damage);
        this.contactCooldown = 1.0;
      }
    }
  }

  seek(dt) {
    if (!player || !player.alive) return;
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1) {
      this.angle = Math.atan2(dy, dx);
      this.x += (dx / dist) * this.speed * dt;
      this.y += (dy / dist) * this.speed * dt;
    }
  }

  behavior(dt) { this.seek(dt); }

  takeDamage(amount, bx, by) {
    this.hp -= amount;
    this.hitFlash = 0.1;
    Effects.spawnHitSpark(bx !== undefined ? bx : this.x, by !== undefined ? by : this.y);
    if (this.hp <= 0) {
      this.alive = false;
      Effects.spawnExplosion(this.x, this.y, this.color, 10);
      const pts = Score.addKill(this.type);
      Effects.spawnHitNumber(this.x, this.y - 8,
        '+' + pts + (Score.multiplier > 1 ? ' x' + Score.multiplier : ''));
      LevelManager.onEnemyKilled();
      if (this.type === 'tank' && Math.random() < 0.6) {
        PickupManager.spawn(this.x, this.y, 'health');
      }
    }
  }

  render(ctx) {
    const bob = Math.round(this.walkBob);
    const flash = this.hitFlash > 0;
    const w = this.hw * 2, h = this.hh * 2;

    ctx.save();
    ctx.translate(Math.round(this.x), Math.round(this.y + bob));
    ctx.rotate(this.angle);

    ctx.globalAlpha = 0.2;
    ctx.fillStyle = '#000000';
    ctx.fillRect(-w/2 + 1, -h/2 + 1, w, h);
    ctx.globalAlpha = 1;

    ctx.fillStyle = flash ? '#FFFFFF' : this.darkColor;
    ctx.fillRect(-w/2, -h/2, w, h);
    ctx.fillStyle = flash ? '#FFCCCC' : this.color;
    ctx.fillRect(-w/2 + 1, -h/2 + 1, w - 1, h - 1);

    ctx.restore();
  }
}

// ============================================================
// ENEMY TYPES
// ============================================================
class Grunt extends Enemy {
  constructor(x, y) {
    super(x, y, 'grunt', '#FF2244', 2, 45, 5, 5, 10);
  }

  render(ctx) {
    const bob = Math.round(this.walkBob);
    const flash = this.hitFlash > 0;
    ctx.save();
    ctx.translate(Math.round(this.x), Math.round(this.y + bob));
    ctx.rotate(this.angle);

    // Shadow
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = '#000000';
    ctx.fillRect(-4, -4, 10, 10);
    ctx.globalAlpha = 1;

    // Outer body
    ctx.fillStyle = flash ? '#FFFFFF' : '#881122';
    ctx.fillRect(-5, -5, 10, 10);
    // Inner body
    ctx.fillStyle = flash ? '#FFAAAA' : '#FF2244';
    ctx.fillRect(-4, -4, 9, 9);
    // Highlight
    ctx.fillStyle = flash ? '#FFFFFF' : '#FF5566';
    ctx.fillRect(-4, -4, 8, 4);

    // Armor chest
    ctx.fillStyle = flash ? '#FF4455' : '#CC1133';
    ctx.fillRect(-2, 0, 4, 3);

    // Eyes (facing right = forward)
    ctx.fillStyle = flash ? '#FF0000' : '#FFEEEE';
    ctx.fillRect(0, -4, 2, 2);
    ctx.fillRect(0, 1, 2, 2);
    // Pupils
    ctx.fillStyle = '#000000';
    ctx.fillRect(1, -3, 1, 1);
    ctx.fillRect(1, 2, 1, 1);

    ctx.restore();
  }
}

class Flanker extends Enemy {
  constructor(x, y) {
    super(x, y, 'flanker', '#FF8800', 3, 60, 5, 5, 15);
    this.wobblePhase = Math.random() * Math.PI * 2;
    this.wobbleSpeed = 3.5 + Math.random() * 2;
  }

  behavior(dt) {
    if (!player || !player.alive) return;
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1) {
      this.wobblePhase += this.wobbleSpeed * dt;
      const nx = dx / dist, ny = dy / dist;
      const px = -ny, py = nx;
      const wobble = Math.sin(this.wobblePhase) * 0.6;
      const fx = nx + px * wobble;
      const fy = ny + py * wobble;
      const flen = Math.hypot(fx, fy) || 1;
      this.angle = Math.atan2(fy / flen, fx / flen);
      this.x += (fx / flen) * this.speed * dt;
      this.y += (fy / flen) * this.speed * dt;
    }
  }

  render(ctx) {
    const bob = Math.round(this.walkBob);
    const flash = this.hitFlash > 0;
    ctx.save();
    ctx.translate(Math.round(this.x), Math.round(this.y + bob));
    ctx.rotate(this.angle);

    ctx.globalAlpha = 0.2;
    ctx.fillStyle = '#000000';
    ctx.fillRect(-4, -4, 10, 10);
    ctx.globalAlpha = 1;

    // Outer
    ctx.fillStyle = flash ? '#FFFFFF' : '#885500';
    ctx.fillRect(-5, -5, 10, 10);
    // Inner
    ctx.fillStyle = flash ? '#FFDDAA' : '#FF8800';
    ctx.fillRect(-4, -4, 9, 9);
    // Highlight
    ctx.fillStyle = flash ? '#FFFFFF' : '#FFAA44';
    ctx.fillRect(-4, -4, 8, 4);

    // Antenna
    ctx.fillStyle = flash ? '#FFFFFF' : '#FFCC00';
    ctx.fillRect(2, -8, 1, 4);
    ctx.fillRect(1, -9, 3, 1);
    ctx.fillRect(0, -10, 1, 1);
    ctx.fillRect(4, -10, 1, 1);

    // Side spikes
    ctx.fillStyle = flash ? '#FFAAAA' : '#FF6600';
    ctx.fillRect(-6, -2, 1, 4);
    ctx.fillRect(5, -2, 1, 4);

    // Eyes
    ctx.fillStyle = flash ? '#FF8800' : '#111111';
    ctx.fillRect(0, -3, 2, 2);
    ctx.fillRect(0, 1, 2, 2);
    ctx.fillStyle = flash ? '#FFFFFF' : '#FFAA00';
    ctx.fillRect(0, -3, 1, 1);
    ctx.fillRect(0, 1, 1, 1);

    ctx.restore();
  }
}

class Tank extends Enemy {
  constructor(x, y) {
    super(x, y, 'tank', '#BB00FF', 10, 28, 7, 7, 20);
  }

  render(ctx) {
    const bob = Math.round(this.walkBob * 0.5);
    const flash = this.hitFlash > 0;
    ctx.save();
    ctx.translate(Math.round(this.x), Math.round(this.y + bob));
    ctx.rotate(this.angle);

    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#000000';
    ctx.fillRect(-6, -6, 15, 15);
    ctx.globalAlpha = 1;

    // Outer armor
    ctx.fillStyle = flash ? '#FFFFFF' : '#550088';
    ctx.fillRect(-7, -7, 14, 14);
    // Main body
    ctx.fillStyle = flash ? '#EECCFF' : '#BB00FF';
    ctx.fillRect(-6, -6, 13, 13);
    // Highlight
    ctx.fillStyle = flash ? '#FFFFFF' : '#CC66FF';
    ctx.fillRect(-6, -6, 12, 6);

    // Side armor plates
    ctx.fillStyle = flash ? '#DDAAFF' : '#8800CC';
    ctx.fillRect(-7, -4, 2, 8);
    ctx.fillRect(5, -4, 2, 8);
    ctx.fillRect(-4, -7, 8, 2);

    // Gun barrel
    ctx.fillStyle = flash ? '#FFFFFF' : '#770099';
    ctx.fillRect(2, -2, 8, 4);
    ctx.fillStyle = flash ? '#EEEEFF' : '#550077';
    ctx.fillRect(2, -2, 7, 1);

    // Eyes
    ctx.fillStyle = flash ? '#BB00FF' : '#FFFFFF';
    ctx.fillRect(0, -5, 3, 3);
    ctx.fillRect(0, 2, 3, 3);
    ctx.fillStyle = '#FF00FF';
    ctx.fillRect(1, -4, 1, 1);
    ctx.fillRect(1, 3, 1, 1);

    // HP bar (floats above, rotated back to screen space)
    ctx.restore();
    ctx.save();
    ctx.translate(Math.round(this.x), Math.round(this.y + bob));
    const hpFrac = this.hp / this.maxHp;
    ctx.fillStyle = '#111111';
    ctx.fillRect(-7, -10, 14, 3);
    ctx.fillStyle = hpFrac > 0.5 ? '#00FF44' : hpFrac > 0.25 ? '#FFFF00' : '#FF2244';
    ctx.fillRect(-7, -10, Math.round(14 * hpFrac), 3);
    ctx.restore();
  }
}

// ============================================================
// PICKUP MANAGER
// ============================================================
const PickupManager = {
  pickups: [],

  reset() { this.pickups = []; },

  spawn(x, y, type) {
    this.pickups.push({ x, y, type, life: 8.0, animTimer: 0 });
  },

  update(dt) {
    this.pickups = this.pickups.filter(p => {
      p.life -= dt;
      p.animTimer += dt;
      if (p.life <= 0) return false;
      if (player && player.alive) {
        if (aabb(p.x, p.y, 8, 8, player.x, player.y, player.hw * 2, player.hh * 2)) {
          player.health = Math.min(player.maxHealth, player.health + 30);
          Effects.spawnHitNumber(p.x, p.y - 6, '+30 HP');
          Effects.spawnExplosion(p.x, p.y, '#00FF88', 5);
          return false;
        }
      }
      return true;
    });
  },

  render(ctx) {
    for (const p of this.pickups) {
      const bob = Math.sin(p.animTimer * 4) * 2;
      const blink = p.life < 2.5 && Math.floor(p.life * 7) % 2 === 0;
      if (blink) continue;
      ctx.save();
      ctx.translate(Math.round(p.x), Math.round(p.y + bob));
      if (p.type === 'health') {
        // Red cross
        ctx.fillStyle = '#CC0000';
        ctx.fillRect(-5, -2, 10, 4);
        ctx.fillRect(-2, -5, 4, 10);
        ctx.fillStyle = '#FF4444';
        ctx.fillRect(-4, -1, 8, 2);
        ctx.fillRect(-1, -4, 2, 8);
        ctx.fillStyle = '#FF8888';
        ctx.fillRect(-4, -1, 2, 1);
      }
      ctx.restore();
    }
  }
};

// ============================================================
// ENEMY MANAGER
// ============================================================
const EnemyManager = {
  enemies: [],
  spawnTimer: 0,
  spawnInterval: 3.5,
  maxEnemies: 8,
  types: ['grunt'],

  reset() { this.enemies = []; this.spawnTimer = 0; },

  configure(config) {
    this.spawnInterval = config.spawnInterval;
    this.maxEnemies = config.maxEnemies;
    this.types = config.types;
    this.enemies = [];
    this.spawnTimer = 1.5;
  },

  spawnFromEdge() {
    const edge = Math.floor(Math.random() * 4);
    const m = 14;
    let x, y;
    switch (edge) {
      case 0: x = Math.random() * VIRTUAL_W; y = -m; break;
      case 1: x = VIRTUAL_W + m; y = Math.random() * VIRTUAL_H; break;
      case 2: x = Math.random() * VIRTUAL_W; y = VIRTUAL_H + m; break;
      default: x = -m; y = Math.random() * VIRTUAL_H; break;
    }
    const t = this.types[Math.floor(Math.random() * this.types.length)];
    const Cls = { grunt: Grunt, flanker: Flanker, tank: Tank }[t];
    this.enemies.push(new Cls(x, y));
  },

  update(dt) {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.enemies.length < this.maxEnemies) {
      this.spawnTimer = this.spawnInterval * (0.7 + Math.random() * 0.6);
      this.spawnFromEdge();
    }
    this.enemies.forEach(e => e.update(dt));
    this.enemies = this.enemies.filter(e => e.alive);
  },

  render(ctx) {
    this.enemies.forEach(e => e.render(ctx));
  }
};

// ============================================================
// LEVEL CONFIGS & MANAGER
// ============================================================
const LEVEL_CONFIGS = {
  1: { spawnInterval: 3.5, maxEnemies: 8,  types: ['grunt'],                   killsRequired: 10 },
  2: { spawnInterval: 3.0, maxEnemies: 10, types: ['grunt', 'flanker'],         killsRequired: 20 },
  3: { spawnInterval: 2.5, maxEnemies: 12, types: ['grunt', 'flanker'],         killsRequired: 35 },
  4: { spawnInterval: 2.0, maxEnemies: 14, types: ['grunt', 'flanker', 'tank'], killsRequired: 50 },
  5: { spawnInterval: 1.5, maxEnemies: 15, types: ['grunt', 'flanker', 'tank'], killsRequired: 75 },
};

const LevelManager = {
  currentLevel: 1,
  killCount: 0,

  reset() { this.currentLevel = 1; this.killCount = 0; },

  onEnemyKilled() {
    this.killCount++;
    const needed = LEVEL_CONFIGS[this.currentLevel].killsRequired;
    if (this.killCount >= needed && gameState === 'PLAYING') {
      if (this.currentLevel >= MAX_LEVEL) triggerGameOver(true);
      else triggerLevelComplete();
    }
  },

  nextLevel() {
    this.currentLevel++;
    EnemyManager.configure(LEVEL_CONFIGS[this.currentLevel]);
    PickupManager.reset();
    BulletManager.reset();
    gameState = 'PLAYING';
  },

  getProgress() {
    return Math.min(1, this.killCount / LEVEL_CONFIGS[this.currentLevel].killsRequired);
  }
};

// ============================================================
// GAME MANAGEMENT
// ============================================================
function startGame() {
  Score.reset();
  LevelManager.reset();
  Effects.reset();
  BulletManager.reset();
  PickupManager.reset();
  player = new Player();
  EnemyManager.configure(LEVEL_CONFIGS[1]);
  gameState = 'PLAYING';
  victory = false;
  paused = false;
}

function triggerLevelComplete() {
  gameState = 'LEVEL_COMPLETE';
  levelCompleteTimer = 3.5;
  EnemyManager.enemies = [];
  BulletManager.reset();
}

function triggerGameOver(isVictory) {
  gameState = 'GAME_OVER';
  victory = isVictory;
  gameOverTimer = isVictory ? 4.5 : 4.0;
  HighScores.save(Score.value);
}

// ============================================================
// RENDERING HELPERS
// ============================================================
function drawText(text, x, y, color = '#00FFCC', size = '8px') {
  ctx.font = `${size} monospace`;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawTextCentered(text, y, color = '#00FFCC', size = '8px') {
  ctx.font = `${size} monospace`;
  ctx.fillStyle = color;
  const w = ctx.measureText(text).width;
  ctx.fillText(text, Math.round((VIRTUAL_W - w) / 2), y);
}

function drawGlowText(text, x, y, color, glowColor, size = '16px') {
  ctx.font = `bold ${size} monospace`;
  ctx.fillStyle = glowColor;
  ctx.globalAlpha = 0.35;
  for (let ox = -2; ox <= 2; ox++) {
    for (let oy = -2; oy <= 2; oy++) {
      if (ox !== 0 || oy !== 0) ctx.fillText(text, x + ox, y + oy);
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawGlowTextCentered(text, y, color, glowColor, size = '16px') {
  ctx.font = `bold ${size} monospace`;
  const w = ctx.measureText(text).width;
  drawGlowText(text, Math.round((VIRTUAL_W - w) / 2), y, color, glowColor, size);
}

function drawBackground() {
  if (bgPattern) {
    ctx.fillStyle = bgPattern;
  } else {
    ctx.fillStyle = '#06060F';
  }
  ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
}

function drawHeart(x, y, filled) {
  ctx.fillStyle = filled ? '#FF3355' : '#220011';
  ctx.fillRect(x - 3, y + 1, 6, 4);
  ctx.fillRect(x - 2, y, 4, 1);
  ctx.fillRect(x - 1, y - 1, 2, 1);
  ctx.fillRect(x + 1, y - 1, 1, 1);
  ctx.fillRect(x - 1, y + 4, 2, 1);
  if (filled) {
    ctx.fillStyle = '#FF7788';
    ctx.fillRect(x - 2, y + 1, 1, 2);
  }
}

function drawHUD() {
  ctx.imageSmoothingEnabled = false;

  // Score
  drawText('SCORE', 4, 9, '#556666', '5px');
  drawText(String(Score.value).padStart(7, '0'), 4, 17, '#00FFCC', '8px');

  // Level + progress bar (center-top)
  const lvl = LevelManager.currentLevel;
  drawText(`LVL ${lvl}/${MAX_LEVEL}`, VIRTUAL_W / 2 - 16, 9, '#556666', '5px');
  ctx.fillStyle = '#1A1A2E';
  ctx.fillRect(VIRTUAL_W / 2 - 20, 11, 40, 4);
  const prog = LevelManager.getProgress();
  ctx.fillStyle = prog >= 1 ? '#FFFF00' : '#00CCFF';
  ctx.fillRect(VIRTUAL_W / 2 - 20, 11, Math.round(40 * prog), 4);
  ctx.fillStyle = '#334455';
  ctx.fillRect(VIRTUAL_W / 2 - 20, 11, 40, 1); // top sheen

  // Lives (top-right, hearts)
  if (player) {
    for (let i = 0; i < 3; i++) {
      drawHeart(VIRTUAL_W - 7 - i * 10, 6, i < player.lives);
    }

    // Health bar (bottom-left)
    const barX = 4, barY = VIRTUAL_H - 9, barW = 70, barH = 4;
    drawText('HP', barX, barY - 1, '#445555', '5px');
    ctx.fillStyle = '#111122';
    ctx.fillRect(barX, barY, barW, barH);
    const hpFrac = player.health / player.maxHealth;
    const hpColor = hpFrac > 0.5 ? '#00EE44' : hpFrac > 0.25 ? '#FFDD00' : '#FF2244';
    ctx.fillStyle = hpColor;
    ctx.fillRect(barX, barY, Math.round(barW * hpFrac), barH);
    // Shine
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(barX, barY, Math.round(barW * hpFrac), 1);
    // HP number
    drawText(`${player.health}/${player.maxHealth}`, barX + barW + 3, barY + 4, '#445566', '5px');
  }

  // Kill counter (bottom-right)
  const cfg = LEVEL_CONFIGS[LevelManager.currentLevel];
  drawText(`KILLS ${LevelManager.killCount}/${cfg.killsRequired}`,
    VIRTUAL_W - 72, VIRTUAL_H - 3, '#556677', '6px');

  // Combo display (center)
  if (Score.displayTimer > 0 && Score.displayMultiplier > 1) {
    const alpha = Math.min(1, Score.displayTimer * 1.5);
    ctx.globalAlpha = alpha;
    const txt = `x${Score.displayMultiplier} COMBO!`;
    ctx.font = 'bold 10px monospace';
    const tw = ctx.measureText(txt).width;
    ctx.fillStyle = Score.displayMultiplier >= 3 ? '#FF8800' : '#FFFF00';
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        if (ox !== 0 || oy !== 0) ctx.fillText(txt, Math.round((VIRTUAL_W - tw) / 2) + ox, VIRTUAL_H / 2 - 25 + oy);
      }
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(txt, Math.round((VIRTUAL_W - tw) / 2), VIRTUAL_H / 2 - 25);
    ctx.globalAlpha = 1;
  }
}

function drawCursor() {
  const mx = Math.round(Input.mouse.x);
  const my = Math.round(Input.mouse.y);
  ctx.strokeStyle = '#00FFCC';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(mx - 6, my); ctx.lineTo(mx - 2, my);
  ctx.moveTo(mx + 2, my); ctx.lineTo(mx + 6, my);
  ctx.moveTo(mx, my - 6); ctx.lineTo(mx, my - 2);
  ctx.moveTo(mx, my + 2); ctx.lineTo(mx, my + 6);
  ctx.stroke();
  ctx.fillStyle = '#00FFCC';
  ctx.fillRect(mx, my, 1, 1);
}

// ============================================================
// MENU RENDERING
// ============================================================
function renderMenu() {
  drawBackground();

  // Scan lines overlay
  ctx.fillStyle = 'rgba(0,255,200,0.015)';
  for (let y = 0; y < VIRTUAL_H; y += 3) {
    ctx.fillRect(0, y, VIRTUAL_W, 1);
  }

  if (menuScreen === 'main') renderMainMenu();
  else if (menuScreen === 'instructions') renderInstructions();
  else if (menuScreen === 'highscores') renderHighScores();

  drawCursor();
}

function renderMainMenu() {
  // Decorative border
  ctx.strokeStyle = '#00FFCC';
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.15;
  ctx.strokeRect(5, 5, VIRTUAL_W - 10, VIRTUAL_H - 10);
  ctx.globalAlpha = 1;

  // Title
  drawGlowTextCentered('NEON SIEGE', 48, '#00FFCC', '#00FFCC', '22px');

  // Subtitle (blinking)
  if (Math.floor(menuAnimTimer * 1.5) % 2 === 0) {
    drawTextCentered('2D TOP-DOWN SHOOTER', 60, '#335566', '6px');
  }

  // Separator
  ctx.fillStyle = '#00FFCC';
  ctx.globalAlpha = 0.2;
  ctx.fillRect(VIRTUAL_W / 2 - 60, 67, 120, 1);
  ctx.globalAlpha = 1;

  // Menu items
  const items = ['  START GAME  ', ' INSTRUCTIONS ', '  HIGH SCORES '];
  const itemColors = ['#00FFCC', '#00DDAA', '#00BBAA'];

  // Mouse hover detection
  items.forEach((item, i) => {
    const itemY = 108 + i * 20;
    if (Input.mouse.y >= itemY - 10 && Input.mouse.y < itemY + 3 &&
        Input.mouse.x >= VIRTUAL_W / 2 - 52 && Input.mouse.x < VIRTUAL_W / 2 + 52) {
      menuSelection = i;
    }
    const selected = menuSelection === i;
    if (selected) {
      ctx.fillStyle = 'rgba(0,255,200,0.08)';
      ctx.fillRect(VIRTUAL_W / 2 - 55, itemY - 10, 110, 13);
      ctx.fillStyle = '#00FFCC';
      ctx.globalAlpha = 0.5;
      ctx.fillRect(VIRTUAL_W / 2 - 57, itemY - 10, 2, 13);
      ctx.fillRect(VIRTUAL_W / 2 + 55, itemY - 10, 2, 13);
      ctx.globalAlpha = 1;
    }
    ctx.font = 'bold 8px monospace';
    ctx.fillStyle = selected ? itemColors[i] : '#224433';
    const tw = ctx.measureText(item).width;
    ctx.fillText(item, Math.round((VIRTUAL_W - tw) / 2), itemY);
  });

  // Click on menu
  if (Input.consumeClick()) handleMenuSelect();

  // Footer
  ctx.fillStyle = '#222233';
  ctx.fillRect(0, VIRTUAL_H - 18, VIRTUAL_W, 18);
  drawTextCentered('ARROWS/WASD: MOVE  |  MOUSE: AIM  |  CLICK: FIRE', VIRTUAL_H - 8, '#334455', '5px');
  drawTextCentered('NAVIGATE: ARROW KEYS   SELECT: ENTER', VIRTUAL_H - 2, '#334455', '5px');
}

function renderInstructions() {
  drawGlowTextCentered('HOW TO PLAY', 22, '#00FFCC', '#00FFCC', '12px');

  const lines = [
    { label: 'MOVEMENT', value: 'ARROW KEYS or WASD' },
    { label: 'AIM', value: 'MOVE MOUSE' },
    { label: 'SHOOT', value: 'LEFT CLICK (hold to rapid-fire)' },
    { label: 'PAUSE', value: 'ESC or P' },
    { sep: 'ENEMIES' },
    { label: 'RED GRUNT', value: '2 HP  \u2022  100 PTS  \u2022  CHASER' },
    { label: 'ORG FLANKER', value: '3 HP  \u2022  150 PTS  \u2022  WEAVES' },
    { label: 'PRP TANK', value: '10 HP \u2022  300 PTS  \u2022  HEAVY' },
    { sep: 'SCORING' },
    { label: '3 KILLS', value: 'x2 COMBO MULTIPLIER' },
    { label: '5 KILLS', value: 'x3 COMBO MULTIPLIER' },
    { label: 'TANK DROP', value: 'HEALTH PICKUP (+30 HP)' },
  ];

  let y = 38;
  for (const line of lines) {
    if (line.sep) {
      y += 3;
      drawTextCentered('- ' + line.sep + ' -', y, '#334455', '6px');
      y += 11;
    } else {
      drawText(line.label, 18, y, '#446655', '6px');
      drawText(line.value, 100, y, '#00FFCC', '6px');
      y += 11;
    }
  }

  drawTextCentered('PRESS ENTER OR ESC TO GO BACK', VIRTUAL_H - 5, '#334455', '6px');
  if (Input.consumeClick()) { menuScreen = 'main'; menuSelection = 0; }
}

function renderHighScores() {
  drawGlowTextCentered('HIGH SCORES', 22, '#FFCC00', '#FF8800', '12px');

  ctx.fillStyle = '#FFCC00';
  ctx.globalAlpha = 0.2;
  ctx.fillRect(VIRTUAL_W / 2 - 70, 27, 140, 1);
  ctx.globalAlpha = 1;

  const scores = HighScores.load();
  if (scores.length === 0) {
    drawTextCentered('NO SCORES YET', VIRTUAL_H / 2 - 10, '#335544', '8px');
    drawTextCentered('BE THE FIRST!', VIRTUAL_H / 2 + 5, '#335544', '8px');
  } else {
    const rankColors = ['#FFCC00', '#AAAAAA', '#CC8844', '#556677', '#445566'];
    scores.slice(0, 5).forEach((s, i) => {
      const y = 50 + i * 22;
      const col = rankColors[i];
      const medals = ['\u2605', '\u2605', '\u2605', '\u2606', '\u2606'];
      drawText(medals[i], 52, y, col, '9px');
      drawText(String(s.score).padStart(7, '0'), 70, y, col, '10px');
      const d = new Date(s.date);
      drawText(`${d.getMonth()+1}/${d.getDate()}/${String(d.getFullYear()).slice(2)}`, 180, y, '#334455', '6px');
    });
  }

  drawTextCentered('PRESS ENTER OR ESC TO GO BACK', VIRTUAL_H - 5, '#334455', '6px');
  if (Input.consumeClick()) { menuScreen = 'main'; menuSelection = 0; }
}

// ============================================================
// GAME RENDERING
// ============================================================
function renderGame() {
  drawBackground();
  BulletManager.render(ctx);
  PickupManager.render(ctx);
  EnemyManager.render(ctx);
  if (player) player.render(ctx);
  Effects.render(ctx);
  drawHUD();
}

function renderPauseOverlay() {
  ctx.fillStyle = 'rgba(0,0,15,0.65)';
  ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
  drawGlowTextCentered('PAUSED', VIRTUAL_H / 2 - 6, '#00FFCC', '#00FFCC', '18px');
  drawTextCentered('ESC OR P TO RESUME', VIRTUAL_H / 2 + 14, '#334455', '7px');
}

function renderLevelComplete() {
  renderGame();
  ctx.fillStyle = 'rgba(0,0,20,0.72)';
  ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);

  const lvl = LevelManager.currentLevel;
  drawGlowTextCentered(`LEVEL ${lvl} CLEAR!`, 76, '#FFFF00', '#FF8800', '18px');

  drawTextCentered(`SCORE: ${String(Score.value).padStart(7, '0')}`, 100, '#00FFCC', '9px');
  drawTextCentered(`KILLS: ${LevelManager.killCount}`, 114, '#00FFCC', '8px');

  if (levelCompleteTimer > 2.5) {
    if (Math.floor(levelCompleteTimer * 2.5) % 2 === 0)
      drawTextCentered('WAVE CLEARED — STAND BY...', 148, '#446655', '7px');
  } else {
    const countdown = Math.ceil(levelCompleteTimer);
    drawTextCentered(`NEXT LEVEL IN ${countdown}...`, 148, '#FFFF00', '8px');
  }
}

function renderGameOver() {
  renderGame();
  ctx.fillStyle = 'rgba(0,0,10,0.82)';
  ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);

  if (victory) {
    drawGlowTextCentered('VICTORY!', 65, '#FFFF00', '#FF8800', '22px');
    drawTextCentered('THE NEON GRID IS SAVED', 83, '#00FFCC', '7px');
  } else {
    drawGlowTextCentered('GAME OVER', 65, '#FF2244', '#FF0000', '20px');
    drawTextCentered('THE GRID HAS FALLEN', 83, '#664444', '7px');
  }

  ctx.fillStyle = 'rgba(0,255,200,0.1)';
  ctx.fillRect(VIRTUAL_W / 2 - 65, 92, 130, 60);
  drawTextCentered('FINAL SCORE', 104, '#556677', '6px');
  drawGlowTextCentered(String(Score.value).padStart(7, '0'), 116, '#FFFFFF', '#00FFCC', '12px');
  drawTextCentered(`LEVEL ${LevelManager.currentLevel} / ${MAX_LEVEL}   KILLS ${LevelManager.killCount}`, 130, '#00FFCC', '7px');
  drawTextCentered(`MAX COMBO  x${Math.max(1, Score.displayMultiplier)}`, 142, '#FFCC00', '7px');

  if (gameOverTimer < 2.5 && Math.floor(gameOverTimer * 2) % 2 === 0) {
    drawTextCentered('PRESS ENTER OR SPACE TO CONTINUE', 170, '#334455', '7px');
  }
}

// ============================================================
// UPDATE FUNCTIONS
// ============================================================
function updateMenu(dt) {
  menuAnimTimer += dt;
}

function updateGame(dt) {
  if (paused) return;
  Score.update(dt);
  if (player) player.update(dt);
  EnemyManager.update(dt);
  BulletManager.update(dt);
  Effects.update(dt);
  PickupManager.update(dt);
}

function updateLevelComplete(dt) {
  Effects.update(dt);
  levelCompleteTimer -= dt;
  if (levelCompleteTimer <= 0) LevelManager.nextLevel();
}

function updateGameOver(dt) {
  Effects.update(dt);
  gameOverTimer -= dt;
  if (gameOverTimer < 2.5 && Input.consumeClick()) {
    menuScreen = 'main'; menuSelection = 0; gameState = 'MENU';
  }
}

// ============================================================
// MAIN GAME LOOP
// ============================================================
function gameLoop(timestamp) {
  if (lastTime === 0) lastTime = timestamp;
  const dt = Math.min((timestamp - lastTime) / 1000, 0.05);
  lastTime = timestamp;

  ctx.imageSmoothingEnabled = false;

  switch (gameState) {
    case 'MENU':
      updateMenu(dt);
      renderMenu();
      break;
    case 'PLAYING':
      updateGame(dt);
      renderGame();
      if (paused) renderPauseOverlay();
      drawCursor();
      break;
    case 'LEVEL_COMPLETE':
      updateLevelComplete(dt);
      renderLevelComplete();
      drawCursor();
      break;
    case 'GAME_OVER':
      updateGameOver(dt);
      renderGameOver();
      drawCursor();
      break;
  }

  requestAnimationFrame(gameLoop);
}

// ============================================================
// INIT
// ============================================================
function init() {
  Input.init();
  BulletManager.init();
  createBgPattern();
  requestAnimationFrame(gameLoop);
}

init();

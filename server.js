import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  WORLD_BOUNDS,
  COURT_BOUNDS,
  LANDMARKS,
  clamp,
  getShoreZ,
  getTerrainHeight,
  getSurfaceHeight,
  getWaveHeight,
  getInteractiveSeats,
} from './public/js/math.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const THREE_DIR = path.join(__dirname, 'node_modules', 'three');
const PORT = Number(process.env.PORT || 3000);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function sendFile(res, baseDir, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.resolve(baseDir, safePath);
  if (!fullPath.startsWith(path.resolve(baseDir))) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(fullPath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(reqUrl.pathname);

  if (pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (pathname.startsWith('/vendor/three/')) {
    const rel = pathname.slice('/vendor/three/'.length);
    sendFile(res, THREE_DIR, rel);
    return;
  }

  const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
  sendFile(res, PUBLIC_DIR, rel);
});

const wss = new WebSocketServer({ server });

// ---- World & Multiplayer State ----
const startTime = Date.now();
const SEATS = getInteractiveSeats();

const worldState = {
  timeOfDay: 'sunset', // 'sunrise' | 'noon' | 'sunset' | 'night'
  bonfireLit: true,
  trackIndex: 0,
  musicPlaying: true,
  botCount: 5,
  score: { blue: 0, red: 0 },
  volleyball: {
    x: COURT_BOUNDS.centerX - 2.2,
    y: COURT_BOUNDS.groundY + 2.6,
    z: COURT_BOUNDS.centerZ,
    vx: 1.8,
    vy: 3.5,
    vz: 0.4,
    lastHitterId: null,
    rallyCount: 0,
    scoreCooldown: 0,
    waterIdleTimer: 0,
  },
  shells: [],
};

let shellSeq = 1;
function createShell(idOverride = null) {
  const x = clamp((Math.random() - 0.5) * 64, -33, 33);
  const shoreZ = getShoreZ(x);
  const z = shoreZ + (Math.random() * 5.8 - 0.8);
  const y = Math.max(getTerrainHeight(x, z), 0.02) + 0.09;
  const kinds = ['conch', 'scallop', 'starfish'];
  return {
    id: idOverride || `shell-${shellSeq++}`,
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    z: Number(z.toFixed(2)),
    rotY: Number((Math.random() * Math.PI * 2).toFixed(2)),
    kind: kinds[Math.floor(Math.random() * kinds.length)],
  };
}

for (let i = 0; i < 14; i++) {
  worldState.shells.push(createShell());
}

// Human clients map: id -> { ws, player }
const humanClients = new Map();
let playerSeq = 1;

// AI Beach Companions
const BOT_PROFILES = [
  {
    id: 'bot-1',
    name: '阿海',
    color: '#2596be',
    hat: 'cap',
    role: 'volleyball-left',
    homeX: 9.2,
    homeZ: 12.0,
    greetings: ['来一局沙滩排球吗？🏐', '好球！准备接招～', '今天海风真舒服！'],
  },
  {
    id: 'bot-2',
    name: '小椰',
    color: '#ef6351',
    hat: 'sunhat',
    role: 'volleyball-right',
    homeX: 16.8,
    homeZ: 12.0,
    greetings: ['红队绝对不会输的！🔥', '哇，这球接得漂亮！', '日落的橘子海太浪漫了～'],
  },
  {
    id: 'bot-3',
    name: 'Luna',
    color: '#2ec4b6',
    hat: 'shades',
    role: 'dancer-tiki',
    homeX: -15.5,
    homeZ: 15.8,
    greetings: ['跟着音乐一起摇摆吧 🎵', '吧台的旋律超有海岛氛围！', '去栈道看烟花超赞 ✨'],
  },
  {
    id: 'bot-4',
    name: 'Kiki',
    color: '#f4a261',
    hat: 'sunhat',
    role: 'swimmer',
    homeX: 3.5,
    homeZ: -2.8,
    greetings: ['海水清凉透亮，快来游泳！🏊', '海浪一浪一浪好治愈～', '刚在浅滩捡到一枚海星 ⭐'],
  },
  {
    id: 'bot-5',
    name: '老船长',
    color: '#3d5a80',
    hat: 'captain',
    role: 'bonfire-pier',
    homeX: -6.8,
    homeZ: 18.2,
    greetings: ['篝火烧起来啦，围过来暖和暖和 🔥', '灯塔亮起来的时候最美！', '欢迎来到珊瑚湾，尽情玩吧 ⛵'],
  },
  {
    id: 'bot-6',
    name: 'Momo',
    color: '#e76f51',
    hat: 'shades',
    role: 'stroller',
    homeX: -1.5,
    homeZ: 8.5,
    greetings: ['海边散步心情大好 🌴', '有人一起放烟花吗？🎆'],
  },
  {
    id: 'bot-7',
    name: 'Leo',
    color: '#4ea8de',
    hat: 'cap',
    role: 'swimmer',
    homeX: -8.0,
    homeZ: -3.5,
    greetings: ['浪花真不错！🌊', '准备跳水啦～'],
  },
  {
    id: 'bot-8',
    name: '汐汐',
    color: '#e07a5f',
    hat: 'sunhat',
    role: 'dancer-tiki',
    homeX: -14.8,
    homeZ: -8.5,
    greetings: ['木栈道上看海视角绝佳！', '夜景配上串灯太美啦 ✨'],
  },
];

const bots = BOT_PROFILES.map((profile, idx) => {
  const y = Math.max(getSurfaceHeight(profile.homeX, profile.homeZ), 0);
  return {
    ...profile,
    isBot: true,
    active: idx < worldState.botCount,
    x: profile.homeX,
    y,
    z: profile.homeZ,
    rotY: Math.PI,
    pose: 'idle',
    speed: 0,
    shells: Math.floor(Math.random() * 5),
    targetX: profile.homeX,
    targetZ: profile.homeZ,
    waitTimer: 1 + Math.random() * 3,
    emoteTimer: 2 + Math.random() * 6,
    seatIndex: idx === 4 ? 1 : -1,
    hitCooldown: 0,
  };
});

function broadcast(payload, excludeId = null) {
  const msg = JSON.stringify(payload);
  for (const [id, client] of humanClients.entries()) {
    if (id === excludeId) continue;
    if (client.ws.readyState === 1) {
      client.ws.send(msg);
    }
  }
}

function getAllPlayersSnapshot() {
  const list = [];
  for (const client of humanClients.values()) {
    list.push(client.player);
  }
  for (const bot of bots) {
    if (!bot.active) continue;
    list.push({
      id: bot.id,
      name: bot.name,
      color: bot.color,
      hat: bot.hat,
      isBot: true,
      x: Number(bot.x.toFixed(3)),
      y: Number(bot.y.toFixed(3)),
      z: Number(bot.z.toFixed(3)),
      rotY: Number(bot.rotY.toFixed(3)),
      pose: bot.pose,
      speed: Number(bot.speed.toFixed(2)),
      shells: bot.shells,
    });
  }
  return list;
}

function hitVolleyballFrom(originX, originZ, dirX, dirZ, hitterId, power = 1.0) {
  const vb = worldState.volleyball;
  // Aim toward opposite side of the net if inside court, otherwise kick forward
  let tx = dirX;
  let tz = dirZ;
  const inCourtZone = Math.abs(vb.x - COURT_BOUNDS.centerX) < 10.5 && Math.abs(vb.z - COURT_BOUNDS.centerZ) < 8.0;
  if (inCourtZone) {
    const onLeftSide = vb.x < COURT_BOUNDS.netX;
    const targetSideX = onLeftSide ? COURT_BOUNDS.netX + 3.2 + (Math.random() - 0.5) * 2.6 : COURT_BOUNDS.netX - 3.2 + (Math.random() - 0.5) * 2.6;
    const targetSideZ = COURT_BOUNDS.centerZ + (Math.random() - 0.5) * 6.0;
    const dx = targetSideX - vb.x;
    const dz = targetSideZ - vb.z;
    const flightTime = 1.12;
    vb.vx = clamp(dx / flightTime, -10, 10) * power;
    vb.vz = clamp(dz / flightTime, -8, 8) * power;
    vb.vy = 7.4 * power;
  } else {
    const len = Math.hypot(tx, tz) || 1;
    vb.vx = (tx / len) * 8.0 * power;
    vb.vz = (tz / len) * 8.0 * power;
    vb.vy = 7.2 * power;
  }
  vb.y = Math.max(vb.y, getSurfaceHeight(vb.x, vb.z) + 0.5);
  vb.lastHitterId = hitterId;
  vb.rallyCount += 1;
  vb.waterIdleTimer = 0;

  broadcast({
    type: 'ball_hit',
    hitterId,
    x: vb.x,
    y: vb.y,
    z: vb.z,
  });
}

function resetVolleyball(toSide = 'left') {
  const vb = worldState.volleyball;
  vb.x = toSide === 'left' ? COURT_BOUNDS.centerX - 3.2 : COURT_BOUNDS.centerX + 3.2;
  vb.z = COURT_BOUNDS.centerZ;
  vb.y = COURT_BOUNDS.groundY + 2.4;
  vb.vx = 0;
  vb.vy = 1.8;
  vb.vz = 0;
  vb.rallyCount = 0;
  vb.waterIdleTimer = 0;
}

// ---- 20Hz Physics & Bot Simulation Loop ----
const TICK_DT = 0.05;
let tickCounter = 0;

setInterval(() => {
  const elapsed = (Date.now() - startTime) / 1000;
  tickCounter++;

  // 1. Simulate Volleyball Physics
  const vb = worldState.volleyball;
  if (vb.scoreCooldown > 0) vb.scoreCooldown = Math.max(0, vb.scoreCooldown - TICK_DT);

  vb.vy -= 13.8 * TICK_DT;
  vb.vx *= 0.994;
  vb.vz *= 0.994;

  const prevX = vb.x;
  vb.x += vb.vx * TICK_DT;
  vb.y += vb.vy * TICK_DT;
  vb.z += vb.vz * TICK_DT;

  // Net collision
  const inNetZ = vb.z >= COURT_BOUNDS.minZ - 0.3 && vb.z <= COURT_BOUNDS.maxZ + 0.3;
  if (inNetZ && vb.y < COURT_BOUNDS.groundY + COURT_BOUNDS.netHeight + 0.25) {
    const crossedLeftToRight = prevX < COURT_BOUNDS.netX && vb.x >= COURT_BOUNDS.netX - 0.32;
    const crossedRightToLeft = prevX > COURT_BOUNDS.netX && vb.x <= COURT_BOUNDS.netX + 0.32;
    if (crossedLeftToRight || crossedRightToLeft) {
      vb.x = crossedLeftToRight ? COURT_BOUNDS.netX - 0.34 : COURT_BOUNDS.netX + 0.34;
      vb.vx = -vb.vx * 0.55;
      vb.vy = Math.max(vb.vy, 1.5);
    }
  }

  // Ground or Water surface collision
  const terrainY = getSurfaceHeight(vb.x, vb.z);
  const waveY = getWaveHeight(vb.x, vb.z, elapsed);
  const isWater = terrainY < 0.05;
  const floorY = (isWater ? waveY : terrainY) + 0.36;

  if (vb.y <= floorY) {
    vb.y = floorY;
    if (isWater) {
      // Float & bob gently on waves
      vb.vy = Math.abs(vb.vy) * 0.25;
      vb.vx *= 0.88;
      vb.vz *= 0.88;
      vb.waterIdleTimer += TICK_DT;
      if (vb.waterIdleTimer > 10) {
        resetVolleyball(Math.random() < 0.5 ? 'left' : 'right');
      }
    } else {
      if (Math.abs(vb.vy) > 1.2) {
        vb.vy = -vb.vy * 0.68;
      } else {
        vb.vy = 0;
      }
      vb.vx *= 0.9;
      vb.vz *= 0.9;

      // Score check inside court
      const inCourt =
        vb.x >= COURT_BOUNDS.minX &&
        vb.x <= COURT_BOUNDS.maxX &&
        vb.z >= COURT_BOUNDS.minZ &&
        vb.z <= COURT_BOUNDS.maxZ;
      if (inCourt && vb.rallyCount >= 1 && vb.scoreCooldown <= 0) {
        if (vb.x < COURT_BOUNDS.netX) {
          worldState.score.red += 1;
          vb.scoreCooldown = 2.2;
          broadcast({
            type: 'score_update',
            score: worldState.score,
            winner: 'red',
          });
          setTimeout(() => resetVolleyball('left'), 900);
        } else {
          worldState.score.blue += 1;
          vb.scoreCooldown = 2.2;
          broadcast({
            type: 'score_update',
            score: worldState.score,
            winner: 'blue',
          });
          setTimeout(() => resetVolleyball('right'), 900);
        }
      }
    }
  }

  // Keep ball within beach world
  if (
    vb.x < WORLD_BOUNDS.minX + 4 ||
    vb.x > WORLD_BOUNDS.maxX - 4 ||
    vb.z < WORLD_BOUNDS.minZ + 6 ||
    vb.z > WORLD_BOUNDS.maxZ - 4
  ) {
    resetVolleyball('left');
  }

  // 2. Simulate AI Beach Companions
  for (const bot of bots) {
    if (!bot.active) continue;
    if (bot.hitCooldown > 0) bot.hitCooldown = Math.max(0, bot.hitCooldown - TICK_DT);

    // Check if volleyball bot should intercept ball
    let chasingBall = false;
    if (bot.role === 'volleyball-left' || bot.role === 'volleyball-right') {
      const ballOnMySide =
        bot.role === 'volleyball-left'
          ? vb.x >= COURT_BOUNDS.minX - 1.5 && vb.x <= COURT_BOUNDS.netX - 0.4
          : vb.x >= COURT_BOUNDS.netX + 0.4 && vb.x <= COURT_BOUNDS.maxX + 1.5;
      const ballNearCourtZ = vb.z >= COURT_BOUNDS.minZ - 2 && vb.z <= COURT_BOUNDS.maxZ + 2;

      if (ballOnMySide && ballNearCourtZ && vb.y < COURT_BOUNDS.groundY + 4.8) {
        chasingBall = true;
        bot.targetX = vb.x;
        bot.targetZ = vb.z;
        const distToBall = Math.hypot(vb.x - bot.x, vb.z - bot.z);
        if (distToBall < 1.65 && vb.y < COURT_BOUNDS.groundY + 2.75 && bot.hitCooldown <= 0) {
          bot.hitCooldown = 1.1;
          const dirX = bot.role === 'volleyball-left' ? 1 : -1;
          hitVolleyballFrom(bot.x, bot.z, dirX, 0, bot.id, 0.96);
          bot.pose = 'cheer';
          bot.waitTimer = 0.55;
        }
      }
    }

    if (!chasingBall) {
      bot.waitTimer -= TICK_DT;
      if (bot.waitTimer <= 0) {
        if (bot.role === 'volleyball-left') {
          bot.targetX = COURT_BOUNDS.centerX - 3.6 + (Math.random() - 0.5) * 3.5;
          bot.targetZ = COURT_BOUNDS.centerZ + (Math.random() - 0.5) * 5.2;
          bot.waitTimer = 2.0 + Math.random() * 2.5;
          bot.pose = 'idle';
        } else if (bot.role === 'volleyball-right') {
          bot.targetX = COURT_BOUNDS.centerX + 3.6 + (Math.random() - 0.5) * 3.5;
          bot.targetZ = COURT_BOUNDS.centerZ + (Math.random() - 0.5) * 5.2;
          bot.waitTimer = 2.0 + Math.random() * 2.5;
          bot.pose = 'idle';
        } else if (bot.role === 'dancer-tiki') {
          if (Math.random() < 0.72) {
            bot.targetX = bot.homeX + (Math.random() - 0.5) * 4.5;
            bot.targetZ = bot.homeZ + (Math.random() - 0.5) * 4.0;
            bot.waitTimer = 4.0 + Math.random() * 5.0;
          } else {
            bot.waitTimer = 3.5 + Math.random() * 3.0;
          }
        } else if (bot.role === 'swimmer') {
          const sx = bot.homeX + (Math.random() - 0.5) * 14;
          const shore = getShoreZ(sx);
          bot.targetX = clamp(sx, -26, 28);
          bot.targetZ = shore - 2.2 - Math.random() * 6.5;
          bot.waitTimer = 3.0 + Math.random() * 4.0;
        } else if (bot.role === 'bonfire-pier') {
          const r = Math.random();
          if (r < 0.45 && SEATS[bot.seatIndex]) {
            const seat = SEATS[bot.seatIndex];
            bot.targetX = seat.x;
            bot.targetZ = seat.z;
            bot.waitTimer = 6.5 + Math.random() * 5.0;
          } else if (r < 0.75) {
            bot.targetX = LANDMARKS.bonfire.x + (Math.random() - 0.5) * 6.5;
            bot.targetZ = LANDMARKS.bonfire.z + (Math.random() - 0.5) * 6.5;
            bot.waitTimer = 3.5 + Math.random() * 3.5;
          } else {
            // Walk onto the wooden pier!
            bot.targetX = -15.0 + (Math.random() - 0.5) * 2.4;
            bot.targetZ = -14.0 + Math.random() * 14.0;
            bot.waitTimer = 4.5 + Math.random() * 4.0;
          }
        } else {
          // Stroller along beach
          const sx = (Math.random() - 0.5) * 42;
          bot.targetX = sx;
          bot.targetZ = getShoreZ(sx) + 2.0 + Math.random() * 10.0;
          bot.waitTimer = 3.5 + Math.random() * 4.0;
        }
      }
    }

    const dx = bot.targetX - bot.x;
    const dz = bot.targetZ - bot.z;
    const dist = Math.hypot(dx, dz);

    const terrainHere = getSurfaceHeight(bot.x, bot.z);
    const waveHere = getWaveHeight(bot.x, bot.z, elapsed);
    const inDeepWater = terrainHere < -0.58;

    if (dist > 0.25) {
      const moveSpeed = chasingBall ? 5.6 : inDeepWater ? 2.4 : 3.1;
      const step = Math.min(dist, moveSpeed * TICK_DT);
      bot.x += (dx / dist) * step;
      bot.z += (dz / dist) * step;
      bot.rotY = Math.atan2(dx, dz);
      bot.speed = moveSpeed;
      bot.pose = inDeepWater ? 'swim' : chasingBall ? 'run' : 'walk';
    } else {
      bot.speed = 0;
      if (inDeepWater) {
        bot.pose = 'swim';
      } else if (bot.role === 'dancer-tiki' && worldState.musicPlaying) {
        bot.pose = 'dance';
        bot.rotY += 0.02;
      } else if (bot.role === 'bonfire-pier' && SEATS[bot.seatIndex] && Math.hypot(bot.x - SEATS[bot.seatIndex].x, bot.z - SEATS[bot.seatIndex].z) < 0.4) {
        bot.pose = 'sit';
        bot.rotY = SEATS[bot.seatIndex].rotY;
      } else if (bot.pose !== 'cheer') {
        bot.pose = 'idle';
      }
    }

    // Update bot Y smoothly on ground or water waves
    const nextSurface = getSurfaceHeight(bot.x, bot.z);
    if (nextSurface < -0.58) {
      bot.y = waveHere - 0.62;
    } else {
      bot.y = nextSurface;
    }

    // Periodic playful emote from bots when human players are connected
    bot.emoteTimer -= TICK_DT;
    if (bot.emoteTimer <= 0) {
      bot.emoteTimer = 10 + Math.random() * 14;
      if (humanClients.size > 0 && Math.random() < 0.35) {
        const emotes = ['wave', 'cheer', 'heart', 'chill'];
        const em = emotes[Math.floor(Math.random() * emotes.length)];
        broadcast({ type: 'emote', id: bot.id, emote: em });
      }
    }
  }

  // 3. Broadcast full state snapshot at 20Hz if any human client is connected
  if (humanClients.size > 0) {
    broadcast({
      type: 'sync',
      serverTime: elapsed,
      players: getAllPlayersSnapshot(),
      volleyball: {
        x: Number(vb.x.toFixed(3)),
        y: Number(vb.y.toFixed(3)),
        z: Number(vb.z.toFixed(3)),
        vx: Number(vb.vx.toFixed(2)),
        vy: Number(vb.vy.toFixed(2)),
        vz: Number(vb.vz.toFixed(2)),
      },
    });
  }
}, TICK_DT * 1000);

// ---- WebSocket Connection Handlers ----
wss.on('connection', (ws) => {
  const id = `p${playerSeq++}`;
  const spawnX = LANDMARKS.spawn.x + (Math.random() - 0.5) * 4;
  const spawnZ = LANDMARKS.spawn.z + (Math.random() - 0.5) * 3;

  const player = {
    id,
    name: `海风旅人#${id.slice(1)}`,
    color: '#ff7b54',
    hat: 'sunhat',
    isBot: false,
    x: Number(spawnX.toFixed(2)),
    y: Number(getSurfaceHeight(spawnX, spawnZ).toFixed(2)),
    z: Number(spawnZ.toFixed(2)),
    rotY: Math.PI,
    pose: 'idle',
    speed: 0,
    shells: 0,
  };

  humanClients.set(id, { ws, player, joined: false });

  // Send initial snapshot
  ws.send(
    JSON.stringify({
      type: 'welcome',
      selfId: id,
      serverTime: (Date.now() - startTime) / 1000,
      players: getAllPlayersSnapshot(),
      world: {
        timeOfDay: worldState.timeOfDay,
        bonfireLit: worldState.bonfireLit,
        trackIndex: worldState.trackIndex,
        musicPlaying: worldState.musicPlaying,
        botCount: worldState.botCount,
        score: worldState.score,
        volleyball: worldState.volleyball,
        shells: worldState.shells,
      },
    })
  );

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    const entry = humanClients.get(id);
    if (!entry) return;
    const p = entry.player;

    switch (msg.type) {
      case 'join': {
        const cleanName = String(msg.name || '').trim().slice(0, 18);
        if (cleanName) p.name = cleanName;
        if (typeof msg.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(msg.color)) {
          p.color = msg.color;
        }
        if (['none', 'sunhat', 'cap', 'shades', 'captain'].includes(msg.hat)) {
          p.hat = msg.hat;
        }
        if (!entry.joined) {
          entry.joined = true;
          broadcast({
            type: 'player_join',
            player: p,
          });
          broadcast({
            type: 'system_chat',
            text: `${p.name} 来到了珊瑚湾海滩 🌴`,
          });

          // One active bot welcomes the newcomer gently
          const activeBot = bots.find((b) => b.active);
          if (activeBot && humanClients.size <= 3) {
            setTimeout(() => {
              if (!humanClients.has(id)) return;
              const line = activeBot.greetings[Math.floor(Math.random() * activeBot.greetings.length)];
              broadcast({
                type: 'chat',
                id: activeBot.id,
                name: activeBot.name,
                text: line,
                isBot: true,
              });
            }, 1400);
          }
        } else {
          broadcast({ type: 'player_update', player: p });
        }
        break;
      }

      case 'state': {
        p.x = clamp(Number(msg.x) || 0, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
        p.y = clamp(Number(msg.y) || 0, -5, 25);
        p.z = clamp(Number(msg.z) || 0, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
        p.rotY = Number(msg.rotY) || 0;
        p.pose = typeof msg.pose === 'string' ? msg.pose.slice(0, 16) : 'idle';
        p.speed = clamp(Number(msg.speed) || 0, 0, 12);
        break;
      }

      case 'chat': {
        const text = String(msg.text || '').trim().slice(0, 100);
        if (!text) return;
        broadcast({
          type: 'chat',
          id: p.id,
          name: p.name,
          text,
          isBot: false,
        });
        break;
      }

      case 'emote': {
        const emote = String(msg.emote || 'wave').slice(0, 16);
        broadcast({
          type: 'emote',
          id: p.id,
          emote,
        });
        break;
      }

      case 'hit_ball': {
        const vb = worldState.volleyball;
        const dist = Math.hypot(vb.x - p.x, vb.z - p.z);
        if (dist <= 7.5) {
          const dirX = Number(msg.dirX) || Math.sin(p.rotY);
          const dirZ = Number(msg.dirZ) || Math.cos(p.rotY);
          hitVolleyballFrom(p.x, p.z, dirX, dirZ, p.id, 1.04);
        }
        break;
      }

      case 'toggle_bonfire': {
        if (msg.stokeOnly && worldState.bonfireLit) {
          broadcast({
            type: 'bonfire_stoke',
            by: p.name,
          });
        } else {
          worldState.bonfireLit = !worldState.bonfireLit;
          broadcast({
            type: 'world_update',
            bonfireLit: worldState.bonfireLit,
            by: p.name,
          });
          broadcast({
            type: 'system_chat',
            text: worldState.bonfireLit
              ? `${p.name} 点燃了海边篝火 🔥`
              : `${p.name} 暂时熄灭了篝火`,
          });
        }
        break;
      }

      case 'launch_firework': {
        const fx = clamp(Number(msg.x) || LANDMARKS.pierEnd.x, -40, 40);
        const fz = clamp(Number(msg.z) || LANDMARKS.pierEnd.z, -35, 30);
        const fy = Number(msg.y) || 2.0;
        const palette = [
          ['#ff6b6b', '#ffd166', '#ffffff'],
          ['#4ecdc4', '#a8f9ff', '#ffe66d'],
          ['#ff9f1c', '#ffbf69', '#ff5d8f'],
          ['#70d6ff', '#ff70a6', '#e9ff70'],
        ][Math.floor(Math.random() * 4)];
        broadcast({
          type: 'firework',
          x: fx,
          y: fy,
          z: fz,
          palette,
          by: p.name,
        });
        break;
      }

      case 'collect_shell': {
        const sid = String(msg.shellId || '');
        const idx = worldState.shells.findIndex((s) => s.id === sid);
        if (idx !== -1) {
          const collected = worldState.shells[idx];
          worldState.shells.splice(idx, 1);
          p.shells += 1;
          broadcast({
            type: 'shell_collected',
            shellId: sid,
            collectorId: p.id,
            collectorShells: p.shells,
            x: collected.x,
            y: collected.y,
            z: collected.z,
          });

          // Respawn a fresh shell after 14s
          setTimeout(() => {
            const fresh = createShell();
            worldState.shells.push(fresh);
            broadcast({
              type: 'shell_spawned',
              shell: fresh,
            });
          }, 14000);
        }
        break;
      }

      case 'set_time': {
        const tod = String(msg.timeOfDay || '');
        if (['sunrise', 'noon', 'sunset', 'night'].includes(tod)) {
          worldState.timeOfDay = tod;
          broadcast({
            type: 'world_update',
            timeOfDay: tod,
            by: p.name,
          });
        }
        break;
      }

      case 'set_music': {
        if (typeof msg.trackIndex === 'number') {
          worldState.trackIndex = ((Math.floor(msg.trackIndex) % 4) + 4) % 4;
        }
        if (typeof msg.musicPlaying === 'boolean') {
          worldState.musicPlaying = msg.musicPlaying;
        }
        broadcast({
          type: 'world_update',
          trackIndex: worldState.trackIndex,
          musicPlaying: worldState.musicPlaying,
          by: p.name,
        });
        break;
      }

      case 'set_bot_count': {
        const nextCount = clamp(Math.floor(Number(msg.botCount) || 0), 0, bots.length);
        worldState.botCount = nextCount;
        bots.forEach((b, i) => {
          b.active = i < nextCount;
        });
        broadcast({
          type: 'world_update',
          botCount: nextCount,
          players: getAllPlayersSnapshot(),
        });
        break;
      }
    }
  });

  ws.on('close', () => {
    const entry = humanClients.get(id);
    humanClients.delete(id);
    if (entry && entry.joined) {
      broadcast({
        type: 'player_leave',
        id,
        name: entry.player.name,
      });
      broadcast({
        type: 'system_chat',
        text: `${entry.player.name} 离开了海滩`,
      });
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Coral Cove 3D Seaside server listening on http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`LAN Multiplayer URL: http://${net.address}:${PORT}`);
      }
    }
  }
});

import * as THREE from 'three';
import {
  LANDMARKS,
  WORLD_BOUNDS,
  clamp,
  getPierHeight,
  getShoreZ,
  getSurfaceHeight,
  getWaveHeight,
} from './math.js';
import { RADIO_TRACKS, SeasideAudioEngine } from './audio.js';
import { BeachAvatar } from './avatar.js';
import { SeasideWorld } from './world.js';
import { MultiplayerClient } from './network.js';

const IS_GUEST = new URLSearchParams(window.location.search).get('guest') === '1';
if (IS_GUEST) {
  document.body.classList.add('guest-mode');
}

// ---- DOM References ----
const canvas = document.getElementById('scene-canvas');
const welcomeModal = document.getElementById('welcome-modal');
const nicknameInput = document.getElementById('nickname-input');
const enterBeachBtn = document.getElementById('enter-beach-btn');

const shellCountEl = document.getElementById('shell-count');
const volleyballScoreEl = document.getElementById('volleyball-score');
const onlineCountEl = document.getElementById('online-count');
const onlinePlayersBtn = document.getElementById('online-players-btn');
const playersPopover = document.getElementById('players-popover');
const playersListEl = document.getElementById('players-list');
const botCountBtn = document.getElementById('bot-count-btn');
const botCountValEl = document.getElementById('bot-count-val');

const toggleTwinBtn = document.getElementById('toggle-twin-btn');
const twinWindow = document.getElementById('twin-window');
const twinCloseBtn = document.getElementById('twin-close-btn');
const twinIframe = document.getElementById('twin-iframe');

const interactPrompt = document.getElementById('interact-prompt');
const interactLabel = document.getElementById('interact-label');
const toastBanner = document.getElementById('toast-banner');

const chatLog = document.getElementById('chat-log');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');

const trackTitleEl = document.getElementById('track-title');
const trackSubtitleEl = document.getElementById('track-subtitle');
const musicToggleBtn = document.getElementById('music-toggle-btn');
const musicPrevBtn = document.getElementById('music-prev-btn');
const musicNextBtn = document.getElementById('music-next-btn');
const musicVolInput = document.getElementById('music-vol');
const oceanVolInput = document.getElementById('ocean-vol');
const visualizerCanvas = document.getElementById('audio-visualizer');
const visCtx = visualizerCanvas.getContext('2d');

// ---- Core Systems ----
const audio = new SeasideAudioEngine({ muted: IS_GUEST });
const net = new MultiplayerClient();

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.2, 320);

const world = new SeasideWorld(scene);

// ---- Player & Avatar State ----
const avatars = new Map();
const playerMeta = new Map(); // id -> latest snapshot info
let hasJoined = false;
let localProfile = {
  name: IS_GUEST ? '双开旅人' : '珊瑚旅人',
  color: IS_GUEST ? '#19a7b8' : '#ff7b54',
  hat: IS_GUEST ? 'cap' : 'sunhat',
};

const selfState = {
  x: IS_GUEST ? 3.0 : LANDMARKS.spawn.x,
  y: getSurfaceHeight(IS_GUEST ? 3.0 : LANDMARKS.spawn.x, LANDMARKS.spawn.z),
  z: LANDMARKS.spawn.z,
  vy: 0,
  rotY: Math.PI,
  pose: 'idle',
  speed: 0,
  grounded: true,
  inWater: false,
  seated: null,
  shells: 0,
  ballTouchCooldown: 0,
};

const selfAvatar = new BeachAvatar(
  {
    id: 'local',
    name: localProfile.name,
    color: localProfile.color,
    hat: localProfile.hat,
    x: selfState.x,
    y: selfState.y,
    z: selfState.z,
    rotY: selfState.rotY,
  },
  { isSelf: true }
);
scene.add(selfAvatar.root);

// ---- Camera Orbit State ----
let camYaw = 0.08;
let camPitch = 0.34;
let camDist = 9.2;
let isDragging = false;
let dragDistMoved = 0;
let lastPointer = { x: 0, y: 0 };

// ---- Input State ----
const keys = new Set();
const joyVec = { x: 0, y: 0 };
let nearestInteractable = null;
let serverTimeOffset = 0;
let latestVolleyball = null;
let toastTimer = null;
let footstepTimer = 0;

function showToast(text) {
  toastBanner.textContent = text;
  toastBanner.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBanner.classList.remove('visible'), 2800);
}

function appendChatLine({ name, text, isBot = false, system = false }) {
  const row = document.createElement('div');
  row.className = `chat-line${system ? ' system' : ''}`;
  if (system) {
    row.textContent = text;
  } else {
    const author = document.createElement('span');
    author.className = `chat-author${isBot ? ' bot' : ''}`;
    author.textContent = `${name}${isBot ? ' [旅伴]' : ''}:`;
    const body = document.createElement('span');
    body.textContent = text;
    row.append(author, body);
  }
  chatLog.appendChild(row);
  while (chatLog.children.length > 45) {
    chatLog.removeChild(chatLog.firstChild);
  }
  chatLog.scrollTop = chatLog.scrollHeight;
}

function updateOnlineListUI() {
  const total = playerMeta.size;
  onlineCountEl.textContent = String(total);
  playersListEl.innerHTML = '';

  const sorted = Array.from(playerMeta.values()).sort((a, b) => {
    if (a.id === net.selfId) return -1;
    if (b.id === net.selfId) return 1;
    if (a.isBot !== b.isBot) return a.isBot ? 1 : -1;
    return a.name.localeCompare(b.name);
  });

  for (const p of sorted) {
    const li = document.createElement('li');
    li.className = 'player-item';

    const left = document.createElement('div');
    left.className = 'player-name-cell';
    const dot = document.createElement('span');
    dot.className = 'player-dot';
    dot.style.backgroundColor = p.color || '#ff7b54';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = p.id === net.selfId ? `${p.name} (你)` : p.name;
    left.append(dot, nameSpan);

    const tag = document.createElement('span');
    tag.className = 'player-tag';
    tag.textContent = p.isBot ? 'AI旅伴' : `🐚 ${p.shells || 0}`;

    li.append(left, tag);
    playersListEl.appendChild(li);
  }
}

function updateRadioUI(trackIndex, playing) {
  const track = RADIO_TRACKS[trackIndex] || RADIO_TRACKS[0];
  trackTitleEl.textContent = track.title;
  trackSubtitleEl.textContent = track.subtitle;
  musicToggleBtn.textContent = playing ? '⏸' : '▶';
}

function updateTimeButtonsUI(tod) {
  document.querySelectorAll('.time-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.time === tod);
  });
}

function updateScoreUI(score) {
  if (!score) return;
  volleyballScoreEl.innerHTML = `<span class="score-blue">${score.blue}</span> : <span class="score-red">${score.red}</span>`;
}

// ---- Sync Remote Avatars ----
function syncPlayers(playersList) {
  const activeIds = new Set();
  for (const p of playersList) {
    activeIds.add(p.id);
    playerMeta.set(p.id, p);

    if (p.id === net.selfId) continue;

    let avatar = avatars.get(p.id);
    if (!avatar) {
      avatar = new BeachAvatar(p);
      avatars.set(p.id, avatar);
      scene.add(avatar.root);
    } else {
      avatar.updateProfile(p);
      avatar.setRemoteTarget(p);
    }
  }

  for (const [id, avatar] of avatars.entries()) {
    if (!activeIds.has(id)) {
      scene.remove(avatar.root);
      avatar.dispose();
      avatars.delete(id);
    }
  }
  for (const id of Array.from(playerMeta.keys())) {
    if (!activeIds.has(id)) {
      playerMeta.delete(id);
    }
  }
  updateOnlineListUI();
}

// ---- Network Event Subscriptions ----
net.on('welcome', (msg) => {
  serverTimeOffset = msg.serverTime - performance.now() / 1000;
  const w = msg.world;
  if (w) {
    world.setTimeOfDay(w.timeOfDay);
    updateTimeButtonsUI(w.timeOfDay);
    audio.setTimeOfDay(w.timeOfDay);

    world.setBonfireLit(w.bonfireLit);
    audio.setTrack(w.trackIndex, w.musicPlaying);
    updateRadioUI(w.trackIndex, w.musicPlaying);

    botCountValEl.textContent = String(w.botCount ?? 5);
    updateScoreUI(w.score);
    latestVolleyball = w.volleyball;
    world.updateVolleyball(w.volleyball);
    world.syncShells(w.shells || []);
  }
  syncPlayers(msg.players || []);
});

net.on('sync', (msg) => {
  serverTimeOffset = msg.serverTime - performance.now() / 1000;
  syncPlayers(msg.players || []);
  if (msg.volleyball) {
    latestVolleyball = msg.volleyball;
    world.updateVolleyball(msg.volleyball);
  }
});

net.on('player_join', (msg) => {
  if (msg.player) {
    playerMeta.set(msg.player.id, msg.player);
    if (msg.player.id !== net.selfId) {
      syncPlayers(Array.from(playerMeta.values()));
    } else {
      updateOnlineListUI();
    }
  }
});

net.on('player_update', (msg) => {
  if (msg.player && msg.player.id !== net.selfId) {
    const avatar = avatars.get(msg.player.id);
    if (avatar) avatar.updateProfile(msg.player);
    playerMeta.set(msg.player.id, msg.player);
    updateOnlineListUI();
  }
});

net.on('player_leave', (msg) => {
  const avatar = avatars.get(msg.id);
  if (avatar) {
    scene.remove(avatar.root);
    avatar.dispose();
    avatars.delete(msg.id);
  }
  playerMeta.delete(msg.id);
  updateOnlineListUI();
});

net.on('chat', (msg) => {
  appendChatLine({ name: msg.name, text: msg.text, isBot: msg.isBot });
  if (msg.id === net.selfId) {
    selfAvatar.showChat(msg.text);
  } else {
    const avatar = avatars.get(msg.id);
    if (avatar) avatar.showChat(msg.text);
  }
  audio.playChime();
});

net.on('system_chat', (msg) => {
  appendChatLine({ text: msg.text, system: true });
});

net.on('emote', (msg) => {
  if (msg.id === net.selfId) {
    selfAvatar.triggerEmote(msg.emote);
  } else {
    const avatar = avatars.get(msg.id);
    if (avatar) avatar.triggerEmote(msg.emote);
  }
});

net.on('ball_hit', (msg) => {
  audio.playBallHit();
  world.spawnSplash(msg.x, msg.y, msg.z, 0xfff3b0, 7);
});

net.on('score_update', (msg) => {
  updateScoreUI(msg.score);
  const sideLabel = msg.winner === 'blue' ? '🔵 蓝队' : '🔴 红队';
  showToast(`🏐 ${sideLabel}得分！当前比分 ${msg.score.blue} : ${msg.score.red}`);
  audio.playShellCollect();
});

net.on('firework', (msg) => {
  world.spawnFirework(msg.x, msg.y, msg.z, msg.palette);
  audio.playFirework();
  if (msg.by) showToast(`🎆 ${msg.by} 燃放了海滨烟花！`);
});

net.on('bonfire_stoke', (msg) => {
  world.stokeBonfire();
  showToast(`🔥 ${msg.by} 给篝火添了柴，火势更旺了！`);
});

net.on('shell_collected', (msg) => {
  world.removeShell(msg.shellId);
  world.spawnSplash(msg.x, msg.y, msg.z, 0xffe699, 10);
  if (msg.collectorId === net.selfId) {
    selfState.shells = msg.collectorShells;
    shellCountEl.textContent = String(selfState.shells);
    audio.playShellCollect();
    showToast(`🐚 拾取海螺成功！累计 ${selfState.shells} 枚`);
  }
});

net.on('shell_spawned', (msg) => {
  if (msg.shell) world.addShell(msg.shell);
});

net.on('world_update', (msg) => {
  if (msg.timeOfDay) {
    world.setTimeOfDay(msg.timeOfDay);
    updateTimeButtonsUI(msg.timeOfDay);
    audio.setTimeOfDay(msg.timeOfDay);
  }
  if (typeof msg.bonfireLit === 'boolean') {
    world.setBonfireLit(msg.bonfireLit);
  }
  if (typeof msg.trackIndex === 'number' || typeof msg.musicPlaying === 'boolean') {
    const nextIdx = typeof msg.trackIndex === 'number' ? msg.trackIndex : audio.trackIndex;
    const nextPlay = typeof msg.musicPlaying === 'boolean' ? msg.musicPlaying : audio.musicPlaying;
    audio.setTrack(nextIdx, nextPlay);
    updateRadioUI(nextIdx, nextPlay);
    if (msg.by) {
      showToast(`🎵 ${msg.by} 切换电台：${RADIO_TRACKS[nextIdx].title}`);
    }
  }
  if (typeof msg.botCount === 'number') {
    botCountValEl.textContent = String(msg.botCount);
  }
  if (msg.players) {
    syncPlayers(msg.players);
  }
});

net.connect();

// ---- Interact Handler ----
function triggerInteraction(item) {
  if (!item) return;
  audio.initAndResume();

  if (item.type === 'volleyball') {
    net.send('hit_ball', {
      dirX: Math.sin(selfState.rotY),
      dirZ: Math.cos(selfState.rotY),
    });
    selfAvatar.triggerEmote('cheer');
  } else if (item.type === 'firework') {
    net.send('launch_firework', {
      x: item.x,
      y: 2.2,
      z: item.z,
    });
  } else if (item.type === 'bonfire') {
    net.send('toggle_bonfire', { stokeOnly: false });
  } else if (item.type === 'shell') {
    net.send('collect_shell', { shellId: item.id });
  } else if (item.type === 'tiki_music') {
    const nextIdx = (audio.trackIndex + 1) % RADIO_TRACKS.length;
    net.send('set_music', { trackIndex: nextIdx, musicPlaying: true });
  } else if (item.type === 'seat' && item.seat) {
    if (selfState.seated && selfState.seated.id === item.seat.id) {
      selfState.seated = null;
      selfState.pose = 'idle';
      showToast('已起身');
    } else {
      selfState.seated = item.seat;
      selfState.x = item.seat.x;
      selfState.z = item.seat.z;
      selfState.y = item.seat.y;
      selfState.rotY = item.seat.rotY;
      selfState.pose = item.seat.kind === 'lounger' ? 'lie' : 'sit';
      showToast(`${item.seat.label}（移动即可起身）`);
    }
  }
}

function triggerEmote(emote) {
  audio.initAndResume();
  net.send('emote', { emote });
  selfAvatar.triggerEmote(emote);
  if (emote === 'dance') {
    selfState.pose = 'dance';
  }
}

function teleportTo(destKey) {
  audio.initAndResume();
  selfState.seated = null;
  if (destKey === 'ocean') {
    selfState.x = 2.0;
    selfState.z = getShoreZ(2.0) - 4.5;
  } else if (LANDMARKS[destKey]) {
    const pt = LANDMARKS[destKey];
    selfState.x = pt.x + (destKey === 'volleyball' ? -3.5 : 0);
    selfState.z = pt.z + (destKey === 'bonfire' ? -4.2 : destKey === 'tikiBar' ? 3.5 : 1.5);
  }
  const sy = getSurfaceHeight(selfState.x, selfState.z);
  selfState.y = Math.max(sy, -0.4);
  selfState.vy = 0;
  audio.playChime();
  const names = {
    volleyball: '沙滩排球场 🏐',
    bonfire: '海边篝火营地 🔥',
    pierEnd: '木栈道烟花台 🎆',
    tikiBar: 'Tiki 海风音乐吧台 🍹',
    ocean: '浅海珊瑚湾 🏊',
  };
  showToast(`已到达 ${names[destKey] || '目的地'}`);
}

// ---- UI Event Wiring ----
// Welcome customization
document.querySelectorAll('#color-swatches .swatch-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#color-swatches .swatch-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    localProfile.color = btn.dataset.color;
    selfAvatar.updateProfile({ color: localProfile.color });
  });
});

document.querySelectorAll('#hat-selector .hat-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#hat-selector .hat-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    localProfile.hat = btn.dataset.hat;
    selfAvatar.updateProfile({ hat: localProfile.hat });
  });
});

function enterBeach() {
  if (hasJoined) return;
  hasJoined = true;
  const typed = nicknameInput.value.trim();
  if (typed) localProfile.name = typed.slice(0, 16);
  selfAvatar.updateProfile(localProfile);
  welcomeModal.classList.add('hidden');
  audio.initAndResume();
  net.send('join', localProfile);
  if (!IS_GUEST) {
    showToast('欢迎来到珊瑚湾！WASD 移动 · E 互动 · 1~5 动作表情');
  }
}

enterBeachBtn.addEventListener('click', enterBeach);
nicknameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') enterBeach();
});

if (IS_GUEST) {
  // Auto-join quietly in guest PiP mode
  nicknameInput.value = '双开旅人';
  enterBeach();
}

// Time of day switcher
document.querySelectorAll('.time-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    audio.initAndResume();
    const tod = btn.dataset.time;
    world.setTimeOfDay(tod);
    updateTimeButtonsUI(tod);
    audio.setTimeOfDay(tod);
    net.send('set_time', { timeOfDay: tod });
  });
});

// Online list toggle
onlinePlayersBtn.addEventListener('click', () => {
  playersPopover.classList.toggle('open');
});

// Bot count switcher
botCountBtn.addEventListener('click', () => {
  audio.initAndResume();
  const cycle = [5, 8, 2, 0];
  const cur = Number(botCountValEl.textContent) || 5;
  const next = cycle[(cycle.indexOf(cur) + 1) % cycle.length];
  botCountValEl.textContent = String(next);
  net.send('set_bot_count', { botCount: next });
  showToast(`海滩 AI 旅伴已调整为 ${next} 位`);
});

// Twin multiplayer PiP window
toggleTwinBtn.addEventListener('click', () => {
  const isOpen = twinWindow.classList.toggle('open');
  toggleTwinBtn.classList.toggle('active', isOpen);
  if (isOpen) {
    twinIframe.src = '/?guest=1';
    showToast('已打开双开联机客户端！请留意右上角画面与在线人数变化');
  } else {
    twinIframe.src = 'about:blank';
  }
});

twinCloseBtn.addEventListener('click', () => {
  twinWindow.classList.remove('open');
  toggleTwinBtn.classList.remove('active');
  twinIframe.src = 'about:blank';
});

// Teleports
document.querySelectorAll('.tp-btn').forEach((btn) => {
  btn.addEventListener('click', () => teleportTo(btn.dataset.tp));
});

// Emote buttons
document.querySelectorAll('.emote-btn').forEach((btn) => {
  btn.addEventListener('click', () => triggerEmote(btn.dataset.emote));
});

// Proximity interact button
interactPrompt.addEventListener('click', () => {
  if (nearestInteractable) triggerInteraction(nearestInteractable);
});

// Chat form
chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  audio.initAndResume();
  const text = chatInput.value.trim();
  if (!text) return;
  net.send('chat', { text });
  chatInput.value = '';
  chatInput.blur();
});

// Radio controls
musicToggleBtn.addEventListener('click', () => {
  audio.initAndResume();
  const next = !audio.musicPlaying;
  audio.setTrack(audio.trackIndex, next);
  updateRadioUI(audio.trackIndex, next);
  net.send('set_music', { trackIndex: audio.trackIndex, musicPlaying: next });
});

musicNextBtn.addEventListener('click', () => {
  audio.initAndResume();
  const nextIdx = (audio.trackIndex + 1) % RADIO_TRACKS.length;
  audio.setTrack(nextIdx, true);
  updateRadioUI(nextIdx, true);
  net.send('set_music', { trackIndex: nextIdx, musicPlaying: true });
});

musicPrevBtn.addEventListener('click', () => {
  audio.initAndResume();
  const prevIdx = (audio.trackIndex - 1 + RADIO_TRACKS.length) % RADIO_TRACKS.length;
  audio.setTrack(prevIdx, true);
  updateRadioUI(prevIdx, true);
  net.send('set_music', { trackIndex: prevIdx, musicPlaying: true });
});

musicVolInput.addEventListener('input', () => {
  audio.initAndResume();
  audio.setMusicVolume(Number(musicVolInput.value) / 100);
});

oceanVolInput.addEventListener('input', () => {
  audio.initAndResume();
  audio.setOceanVolume(Number(oceanVolInput.value) / 100);
});

// ---- Keyboard Controls ----
window.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    if (e.key === 'Escape') document.activeElement.blur();
    return;
  }

  const code = e.code;
  keys.add(code);

  if (code === 'KeyE' && nearestInteractable) {
    triggerInteraction(nearestInteractable);
  } else if (code === 'Digit1') {
    triggerEmote('wave');
  } else if (code === 'Digit2') {
    triggerEmote('dance');
  } else if (code === 'Digit3') {
    triggerEmote('cheer');
  } else if (code === 'Digit4') {
    triggerEmote('heart');
  } else if (code === 'Digit5') {
    triggerEmote('chill');
  } else if (code === 'Enter' && hasJoined) {
    e.preventDefault();
    chatInput.focus();
  } else if (code === 'Space' && selfState.grounded) {
    selfState.seated = null;
    selfState.vy = selfState.inWater ? 4.4 : 6.4;
    selfState.grounded = false;
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

// ---- Pointer Camera & Raycast Click ----
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();

canvas.addEventListener('pointerdown', (e) => {
  audio.initAndResume();
  isDragging = true;
  dragDistMoved = 0;
  lastPointer = { x: e.clientX, y: e.clientY };
});

window.addEventListener('pointermove', (e) => {
  if (!isDragging) return;
  const dx = e.clientX - lastPointer.x;
  const dy = e.clientY - lastPointer.y;
  dragDistMoved += Math.hypot(dx, dy);
  lastPointer = { x: e.clientX, y: e.clientY };

  camYaw -= dx * 0.0055;
  camPitch = clamp(camPitch + dy * 0.0045, 0.1, 1.18);
});

window.addEventListener('pointerup', (e) => {
  if (isDragging && dragDistMoved < 6 && hasJoined) {
    pointerNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointerNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(scene.children, true);
    for (const h of hits) {
      const info = h.object.userData?.interactable;
      if (info) {
        const dist = Math.hypot(info.x - selfState.x, info.z - selfState.z);
        if (dist <= 9.5 || info.type === 'firework' || info.type === 'tiki_music') {
          triggerInteraction(info);
        } else {
          showToast(`再走近一点就能互动「${info.label}」`);
        }
        break;
      }
    }
  }
  isDragging = false;
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    camDist = clamp(camDist + e.deltaY * 0.006, 4.2, 18.5);
  },
  { passive: false }
);

// ---- Mobile Virtual Joystick ----
const joystickPad = document.getElementById('joystick-pad');
const joystickKnob = document.getElementById('joystick-knob');
const mobileJumpBtn = document.getElementById('mobile-jump-btn');
const mobileInteractBtn = document.getElementById('mobile-interact-btn');

let joyPointerId = null;
joystickPad.addEventListener('pointerdown', (e) => {
  joyPointerId = e.pointerId;
  joystickPad.setPointerCapture(e.pointerId);
});

joystickPad.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joyPointerId) return;
  const rect = joystickPad.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxR = rect.width * 0.36;
  let dx = e.clientX - cx;
  let dy = e.clientY - cy;
  const d = Math.hypot(dx, dy);
  if (d > maxR) {
    dx = (dx / d) * maxR;
    dy = (dy / d) * maxR;
  }
  joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  joyVec.x = dx / maxR;
  joyVec.y = dy / maxR;
});

function resetJoystick() {
  joyPointerId = null;
  joystickKnob.style.transform = 'translate(0px, 0px)';
  joyVec.x = 0;
  joyVec.y = 0;
}
joystickPad.addEventListener('pointerup', resetJoystick);
joystickPad.addEventListener('pointercancel', resetJoystick);

mobileJumpBtn.addEventListener('click', () => {
  if (selfState.grounded) {
    selfState.seated = null;
    selfState.vy = 6.2;
    selfState.grounded = false;
  }
});

mobileInteractBtn.addEventListener('click', () => {
  if (nearestInteractable) triggerInteraction(nearestInteractable);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- Audio Visualizer Drawing ----
function drawAudioVisualizer(time, beatLevel) {
  const w = visualizerCanvas.width;
  const h = visualizerCanvas.height;
  visCtx.clearRect(0, 0, w, h);

  const data = audio.getFrequencyData();
  const barCount = 24;
  const gap = 3;
  const barW = (w - gap * (barCount - 1)) / barCount;

  for (let i = 0; i < barCount; i++) {
    let norm = 0.08;
    if (audio.musicPlaying) {
      if (data && !audio.muted) {
        norm = Math.max(0.1, data[i % data.length] / 255);
      } else {
        norm = 0.2 + Math.abs(Math.sin(time * 5.2 + i * 0.45)) * (0.45 + beatLevel * 0.4);
      }
    }
    const bh = Math.max(3, norm * (h - 4));
    const x = i * (barW + gap);
    const y = h - bh;
    visCtx.fillStyle = i % 2 === 0 ? '#19a7b8' : '#e86f42';
    visCtx.fillRect(x, y, barW, bh);
  }
}

// ---- Main Animation & Physics Loop ----
let prevNow = performance.now();
let lastNetSend = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - prevNow) / 1000, 0.05);
  prevNow = now;
  const elapsed = now / 1000 + serverTimeOffset;
  const beatLevel = audio.getBeatLevel();

  // 1. Local Player Movement
  let moveX = joyVec.x;
  let moveZ = joyVec.y;
  if (keys.has('KeyW') || keys.has('ArrowUp')) moveZ -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) moveZ += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) moveX -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) moveX += 1;

  const moveLen = Math.hypot(moveX, moveZ);
  const isMoving = hasJoined && moveLen > 0.05;

  if (isMoving) {
    selfState.seated = null;
    const nx = moveX / moveLen;
    const nz = moveZ / moveLen;

    // Camera-relative horizontal forward/right
    const forwardX = -Math.sin(camYaw);
    const forwardZ = -Math.cos(camYaw);
    const rightX = Math.cos(camYaw);
    const rightZ = -Math.sin(camYaw);

    const worldDirX = rightX * nx - forwardX * nz;
    const worldDirZ = rightZ * nx - forwardZ * nz;

    const sprinting = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const maxSpd = selfState.inWater ? 2.9 : sprinting ? 6.4 : 4.2;
    selfState.speed = maxSpd;

    selfState.x = clamp(selfState.x + worldDirX * maxSpd * dt, WORLD_BOUNDS.minX + 2, WORLD_BOUNDS.maxX - 2);
    selfState.z = clamp(selfState.z + worldDirZ * maxSpd * dt, WORLD_BOUNDS.minZ + 3, WORLD_BOUNDS.maxZ - 2);
    selfState.rotY = Math.atan2(worldDirX, worldDirZ);
  } else {
    selfState.speed = 0;
  }

  // Terrain & water buoyancy
  const surfY = getSurfaceHeight(selfState.x, selfState.z);
  const waveY = getWaveHeight(selfState.x, selfState.z, elapsed);
  const nextInWater = surfY < -0.58;

  if (nextInWater && !selfState.inWater) {
    audio.playSplash();
    world.spawnSplash(selfState.x, waveY, selfState.z, 0xd8f8ff, 14);
  }
  selfState.inWater = nextInWater;

  if (selfState.seated) {
    selfState.x = selfState.seated.x;
    selfState.z = selfState.seated.z;
    selfState.y = selfState.seated.y;
    selfState.rotY = selfState.seated.rotY;
    selfState.pose = selfState.seated.kind === 'lounger' ? 'lie' : 'sit';
    selfState.grounded = true;
  } else if (selfState.inWater) {
    const floatTargetY = waveY - 0.62;
    selfState.vy -= 12.0 * dt;
    selfState.y += selfState.vy * dt;
    if (selfState.y <= floatTargetY) {
      selfState.y = THREE.MathUtils.lerp(selfState.y, floatTargetY, Math.min(1, dt * 8));
      selfState.vy = 0;
      selfState.grounded = true;
    }
    selfState.pose = 'swim';
  } else {
    selfState.vy -= 16.0 * dt;
    selfState.y += selfState.vy * dt;
    if (selfState.y <= surfY) {
      selfState.y = surfY;
      selfState.vy = 0;
      selfState.grounded = true;
    } else {
      selfState.grounded = false;
    }

    if (!selfState.grounded) {
      selfState.pose = 'jump';
    } else if (isMoving) {
      const sprinting = keys.has('ShiftLeft') || keys.has('ShiftRight');
      selfState.pose = sprinting ? 'run' : 'walk';

      footstepTimer -= dt;
      if (footstepTimer <= 0) {
        footstepTimer = sprinting ? 0.28 : 0.42;
        audio.playFootstep(getPierHeight(selfState.x, selfState.z) !== null);
      }
    } else if (selfState.pose !== 'dance') {
      selfState.pose = 'idle';
    }
  }

  // Body collision auto-bump with volleyball
  if (selfState.ballTouchCooldown > 0) {
    selfState.ballTouchCooldown = Math.max(0, selfState.ballTouchCooldown - dt);
  }
  if (hasJoined && latestVolleyball && selfState.ballTouchCooldown <= 0) {
    const dBall = Math.hypot(latestVolleyball.x - selfState.x, latestVolleyball.z - selfState.z);
    if (dBall < 1.15 && latestVolleyball.y < selfState.y + 2.3) {
      selfState.ballTouchCooldown = 0.75;
      net.send('hit_ball', {
        dirX: Math.sin(selfState.rotY),
        dirZ: Math.cos(selfState.rotY),
      });
    }
  }

  // Apply self transform & animate self + remote avatars
  selfAvatar.root.position.set(selfState.x, selfState.y, selfState.z);
  selfAvatar.root.rotation.y = selfState.rotY;
  selfAvatar.pose = selfState.pose;
  selfAvatar.speed = selfState.speed;
  selfAvatar.update(dt, elapsed, beatLevel);

  for (const avatar of avatars.values()) {
    avatar.update(dt, elapsed, beatLevel);
  }

  // 2. Proximity Interactable Detection
  if (hasJoined) {
    nearestInteractable = world.findNearestInteractable(selfState.x, selfState.z);
    if (nearestInteractable) {
      interactLabel.textContent = nearestInteractable.label;
      interactPrompt.classList.add('visible');
    } else {
      interactPrompt.classList.remove('visible');
    }
  }

  // 3. Camera Orbit Update
  const lookTarget = new THREE.Vector3(selfState.x, selfState.y + 1.45, selfState.z);
  if (!hasJoined) {
    // Cinematic slow pan over Coral Cove while welcome modal is open
    const introAngle = elapsed * 0.12;
    camera.position.set(
      Math.sin(introAngle) * 16,
      7.2,
      16 + Math.cos(introAngle) * 5
    );
    camera.lookAt(0, 1.8, 3);
  } else {
    const horizDist = Math.cos(camPitch) * camDist;
    const camX = lookTarget.x + Math.sin(camYaw) * horizDist;
    const camZ = lookTarget.z + Math.cos(camYaw) * horizDist;
    const rawCamY = lookTarget.y + Math.sin(camPitch) * camDist;
    const groundAtCam = getSurfaceHeight(camX, camZ);
    const safeCamY = Math.max(rawCamY, Math.max(groundAtCam, 0.3) + 0.85);

    camera.position.lerp(new THREE.Vector3(camX, safeCamY, camZ), Math.min(1, dt * 14));
    camera.lookAt(lookTarget);
  }

  // 4. Send local state at 20Hz
  if (hasJoined && now - lastNetSend >= 50) {
    lastNetSend = now;
    net.send('state', {
      x: selfState.x,
      y: selfState.y,
      z: selfState.z,
      rotY: selfState.rotY,
      pose: selfState.pose,
      speed: selfState.speed,
    });
  }

  // 5. Update 3D World, Visualizer, and Render
  world.update(dt, elapsed, beatLevel);
  drawAudioVisualizer(elapsed, beatLevel);
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);

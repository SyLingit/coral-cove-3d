import * as THREE from 'three';

const EMOTE_ICONS = {
  wave: '👋 嗨!',
  dance: '💃 摇摆!',
  cheer: '🎉 耶!',
  heart: '❤️ 比心',
  chill: '😎 好惬意',
};

function createPillTexture(text, { bg = 'rgba(12, 28, 40, 0.78)', fg = '#ffffff', border = 'rgba(255,255,255,0.22)', fontSize = 26, maxWidth = 360 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.font = `600 ${fontSize}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
  const clipped = text.length > 26 ? `${text.slice(0, 25)}…` : text;
  const metrics = ctx.measureText(clipped);
  const w = Math.min(Math.max(metrics.width + 44, 110), maxWidth + 44);
  const h = 58;
  const x = (canvas.width - w) / 2;
  const y = (canvas.height - h) / 2;
  const r = h / 2;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();

  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = border;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clipped, canvas.width / 2, canvas.height / 2 + 1, maxWidth);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class BeachAvatar {
  constructor(playerData, { isSelf = false } = {}) {
    this.id = playerData.id;
    this.name = playerData.name || '旅人';
    this.color = playerData.color || '#ff7b54';
    this.hat = playerData.hat || 'sunhat';
    this.isBot = Boolean(playerData.isBot);
    this.isSelf = isSelf;

    this.targetPos = new THREE.Vector3(playerData.x || 0, playerData.y || 1, playerData.z || 14);
    this.targetRotY = playerData.rotY || Math.PI;
    this.pose = playerData.pose || 'idle';
    this.speed = playerData.speed || 0;

    this.emote = null;
    this.emoteTimer = 0;
    this.chatTimer = 0;
    this.animPhase = Math.random() * Math.PI * 2;

    this.root = new THREE.Group();
    this.root.position.copy(this.targetPos);
    this.root.rotation.y = this.targetRotY;

    this.bodyPivot = new THREE.Group();
    this.root.add(this.bodyPivot);

    this._buildMesh();
    this._buildLabels();
  }

  _buildMesh() {
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xffd5b8, roughness: 0.72 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.8 });
    this.shirtMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(this.color), roughness: 0.65 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x2f2422, roughness: 0.85 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x182026, roughness: 0.5 });

    // Torso
    const torsoGeo = new THREE.CapsuleGeometry(0.24, 0.34, 6, 12);
    this.torso = new THREE.Mesh(torsoGeo, this.shirtMat);
    this.torso.position.y = 1.02;
    this.torso.castShadow = true;
    this.bodyPivot.add(this.torso);

    // Shorts pelvis
    const pelvisGeo = new THREE.CylinderGeometry(0.23, 0.22, 0.24, 12);
    const pelvis = new THREE.Mesh(pelvisGeo, shortsMat);
    pelvis.position.y = 0.72;
    pelvis.castShadow = true;
    this.bodyPivot.add(pelvis);

    // Legs
    const legGeo = new THREE.CapsuleGeometry(0.085, 0.42, 4, 8);
    const shoeGeo = new THREE.BoxGeometry(0.14, 0.07, 0.22);
    const sandalMat = new THREE.MeshStandardMaterial({ color: 0xe86f42, roughness: 0.7 });

    this.leftLegPivot = new THREE.Group();
    this.leftLegPivot.position.set(-0.12, 0.66, 0);
    const leftLeg = new THREE.Mesh(legGeo, skinMat);
    leftLeg.position.y = -0.32;
    leftLeg.castShadow = true;
    const leftSandal = new THREE.Mesh(shoeGeo, sandalMat);
    leftSandal.position.set(0, -0.62, 0.04);
    this.leftLegPivot.add(leftLeg, leftSandal);
    this.bodyPivot.add(this.leftLegPivot);

    this.rightLegPivot = new THREE.Group();
    this.rightLegPivot.position.set(0.12, 0.66, 0);
    const rightLeg = new THREE.Mesh(legGeo, skinMat);
    rightLeg.position.y = -0.32;
    rightLeg.castShadow = true;
    const rightSandal = new THREE.Mesh(shoeGeo, sandalMat);
    rightSandal.position.set(0, -0.62, 0.04);
    this.rightLegPivot.add(rightLeg, rightSandal);
    this.bodyPivot.add(this.rightLegPivot);

    // Arms
    const armGeo = new THREE.CapsuleGeometry(0.072, 0.36, 4, 8);
    this.leftArmPivot = new THREE.Group();
    this.leftArmPivot.position.set(-0.31, 1.24, 0);
    const leftArm = new THREE.Mesh(armGeo, skinMat);
    leftArm.position.y = -0.22;
    leftArm.castShadow = true;
    this.leftArmPivot.add(leftArm);
    this.bodyPivot.add(this.leftArmPivot);

    this.rightArmPivot = new THREE.Group();
    this.rightArmPivot.position.set(0.31, 1.24, 0);
    const rightArm = new THREE.Mesh(armGeo, skinMat);
    rightArm.position.y = -0.22;
    rightArm.castShadow = true;
    this.rightArmPivot.add(rightArm);
    this.bodyPivot.add(this.rightArmPivot);

    // Head
    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, 1.54, 0);
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 14), skinMat);
    headMesh.castShadow = true;
    this.headPivot.add(headMesh);

    // Hair cap
    const hairMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat
    );
    hairMesh.rotation.x = -0.22;
    hairMesh.position.y = 0.02;
    this.headPivot.add(hairMesh);

    // Eyes (facing +Z in local avatar space)
    const eyeGeo = new THREE.SphereGeometry(0.028, 8, 8);
    const leftEye = new THREE.Mesh(eyeGeo, darkMat);
    leftEye.position.set(-0.08, 0.01, 0.21);
    const rightEye = new THREE.Mesh(eyeGeo, darkMat);
    rightEye.position.set(0.08, 0.01, 0.21);
    this.headPivot.add(leftEye, rightEye);

    // Accessory holder
    this.hatGroup = new THREE.Group();
    this.headPivot.add(this.hatGroup);
    this._rebuildHat();

    this.bodyPivot.add(this.headPivot);

    // Inflatable swim ring (shown in deep water)
    const ringGeo = new THREE.TorusGeometry(0.38, 0.11, 10, 22);
    const ringMat = new THREE.MeshStandardMaterial({
      color: this.isSelf ? 0xff7b54 : 0x38bdf8,
      roughness: 0.35,
      metalness: 0.05,
    });
    this.swimRing = new THREE.Mesh(ringGeo, ringMat);
    this.swimRing.rotation.x = Math.PI / 2;
    this.swimRing.position.y = 0.85;
    this.swimRing.visible = false;
    this.bodyPivot.add(this.swimRing);
  }

  _rebuildHat() {
    while (this.hatGroup.children.length > 0) {
      const c = this.hatGroup.children.pop();
      c.geometry?.dispose();
      c.material?.dispose();
    }

    if (this.hat === 'sunhat') {
      const strawMat = new THREE.MeshStandardMaterial({ color: 0xe9c46a, roughness: 0.85 });
      const ribbonMat = new THREE.MeshStandardMaterial({ color: 0xe76f51, roughness: 0.6 });
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.03, 18), strawMat);
      brim.position.y = 0.17;
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.24, 0.14, 16), strawMat);
      crown.position.y = 0.24;
      const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.242, 0.242, 0.04, 16), ribbonMat);
      ribbon.position.y = 0.195;
      this.hatGroup.add(brim, crown, ribbon);
    } else if (this.hat === 'cap') {
      const capMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.7 });
      const crown = new THREE.Mesh(
        new THREE.SphereGeometry(0.245, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
        capMat
      );
      crown.position.y = 0.04;
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.025, 0.2), capMat);
      visor.position.set(0, 0.07, 0.22);
      visor.rotation.x = 0.15;
      this.hatGroup.add(crown, visor);
    } else if (this.hat === 'shades') {
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.2, metalness: 0.6 });
      const leftLens = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.03), frameMat);
      leftLens.position.set(-0.08, 0.015, 0.225);
      const rightLens = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.03), frameMat);
      rightLens.position.set(0.08, 0.015, 0.225);
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.02), frameMat);
      bridge.position.set(0, 0.022, 0.225);
      this.hatGroup.add(leftLens, rightLens, bridge);
    } else if (this.hat === 'captain') {
      const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });
      const navyMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.5 });
      const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.6 });
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.07, 16), navyMat);
      band.position.y = 0.17;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.23, 0.08, 16), whiteMat);
      top.position.y = 0.24;
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.025, 0.16), navyMat);
      visor.position.set(0, 0.14, 0.21);
      visor.rotation.x = 0.18;
      const badge = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), goldMat);
      badge.position.set(0, 0.2, 0.235);
      this.hatGroup.add(band, top, visor, badge);
    }
  }

  _buildLabels() {
    const labelText = this.isBot ? `${this.name} · 旅伴` : this.name;
    const tex = createPillTexture(labelText, {
      bg: this.isSelf ? 'rgba(232, 111, 66, 0.86)' : this.isBot ? 'rgba(18, 92, 108, 0.82)' : 'rgba(13, 30, 44, 0.8)',
      border: this.isSelf ? 'rgba(255, 244, 214, 0.85)' : 'rgba(255, 255, 255, 0.25)',
      fontSize: 25,
    });
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    this.nameSprite = new THREE.Sprite(mat);
    this.nameSprite.position.set(0, 2.22, 0);
    this.nameSprite.scale.set(2.0, 0.5, 1);
    this.nameSprite.renderOrder = 5;
    this.root.add(this.nameSprite);

    this.bubbleMat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, opacity: 0 });
    this.bubbleSprite = new THREE.Sprite(this.bubbleMat);
    this.bubbleSprite.position.set(0, 2.75, 0);
    this.bubbleSprite.scale.set(2.6, 0.65, 1);
    this.bubbleSprite.renderOrder = 6;
    this.bubbleSprite.visible = false;
    this.root.add(this.bubbleSprite);
  }

  updateProfile({ name, color, hat }) {
    let changedLabel = false;
    if (name && name !== this.name) {
      this.name = name;
      changedLabel = true;
    }
    if (color && color !== this.color) {
      this.color = color;
      this.shirtMat.color.set(color);
    }
    if (hat && hat !== this.hat) {
      this.hat = hat;
      this._rebuildHat();
    }
    if (changedLabel) {
      const oldTex = this.nameSprite.material.map;
      const labelText = this.isBot ? `${this.name} · 旅伴` : this.name;
      this.nameSprite.material.map = createPillTexture(labelText, {
        bg: this.isSelf ? 'rgba(232, 111, 66, 0.86)' : 'rgba(13, 30, 44, 0.8)',
        border: this.isSelf ? 'rgba(255, 244, 214, 0.85)' : 'rgba(255, 255, 255, 0.25)',
        fontSize: 25,
      });
      this.nameSprite.material.needsUpdate = true;
      oldTex?.dispose();
    }
  }

  showChat(text) {
    const oldTex = this.bubbleMat.map;
    this.bubbleMat.map = createPillTexture(text, {
      bg: 'rgba(255, 250, 240, 0.94)',
      fg: '#132430',
      border: 'rgba(232, 111, 66, 0.65)',
      fontSize: 24,
      maxWidth: 420,
    });
    this.bubbleMat.opacity = 1;
    this.bubbleMat.needsUpdate = true;
    this.bubbleSprite.visible = true;
    this.bubbleSprite.scale.set(2.9, 0.72, 1);
    this.chatTimer = 4.6;
    oldTex?.dispose();
  }

  triggerEmote(emote) {
    this.emote = emote;
    this.emoteTimer = 3.0;
    const text = EMOTE_ICONS[emote] || '✨';
    const oldTex = this.bubbleMat.map;
    this.bubbleMat.map = createPillTexture(text, {
      bg: 'rgba(232, 111, 66, 0.92)',
      fg: '#ffffff',
      border: 'rgba(255, 232, 179, 0.9)',
      fontSize: 28,
    });
    this.bubbleMat.opacity = 1;
    this.bubbleMat.needsUpdate = true;
    this.bubbleSprite.visible = true;
    this.bubbleSprite.scale.set(2.3, 0.58, 1);
    this.chatTimer = 2.6;
    oldTex?.dispose();
  }

  setRemoteTarget(data) {
    this.targetPos.set(data.x, data.y, data.z);
    this.targetRotY = data.rotY;
    this.pose = data.pose || 'idle';
    this.speed = data.speed || 0;
  }

  update(dt, time, beatLevel = 0) {
    this.animPhase += dt * (this.speed > 0.5 ? 8.5 : 2.6);

    if (!this.isSelf) {
      this.root.position.lerp(this.targetPos, Math.min(1, dt * 11));
      // Shortest angular interpolation
      let diff = this.targetRotY - this.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.root.rotation.y += diff * Math.min(1, dt * 12);
    }

    if (this.emoteTimer > 0) {
      this.emoteTimer = Math.max(0, this.emoteTimer - dt);
      if (this.emoteTimer === 0) this.emote = null;
    }

    if (this.chatTimer > 0) {
      this.chatTimer = Math.max(0, this.chatTimer - dt);
      this.bubbleSprite.position.y = 2.75 + Math.sin(time * 3.5) * 0.05;
      if (this.chatTimer < 0.6) {
        this.bubbleMat.opacity = this.chatTimer / 0.6;
      }
      if (this.chatTimer === 0) {
        this.bubbleSprite.visible = false;
      }
    }

    // Active pose animation
    const activePose = this.emote || this.pose;
    this.swimRing.visible = this.pose === 'swim';

    // Reset baseline transforms
    this.bodyPivot.position.set(0, 0, 0);
    this.bodyPivot.rotation.set(0, 0, 0);
    this.headPivot.rotation.set(0, 0, 0);
    this.leftLegPivot.rotation.set(0, 0, 0);
    this.rightLegPivot.rotation.set(0, 0, 0);
    this.leftArmPivot.rotation.set(0, 0, 0);
    this.rightArmPivot.rotation.set(0, 0, 0);

    if (activePose === 'walk' || activePose === 'run') {
      const amp = activePose === 'run' ? 0.78 : 0.52;
      const freq = activePose === 'run' ? 12.5 : 8.5;
      const swing = Math.sin(time * freq + this.animPhase) * amp;
      this.leftLegPivot.rotation.x = swing;
      this.rightLegPivot.rotation.x = -swing;
      this.leftArmPivot.rotation.x = -swing * 0.85;
      this.rightArmPivot.rotation.x = swing * 0.85;
      this.bodyPivot.position.y = Math.abs(Math.cos(time * freq + this.animPhase)) * 0.055;
      this.bodyPivot.rotation.x = activePose === 'run' ? 0.12 : 0.04;
    } else if (activePose === 'jump') {
      this.leftArmPivot.rotation.z = 0.5;
      this.rightArmPivot.rotation.z = -0.5;
      this.leftLegPivot.rotation.x = 0.3;
      this.rightLegPivot.rotation.x = -0.25;
    } else if (activePose === 'swim') {
      const stroke = time * 5.2 + this.animPhase;
      this.bodyPivot.position.y = Math.sin(time * 2.5) * 0.04;
      this.bodyPivot.rotation.x = 0.25;
      this.leftArmPivot.rotation.x = Math.sin(stroke) * 0.7 - 0.6;
      this.rightArmPivot.rotation.x = -Math.sin(stroke) * 0.7 - 0.6;
      this.leftArmPivot.rotation.z = 0.4;
      this.rightArmPivot.rotation.z = -0.4;
      this.leftLegPivot.rotation.x = Math.sin(stroke * 1.4) * 0.4;
      this.rightLegPivot.rotation.x = -Math.sin(stroke * 1.4) * 0.4;
    } else if (activePose === 'sit') {
      this.bodyPivot.position.y = -0.34;
      this.leftLegPivot.rotation.x = -1.35;
      this.rightLegPivot.rotation.x = -1.35;
      this.leftArmPivot.rotation.x = -0.25;
      this.rightArmPivot.rotation.x = -0.25;
      this.headPivot.rotation.y = Math.sin(time * 0.8 + this.animPhase) * 0.12;
    } else if (activePose === 'lie') {
      this.bodyPivot.position.set(0, 0.24, -0.35);
      this.bodyPivot.rotation.x = -1.18;
      this.leftArmPivot.rotation.z = 0.35;
      this.rightArmPivot.rotation.z = -0.35;
      this.headPivot.rotation.x = 0.35;
    } else if (activePose === 'wave') {
      this.rightArmPivot.rotation.z = -2.45 + Math.sin(time * 11) * 0.35;
      this.rightArmPivot.rotation.x = -0.25;
      this.headPivot.rotation.z = 0.08;
    } else if (activePose === 'dance') {
      const groove = time * 6.8 + beatLevel * 2.0;
      this.bodyPivot.position.y = Math.abs(Math.sin(groove)) * (0.1 + beatLevel * 0.12);
      this.bodyPivot.rotation.z = Math.sin(groove * 0.5) * 0.14;
      this.leftArmPivot.rotation.z = 0.8 + Math.sin(groove) * 0.65;
      this.rightArmPivot.rotation.z = -0.8 - Math.cos(groove) * 0.65;
      this.leftArmPivot.rotation.x = -0.4;
      this.rightArmPivot.rotation.x = -0.4;
      this.leftLegPivot.rotation.x = Math.sin(groove) * 0.28;
      this.rightLegPivot.rotation.x = -Math.sin(groove) * 0.28;
      this.headPivot.rotation.y = Math.sin(groove * 0.5) * 0.22;
    } else if (activePose === 'cheer') {
      const bounce = Math.abs(Math.sin(time * 9));
      this.bodyPivot.position.y = bounce * 0.18;
      this.leftArmPivot.rotation.z = 2.6 + Math.sin(time * 12) * 0.2;
      this.rightArmPivot.rotation.z = -2.6 - Math.sin(time * 12) * 0.2;
    } else if (activePose === 'heart') {
      this.leftArmPivot.rotation.z = 2.35;
      this.rightArmPivot.rotation.z = -2.35;
      this.leftArmPivot.rotation.x = -0.2;
      this.rightArmPivot.rotation.x = -0.2;
      this.headPivot.rotation.z = Math.sin(time * 3) * 0.08;
    } else if (activePose === 'chill') {
      this.leftArmPivot.rotation.z = 0.25;
      this.rightArmPivot.rotation.z = -0.25;
      this.headPivot.rotation.x = -0.15;
      this.headPivot.rotation.y = Math.sin(time * 0.7) * 0.18;
    } else {
      // Idle gentle breathing & sway to music beat
      const sway = beatLevel * 0.08;
      this.bodyPivot.position.y = Math.sin(time * 2.1 + this.animPhase) * 0.02 + beatLevel * 0.03;
      this.headPivot.rotation.y = Math.sin(time * 0.9 + this.animPhase) * 0.12;
      this.leftArmPivot.rotation.z = 0.08 + sway;
      this.rightArmPivot.rotation.z = -0.08 - sway;
    }
  }

  dispose() {
    this.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (obj.material.map) obj.material.map.dispose();
        obj.material.dispose();
      }
    });
  }
}

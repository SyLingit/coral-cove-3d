import * as THREE from 'three';
import {
  COURT_BOUNDS,
  LANDMARKS,
  PIER_BOUNDS,
  clamp,
  getInteractiveSeats,
  getShoreZ,
  getSurfaceHeight,
  getTerrainHeight,
  getWaveHeight,
  lerp,
} from './math.js';

const TIME_PRESETS = {
  sunrise: {
    skyTop: new THREE.Color('#3a7ca5'),
    skyHorizon: new THREE.Color('#ffbe98'),
    sunColor: new THREE.Color('#ffd3a1'),
    fogColor: new THREE.Color('#f7c7a3'),
    ambientColor: new THREE.Color('#ffd6c4'),
    ambientIntensity: 0.72,
    hemiSky: new THREE.Color('#ffe1c8'),
    hemiGround: new THREE.Color('#8c6b53'),
    hemiIntensity: 0.65,
    sunDir: new THREE.Vector3(0.65, 0.24, -0.72).normalize(),
    sunIntensity: 1.8,
    deepWater: new THREE.Color('#0c4f6e'),
    shallowWater: new THREE.Color('#2fb8c4'),
    nightFactor: 0.15,
  },
  noon: {
    skyTop: new THREE.Color('#1d7ac2'),
    skyHorizon: new THREE.Color('#a8e4f9'),
    sunColor: new THREE.Color('#fff9e6'),
    fogColor: new THREE.Color('#a8e4f9'),
    ambientColor: new THREE.Color('#e6f6ff'),
    ambientIntensity: 0.78,
    hemiSky: new THREE.Color('#aee4ff'),
    hemiGround: new THREE.Color('#d2b48c'),
    hemiIntensity: 0.75,
    sunDir: new THREE.Vector3(0.28, 0.86, -0.42).normalize(),
    sunIntensity: 2.35,
    deepWater: new THREE.Color('#06587e'),
    shallowWater: new THREE.Color('#2cd4d9'),
    nightFactor: 0.0,
  },
  sunset: {
    skyTop: new THREE.Color('#2b3563'),
    skyHorizon: new THREE.Color('#ff8e5c'),
    sunColor: new THREE.Color('#ffae63'),
    fogColor: new THREE.Color('#e88d67'),
    ambientColor: new THREE.Color('#ffb599'),
    ambientIntensity: 0.64,
    hemiSky: new THREE.Color('#ff9d76'),
    hemiGround: new THREE.Color('#6b4f45'),
    hemiIntensity: 0.62,
    sunDir: new THREE.Vector3(-0.48, 0.16, -0.86).normalize(),
    sunIntensity: 1.95,
    deepWater: new THREE.Color('#0a3b59'),
    shallowWater: new THREE.Color('#209ba8'),
    nightFactor: 0.45,
  },
  night: {
    skyTop: new THREE.Color('#071224'),
    skyHorizon: new THREE.Color('#16314c'),
    sunColor: new THREE.Color('#cfe8ff'),
    fogColor: new THREE.Color('#122940'),
    ambientColor: new THREE.Color('#7ca3d1'),
    ambientIntensity: 0.56,
    hemiSky: new THREE.Color('#4a6e9b'),
    hemiGround: new THREE.Color('#2a2833'),
    hemiIntensity: 0.54,
    sunDir: new THREE.Vector3(-0.32, 0.54, -0.78).normalize(),
    sunIntensity: 0.92,
    deepWater: new THREE.Color('#041f33'),
    shallowWater: new THREE.Color('#0e526b'),
    nightFactor: 1.0,
  },
};

export class SeasideWorld {
  constructor(scene) {
    this.scene = scene;
    this.timeOfDay = 'sunset';
    this.nightFactor = 0.45;
    this.bonfireLit = true;

    this.interactables = [];
    this.seats = getInteractiveSeats();
    this.shellMeshes = new Map();
    this.palmCrowns = [];
    this.seagulls = [];
    this.speakers = [];
    this.stringBulbs = [];
    this.fireParticles = [];
    this.fireworks = [];
    this.splashes = [];
    this.floatingBoats = [];

    this.currentSkyTop = TIME_PRESETS.sunset.skyTop.clone();
    this.currentSkyHorizon = TIME_PRESETS.sunset.skyHorizon.clone();
    this.currentSunColor = TIME_PRESETS.sunset.sunColor.clone();
    this.currentFogColor = TIME_PRESETS.sunset.fogColor.clone();
    this.currentDeepWater = TIME_PRESETS.sunset.deepWater.clone();
    this.currentShallowWater = TIME_PRESETS.sunset.shallowWater.clone();
    this.currentSunDir = TIME_PRESETS.sunset.sunDir.clone();

    this.scene.fog = new THREE.FogExp2(this.currentFogColor.getHex(), 0.0052);

    this._buildLighting();
    this._buildSky();
    this._buildTerrain();
    this._buildOcean();
    this._buildPier();
    this._buildVolleyballCourt();
    this._buildBonfire();
    this._buildTikiBar();
    this._buildUmbrellasAndLoungers();
    this._buildPalmTrees();
    this._buildLighthouse();
    this._buildOceanProps();
    this._buildSeagulls();
  }

  _registerInteractable(mesh, info) {
    mesh.userData.interactable = info;
    mesh.traverse((child) => {
      child.userData.interactable = info;
    });
    this.interactables.push({ mesh, ...info });
  }

  _buildLighting() {
    this.ambientLight = new THREE.AmbientLight(0xffb599, 0.64);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0xff9d76, 0x6b4f45, 0.62);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffae63, 1.95);
    this.sunLight.position.copy(this.currentSunDir).multiplyScalar(75);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 165;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0007;
    this.scene.add(this.sunLight);
  }

  _buildSky() {
    this.skyUniforms = {
      uTopColor: { value: this.currentSkyTop },
      uHorizonColor: { value: this.currentSkyHorizon },
      uSunColor: { value: this.currentSunColor },
      uSunDir: { value: this.currentSunDir },
    };

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.skyUniforms,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y * 1.35 + 0.08, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.62));
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunDot, 12.0) * 0.42;
          col += uSunColor * pow(sunDot, 140.0) * 0.85;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(220, 32, 20), skyMat);
    this.scene.add(this.skyDome);

    // Sun/Moon glowing disc
    this.celestialDisc = new THREE.Mesh(
      new THREE.SphereGeometry(5.5, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xffd29d, fog: false })
    );
    this.scene.add(this.celestialDisc);

    // Twinkling stars for sunset/night
    const starCount = 420;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.12 + Math.random() * 0.88);
      const r = 195;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xf0f6ff,
      size: 1.4,
      transparent: true,
      opacity: 0.35,
      fog: false,
    });
    this.stars = new THREE.Points(starGeo, this.starMat);
    this.scene.add(this.stars);
  }

  _buildTerrain() {
    const width = 148;
    const depth = 112;
    const segX = 96;
    const segZ = 84;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const wetSand = new THREE.Color('#c29863');
    const drySand = new THREE.Color('#f3d5a5');
    const warmSand = new THREE.Color('#ebd09f');
    const grass = new THREE.Color('#4d8f58');
    const rock = new THREE.Color('#77716a');
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i) + 4; // shift terrain slightly toward beach +Z
      pos.setZ(i, z);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);

      const d = z - getShoreZ(x);
      const distRHead = Math.hypot(x - 45, z + 7);
      const distLHead = Math.hypot(x + 46, z + 4);

      if (distRHead < 13 || distLHead < 11) {
        tmp.copy(rock).lerp(grass, clamp((y - 3.6) * 0.4, 0, 0.55));
      } else if (y < 0.25) {
        tmp.copy(wetSand);
      } else if (d > 24 && y > 2.3) {
        tmp.copy(drySand).lerp(grass, clamp((y - 2.3) / 2.2, 0, 1));
      } else {
        const variation = Math.sin(x * 0.25) * Math.cos(z * 0.22) * 0.5 + 0.5;
        tmp.copy(drySand).lerp(warmSand, variation);
      }

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
    });

    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.terrainMesh.receiveShadow = true;
    this.scene.add(this.terrainMesh);
  }

  _buildOcean() {
    const width = 200;
    const depth = 135;
    const segX = 110;
    const segZ = 90;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const terrainHeights = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i) - 42; // spans z from -109.5 to +25.5
      pos.setZ(i, z);
      terrainHeights[i] = getTerrainHeight(x, z);
    }
    geo.setAttribute('aTerrainY', new THREE.BufferAttribute(terrainHeights, 1));

    this.oceanUniforms = {
      uTime: { value: 0 },
      uDeepColor: { value: this.currentDeepWater },
      uShallowColor: { value: this.currentShallowWater },
      uSunColor: { value: this.currentSunColor },
      uSunDir: { value: this.currentSunDir },
      uFogColor: { value: this.currentFogColor },
    };

    const oceanMat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: this.oceanUniforms,
      vertexShader: `
        attribute float aTerrainY;
        uniform float uTime;
        varying float vWaveY;
        varying float vTerrainY;
        varying vec3 vWorldPos;
        varying vec3 vNormal;

        float waveAt(float x, float z, float t) {
          float w1 = sin(x * 0.14 + z * 0.22 + t * 1.45) * 0.16;
          float w2 = cos(x * 0.24 - z * 0.17 + t * 1.15) * 0.10;
          float w3 = sin(z * 0.38 + t * 2.1) * 0.05;
          return w1 + w2 + w3;
        }

        void main() {
          vec3 p = position;
          float wy = waveAt(p.x, p.z, uTime);
          p.y = wy;

          float eps = 0.25;
          float hx = waveAt(p.x + eps, p.z, uTime) - wy;
          float hz = waveAt(p.x, p.z + eps, uTime) - wy;
          vNormal = normalize(vec3(-hx / eps, 1.0, -hz / eps));

          vWaveY = wy;
          vTerrainY = aTerrainY;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform vec3 uFogColor;
        varying float vWaveY;
        varying float vTerrainY;
        varying vec3 vWorldPos;
        varying vec3 vNormal;

        void main() {
          float depth = vWaveY - vTerrainY;
          if (depth < -0.04) discard;

          vec3 N = normalize(vNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);

          float depthFactor = smoothstep(0.0, 2.2, depth);
          vec3 baseCol = mix(uShallowColor, uDeepColor, depthFactor);

          // Fresnel highlight
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
          baseCol = mix(baseCol, uFogColor * 0.9 + vec3(0.15), fresnel * 0.42);

          // Sun/Moon specular sparkles on waves
          vec3 H = normalize(L + V);
          float spec = pow(max(dot(N, H), 0.0), 68.0);
          baseCol += uSunColor * spec * 0.95;

          // Animated shoreline sea foam
          float foamWave = sin(vWorldPos.z * 2.8 - uTime * 3.2 + sin(vWorldPos.x * 0.6)) * 0.5 + 0.5;
          float shoreFoam = (1.0 - smoothstep(0.0, 0.48, depth)) * (0.65 + 0.35 * foamWave);
          float crestFoam = smoothstep(0.22, 0.32, vWaveY) * 0.35;
          float foam = clamp(shoreFoam + crestFoam, 0.0, 1.0);
          vec3 col = mix(baseCol, vec3(0.95, 0.98, 1.0), foam * 0.85);

          float dist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-pow(dist * 0.0052, 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

          float alpha = mix(0.68, 0.95, smoothstep(0.0, 0.75, depth));
          gl_FragColor = vec4(col, clamp(alpha + foam * 0.2, 0.0, 1.0));
        }
      `,
    });

    this.oceanMesh = new THREE.Mesh(geo, oceanMat);
    this.oceanMesh.renderOrder = 2;
    this.scene.add(this.oceanMesh);
  }

  _buildPier() {
    const group = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8b5e3c, roughness: 0.88 });
    const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.9 });
    const centerX = (PIER_BOUNDS.minX + PIER_BOUNDS.maxX) / 2;
    const width = PIER_BOUNDS.maxX - PIER_BOUNDS.minX;

    // Main horizontal planks
    const deckLen = PIER_BOUNDS.deckStartZ - PIER_BOUNDS.deckEndZ;
    const plankCount = 34;
    for (let i = 0; i < plankCount; i++) {
      const z = PIER_BOUNDS.deckStartZ - (i + 0.5) * (deckLen / plankCount);
      const plank = new THREE.Mesh(
        new THREE.BoxGeometry(width, 0.14, deckLen / plankCount - 0.06),
        i % 2 === 0 ? woodMat : darkWoodMat
      );
      plank.position.set(centerX, PIER_BOUNDS.deckY - 0.07, z);
      plank.castShadow = true;
      plank.receiveShadow = true;
      group.add(plank);
    }

    // Access ramp from beach to pier deck
    const rampLen = Math.hypot(PIER_BOUNDS.rampStartZ - PIER_BOUNDS.deckStartZ, PIER_BOUNDS.deckY - 0.65);
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(width, 0.14, rampLen), woodMat);
    const baseTerrain = getTerrainHeight(centerX, PIER_BOUNDS.rampStartZ);
    ramp.position.set(
      centerX,
      (baseTerrain + PIER_BOUNDS.deckY) * 0.5 - 0.07,
      (PIER_BOUNDS.rampStartZ + PIER_BOUNDS.deckStartZ) * 0.5
    );
    ramp.rotation.x = Math.atan2(
      PIER_BOUNDS.deckY - baseTerrain,
      PIER_BOUNDS.rampStartZ - PIER_BOUNDS.deckStartZ
    );
    ramp.receiveShadow = true;
    ramp.castShadow = true;
    group.add(ramp);

    // Support pilings & lantern posts
    for (let z = PIER_BOUNDS.deckStartZ; z >= PIER_BOUNDS.deckEndZ; z -= 4.8) {
      for (const side of [-1, 1]) {
        const px = centerX + side * (width * 0.48);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 4.4, 10), darkWoodMat);
        post.position.set(px, 0.4, z);
        post.castShadow = true;
        group.add(post);

        const bulb = new THREE.Mesh(
          new THREE.SphereGeometry(0.11, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0xffd584 })
        );
        bulb.position.set(px, 2.66, z);
        group.add(bulb);
        this.stringBulbs.push(bulb);
      }
    }

    this.pierLight = new THREE.PointLight(0xffcb77, 16, 26, 1);
    this.pierLight.position.set(centerX, 3.2, PIER_BOUNDS.deckEndZ + 2);
    group.add(this.pierLight);

    // Fireworks Launcher Box at Pier End
    const fwGroup = new THREE.Group();
    fwGroup.position.set(LANDMARKS.pierEnd.x, PIER_BOUNDS.deckY, LANDMARKS.pierEnd.z);
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.65, 0.95),
      new THREE.MeshStandardMaterial({ color: 0xd64550, roughness: 0.6 })
    );
    crate.position.y = 0.33;
    crate.castShadow = true;
    fwGroup.add(crate);

    const tubeMat = new THREE.MeshStandardMaterial({ color: 0xf4a261, roughness: 0.45 });
    for (let i = -1; i <= 1; i++) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.55, 10), tubeMat);
      tube.position.set(i * 0.24, 0.72, 0);
      tube.rotation.z = i * 0.14;
      fwGroup.add(tube);
    }

    this._registerInteractable(fwGroup, {
      type: 'firework',
      id: 'pier-firework',
      label: '点燃海滨烟花 🎆',
      x: LANDMARKS.pierEnd.x,
      z: LANDMARKS.pierEnd.z,
      radius: 3.4,
    });
    group.add(fwGroup);

    this.scene.add(group);
  }

  _buildVolleyballCourt() {
    const group = new THREE.Group();
    const gy = COURT_BOUNDS.groundY;
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xfff8eb });
    const w = COURT_BOUNDS.maxX - COURT_BOUNDS.minX;
    const h = COURT_BOUNDS.maxZ - COURT_BOUNDS.minZ;

    // Court boundary tapes
    const topLine = new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, 0.14), lineMat);
    topLine.position.set(COURT_BOUNDS.centerX, gy + 0.02, COURT_BOUNDS.minZ);
    const botLine = new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, 0.14), lineMat);
    botLine.position.set(COURT_BOUNDS.centerX, gy + 0.02, COURT_BOUNDS.maxZ);
    const leftLine = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, h), lineMat);
    leftLine.position.set(COURT_BOUNDS.minX, gy + 0.02, COURT_BOUNDS.centerZ);
    const rightLine = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, h), lineMat);
    rightLine.position.set(COURT_BOUNDS.maxX, gy + 0.02, COURT_BOUNDS.centerZ);
    const midLine = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, h), lineMat);
    midLine.position.set(COURT_BOUNDS.netX, gy + 0.02, COURT_BOUNDS.centerZ);
    group.add(topLine, botLine, leftLine, rightLine, midLine);

    // Net Posts & Mesh Net
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe6edf3, metalness: 0.4, roughness: 0.4 });
    for (const pz of [COURT_BOUNDS.minZ - 0.35, COURT_BOUNDS.maxZ + 0.35]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.75, 10), postMat);
      post.position.set(COURT_BOUNDS.netX, gy + 1.37, pz);
      post.castShadow = true;
      group.add(post);
    }

    const netMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(h + 0.6, 1.05, 18, 6),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        wireframe: true,
        transparent: true,
        opacity: 0.72,
      })
    );
    netMesh.rotation.y = Math.PI / 2;
    netMesh.position.set(COURT_BOUNDS.netX, gy + 1.92, COURT_BOUNDS.centerZ);
    group.add(netMesh);

    const netTopTape = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, h + 0.65), lineMat);
    netTopTape.position.set(COURT_BOUNDS.netX, gy + COURT_BOUNDS.netHeight + 0.05, COURT_BOUNDS.centerZ);
    group.add(netTopTape);

    // Volleyball
    const ballGeo = new THREE.SphereGeometry(0.36, 18, 14);
    const ballMat = new THREE.MeshStandardMaterial({ color: 0xffe066, roughness: 0.42 });
    this.volleyball = new THREE.Mesh(ballGeo, ballMat);
    this.volleyball.castShadow = true;
    const stripe = new THREE.Mesh(
      new THREE.TorusGeometry(0.355, 0.03, 6, 20),
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.45 })
    );
    const stripe2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.355, 0.03, 6, 20),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.45 })
    );
    stripe2.rotation.y = Math.PI / 2;
    this.volleyball.add(stripe, stripe2);
    this.volleyball.position.set(COURT_BOUNDS.centerX - 2.2, gy + 2.0, COURT_BOUNDS.centerZ);

    this._registerInteractable(this.volleyball, {
      type: 'volleyball',
      id: 'beach-volleyball',
      label: '击打沙滩排球 🏐',
      x: this.volleyball.position.x,
      z: this.volleyball.position.z,
      radius: 3.3,
    });
    group.add(this.volleyball);

    this.scene.add(group);
  }

  _buildBonfire() {
    const { x, z } = LANDMARKS.bonfire;
    const y = getTerrainHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, y, z);

    // Ring of stones
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6c757d, roughness: 0.9 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), stoneMat);
      stone.position.set(Math.cos(a) * 0.95, 0.14, Math.sin(a) * 0.95);
      stone.scale.set(1.2, 0.75, 1.0);
      stone.castShadow = true;
      group.add(stone);
    }

    // Crossed firewood logs
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x4f3222, roughness: 0.92 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.35, 8), woodMat);
      log.position.set(Math.cos(a) * 0.25, 0.35, Math.sin(a) * 0.25);
      log.rotation.z = Math.cos(a) * 0.85;
      log.rotation.x = Math.sin(a) * 0.85;
      log.castShadow = true;
      group.add(log);
    }

    // Flame cones
    this.flameGroup = new THREE.Group();
    const outerFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 1.4, 10),
      new THREE.MeshBasicMaterial({ color: 0xff6b2b, transparent: true, opacity: 0.85 })
    );
    outerFlame.position.y = 0.78;
    const innerFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.32, 0.95, 8),
      new THREE.MeshBasicMaterial({ color: 0xffdf6d, transparent: true, opacity: 0.92 })
    );
    innerFlame.position.y = 0.62;
    this.flameGroup.add(outerFlame, innerFlame);
    group.add(this.flameGroup);

    this.bonfireLight = new THREE.PointLight(0xff8c3b, 38, 22, 1);
    this.bonfireLight.position.set(0, 1.45, 0);
    group.add(this.bonfireLight);

    // Rising spark particles
    for (let i = 0; i < 20; i++) {
      const spark = new THREE.Mesh(
        new THREE.SphereGeometry(0.045, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xffc857, transparent: true, opacity: 0.9 })
      );
      spark.userData = {
        life: Math.random(),
        angle: Math.random() * Math.PI * 2,
        radius: 0.12 + Math.random() * 0.45,
        speed: 0.7 + Math.random() * 0.9,
      };
      this.flameGroup.add(spark);
      this.fireParticles.push(spark);
    }

    this._registerInteractable(group, {
      type: 'bonfire',
      id: 'camp-bonfire',
      label: '拨旺篝火 / 切换火堆 🔥',
      x,
      z,
      radius: 3.1,
    });
    this.scene.add(group);

    // Interactive surrounding logs + beach loungers
    const logMat = new THREE.MeshStandardMaterial({ color: 0x7c5338, roughness: 0.88 });
    const loungerFrameMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.6 });
    const cushionColors = [0xe86f42, 0x19a7b8, 0xf2b651, 0x2ec4b6];
    let loungerIdx = 0;

    for (const seat of this.seats) {
      if (seat.kind === 'log') {
        const seatGroup = new THREE.Group();
        seatGroup.position.set(seat.x, getTerrainHeight(seat.x, seat.z), seat.z);
        seatGroup.rotation.y = seat.rotY;
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 1.55, 10), logMat);
        log.rotation.z = Math.PI / 2;
        log.position.y = 0.25;
        log.castShadow = true;
        log.receiveShadow = true;
        seatGroup.add(log);
        this._registerInteractable(seatGroup, {
          type: 'seat',
          id: seat.id,
          seat,
          label: seat.label,
          x: seat.x,
          z: seat.z,
          radius: 2.3,
        });
        this.scene.add(seatGroup);
      } else {
        const lg = new THREE.Group();
        lg.position.set(seat.x, getTerrainHeight(seat.x, seat.z), seat.z);
        lg.rotation.y = seat.rotY;

        const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 1.95), loungerFrameMat);
        base.position.y = 0.25;
        base.castShadow = true;
        const cushionMat = new THREE.MeshStandardMaterial({
          color: cushionColors[loungerIdx++ % cushionColors.length],
          roughness: 0.72,
        });
        const pad = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.09, 1.4), cushionMat);
        pad.position.set(0, 0.39, 0.24);
        const backRest = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.09, 0.72), cushionMat);
        backRest.position.set(0, 0.57, -0.62);
        backRest.rotation.x = 0.55;
        lg.add(base, pad, backRest);

        this._registerInteractable(lg, {
          type: 'seat',
          id: seat.id,
          seat,
          label: seat.label,
          x: seat.x,
          z: seat.z,
          radius: 2.4,
        });
        this.scene.add(lg);
      }
    }
  }

  _buildTikiBar() {
    const { x, z } = LANDMARKS.tikiBar;
    const y = getTerrainHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = 0.42;

    const bambooMat = new THREE.MeshStandardMaterial({ color: 0xb08952, roughness: 0.82 });
    const thatchMat = new THREE.MeshStandardMaterial({ color: 0xd9a84e, roughness: 0.92 });
    const counterMat = new THREE.MeshStandardMaterial({ color: 0x6f4528, roughness: 0.85 });

    // Counter
    const counter = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.15, 1.25), counterMat);
    counter.position.set(0, 0.58, 0.8);
    counter.castShadow = true;
    counter.receiveShadow = true;
    group.add(counter);

    // Four bamboo corner pillars
    for (const px of [-2.1, 2.1]) {
      for (const pz of [-1.2, 1.2]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 3.2, 10), bambooMat);
        pole.position.set(px, 1.6, pz);
        pole.castShadow = true;
        group.add(pole);
      }
    }

    // Thatched pyramid roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.65, 1.45, 4), thatchMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 3.65;
    roof.castShadow = true;
    group.add(roof);

    // Colorful drinks & DJ deck on counter
    const drinkColors = [0xff6b6b, 0x4ecdc4, 0xffe66d];
    drinkColors.forEach((col, i) => {
      const cup = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.06, 0.24, 10),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.3 })
      );
      cup.position.set(-1.1 + i * 0.45, 1.28, 0.85);
      group.add(cup);
    });

    const djDeck = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.14, 0.6),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 })
    );
    djDeck.position.set(0.85, 1.22, 0.82);
    group.add(djDeck);

    // Two pulsing Stereo Speakers flanking the Tiki Bar
    const cabMat = new THREE.MeshStandardMaterial({ color: 0x1f242c, roughness: 0.55 });
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xe86f42, roughness: 0.35 });
    for (const sx of [-2.85, 2.85]) {
      const spk = new THREE.Group();
      spk.position.set(sx, 0.72, 0.65);
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.45, 0.75), cabMat);
      box.castShadow = true;
      const woofer = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 16), coneMat);
      woofer.rotation.x = Math.PI / 2;
      woofer.position.set(0, -0.22, 0.38);
      const tweeter = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 16), coneMat);
      tweeter.rotation.x = Math.PI / 2;
      tweeter.position.set(0, 0.35, 0.38);
      spk.add(box, woofer, tweeter);
      group.add(spk);
      this.speakers.push(spk);
    }

    // String bulbs under eaves
    for (let i = -3; i <= 3; i++) {
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 8, 8),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xffbe55 : 0x6ce5e8 })
      );
      bulb.position.set(i * 0.62, 2.86, 1.38);
      group.add(bulb);
      this.stringBulbs.push(bulb);
    }

    this.tikiLight = new THREE.PointLight(0xffcb77, 22, 18, 1);
    this.tikiLight.position.set(0, 2.6, 1.0);
    group.add(this.tikiLight);

    this._registerInteractable(group, {
      type: 'tiki_music',
      id: 'tiki-bar',
      label: 'Tiki 吧台切换电台音乐 🎵',
      x,
      z,
      radius: 4.0,
    });
    this.scene.add(group);
  }

  _buildUmbrellasAndLoungers() {
    const spots = [
      { x: -6.2, z: 10.0, color: 0xe86f42 },
      { x: 1.9, z: 10.2, color: 0x19a7b8 },
      { x: 24.8, z: 11.2, color: 0xf2b651 },
      { x: -11.0, z: 12.6, color: 0xef476f },
    ];
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xe9d8a6, roughness: 0.7 });

    for (const sp of spots) {
      const y = getTerrainHeight(sp.x, sp.z);
      const u = new THREE.Group();
      u.position.set(sp.x, y, sp.z);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 2.85, 8), poleMat);
      pole.position.y = 1.4;
      pole.castShadow = true;

      const canopy = new THREE.Mesh(
        new THREE.ConeGeometry(1.85, 0.68, 12),
        new THREE.MeshStandardMaterial({ color: sp.color, roughness: 0.75, side: THREE.DoubleSide })
      );
      canopy.position.y = 2.75;
      canopy.castShadow = true;
      u.add(pole, canopy);
      this.scene.add(u);
    }
  }

  _buildPalmTrees() {
    const palmCoords = [
      [-28, 14], [-25, 21], [-22, 11], [-12, 23], [-7, 25],
      [4, 24], [11, 25], [22, 24], [28, 18], [32, 13],
      [34, 22], [-34, 9], [38, 6], [-37, 17], [18, 27], [-1, 28],
    ];

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8b6242, roughness: 0.92 });
    const leafMat = new THREE.MeshStandardMaterial({
      color: 0x3b8c4c,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const coconutMat = new THREE.MeshStandardMaterial({ color: 0x4f3524, roughness: 0.8 });

    palmCoords.forEach(([px, pz], idx) => {
      const py = getTerrainHeight(px, pz);
      const tree = new THREE.Group();
      tree.position.set(px, py - 0.1, pz);

      const height = 5.4 + (idx % 3) * 1.1;
      const leanX = ((idx % 2 === 0 ? 1 : -1) * 0.14);
      const leanZ = -0.1;

      const segs = 6;
      let curX = 0;
      let curY = 0;
      let curZ = 0;
      for (let s = 0; s < segs; s++) {
        const segH = height / segs;
        const rBot = 0.25 - s * 0.024;
        const rTop = 0.22 - s * 0.024;
        const segMesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, segH + 0.08, 8), trunkMat);
        curX += leanX * s * 0.12;
        curZ += leanZ * s * 0.12;
        segMesh.position.set(curX, curY + segH * 0.5, curZ);
        segMesh.rotation.z = -leanX * s * 0.14;
        segMesh.rotation.x = leanZ * s * 0.14;
        segMesh.castShadow = true;
        tree.add(segMesh);
        curY += segH;
      }

      const crown = new THREE.Group();
      crown.position.set(curX, curY, curZ);
      crown.userData.phase = idx * 0.9;

      for (let f = 0; f < 7; f++) {
        const a = (f / 7) * Math.PI * 2;
        const frondGroup = new THREE.Group();
        frondGroup.rotation.y = a;
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.48, 2.75, 5), leafMat);
        leaf.scale.set(1.0, 1.0, 0.22);
        leaf.rotation.x = 1.15;
        leaf.position.set(0, -0.15, 1.35);
        leaf.castShadow = true;
        frondGroup.add(leaf);
        crown.add(frondGroup);
      }

      for (let c = 0; c < 3; c++) {
        const a = (c / 3) * Math.PI * 2;
        const nut = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), coconutMat);
        nut.position.set(Math.cos(a) * 0.25, -0.22, Math.sin(a) * 0.25);
        crown.add(nut);
      }

      tree.add(crown);
      this.palmCrowns.push(crown);
      this.scene.add(tree);
    });
  }

  _buildLighthouse() {
    const { x, z } = LANDMARKS.lighthouse;
    const y = getTerrainHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, y - 0.3, z);

    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8f9fa, roughness: 0.65 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xd64550, roughness: 0.65 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45 });

    // Striped tower segments
    for (let i = 0; i < 4; i++) {
      const rBot = 2.4 - i * 0.28;
      const rTop = 2.12 - i * 0.28;
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(rTop, rBot, 3.2, 16),
        i % 2 === 0 ? whiteMat : redMat
      );
      seg.position.y = 1.6 + i * 3.15;
      seg.castShadow = true;
      group.add(seg);
    }

    // Balcony + Lantern room
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.55, 0.4, 16), darkMat);
    gallery.position.y = 12.8;
    group.add(gallery);

    const lantern = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.1, 1.6, 14),
      new THREE.MeshBasicMaterial({ color: 0xfff3b0 })
    );
    lantern.position.y = 13.7;
    group.add(lantern);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.45, 1.3, 14), redMat);
    cap.position.y = 15.1;
    group.add(cap);

    // Rotating beam pivot
    this.lighthouseSpinner = new THREE.Group();
    this.lighthouseSpinner.position.set(0, 13.7, 0);

    const beamGeo = new THREE.ConeGeometry(4.2, 34, 16, 1, true);
    beamGeo.translate(0, -17, 0);
    beamGeo.rotateX(Math.PI / 2);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0xffe89c,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam1 = new THREE.Mesh(beamGeo, this.beamMat);
    const beam2 = new THREE.Mesh(beamGeo, this.beamMat);
    beam2.rotation.y = Math.PI;
    this.lighthouseSpinner.add(beam1, beam2);

    this.lighthouseLight = new THREE.PointLight(0xffe699, 32, 48, 1);
    this.lighthouseSpinner.add(this.lighthouseLight);

    group.add(this.lighthouseSpinner);
    this.scene.add(group);
  }

  _buildOceanProps() {
    // Wooden Sailboat offshore
    const boat = new THREE.Group();
    boat.userData = { baseX: 23, baseZ: -17 };
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.85, 4.8),
      new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.8 })
    );
    hull.castShadow = true;
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.15, 4.2),
      new THREE.MeshStandardMaterial({ color: 0xe6ccb2, roughness: 0.75 })
    );
    deck.position.y = 0.45;
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.1, 4.6, 8),
      new THREE.MeshStandardMaterial({ color: 0xd4a373, roughness: 0.7 })
    );
    mast.position.set(0, 2.7, -0.2);
    const sail = new THREE.Mesh(
      new THREE.ConeGeometry(1.65, 3.8, 3),
      new THREE.MeshStandardMaterial({ color: 0xfff8f0, roughness: 0.55, side: THREE.DoubleSide })
    );
    sail.scale.set(0.12, 1.0, 1.15);
    sail.position.set(0, 2.85, 0.4);
    boat.add(hull, deck, mast, sail);
    this.floatingBoats.push(boat);
    this.scene.add(boat);

    // Floating inflatable rings in shallow bay
    const ringSpots = [
      { x: -3.2, z: -2.4, color: 0xff6b8b },
      { x: 9.8, z: -3.2, color: 0x38bdf8 },
    ];
    for (const rs of ringSpots) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.65, 0.22, 12, 22),
        new THREE.MeshStandardMaterial({ color: rs.color, roughness: 0.3 })
      );
      ring.rotation.x = Math.PI / 2;
      ring.userData = { baseX: rs.x, baseZ: rs.z, isRing: true };
      this.floatingBoats.push(ring);
      this.scene.add(ring);
    }
  }

  _buildSeagulls() {
    const birdMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });
    for (let i = 0; i < 5; i++) {
      const gull = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.52, 6), birdMat);
      body.rotation.x = Math.PI / 2;
      const leftWing = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.04, 0.22), birdMat);
      leftWing.position.set(-0.34, 0.02, 0);
      const rightWing = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.04, 0.22), birdMat);
      rightWing.position.set(0.34, 0.02, 0);
      gull.add(body, leftWing, rightWing);
      gull.userData = {
        centerX: (i - 2) * 8,
        centerZ: -8 - i * 3,
        radius: 11 + i * 3,
        altitude: 12 + (i % 3) * 3,
        speed: 0.28 + i * 0.04,
        phase: i * 1.4,
        leftWing,
        rightWing,
      };
      this.seagulls.push(gull);
      this.scene.add(gull);
    }
  }

  // ---- Shell Sync ----
  syncShells(shells) {
    const keepIds = new Set(shells.map((s) => s.id));
    for (const [id, mesh] of this.shellMeshes.entries()) {
      if (!keepIds.has(id)) {
        this.scene.remove(mesh);
        this.shellMeshes.delete(id);
        this.interactables = this.interactables.filter((item) => item.id !== id);
      }
    }
    for (const s of shells) {
      if (!this.shellMeshes.has(s.id)) {
        this.addShell(s);
      }
    }
  }

  addShell(s) {
    if (this.shellMeshes.has(s.id)) return;
    const g = new THREE.Group();
    g.position.set(s.x, s.y, s.z);
    g.rotation.y = s.rotY || 0;

    if (s.kind === 'starfish') {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xff7b54,
        emissive: 0x5c200f,
        emissiveIntensity: 0.45,
        roughness: 0.5,
      });
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), mat);
      star.scale.set(1.2, 0.35, 1.2);
      g.add(star);
    } else {
      const col = s.kind === 'conch' ? 0xffd6ba : 0xfef3c7;
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: 0x8f6b4a,
        emissiveIntensity: 0.38,
        roughness: 0.35,
      });
      const shell = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.4, 8), mat);
      shell.rotation.z = Math.PI / 2.2;
      g.add(shell);
    }

    // Subtle halo ring so players easily spot collectibles
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.26, 0.34, 16),
      new THREE.MeshBasicMaterial({ color: 0xffe8a3, side: THREE.DoubleSide, transparent: true, opacity: 0.6 })
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = -0.04;
    g.add(halo);

    this.shellMeshes.set(s.id, g);
    this._registerInteractable(g, {
      type: 'shell',
      id: s.id,
      label: '拾取海螺/海星 🐚',
      x: s.x,
      z: s.z,
      radius: 2.2,
    });
    this.scene.add(g);
  }

  removeShell(id) {
    const mesh = this.shellMeshes.get(id);
    if (mesh) {
      this.scene.remove(mesh);
      this.shellMeshes.delete(id);
      this.interactables = this.interactables.filter((item) => item.id !== id);
    }
  }

  // ---- Dynamic Effects ----
  setTimeOfDay(tod) {
    if (TIME_PRESETS[tod]) {
      this.timeOfDay = tod;
    }
  }

  setBonfireLit(lit) {
    this.bonfireLit = Boolean(lit);
    this.flameGroup.visible = this.bonfireLit;
    if (!this.bonfireLit) {
      this.bonfireLight.intensity = 0;
    }
  }

  stokeBonfire() {
    this.setBonfireLit(true);
    for (const p of this.fireParticles) {
      p.userData.life = Math.random() * 0.25;
      p.userData.speed = 1.6 + Math.random() * 1.4;
    }
  }

  spawnFirework(x, y, z, palette = ['#ff6b6b', '#ffd166', '#ffffff']) {
    const burstHeight = y + 13 + Math.random() * 5;
    this.fireworks.push({
      phase: 'rocket',
      x,
      y,
      z,
      targetY: burstHeight,
      vy: 20,
      palette: palette.map((c) => new THREE.Color(c)),
      mesh: (() => {
        const m = new THREE.Mesh(
          new THREE.SphereGeometry(0.18, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0xfff3b0 })
        );
        m.position.set(x, y, z);
        this.scene.add(m);
        return m;
      })(),
      particles: [],
    });
  }

  spawnSplash(x, y, z, color = 0xe0f7ff, count = 14) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 1.4 + Math.random() * 2.2;
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.075, 6, 6),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })
      );
      m.position.set(x, y + 0.15, z);
      this.scene.add(m);
      this.splashes.push({
        mesh: m,
        vx: Math.cos(a) * spd,
        vy: 2.2 + Math.random() * 2.0,
        vz: Math.sin(a) * spd,
        life: 0.65,
        maxLife: 0.65,
      });
    }
  }

  updateVolleyball(vb) {
    if (!vb) return;
    this.volleyball.position.set(vb.x, vb.y, vb.z);
    this.volleyball.rotation.x += (vb.vz || 0) * 0.04;
    this.volleyball.rotation.z -= (vb.vx || 0) * 0.04;

    const item = this.interactables.find((i) => i.id === 'beach-volleyball');
    if (item) {
      item.x = vb.x;
      item.z = vb.z;
    }
  }

  findNearestInteractable(px, pz) {
    let best = null;
    let bestDist = Infinity;
    for (const item of this.interactables) {
      const d = Math.hypot(px - item.x, pz - item.z);
      if (d <= item.radius && d < bestDist) {
        best = item;
        bestDist = d;
      }
    }
    return best;
  }

  update(dt, elapsed, beatLevel = 0) {
    // 1. Mood lighting smooth interpolation
    const preset = TIME_PRESETS[this.timeOfDay] || TIME_PRESETS.sunset;
    const t = Math.min(1, dt * 2.2);
    this.currentSkyTop.lerp(preset.skyTop, t);
    this.currentSkyHorizon.lerp(preset.skyHorizon, t);
    this.currentSunColor.lerp(preset.sunColor, t);
    this.currentFogColor.lerp(preset.fogColor, t);
    this.currentDeepWater.lerp(preset.deepWater, t);
    this.currentShallowWater.lerp(preset.shallowWater, t);
    this.currentSunDir.lerp(preset.sunDir, t).normalize();
    this.nightFactor = lerp(this.nightFactor, preset.nightFactor, t);

    this.scene.fog.color.copy(this.currentFogColor);
    this.ambientLight.color.lerp(preset.ambientColor, t);
    this.ambientLight.intensity = lerp(this.ambientLight.intensity, preset.ambientIntensity, t);
    this.hemiLight.color.lerp(preset.hemiSky, t);
    this.hemiLight.groundColor.lerp(preset.hemiGround, t);
    this.hemiLight.intensity = lerp(this.hemiLight.intensity, preset.hemiIntensity, t);

    this.sunLight.color.copy(this.currentSunColor);
    this.sunLight.intensity = lerp(this.sunLight.intensity, preset.sunIntensity, t);
    this.sunLight.position.copy(this.currentSunDir).multiplyScalar(75);
    this.celestialDisc.position.copy(this.currentSunDir).multiplyScalar(170);
    this.celestialDisc.material.color.copy(this.currentSunColor);

    this.starMat.opacity = clamp((this.nightFactor - 0.25) * 1.15, 0, 0.92);
    this.stars.rotation.y += dt * 0.004;

    // Ocean wave shader uniform
    this.oceanUniforms.uTime.value = elapsed;

    // 2. Palm leaves gentle coastal sway
    for (const crown of this.palmCrowns) {
      const p = crown.userData.phase;
      crown.rotation.z = Math.sin(elapsed * 1.1 + p) * 0.045;
      crown.rotation.x = Math.cos(elapsed * 0.85 + p) * 0.035;
    }

    // 3. Tiki stereo speaker bounce with music beat
    const scaleBoost = 1 + beatLevel * 0.14;
    for (const spk of this.speakers) {
      spk.scale.set(scaleBoost, 1 + beatLevel * 0.08, scaleBoost);
    }

    // 4. Night string lights & rotating lighthouse beam
    const bulbGlow = 0.25 + this.nightFactor * 0.95;
    this.pierLight.intensity = 4 + this.nightFactor * 24;
    this.tikiLight.intensity = 6 + this.nightFactor * 26 + beatLevel * 8;
    for (const b of this.stringBulbs) {
      b.scale.setScalar(0.85 + bulbGlow * 0.25);
    }
    this.lighthouseSpinner.rotation.y += dt * 0.72;
    this.beamMat.opacity = 0.04 + this.nightFactor * 0.22;
    this.lighthouseLight.intensity = 8 + this.nightFactor * 36;

    // 5. Bonfire flames & rising sparks
    if (this.bonfireLit) {
      this.bonfireLight.intensity = 32 + Math.sin(elapsed * 15) * 7 + Math.cos(elapsed * 23) * 5;
      this.flameGroup.scale.set(
        1 + Math.sin(elapsed * 11) * 0.08,
        1 + Math.cos(elapsed * 14) * 0.14,
        1 + Math.sin(elapsed * 9) * 0.08
      );
      for (const sp of this.fireParticles) {
        const u = sp.userData;
        u.life += dt * 0.65 * u.speed;
        if (u.life >= 1) {
          u.life = 0;
          u.angle = Math.random() * Math.PI * 2;
        }
        sp.position.set(
          Math.cos(u.angle + elapsed * 1.4) * u.radius * (1 - u.life * 0.5),
          0.35 + u.life * 2.4,
          Math.sin(u.angle + elapsed * 1.4) * u.radius * (1 - u.life * 0.5)
        );
        sp.material.opacity = 1 - u.life;
      }
    }

    // 6. Bobbing boats & floating rings
    for (const fb of this.floatingBoats) {
      const bx = fb.userData.baseX;
      const bz = fb.userData.baseZ;
      const wy = getWaveHeight(bx, bz, elapsed);
      const wxSlope = getWaveHeight(bx + 0.6, bz, elapsed) - wy;
      const wzSlope = getWaveHeight(bx, bz + 0.6, elapsed) - wy;
      fb.position.set(bx, wy + (fb.userData.isRing ? 0.08 : 0.15), bz);
      if (fb.userData.isRing) {
        fb.rotation.y = elapsed * 0.35;
      } else {
        fb.rotation.z = -wxSlope * 0.25;
        fb.rotation.x = wzSlope * 0.25;
      }
    }

    // 7. Collectible shells float & shimmer
    for (const [, mesh] of this.shellMeshes.entries()) {
      mesh.rotation.y += dt * 1.3;
      mesh.children[0].position.y = Math.sin(elapsed * 2.8) * 0.04;
    }

    // 8. Gliding seagulls
    for (const g of this.seagulls) {
      const u = g.userData;
      const a = elapsed * u.speed + u.phase;
      const nx = u.centerX + Math.cos(a) * u.radius;
      const nz = u.centerZ + Math.sin(a) * u.radius;
      const ny = u.altitude + Math.sin(elapsed * 1.6 + u.phase) * 0.8;
      const tx = u.centerX + Math.cos(a + 0.05) * u.radius;
      const tz = u.centerZ + Math.sin(a + 0.05) * u.radius;
      g.position.set(nx, ny, nz);
      g.rotation.y = Math.atan2(tx - nx, tz - nz);
      const flap = Math.sin(elapsed * 7.5 + u.phase) * 0.35;
      u.leftWing.rotation.z = flap;
      u.rightWing.rotation.z = -flap;
    }

    // 9. Fireworks simulation
    for (let i = this.fireworks.length - 1; i >= 0; i--) {
      const fw = this.fireworks[i];
      if (fw.phase === 'rocket') {
        fw.y += fw.vy * dt;
        fw.mesh.position.set(fw.x, fw.y, fw.z);
        if (fw.y >= fw.targetY) {
          this.scene.remove(fw.mesh);
          fw.mesh.geometry.dispose();
          fw.mesh.material.dispose();
          fw.phase = 'burst';
          const count = 48;
          for (let p = 0; p < count; p++) {
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);
            const spd = 5.5 + Math.random() * 6.5;
            const col = fw.palette[p % fw.palette.length];
            const pm = new THREE.Mesh(
              new THREE.SphereGeometry(0.14, 6, 6),
              new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 1 })
            );
            pm.position.set(fw.x, fw.y, fw.z);
            this.scene.add(pm);
            fw.particles.push({
              mesh: pm,
              vx: Math.sin(phi) * Math.cos(theta) * spd,
              vy: Math.cos(phi) * spd + 1.5,
              vz: Math.sin(phi) * Math.sin(theta) * spd,
              life: 1.5,
              maxLife: 1.5,
            });
          }
        }
      } else {
        for (let j = fw.particles.length - 1; j >= 0; j--) {
          const p = fw.particles[j];
          p.vy -= 5.8 * dt;
          p.vx *= 0.97;
          p.vz *= 0.97;
          p.mesh.position.x += p.vx * dt;
          p.mesh.position.y += p.vy * dt;
          p.mesh.position.z += p.vz * dt;
          p.life -= dt;
          p.mesh.material.opacity = clamp(p.life / p.maxLife, 0, 1);
          if (p.life <= 0) {
            this.scene.remove(p.mesh);
            p.mesh.geometry.dispose();
            p.mesh.material.dispose();
            fw.particles.splice(j, 1);
          }
        }
        if (fw.particles.length === 0) {
          this.fireworks.splice(i, 1);
        }
      }
    }

    // 10. Water splash particles
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const s = this.splashes[i];
      s.vy -= 9.5 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.life -= dt;
      s.mesh.material.opacity = clamp(s.life / s.maxLife, 0, 1);
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
        this.splashes.splice(i, 1);
      }
    }
  }
}

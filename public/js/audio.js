// Pure Web Audio API Seaside Soundscape & 4-Track Procedural Radio Engine
// Generates ocean surf waves, breeze, seagulls/crickets, 4 original beach tracks, and spatial/UI SFX.

export const RADIO_TRACKS = [
  {
    id: 'bossa',
    title: '《夏风海岸》',
    subtitle: 'Tropical Bossa · 104 BPM',
    bpm: 104,
  },
  {
    id: 'sunset_lofi',
    title: '《橘子海日落》',
    subtitle: 'Sunset Lo-Fi Chill · 82 BPM',
    bpm: 82,
  },
  {
    id: 'ukulele',
    title: '《篝火晚风》',
    subtitle: 'Campfire Ukulele · 94 BPM',
    bpm: 94,
  },
  {
    id: 'tropical_house',
    title: '《浪花派对》',
    subtitle: 'Island Tropical House · 118 BPM',
    bpm: 118,
  },
];

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class SeasideAudioEngine {
  constructor({ muted = false } = {}) {
    this.ctx = null;
    this.initialized = false;
    this.muted = muted;
    this.musicPlaying = true;
    this.trackIndex = 0;
    this.musicVolume = muted ? 0 : 0.68;
    this.oceanVolume = muted ? 0 : 0.52;
    this.timeOfDay = 'sunset';

    this.masterComp = null;
    this.musicBus = null;
    this.musicGain = null;
    this.oceanGain = null;
    this.sfxGain = null;
    this.reverbNode = null;
    this.analyser = null;
    this.freqData = null;

    this.noiseBuffer = null;
    this.schedulerId = null;
    this.ambientBirdTimer = 0;
    this.nextNoteTime = 0;
    this.currentStep = 0;
    this.beatPulse = 0;
  }

  initAndResume() {
    if (!this.initialized) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterComp = this.ctx.createDynamicsCompressor();
      this.masterComp.threshold.value = -14;
      this.masterComp.knee.value = 18;
      this.masterComp.ratio.value = 4;
      this.masterComp.attack.value = 0.004;
      this.masterComp.release.value = 0.22;
      this.masterComp.connect(this.ctx.destination);

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.78;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicPlaying && !this.muted ? this.musicVolume : 0;

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 1;
      this.musicBus.connect(this.musicGain);
      this.musicGain.connect(this.analyser);
      this.analyser.connect(this.masterComp);

      this.oceanGain = this.ctx.createGain();
      this.oceanGain.gain.value = this.muted ? 0 : this.oceanVolume;
      this.oceanGain.connect(this.masterComp);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.muted ? 0 : 0.62;
      this.sfxGain.connect(this.masterComp);

      this.noiseBuffer = this._createNoiseBuffer(3.0);
      this.reverbNode = this._createImpulseReverb(1.8, 2.5);
      const reverbReturn = this.ctx.createGain();
      reverbReturn.gain.value = 0.24;
      this.reverbNode.connect(reverbReturn);
      reverbReturn.connect(this.musicBus);

      this._startOceanBed();
      this._startSequencer();
      this.initialized = true;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _createNoiseBuffer(seconds) {
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Pink-ish warm noise via simple leaky integrator
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.042;
      b2 = 0.950 * b2 + white * 0.068;
      data[i] = (b0 + b1 + b2 + white * 0.14) * 0.6;
    }
    return buffer;
  }

  _createImpulseReverb(duration = 1.6, decay = 2.4) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * duration);
    const impulse = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const channel = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        channel[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    const convolver = this.ctx.createConvolver();
    convolver.buffer = impulse;
    return convolver;
  }

  _startOceanBed() {
    // Rolling Surf Layer 1
    const surfSrc = this.ctx.createBufferSource();
    surfSrc.buffer = this.noiseBuffer;
    surfSrc.loop = true;

    const surfFilter = this.ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 420;
    surfFilter.Q.value = 0.8;

    const surfAmp = this.ctx.createGain();
    surfAmp.gain.value = 0.34;

    // LFO 1 modulates surf swell frequency and volume every ~7.5s
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.13;
    const lfoFreqGain = this.ctx.createGain();
    lfoFreqGain.gain.value = 320;
    lfo.connect(lfoFreqGain);
    lfoFreqGain.connect(surfFilter.frequency);

    const lfoVolGain = this.ctx.createGain();
    lfoVolGain.gain.value = 0.18;
    lfo.connect(lfoVolGain);
    lfoVolGain.connect(surfAmp.gain);

    surfSrc.connect(surfFilter);
    surfFilter.connect(surfAmp);
    surfAmp.connect(this.oceanGain);
    surfSrc.start();
    lfo.start();

    // Gentle High Sea Breeze Layer 2
    const breezeSrc = this.ctx.createBufferSource();
    breezeSrc.buffer = this.noiseBuffer;
    breezeSrc.loop = true;

    const breezeFilter = this.ctx.createBiquadFilter();
    breezeFilter.type = 'bandpass';
    breezeFilter.frequency.value = 950;
    breezeFilter.Q.value = 1.4;

    const breezeGain = this.ctx.createGain();
    breezeGain.gain.value = 0.075;

    const lfo2 = this.ctx.createOscillator();
    lfo2.frequency.value = 0.07;
    const lfo2Gain = this.ctx.createGain();
    lfo2Gain.gain.value = 260;
    lfo2.connect(lfo2Gain);
    lfo2Gain.connect(breezeFilter.frequency);

    breezeSrc.connect(breezeFilter);
    breezeFilter.connect(breezeGain);
    breezeGain.connect(this.oceanGain);
    breezeSrc.start();
    lfo2.start();
  }

  _startSequencer() {
    this.nextNoteTime = this.ctx.currentTime + 0.08;
    this.currentStep = 0;

    this.schedulerId = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running') return;

      // Ambient seagull or night cricket every few seconds
      this.ambientBirdTimer += 0.05;
      if (this.ambientBirdTimer > 7.5) {
        this.ambientBirdTimer = 0;
        if (Math.random() < 0.55 && !this.muted && this.oceanVolume > 0.05) {
          if (this.timeOfDay === 'night') {
            this._playCricketChirp();
          } else {
            this._playSeagullCall();
          }
        }
      }

      if (!this.musicPlaying || this.muted) {
        this.nextNoteTime = this.ctx.currentTime + 0.05;
        this.beatPulse *= 0.9;
        return;
      }

      const track = RADIO_TRACKS[this.trackIndex] || RADIO_TRACKS[0];
      const stepDuration = 60 / track.bpm / 2; // 8th-note grid

      while (this.nextNoteTime < this.ctx.currentTime + 0.14) {
        this._scheduleStep(track.id, this.currentStep, this.nextNoteTime, stepDuration);
        this.nextNoteTime += stepDuration;
        this.currentStep = (this.currentStep + 1) % 32; // 4-bar 8th-note loop
      }
      this.beatPulse *= 0.92;
    }, 35);
  }

  _scheduleStep(trackId, step, time, stepDur) {
    const bar = Math.floor(step / 8); // 0..3
    const beatStep = step % 8; // 0..7
    if (beatStep % 2 === 0) {
      this.beatPulse = Math.max(this.beatPulse, beatStep === 0 ? 1.0 : 0.72);
    }

    if (trackId === 'bossa') {
      // Progression: Fmaj7 -> G7 -> Em7 -> Am7
      const chords = [
        [53, 57, 60, 64],
        [55, 59, 62, 65],
        [52, 55, 59, 62],
        [57, 60, 64, 67],
      ];
      const bassNotes = [41, 43, 40, 45];
      const melody = [
        72, null, 74, null, 76, 74, null, 72,
        71, null, 72, null, 74, null, 69, null,
        71, null, 72, 74, null, 72, 71, null,
        69, null, 72, null, 76, null, null, null,
      ];

      // Nylon guitar syncopated bossa comping
      if ([0, 3, 6].includes(beatStep)) {
        for (const n of chords[bar]) {
          this._playPluck(midiToFreq(n), time, 0.36, 0.055, 'triangle', 1600);
        }
      }
      // Bass on 1 and 4+
      if (beatStep === 0 || beatStep === 3 || beatStep === 6) {
        const oct = beatStep === 3 ? 7 : 0;
        this._playBass(midiToFreq(bassNotes[bar] + oct), time, 0.28, 0.14);
      }
      // Steelpan / marimba melody
      const mel = melody[step];
      if (mel) {
        this._playMarimba(midiToFreq(mel), time, 0.42, 0.11);
      }
      // Shaker & soft rimshot
      this._playShaker(time, beatStep % 2 === 0 ? 0.038 : 0.02);
      if ([0, 3, 6].includes(beatStep)) {
        this._playRimClick(time, 0.07);
      }
    } else if (trackId === 'sunset_lofi') {
      // Progression: Cmaj9 -> A7sus -> Dm9 -> G13
      const chords = [
        [48, 52, 55, 59, 62],
        [45, 52, 55, 57, 61],
        [50, 53, 57, 60, 64],
        [43, 53, 57, 59, 64],
      ];
      const bass = [36, 45, 38, 43];
      const melody = [
        76, null, null, 74, 72, null, 71, null,
        69, null, 72, null, 74, null, null, null,
        77, null, 76, null, 74, 72, null, 69,
        71, null, 74, null, 72, null, null, null,
      ];

      if (beatStep === 0) {
        for (const n of chords[bar]) {
          this._playWarmEP(midiToFreq(n), time, stepDur * 7.2, 0.048);
        }
        this._playBass(midiToFreq(bass[bar]), time, stepDur * 5, 0.14);
      }
      if (beatStep === 5) {
        this._playWarmEP(midiToFreq(chords[bar][2] + 12), time, 0.35, 0.032);
      }
      const mel = melody[step];
      if (mel) {
        this._playWarmEP(midiToFreq(mel), time, 0.55, 0.085);
      }
      if (beatStep === 0 || beatStep === 5) this._playSoftKick(time, 0.17);
      if (beatStep === 4) this._playBrushSnare(time, 0.065);
      if (beatStep % 2 === 0) this._playShaker(time, 0.018);
    } else if (trackId === 'ukulele') {
      // Progression: C -> G -> Am -> F
      const chords = [
        [60, 64, 67, 72],
        [59, 62, 67, 71],
        [57, 60, 64, 69],
        [57, 60, 65, 69],
      ];
      const melody = [
        79, null, 76, 79, 81, null, 79, null,
        74, null, 76, 74, 71, null, null, null,
        72, null, 76, 79, 76, null, 72, null,
        77, null, 76, 74, 72, null, null, null,
      ];

      // Island strum pattern: D - D U - U D U
      const strumSteps = [0, 2, 3, 5, 6, 7];
      if (strumSteps.includes(beatStep)) {
        const chord = chords[bar];
        const up = beatStep === 3 || beatStep === 5 || beatStep === 7;
        chord.forEach((n, idx) => {
          const order = up ? chord.length - 1 - idx : idx;
          this._playPluck(midiToFreq(n), time + order * 0.015, 0.25, 0.042, 'triangle', 2600);
        });
      }
      if (beatStep === 0 || beatStep === 4) {
        this._playBass(midiToFreq(chords[bar][0] - 24), time, 0.3, 0.12);
      }
      const mel = melody[step];
      if (mel) {
        this._playWhistle(midiToFreq(mel), time, 0.34, 0.05);
      }
      if (beatStep === 0 || beatStep === 3) this._playSoftKick(time, 0.14);
      if (beatStep === 2 || beatStep === 6) this._playRimClick(time, 0.06);
    } else {
      // Island Tropical House: Am -> F -> C -> G
      const chords = [
        [57, 60, 64],
        [53, 57, 60],
        [60, 64, 67],
        [55, 59, 62],
      ];
      const bass = [45, 41, 48, 43];
      const melody = [
        76, null, 79, 76, null, 74, 72, null,
        76, null, 77, 76, null, 72, 69, null,
        79, null, 81, 79, null, 76, 74, null,
        74, 76, 74, null, 71, null, 67, null,
      ];

      // Four-on-the-floor kick
      if (beatStep % 2 === 0) {
        this._playSoftKick(time, 0.22);
      }
      if (beatStep === 2 || beatStep === 6) {
        this._playBrushSnare(time, 0.075);
      }
      if (beatStep % 2 === 1) {
        this._playShaker(time, 0.042);
      }
      // Off-beat tropical pluck chords
      if ([1, 3, 4, 6].includes(beatStep)) {
        for (const n of chords[bar]) {
          this._playMarimba(midiToFreq(n), time, 0.22, 0.048);
        }
      }
      // Bouncy sub bass
      if ([0, 2, 4, 6].includes(beatStep)) {
        this._playBass(midiToFreq(bass[bar]), time, 0.22, 0.16);
      }
      const mel = melody[step];
      if (mel) {
        this._playMarimba(midiToFreq(mel), time, 0.3, 0.115);
      }
    }
  }

  _playPluck(freq, time, dur, vol, type = 'triangle', cutoff = 2000) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, time);
    filter.frequency.exponentialRampToValueAtTime(Math.max(cutoff * 0.25, 250), time + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vol, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(g);
    g.connect(this.musicBus);
    g.connect(this.reverbNode);

    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  _playMarimba(freq, time, dur, vol) {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);

    const harm = this.ctx.createOscillator();
    harm.type = 'triangle';
    harm.frequency.setValueAtTime(freq * 4, time);

    const harmGain = this.ctx.createGain();
    harmGain.gain.setValueAtTime(vol * 0.28, time);
    harmGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vol, time + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(g);
    harm.connect(harmGain);
    harmGain.connect(g);

    g.connect(this.musicBus);
    g.connect(this.reverbNode);

    osc.start(time);
    harm.start(time);
    osc.stop(time + dur + 0.04);
    harm.stop(time + 0.08);
  }

  _playWarmEP(freq, time, dur, vol) {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, time);

    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.18, time);
    g2.gain.exponentialRampToValueAtTime(0.02, time + dur * 0.5);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vol, time + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(g);
    osc2.connect(g2);
    g2.connect(g);
    g.connect(this.musicBus);
    g.connect(this.reverbNode);

    osc.start(time);
    osc2.start(time);
    osc.stop(time + dur + 0.05);
    osc2.stop(time + dur + 0.05);
  }

  _playWhistle(freq, time, dur, vol) {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.96, time);
    osc.frequency.exponentialRampToValueAtTime(freq, time + 0.04);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vol, time + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(g);
    g.connect(this.musicBus);
    g.connect(this.reverbNode);
    osc.start(time);
    osc.stop(time + dur + 0.04);
  }

  _playBass(freq, time, dur, vol) {
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, time);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vol, time + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.musicBus);
    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  _playSoftKick(time, vol) {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.14);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.16);

    osc.connect(g);
    g.connect(this.musicBus);
    osc.start(time);
    osc.stop(time + 0.18);
  }

  _playBrushSnare(time, vol) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2200, time);
    hp.Q.value = 1.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);

    src.connect(hp);
    hp.connect(g);
    g.connect(this.musicBus);
    src.start(time, Math.random() * 1.5, 0.12);
  }

  _playShaker(time, vol) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(5200, time);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);

    src.connect(hp);
    hp.connect(g);
    g.connect(this.musicBus);
    src.start(time, Math.random() * 2.0, 0.05);
  }

  _playRimClick(time, vol) {
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(860, time);
    osc.frequency.exponentialRampToValueAtTime(340, time + 0.03);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);

    osc.connect(g);
    g.connect(this.musicBus);
    osc.start(time);
    osc.stop(time + 0.05);
  }

  _playSeagullCall() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const base = 1150 + Math.random() * 240;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.24;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 1.32, t + 0.08);
      osc.frequency.exponentialRampToValueAtTime(base * 0.85, t + 0.2);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.035, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.21);

      osc.connect(g);
      g.connect(this.oceanGain);
      g.connect(this.reverbNode);
      osc.start(t);
      osc.stop(t + 0.24);
    }
  }

  _playCricketChirp() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.065;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(4200, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.018, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
      osc.connect(g);
      g.connect(this.oceanGain);
      osc.start(t);
      osc.stop(t + 0.05);
    }
  }

  // ---- Interactive SFX ----
  playSplash() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(950, now);
    bp.frequency.exponentialRampToValueAtTime(320, now + 0.38);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(now, 0, 0.45);
  }

  playFootstep(onWood = false) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (onWood) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160 + Math.random() * 35, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.055);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.07);
    } else {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(700, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.055, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      src.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain);
      src.start(now, Math.random(), 0.07);
    }
  }

  playBallHit() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.13);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playShellCollect() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [659.25, 783.99, 987.77, 1318.51];
    notes.forEach((f, idx) => {
      const t = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      osc.connect(g);
      g.connect(this.sfxGain);
      g.connect(this.reverbNode);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  playFirework() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    // Whistle launch
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(1480, now + 0.45);
    const wg = this.ctx.createGain();
    wg.gain.setValueAtTime(0.07, now);
    wg.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);
    osc.connect(wg);
    wg.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.48);

    // Burst boom at +0.52s
    const boomTime = now + 0.52;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, boomTime);
    lp.frequency.exponentialRampToValueAtTime(160, boomTime + 0.65);

    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.45, boomTime);
    bg.gain.exponentialRampToValueAtTime(0.0001, boomTime + 0.72);

    src.connect(lp);
    lp.connect(bg);
    bg.connect(this.sfxGain);
    bg.connect(this.reverbNode);
    src.start(boomTime, 0, 0.75);
  }

  playChime() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.setValueAtTime(880, now + 0.06);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  setTrack(index, playing) {
    this.trackIndex = ((index % RADIO_TRACKS.length) + RADIO_TRACKS.length) % RADIO_TRACKS.length;
    if (typeof playing === 'boolean') {
      this.musicPlaying = playing;
    }
    this.currentStep = 0;
    this._syncMusicGain();
  }

  setMusicVolume(v) {
    this.musicVolume = Math.max(0, Math.min(1, v));
    this._syncMusicGain();
  }

  setOceanVolume(v) {
    this.oceanVolume = Math.max(0, Math.min(1, v));
    if (this.oceanGain && this.ctx) {
      this.oceanGain.gain.setTargetAtTime(this.muted ? 0 : this.oceanVolume, this.ctx.currentTime, 0.08);
    }
  }

  setTimeOfDay(tod) {
    this.timeOfDay = tod;
  }

  _syncMusicGain() {
    if (this.musicGain && this.ctx) {
      const target = this.musicPlaying && !this.muted ? this.musicVolume : 0;
      this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.06);
    }
  }

  getFrequencyData() {
    if (!this.analyser || !this.freqData) return null;
    this.analyser.getByteFrequencyData(this.freqData);
    return this.freqData;
  }

  getBeatLevel() {
    if (!this.musicPlaying) return 0;
    const data = this.getFrequencyData();
    if (!data || this.muted) return this.beatPulse * 0.5;
    let sum = 0;
    for (let i = 0; i < 6; i++) sum += data[i];
    return Math.max(sum / (6 * 255), this.beatPulse * 0.6);
  }
}

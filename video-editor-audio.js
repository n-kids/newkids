/**
 * 뉴키즈 홍보 동영상 편집기 — Web Audio 내장 BGM·효과음 프리셋 및 오프라인 믹서
 * 순수 Vanilla JS (UMD-lite: 브라우저 window.NKVideoAudio / Node CommonJS 공용)
 */
(function (root, factory) {
  'use strict';
  const stateApi =
    typeof module === 'object' && module.exports && typeof require === 'function'
      ? require('./video-editor-state.js')
      : root && root.NKVideoState;
  const api = factory(root, stateApi);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.NKVideoAudio = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root, stateApi) {
  'use strict';

  const DEFAULT_SAMPLE_RATE = 48000;
  const TWO_PI = Math.PI * 2;

  const BUILTIN_BGM_PRESETS = Object.freeze([
    Object.freeze({
      id: 'bright-kids-marimba',
      name: '밝은 유치원 마림바',
      desc: '통통 튀는 마림바 선율과 경쾌한 쉐이커가 어우러진 밝은 배경음',
      mood: '밝고 명랑한',
      defaultDuration: 8.0,
    }),
    Object.freeze({
      id: 'festival-rhythm',
      name: '신나는 축제 리듬',
      desc: '활기찬 신디 브라스와 탄탄한 비트가 돋보이는 행사·축제용 리듬',
      mood: '신나고 역동적인',
      defaultDuration: 8.0,
    }),
    Object.freeze({
      id: 'warm-piano',
      name: '따뜻하고 차분한 피아노',
      desc: '부드러운 아르페지오와 포근한 화음이 흐르는 감성 피아노 선율',
      mood: '따뜻하고 차분한',
      defaultDuration: 8.0,
    }),
    Object.freeze({
      id: 'activity-beat',
      name: '경쾌한 율동 비트',
      desc: '아이들의 율동·놀이 장면에 맞춰 통통 튀는 리드미컬한 신스 비트',
      mood: '경쾌하고 리드미컬한',
      defaultDuration: 8.0,
    }),
  ]);

  const BUILTIN_SFX_PRESETS = Object.freeze([
    Object.freeze({
      id: 'fanfare',
      name: '팡파레 · 짜잔',
      desc: '주목 포인트와 타이틀 등장을 강조하는 밝은 축하 팡파레',
      defaultDuration: 1.8,
    }),
    Object.freeze({
      id: 'pop',
      name: '뿅 · 팝',
      desc: '자막이나 스티커가 통통 튀어 오를 때 어울리는 귀여운 팝 사운드',
      defaultDuration: 0.35,
    }),
    Object.freeze({
      id: 'shutter',
      name: '찰칵',
      desc: '사진 클립 전환과 스냅 강조에 사용하는 카메라 셔터 효과음',
      defaultDuration: 0.25,
    }),
    Object.freeze({
      id: 'chime',
      name: '반짝 차임',
      desc: '장면 전환과 안내 문구를 돋보이게 하는 맑은 벨 차임',
      defaultDuration: 1.2,
    }),
  ]);

  const PRESET_LOOKUP = Object.freeze(
    BUILTIN_BGM_PRESETS.concat(BUILTIN_SFX_PRESETS).reduce((acc, item) => {
      acc[item.id] = item;
      return acc;
    }, {})
  );

  function roundTime(value) {
    if (!Number.isFinite(value)) return 0;
    return Math.round(value * 1e6) / 1e6;
  }

  function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  /** 결정적 의사 난수 생성기 (Mulberry32) */
  function createPrng(seed) {
    let s = seed >>> 0;
    return function nextRand() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function addStereoSample(left, right, idx, monoVal, pan) {
    const clampedPan = clamp(pan, -1, 1);
    const angle = (clampedPan + 1) * (Math.PI * 0.25);
    left[idx] += monoVal * Math.cos(angle);
    right[idx] += monoVal * Math.sin(angle);
  }

  /** 지정 시간 구간에 음표 합성 (성능을 위해 활성 샘플 구간만 순회) */
  function renderWindow(left, right, sampleRate, startSec, durSec, fn) {
    const total = left.length;
    const sIdx = Math.max(0, Math.floor(startSec * sampleRate));
    const eIdx = Math.min(total, Math.ceil((startSec + durSec) * sampleRate));
    for (let i = sIdx; i < eIdx; i += 1) {
      const localT = i / sampleRate - startSec;
      if (localT < 0 || localT >= durSec) continue;
      fn(i, localT);
    }
  }

  /** 마림바 톤: 기본음 + 4배음 목재 공명 + 짧은 어택 */
  function synthMarimbaNote(left, right, sr, startSec, durSec, midi, amp, pan) {
    const freq = midiToFreq(midi);
    renderWindow(left, right, sr, startSec, durSec, (i, t) => {
      const env = (1 - Math.exp(-t * 360)) * Math.exp(-t * 8.5);
      const clickEnv = Math.exp(-t * 42);
      const wave =
        Math.sin(TWO_PI * freq * t) +
        0.28 * Math.sin(TWO_PI * freq * 4 * t) * clickEnv +
        0.08 * Math.sin(TWO_PI * freq * 2 * t);
      addStereoSample(left, right, i, wave * env * amp, pan);
    });
  }

  /** 따뜻한 피아노 톤: 홀수/짝수 배음 + 스테레오 미세 디튠 */
  function synthPianoNote(left, right, sr, startSec, durSec, midi, amp, pan) {
    const freq = midiToFreq(midi);
    const total = left.length;
    const sIdx = Math.max(0, Math.floor(startSec * sr));
    const eIdx = Math.min(total, Math.ceil((startSec + durSec) * sr));
    const detune = 0.35;
    const tailFadeStart = Math.max(0, durSec - 0.03);
    for (let i = sIdx; i < eIdx; i += 1) {
      const t = i / sr - startSec;
      if (t < 0 || t >= durSec) continue;
      const attack = 1 - Math.exp(-t * 140);
      const decay = Math.exp(-t * 2.2);
      const rel = t > tailFadeStart ? Math.max(0, (durSec - t) / 0.03) : 1;
      const env = attack * decay * rel * amp;
      const waveL =
        0.72 * Math.sin(TWO_PI * (freq - detune) * t) +
        0.22 * Math.sin(TWO_PI * (freq * 2 - detune) * t) +
        0.06 * Math.sin(TWO_PI * freq * 3 * t) * Math.exp(-t * 4);
      const waveR =
        0.72 * Math.sin(TWO_PI * (freq + detune) * t) +
        0.22 * Math.sin(TWO_PI * (freq * 2 + detune) * t) +
        0.06 * Math.sin(TWO_PI * freq * 3 * t) * Math.exp(-t * 4);
      const angle = (clamp(pan, -1, 1) + 1) * (Math.PI * 0.25);
      left[i] += waveL * env * Math.cos(angle);
      right[i] += waveR * env * Math.sin(angle);
    }
  }

  /** 신디 브라스 코드 스탭 */
  function synthBrassNote(left, right, sr, startSec, durSec, midi, amp, pan) {
    const freq = midiToFreq(midi);
    renderWindow(left, right, sr, startSec, durSec, (i, t) => {
      const attack = 1 - Math.exp(-t * 95);
      const rel = t > durSec - 0.025 ? Math.max(0, (durSec - t) / 0.025) : 1;
      const env = attack * Math.exp(-t * 3.0) * rel * amp;
      const wave =
        0.55 * Math.sin(TWO_PI * freq * t) +
        0.28 * Math.sin(TWO_PI * freq * 2 * t) +
        0.14 * Math.sin(TWO_PI * freq * 3 * t) +
        0.06 * Math.sin(TWO_PI * freq * 4 * t);
      addStereoSample(left, right, i, wave * env, pan);
    });
  }

  /** 킥 드럼 (주파수 스윕) */
  function synthKick(left, right, sr, startSec, amp) {
    const dur = 0.14;
    renderWindow(left, right, sr, startSec, dur, (i, t) => {
      const phase = TWO_PI * (48 * t + (96 / 38) * (1 - Math.exp(-t * 38)));
      const env = Math.exp(-t * 22) * amp;
      const val = Math.sin(phase) * env;
      left[i] += val * 0.707;
      right[i] += val * 0.707;
    });
  }

  /** 스네어 / 클랩 / 쉐이커 노이즈 타악기 */
  function synthNoisePerc(left, right, sr, startSec, durSec, bodyFreq, decayRate, amp, pan, rand) {
    renderWindow(left, right, sr, startSec, durSec, (i, t) => {
      const noise = rand() * 2 - 1;
      const body = bodyFreq > 0 ? Math.sin(TWO_PI * bodyFreq * t) * Math.exp(-t * decayRate * 1.3) : 0;
      const env = Math.exp(-t * decayRate) * amp;
      addStereoSample(left, right, i, (noise * 0.75 + body * 0.45) * env, pan);
    });
  }

  function synthesizeBrightKidsMarimba(left, right, sr, durationSec) {
    const rand = createPrng(101);
    const step = 0.25; // 120 BPM 8분음표
    const melodyA = [72, 76, 79, 81, 79, 76, 74, 79]; // C5 E5 G5 A5 G5 E5 D5 G5
    const melodyB = [72, 76, 79, 84, 81, 79, 76, 74]; // C5 E5 G5 C6 A5 G5 E5 D5
    const bassRoots = [48, 55, 57, 53]; // C3 G3 A3 F3
    const pans = [-0.25, -0.1, 0.15, 0.3, 0.15, -0.05, -0.2, 0.2];

    const totalSteps = Math.ceil(durationSec / step);
    for (let s = 0; s < totalSteps; s += 1) {
      const t = s * step;
      if (t >= durationSec) break;
      const barIdx = Math.floor(s / 8);
      const stepInBar = s % 8;
      const notes = barIdx % 2 === 0 ? melodyA : melodyB;

      synthMarimbaNote(left, right, sr, t, 0.42, notes[stepInBar], 0.42, pans[stepInBar]);

      if (stepInBar % 4 === 0) {
        const rootIdx = (barIdx * 2 + Math.floor(stepInBar / 4)) % bassRoots.length;
        synthMarimbaNote(left, right, sr, t, 0.65, bassRoots[rootIdx], 0.26, 0);
      }
      if (stepInBar % 2 === 1) {
        synthNoisePerc(left, right, sr, t, 0.045, 0, 75, 0.11, stepInBar % 4 === 1 ? -0.35 : 0.35, rand);
      }
    }
  }

  function synthesizeFestivalRhythm(left, right, sr, durationSec) {
    const rand = createPrng(202);
    const step = 0.25; // 120 BPM 8분음표
    const chords = [
      [60, 64, 67], // C
      [55, 59, 62], // G
      [57, 60, 64], // Am
      [53, 57, 60], // F
    ];
    const lead = [72, 76, 79, 79, 81, 79, 76, 74];
    const totalSteps = Math.ceil(durationSec / step);

    for (let s = 0; s < totalSteps; s += 1) {
      const t = s * step;
      if (t >= durationSec) break;
      const stepInBar = s % 8;
      const chord = chords[Math.floor(s / 2) % chords.length];

      if (stepInBar % 2 === 0) {
        synthKick(left, right, sr, t, 0.55);
        // 바운시 베이스
        synthBrassNote(left, right, sr, t, 0.22, chord[0] - 12, 0.28, 0);
      }
      if (stepInBar === 2 || stepInBar === 6) {
        synthNoisePerc(left, right, sr, t, 0.12, 185, 34, 0.32, 0.08, rand);
      }
      if (stepInBar % 2 === 1) {
        synthNoisePerc(left, right, sr, t, 0.04, 0, 90, 0.12, -0.3, rand);
      }
      if (stepInBar === 0 || stepInBar === 3 || stepInBar === 6) {
        chord.forEach((n, ci) => {
          synthBrassNote(left, right, sr, t, 0.24, n + 12, 0.16, (ci - 1) * 0.28);
        });
      }
      synthBrassNote(left, right, sr, t, 0.22, lead[stepInBar], 0.2, (stepInBar % 2 === 0 ? -0.15 : 0.15));
    }
  }

  function synthesizeWarmPiano(left, right, sr, durationSec) {
    const chords = [
      [53, 60, 64, 69], // Fmaj7
      [55, 62, 64, 67], // G6
      [52, 59, 62, 67], // Em7
      [57, 64, 67, 72], // Am7
    ];
    const chordDur = 1.0; // 1초마다 부드러운 아르페지오 전개 (2초 샘플에서도 2개 화음 전개)
    const totalChords = Math.ceil(durationSec / chordDur);

    for (let c = 0; c < totalChords; c += 1) {
      const baseTime = c * chordDur;
      if (baseTime >= durationSec) break;
      const chord = chords[c % chords.length];
      chord.forEach((midi, idx) => {
        const noteTime = baseTime + idx * 0.14;
        if (noteTime < durationSec) {
          synthPianoNote(
            left,
            right,
            sr,
            noteTime,
            Math.max(0.45, chordDur - idx * 0.1 + 0.35),
            midi,
            idx === 0 ? 0.3 : 0.22,
            (idx - 1.5) * 0.18
          );
        }
      });
    }
  }

  function synthesizeActivityBeat(left, right, sr, durationSec) {
    const rand = createPrng(404);
    const step = 0.25;
    const bassPattern = [48, 60, 55, 67, 57, 69, 53, 65];
    const melodyPattern = [72, 74, 76, 72, 79, 76, 74, 72];
    const totalSteps = Math.ceil(durationSec / step);

    for (let s = 0; s < totalSteps; s += 1) {
      const t = s * step;
      if (t >= durationSec) break;
      const stepInBar = s % 8;

      if (stepInBar % 2 === 0) {
        synthKick(left, right, sr, t, 0.48);
      } else {
        synthNoisePerc(left, right, sr, t, 0.08, 320, 48, 0.22, 0.2, rand);
      }

      // 스타카토 신스 베이스 + 리드 플럭
      synthMarimbaNote(left, right, sr, t, 0.2, bassPattern[stepInBar], 0.32, -0.1);
      synthBrassNote(left, right, sr, t, 0.18, melodyPattern[stepInBar], 0.24, stepInBar % 2 === 0 ? 0.2 : -0.2);
    }
  }

  function synthesizeFanfare(left, right, sr, durationSec) {
    const notes = [
      { t: 0.0, dur: 0.18, midi: 72, amp: 0.34, pan: -0.2 }, // C5
      { t: 0.13, dur: 0.18, midi: 76, amp: 0.36, pan: 0.15 }, // E5
      { t: 0.26, dur: 0.2, midi: 79, amp: 0.38, pan: -0.1 }, // G5
      { t: 0.4, dur: Math.max(0.6, durationSec - 0.4), midi: 84, amp: 0.36, pan: 0 }, // C6
      { t: 0.4, dur: Math.max(0.6, durationSec - 0.4), midi: 79, amp: 0.24, pan: -0.28 }, // G5
      { t: 0.4, dur: Math.max(0.6, durationSec - 0.4), midi: 76, amp: 0.22, pan: 0.28 }, // E5
    ];
    notes.forEach((n) => {
      if (n.t < durationSec) {
        synthBrassNote(left, right, sr, n.t, Math.min(n.dur, durationSec - n.t), n.midi, n.amp, n.pan);
      }
    });
  }

  function synthesizePop(left, right, sr, durationSec) {
    const dur = Math.min(durationSec, 0.22);
    renderWindow(left, right, sr, 0.005, dur, (i, t) => {
      const f0 = 260;
      const f1 = 940;
      const sweepT = Math.min(t, 0.12);
      const phase = TWO_PI * (f0 * t + 0.5 * ((f1 - f0) / 0.12) * sweepT * sweepT);
      const env = (1 - Math.exp(-t * 420)) * Math.exp(-t * 24) * 0.72;
      const val = (Math.sin(phase) + 0.18 * Math.sin(phase * 2)) * env;
      addStereoSample(left, right, i, val, 0);
    });
  }

  function synthesizeShutter(left, right, sr, durationSec) {
    const rand = createPrng(707);
    if (durationSec > 0.02) {
      synthNoisePerc(left, right, sr, 0.004, Math.min(0.035, durationSec - 0.004), 240, 115, 0.65, -0.15, rand);
    }
    if (durationSec > 0.07) {
      synthNoisePerc(left, right, sr, 0.055, Math.min(0.05, durationSec - 0.055), 340, 95, 0.72, 0.15, rand);
    }
  }

  function synthesizeChime(left, right, sr, durationSec) {
    const bells = [
      { t: 0.0, midi: 84, pan: -0.35 }, // C6
      { t: 0.09, midi: 88, pan: -0.15 }, // E6
      { t: 0.18, midi: 91, pan: 0.1 }, // G6
      { t: 0.27, midi: 95, pan: 0.28 }, // B6
      { t: 0.37, midi: 96, pan: 0.0 }, // C7
    ];
    bells.forEach((b) => {
      if (b.t >= durationSec) return;
      const freq = midiToFreq(b.midi);
      const dur = Math.min(0.9, durationSec - b.t);
      renderWindow(left, right, sr, b.t, dur, (i, t) => {
        const env = (1 - Math.exp(-t * 500)) * Math.exp(-t * 4.8) * 0.36;
        const wave =
          Math.sin(TWO_PI * freq * t) +
          0.26 * Math.sin(TWO_PI * freq * 2.756 * t) * Math.exp(-t * 9);
        addStereoSample(left, right, i, wave * env, b.pan);
      });
    });
  }

  const SYNTH_DISPATCH = Object.freeze({
    'bright-kids-marimba': synthesizeBrightKidsMarimba,
    'festival-rhythm': synthesizeFestivalRhythm,
    'warm-piano': synthesizeWarmPiano,
    'activity-beat': synthesizeActivityBeat,
    fanfare: synthesizeFanfare,
    pop: synthesizePop,
    shutter: synthesizeShutter,
    chime: synthesizeChime,
  });

  /**
   * 순수 수학 기반 프로시저럴 스테레오 PCM 합성
   * @param {string} presetId
   * @param {number} durationSec
   * @param {number} [sampleRate=48000]
   * @returns {{ left: Float32Array, right: Float32Array, sampleRate: number }}
   */
  function synthesizePresetPcm(presetId, durationSec, sampleRate) {
    const safeSampleRate =
      Number.isFinite(Number(sampleRate)) && Number(sampleRate) > 0
        ? Math.round(Number(sampleRate))
        : DEFAULT_SAMPLE_RATE;
    const safeDuration =
      Number.isFinite(Number(durationSec)) && Number(durationSec) > 0
        ? Number(durationSec)
        : 0;
    const length = Math.max(1, Math.round(safeDuration * safeSampleRate));
    const left = new Float32Array(length);
    const right = new Float32Array(length);

    const synthFn = SYNTH_DISPATCH[presetId] || SYNTH_DISPATCH['bright-kids-marimba'];
    synthFn(left, right, safeSampleRate, length / safeSampleRate);

    // 피크 검사 및 소프트 리미터 정규화
    let maxAbs = 0;
    for (let i = 0; i < length; i += 1) {
      if (!Number.isFinite(left[i])) left[i] = 0;
      if (!Number.isFinite(right[i])) right[i] = 0;
      const al = Math.abs(left[i]);
      const ar = Math.abs(right[i]);
      if (al > maxAbs) maxAbs = al;
      if (ar > maxAbs) maxAbs = ar;
    }

    if (maxAbs > 0) {
      const targetPeak = maxAbs > 0.88 ? 0.88 / maxAbs : maxAbs < 0.2 ? 0.55 / maxAbs : 1.0;
      const endFadeSamples = Math.min(Math.floor(length / 4), Math.round(safeSampleRate * 0.002));
      for (let i = 0; i < length; i += 1) {
        let fade = 1;
        if (endFadeSamples > 0 && i >= length - endFadeSamples) {
          fade = (length - 1 - i) / endFadeSamples;
        }
        const l = Math.tanh(left[i] * targetPeak) * fade;
        const r = Math.tanh(right[i] * targetPeak) * fade;
        left[i] = clamp(l, -1, 1);
        right[i] = clamp(r, -1, 1);
      }
    }

    return {
      left,
      right,
      sampleRate: safeSampleRate,
    };
  }

  /**
   * 스테레오 PCM 데이터를 Web Audio AudioBuffer로 변환
   * @param {BaseAudioContext} audioCtx
   * @param {{ left: Float32Array, right: Float32Array, sampleRate: number }} pcm
   * @returns {AudioBuffer}
   */
  function pcmToAudioBuffer(audioCtx, pcm) {
    if (!audioCtx || typeof audioCtx.createBuffer !== 'function') {
      throw new Error('유효한 AudioContext가 필요합니다.');
    }
    if (!pcm || !pcm.left || !pcm.right) {
      throw new Error('유효한 PCM 데이터가 필요합니다.');
    }
    const length = Math.max(1, pcm.left.length);
    const sampleRate = pcm.sampleRate || audioCtx.sampleRate || DEFAULT_SAMPLE_RATE;
    const buffer = audioCtx.createBuffer(2, length, sampleRate);
    if (typeof buffer.copyToChannel === 'function') {
      buffer.copyToChannel(pcm.left, 0);
      buffer.copyToChannel(pcm.right, 1);
    } else {
      buffer.getChannelData(0).set(pcm.left);
      buffer.getChannelData(1).set(pcm.right);
    }
    return buffer;
  }

  /**
   * 프로젝트 타임라인 기준 오디오 믹스 플랜 생성
   * @param {object} project
   * @param {object} [timeline]
   */
  function buildMixPlan(project, timeline) {
    const p = project || {};
    const tl =
      timeline && Array.isArray(timeline.segments)
        ? timeline
        : stateApi && typeof stateApi.computeTimeline === 'function'
          ? stateApi.computeTimeline(p)
          : { totalDuration: 0, segments: [] };

    const totalDuration = roundTime(Math.max(0, Number(tl.totalDuration) || 0));
    const clips = Array.isArray(p.clips) ? p.clips : [];
    const clipsById = new Map();
    for (let i = 0; i < clips.length; i += 1) {
      const c = clips[i];
      if (c && c.id) clipsById.set(c.id, c);
    }

    const clipEntries = [];
    for (let i = 0; i < tl.segments.length; i += 1) {
      const seg = tl.segments[i];
      if (!seg || seg.kind !== 'clip') continue;
      const clip = clipsById.get(seg.clipId);
      if (!clip || clip.kind !== 'video' || clip.muted) continue;

      const rawVol = clip.volume === undefined || clip.volume === null ? 1 : Number(clip.volume);
      if (!Number.isFinite(rawVol) || rawVol <= 0) continue;

      const playbackRate = Number.isFinite(seg.speed)
        ? seg.speed
        : Number.isFinite(Number(clip.speed))
          ? clamp(Number(clip.speed), 0.5, 2.0)
          : 1.0;
      const hasTrimStart =
        clip.trimStart !== null &&
        clip.trimStart !== undefined &&
        clip.trimStart !== '' &&
        Number.isFinite(Number(clip.trimStart));
      const trimStart = hasTrimStart ? Math.max(0, Number(clip.trimStart)) : 0;
      const hasTrimEnd =
        clip.trimEnd !== null &&
        clip.trimEnd !== undefined &&
        clip.trimEnd !== '' &&
        Number.isFinite(Number(clip.trimEnd));
      const fallbackSpan =
        Number.isFinite(Number(clip.duration)) && Number(clip.duration) >= 0
          ? Number(clip.duration)
          : seg.duration * playbackRate;
      const trimEnd = hasTrimEnd
        ? Math.max(trimStart, Number(clip.trimEnd))
        : roundTime(trimStart + fallbackSpan);

      clipEntries.push({
        clipId: clip.id,
        assetId: clip.assetId || '',
        timelineStart: roundTime(seg.start),
        duration: roundTime(seg.duration),
        trimStart: roundTime(trimStart),
        trimEnd: roundTime(trimEnd),
        playbackRate: roundTime(playbackRate),
        volume: roundTime(clamp(rawVol, 0, 2)),
      });
    }

    const tracks = Array.isArray(p.audioTracks) ? p.audioTracks : [];
    const trackEntries = [];
    for (let i = 0; i < tracks.length; i += 1) {
      const tr = tracks[i];
      if (!tr || tr.muted) continue;

      const rawVol = tr.volume === undefined || tr.volume === null ? 1 : Number(tr.volume);
      if (!Number.isFinite(rawVol) || rawVol <= 0) continue;

      const start = Number.isFinite(Number(tr.start)) ? Math.max(0, roundTime(Number(tr.start))) : 0;
      const hasSourceOffset =
        tr.sourceOffset !== null &&
        tr.sourceOffset !== undefined &&
        tr.sourceOffset !== '' &&
        Number.isFinite(Number(tr.sourceOffset));
      const sourceOffset = hasSourceOffset ? Math.max(0, roundTime(Number(tr.sourceOffset))) : 0;
      const presetId = tr.presetId || null;
      const assetId = tr.assetId || null;
      const sourceType = tr.sourceType || (presetId ? 'builtin' : 'upload');
      const loop = Boolean(tr.loop);

      let unitDuration =
        Number.isFinite(Number(tr.duration)) && Number(tr.duration) > 0
          ? roundTime(Number(tr.duration))
          : 0;
      if (unitDuration <= 0 && presetId && PRESET_LOOKUP[presetId]) {
        unitDuration = PRESET_LOOKUP[presetId].defaultDuration;
      }
      if (unitDuration <= 0) {
        unitDuration = Math.max(0, roundTime(totalDuration - start));
      }

      const segments = [];
      if (totalDuration > start && unitDuration > 0) {
        if (loop) {
          let cursor = start;
          let firstOffset = sourceOffset > 0 ? roundTime(sourceOffset % unitDuration) : 0;
          if (firstOffset >= unitDuration - 1e-6) {
            firstOffset = 0;
          }
          let isFirst = true;
          while (cursor < totalDuration - 1e-6) {
            const segOffset = isFirst ? firstOffset : 0;
            const cycleRemain = roundTime(unitDuration - segOffset);
            const segDur = roundTime(Math.min(cycleRemain, totalDuration - cursor));
            if (segDur <= 1e-6) break;
            segments.push({ when: cursor, offset: segOffset, duration: segDur });
            cursor = roundTime(cursor + segDur);
            isFirst = false;
          }
        } else {
          const segDur = roundTime(Math.min(unitDuration, totalDuration - start));
          if (segDur > 1e-6) {
            segments.push({ when: start, offset: sourceOffset, duration: segDur });
          }
        }
      }

      const activeSpan = roundTime(segments.reduce((acc, s) => acc + s.duration, 0));
      let fadeIn = Number.isFinite(Number(tr.fadeIn)) ? Math.max(0, Number(tr.fadeIn)) : 0;
      let fadeOut = Number.isFinite(Number(tr.fadeOut)) ? Math.max(0, Number(tr.fadeOut)) : 0;
      fadeIn = Math.min(fadeIn, activeSpan);
      fadeOut = Math.min(fadeOut, activeSpan);
      if (fadeIn + fadeOut > activeSpan && activeSpan > 0) {
        const ratio = activeSpan / (fadeIn + fadeOut);
        fadeIn = roundTime(fadeIn * ratio);
        fadeOut = roundTime(fadeOut * ratio);
      } else {
        fadeIn = roundTime(fadeIn);
        fadeOut = roundTime(fadeOut);
      }

      trackEntries.push({
        id: tr.id || '',
        role: tr.role || 'bgm',
        sourceType,
        presetId,
        assetId,
        start,
        duration: unitDuration,
        sourceOffset,
        loop,
        volume: roundTime(clamp(rawVol, 0, 2)),
        fadeIn,
        fadeOut,
        segments,
      });
    }

    return {
      totalDuration,
      clipEntries,
      trackEntries,
    };
  }

  /** GainNode에 fadeIn / fadeOut 램프 스케줄 */
  function applyTrackGainEnvelope(gainParam, volume, fadeIn, fadeOut, trackStart, trackEnd) {
    if (fadeIn <= 0 && fadeOut <= 0) {
      gainParam.value = volume;
      return;
    }
    if (fadeIn > 0 && fadeOut > 0) {
      gainParam.setValueAtTime(0, trackStart);
      gainParam.linearRampToValueAtTime(volume, roundTime(trackStart + fadeIn));
      const fadeOutStart = roundTime(trackEnd - fadeOut);
      if (fadeOutStart > trackStart + fadeIn + 1e-6) {
        gainParam.setValueAtTime(volume, fadeOutStart);
      }
      gainParam.linearRampToValueAtTime(0, trackEnd);
      return;
    }
    if (fadeIn > 0) {
      gainParam.setValueAtTime(0, trackStart);
      gainParam.linearRampToValueAtTime(volume, roundTime(trackStart + fadeIn));
      return;
    }
    gainParam.setValueAtTime(volume, trackStart);
    const fadeOutStart = roundTime(Math.max(trackStart, trackEnd - fadeOut));
    gainParam.setValueAtTime(volume, fadeOutStart);
    gainParam.linearRampToValueAtTime(0, trackEnd);
  }

  function warnSafely(onWarning, msg) {
    if (typeof onWarning === 'function') {
      try {
        onWarning(msg);
      } catch (_) {
        // 경고 콜백 오류 무시
      }
    }
  }

  /**
   * OfflineAudioContext로 클립 원본 오디오 + BGM/효과음을 오프라인 믹싱
   * @param {object} project
   * @param {object} audioSources
   * @param {object} [options]
   * @returns {Promise<AudioBuffer>}
   */
  async function renderOfflineMix(project, audioSources, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const sampleRate =
      Number.isFinite(Number(opts.sampleRate)) && Number(opts.sampleRate) > 0
        ? Math.round(Number(opts.sampleRate))
        : DEFAULT_SAMPLE_RATE;
    const OfflineCtx =
      opts.OfflineAudioContextCtor ||
      (root && (root.OfflineAudioContext || root.webkitOfflineAudioContext)) ||
      (typeof OfflineAudioContext !== 'undefined' ? OfflineAudioContext : null);

    if (typeof OfflineCtx !== 'function') {
      throw new Error('이 환경에서는 OfflineAudioContext를 사용할 수 없습니다.');
    }

    const sources = audioSources && typeof audioSources === 'object' ? audioSources : {};
    const plan = buildMixPlan(project);
    const totalSamples = Math.max(1, Math.ceil(plan.totalDuration * sampleRate));
    const ctx = new OfflineCtx(2, totalSamples, sampleRate);

    // 1) 영상 클립 원본 오디오 스케줄링
    for (let i = 0; i < plan.clipEntries.length; i += 1) {
      const entry = plan.clipEntries[i];
      let buffer = null;
      if (typeof sources.getClipAudioBuffer === 'function') {
        try {
          buffer = await sources.getClipAudioBuffer(entry.assetId);
        } catch (err) {
          warnSafely(
            opts.onWarning,
            `클립 오디오 디코딩에 실패하여 건너뜁니다(${entry.assetId || entry.clipId}): ${
              err && err.message ? err.message : String(err)
            }`
          );
          continue;
        }
      }
      if (!buffer) {
        warnSafely(opts.onWarning, `클립 오디오 버퍼를 찾을 수 없어 건너뜁니다: ${entry.assetId || entry.clipId}`);
        continue;
      }

      const sourceSpan = Math.max(0, entry.trimEnd - entry.trimStart);
      const bufDur = Number.isFinite(buffer.duration) ? buffer.duration : sourceSpan + entry.trimStart;
      if (entry.trimStart >= bufDur || sourceSpan <= 0) {
        warnSafely(opts.onWarning, `클립 오디오 구간이 유효하지 않아 건너뜁니다: ${entry.clipId}`);
        continue;
      }
      const playDuration = roundTime(Math.min(sourceSpan, Math.max(0, bufDur - entry.trimStart)));
      if (playDuration <= 0) continue;

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = entry.playbackRate;

      const gain = ctx.createGain();
      gain.gain.value = entry.volume;

      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(entry.timelineStart, entry.trimStart, playDuration);
    }

    // 2) BGM / 효과음 트랙 스케줄링
    for (let i = 0; i < plan.trackEntries.length; i += 1) {
      const track = plan.trackEntries[i];
      if (!track.segments || track.segments.length === 0) continue;

      let buffer = null;
      const synthDuration = track.loop
        ? track.duration
        : roundTime(Math.max(track.duration, (track.sourceOffset || 0) + track.duration));
      if (track.sourceType === 'builtin' || (track.presetId && !track.assetId)) {
        const pcm = synthesizePresetPcm(track.presetId, synthDuration, sampleRate);
        buffer = pcmToAudioBuffer(ctx, pcm);
      } else if (typeof sources.getTrackAudioBuffer === 'function') {
        try {
          buffer = await sources.getTrackAudioBuffer(track.assetId);
        } catch (err) {
          warnSafely(
            opts.onWarning,
            `오디오 트랙 디코딩에 실패하여 건너뜁니다(${track.assetId || track.id}): ${
              err && err.message ? err.message : String(err)
            }`
          );
          continue;
        }
      }

      if (!buffer) {
        warnSafely(opts.onWarning, `오디오 트랙 버퍼를 찾을 수 없어 건너뜁니다: ${track.assetId || track.id}`);
        continue;
      }

      const trackGain = ctx.createGain();
      const trackStart = track.segments[0].when;
      const lastSeg = track.segments[track.segments.length - 1];
      const trackEnd = roundTime(lastSeg.when + lastSeg.duration);

      applyTrackGainEnvelope(trackGain.gain, track.volume, track.fadeIn, track.fadeOut, trackStart, trackEnd);
      trackGain.connect(ctx.destination);

      const bufDur = Number.isFinite(buffer.duration) ? buffer.duration : synthDuration;
      for (let s = 0; s < track.segments.length; s += 1) {
        const seg = track.segments[s];
        if (seg.offset >= bufDur) continue;
        const playDur = roundTime(Math.min(seg.duration, Math.max(0, bufDur - seg.offset)));
        if (playDur <= 0) continue;

        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(trackGain);
        src.start(seg.when, seg.offset, playDur);
      }
    }

    return ctx.startRendering();
  }

  /** 타임라인 특정 시각(t)에서 페이드 엔벨로프 볼륨 계산 */
  function evaluateEnvelopeAt(volume, fadeIn, fadeOut, trackStart, trackEnd, t) {
    if (t <= trackStart && fadeIn > 0) return 0;
    if (t >= trackEnd && fadeOut > 0) return 0;
    let factor = 1;
    if (fadeIn > 0 && t < trackStart + fadeIn) {
      factor = Math.min(factor, clamp((t - trackStart) / fadeIn, 0, 1));
    }
    if (fadeOut > 0 && t > trackEnd - fadeOut) {
      factor = Math.min(factor, clamp((trackEnd - t) / fadeOut, 0, 1));
    }
    return volume * factor;
  }

  /**
   * 브라우저 실시간 미리듣기용 BGM/효과음 동기화 컨트롤러
   * @param {object} [options]
   */
  function createPreviewAudioController(options) {
    const opts = options && typeof options === 'object' ? options : {};
    const sampleRate =
      Number.isFinite(Number(opts.sampleRate)) && Number(opts.sampleRate) > 0
        ? Math.round(Number(opts.sampleRate))
        : DEFAULT_SAMPLE_RATE;

    let ctx = null;
    let activeNodes = [];
    let isPlaying = false;
    let anchorTimelineTime = 0;
    let anchorCtxTime = 0;
    let lastPlanSignature = '';
    let runToken = 0;
    let disposed = false;
    const presetBufferCache = new Map();

    function getOrCreateContext() {
      if (disposed) return null;
      if (ctx) return ctx;
      const Ctor =
        opts.AudioContextCtor ||
        (root && (root.AudioContext || root.webkitAudioContext)) ||
        (typeof AudioContext !== 'undefined' ? AudioContext : null);
      if (typeof Ctor !== 'function') return null;
      ctx = new Ctor();
      return ctx;
    }

    function clearNodes() {
      for (let i = 0; i < activeNodes.length; i += 1) {
        const entry = activeNodes[i];
        try {
          if (entry.src && typeof entry.src.stop === 'function') entry.src.stop(0);
        } catch (_) {
          // 이미 정지된 노드 예외 무시
        }
        try {
          if (entry.src && typeof entry.src.disconnect === 'function') entry.src.disconnect();
          if (entry.gain && typeof entry.gain.disconnect === 'function') entry.gain.disconnect();
        } catch (_) {
          // 연결 해제 예외 무시
        }
      }
      activeNodes = [];
    }

    function buildSignature(plan) {
      return JSON.stringify({
        totalDuration: plan.totalDuration,
        tracks: plan.trackEntries.map((t) => [
          t.id,
          t.sourceType,
          t.presetId,
          t.assetId,
          t.start,
          t.duration,
          t.sourceOffset || 0,
          t.loop,
          t.volume,
          t.fadeIn,
          t.fadeOut,
          t.segments.map((s) => [s.when, s.offset, s.duration]),
        ]),
      });
    }

    function stop() {
      runToken += 1;
      isPlaying = false;
      clearNodes();
    }

    async function start(project, timeSec, audioSources) {
      stop();
      if (disposed) return;

      const audioCtx = getOrCreateContext();
      if (!audioCtx) return;

      const token = runToken;
      const startTime = Math.max(0, Number(timeSec) || 0);
      const plan = buildMixPlan(project);
      const sources = audioSources && typeof audioSources === 'object' ? audioSources : {};

      // 비동기 resume/버퍼 로드 중 프레임 동기화가 중복 start()를 호출하지 않도록 먼저 재생 상태를 확정
      lastPlanSignature = buildSignature(plan);
      anchorTimelineTime = startTime;
      anchorCtxTime = Number.isFinite(audioCtx.currentTime) ? audioCtx.currentTime : 0;
      isPlaying = true;

      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        try {
          await audioCtx.resume();
        } catch (_) {
          // 자동재생 정책 등으로 resume 실패 시 계속 진행
        }
      }

      if (token !== runToken || disposed || !isPlaying) return;
      anchorCtxTime = Number.isFinite(audioCtx.currentTime) ? audioCtx.currentTime : 0;

      for (let i = 0; i < plan.trackEntries.length; i += 1) {
        const track = plan.trackEntries[i];
        if (!track.segments || track.segments.length === 0) continue;

        let buffer = null;
        const synthDuration = track.loop
          ? track.duration
          : roundTime(Math.max(track.duration, (track.sourceOffset || 0) + track.duration));
        if (track.sourceType === 'builtin' || (track.presetId && !track.assetId)) {
          const cacheKey = `${track.presetId || 'bright-kids-marimba'}:${synthDuration}:${sampleRate}`;
          if (presetBufferCache.has(cacheKey)) {
            buffer = presetBufferCache.get(cacheKey);
          } else {
            const pcm = synthesizePresetPcm(track.presetId, synthDuration, sampleRate);
            buffer = pcmToAudioBuffer(audioCtx, pcm);
            presetBufferCache.set(cacheKey, buffer);
          }
        } else if (typeof sources.getTrackAudioBuffer === 'function') {
          try {
            buffer = await sources.getTrackAudioBuffer(track.assetId);
          } catch (err) {
            if (token !== runToken || disposed || !isPlaying) return;
            warnSafely(
              opts.onWarning,
              `미리듣기 오디오 트랙 디코딩에 실패하여 건너뜁니다(${track.assetId || track.id}): ${
                err && err.message ? err.message : String(err)
              }`
            );
            continue;
          }
        }

        if (token !== runToken || disposed || !isPlaying) return;
        if (!buffer) {
          warnSafely(opts.onWarning, `미리듣기 오디오 트랙을 찾을 수 없습니다: ${track.assetId || track.id}`);
          continue;
        }

        const trackStart = track.segments[0].when;
        const lastSeg = track.segments[track.segments.length - 1];
        const trackEnd = roundTime(lastSeg.when + lastSeg.duration);
        if (trackEnd <= startTime) continue;

        const trackGain = audioCtx.createGain();
        const envStartAt = Math.max(startTime, trackStart);
        const startGain = evaluateEnvelopeAt(
          track.volume,
          track.fadeIn,
          track.fadeOut,
          trackStart,
          trackEnd,
          envStartAt
        );
        const scheduleBase = anchorCtxTime;

        if (track.fadeIn <= 0 && track.fadeOut <= 0) {
          trackGain.gain.value = track.volume;
        } else {
          const envCtxStart = roundTime(scheduleBase + Math.max(0, envStartAt - startTime));
          trackGain.gain.setValueAtTime(startGain, envCtxStart);
          const fadeInEnd = roundTime(trackStart + track.fadeIn);
          if (track.fadeIn > 0 && envStartAt < fadeInEnd) {
            trackGain.gain.linearRampToValueAtTime(
              track.volume,
              roundTime(scheduleBase + (fadeInEnd - startTime))
            );
          }
          const fadeOutStart = roundTime(trackEnd - track.fadeOut);
          if (track.fadeOut > 0) {
            if (envStartAt < fadeOutStart) {
              trackGain.gain.setValueAtTime(
                track.volume,
                roundTime(scheduleBase + (fadeOutStart - startTime))
              );
            }
            trackGain.gain.linearRampToValueAtTime(
              0,
              roundTime(scheduleBase + Math.max(0, trackEnd - startTime))
            );
          }
        }
        trackGain.connect(audioCtx.destination);

        const bufDur = Number.isFinite(buffer.duration) ? buffer.duration : synthDuration;
        for (let s = 0; s < track.segments.length; s += 1) {
          const seg = track.segments[s];
          const segEnd = roundTime(seg.when + seg.duration);
          if (segEnd <= startTime) continue;

          const delta = Math.max(0, startTime - seg.when);
          const playOffset = roundTime(seg.offset + delta);
          if (playOffset >= bufDur) continue;

          const remaining = roundTime(seg.duration - delta);
          const playDur = roundTime(Math.min(remaining, Math.max(0, bufDur - playOffset)));
          if (playDur <= 0) continue;

          const when = roundTime(scheduleBase + Math.max(0, seg.when - startTime));
          const src = audioCtx.createBufferSource();
          src.buffer = buffer;
          src.connect(trackGain);
          src.start(when, playOffset, playDur);
          activeNodes.push({ src, gain: trackGain });
        }
      }
    }

    async function sync(project, timeSec, playing, audioSources) {
      if (disposed) return;
      if (!playing) {
        if (isPlaying || activeNodes.length > 0) stop();
        return;
      }
      const nowTime = Math.max(0, Number(timeSec) || 0);
      const plan = buildMixPlan(project);
      const nextSig = buildSignature(plan);
      if (!isPlaying || nextSig !== lastPlanSignature) {
        await start(project, nowTime, audioSources);
        return;
      }
      const audioCtx = ctx;
      const curCtxTime = audioCtx && Number.isFinite(audioCtx.currentTime) ? audioCtx.currentTime : anchorCtxTime;
      const expectedTime = anchorTimelineTime + Math.max(0, curCtxTime - anchorCtxTime);
      if (Math.abs(nowTime - expectedTime) > 0.25) {
        await start(project, nowTime, audioSources);
      }
    }

    function dispose() {
      stop();
      disposed = true;
      presetBufferCache.clear();
      if (ctx && typeof ctx.close === 'function') {
        try {
          const res = ctx.close();
          if (res && typeof res.catch === 'function') res.catch(() => {});
        } catch (_) {
          // 컨텍스트 종료 예외 무시
        }
      }
      ctx = null;
    }

    return {
      start,
      stop,
      sync,
      dispose,
    };
  }

  return {
    DEFAULT_SAMPLE_RATE,
    BUILTIN_BGM_PRESETS,
    BUILTIN_SFX_PRESETS,
    synthesizePresetPcm,
    pcmToAudioBuffer,
    buildMixPlan,
    renderOfflineMix,
    createPreviewAudioController,
  };
});

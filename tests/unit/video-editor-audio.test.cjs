'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const stateApi = require('../../video-editor-state.js');
const audioApi = require('../../video-editor-audio.js');

const { createEmptyProject, setClipSpeed } = stateApi;
const {
  DEFAULT_SAMPLE_RATE,
  BUILTIN_BGM_PRESETS,
  BUILTIN_SFX_PRESETS,
  synthesizePresetPcm,
  pcmToAudioBuffer,
  buildMixPlan,
  renderOfflineMix,
  createPreviewAudioController,
} = audioApi;

function createMockAudioBuffer(channels, length, sampleRate) {
  const data = Array.from({ length: channels }, () => new Float32Array(length));
  return {
    numberOfChannels: channels,
    length,
    sampleRate,
    duration: length / sampleRate,
    getChannelData(ch) {
      return data[ch];
    },
    copyToChannel(src, ch) {
      data[ch].set(src);
    },
  };
}

function createMockAudioContext(channels, length, sampleRate) {
  const sources = [];
  const gains = [];
  let closed = false;
  let resumed = false;
  const renderedBuffer = createMockAudioBuffer(channels || 2, length || 48000, sampleRate || 48000);

  const ctx = {
    sampleRate: sampleRate || 48000,
    currentTime: 0,
    state: 'suspended',
    destination: { kind: 'destination' },
    _sources: sources,
    _gains: gains,
    get _closed() {
      return closed;
    },
    get _resumed() {
      return resumed;
    },
    createBuffer(ch, len, sr) {
      return createMockAudioBuffer(ch, len, sr);
    },
    createBufferSource() {
      const node = {
        buffer: null,
        playbackRate: { value: 1 },
        connectedTo: [],
        startCalls: [],
        stopCalls: [],
        disconnected: false,
        connect(target) {
          node.connectedTo.push(target);
          return target;
        },
        disconnect() {
          node.disconnected = true;
        },
        start(when, offset, duration) {
          node.startCalls.push({ when, offset, duration });
        },
        stop(when) {
          node.stopCalls.push({ when });
        },
      };
      sources.push(node);
      return node;
    },
    createGain() {
      const gainCalls = [];
      let currentVal = 1;
      const gainNode = {
        connectedTo: [],
        disconnected: false,
        gain: {
          get value() {
            return currentVal;
          },
          set value(v) {
            currentVal = v;
            gainCalls.push({ op: 'setValue', value: v });
          },
          setValueAtTime(value, time) {
            currentVal = value;
            gainCalls.push({ op: 'setValueAtTime', value, time });
          },
          linearRampToValueAtTime(value, time) {
            currentVal = value;
            gainCalls.push({ op: 'linearRampToValueAtTime', value, time });
          },
        },
        _calls: gainCalls,
        connect(target) {
          gainNode.connectedTo.push(target);
          return target;
        },
        disconnect() {
          gainNode.disconnected = true;
        },
      };
      gains.push(gainNode);
      return gainNode;
    },
    async resume() {
      resumed = true;
      ctx.state = 'running';
    },
    async close() {
      closed = true;
      ctx.state = 'closed';
    },
    async startRendering() {
      return renderedBuffer;
    },
  };
  return ctx;
}

test('프리셋 메타데이터: BGM 4종 · SFX 4종 및 DEFAULT_SAMPLE_RATE 확인', () => {
  assert.equal(DEFAULT_SAMPLE_RATE, 48000);

  assert.equal(BUILTIN_BGM_PRESETS.length, 4);
  assert.deepEqual(
    BUILTIN_BGM_PRESETS.map((p) => [p.id, p.name]),
    [
      ['bright-kids-marimba', '밝은 유치원 마림바'],
      ['festival-rhythm', '신나는 축제 리듬'],
      ['warm-piano', '따뜻하고 차분한 피아노'],
      ['activity-beat', '경쾌한 율동 비트'],
    ]
  );
  for (const preset of BUILTIN_BGM_PRESETS) {
    assert.ok(typeof preset.desc === 'string' && preset.desc.length > 0);
    assert.ok(typeof preset.mood === 'string' && preset.mood.length > 0);
    assert.ok(Number.isFinite(preset.defaultDuration) && preset.defaultDuration > 0);
  }

  assert.equal(BUILTIN_SFX_PRESETS.length, 4);
  assert.deepEqual(
    BUILTIN_SFX_PRESETS.map((p) => [p.id, p.name]),
    [
      ['fanfare', '팡파레 · 짜잔'],
      ['pop', '뿅 · 팝'],
      ['shutter', '찰칵'],
      ['chime', '반짝 차임'],
    ]
  );
  for (const preset of BUILTIN_SFX_PRESETS) {
    assert.ok(typeof preset.desc === 'string' && preset.desc.length > 0);
    assert.ok(Number.isFinite(preset.defaultDuration) && preset.defaultDuration > 0);
  }
});

test('synthesizePresetPcm: BGM 4종 + SFX 4종 모두 96000샘플 유한 스테레오 PCM 생성 및 클리핑·무음 방지', () => {
  const allPresets = [...BUILTIN_BGM_PRESETS, ...BUILTIN_SFX_PRESETS];
  const samplesSnapshot = [];

  for (const preset of allPresets) {
    const pcm = synthesizePresetPcm(preset.id, 2.0, 48000);
    assert.equal(pcm.sampleRate, 48000);
    assert.ok(pcm.left instanceof Float32Array, `${preset.id} left는 Float32Array여야 함`);
    assert.ok(pcm.right instanceof Float32Array, `${preset.id} right는 Float32Array여야 함`);
    assert.equal(pcm.left.length, 96000, `${preset.id} left 길이=96000`);
    assert.equal(pcm.right.length, 96000, `${preset.id} right 길이=96000`);

    let maxAbsL = 0;
    let maxAbsR = 0;
    for (let i = 0; i < pcm.left.length; i += 1) {
      const lv = pcm.left[i];
      const rv = pcm.right[i];
      assert.ok(Number.isFinite(lv), `${preset.id} left[${i}] 유한수여야 함`);
      assert.ok(Number.isFinite(rv), `${preset.id} right[${i}] 유한수여야 함`);
      assert.ok(lv >= -1.0 && lv <= 1.0, `${preset.id} left[${i}] 범위 [-1, 1] 초과: ${lv}`);
      assert.ok(rv >= -1.0 && rv <= 1.0, `${preset.id} right[${i}] 범위 [-1, 1] 초과: ${rv}`);
      const al = Math.abs(lv);
      const ar = Math.abs(rv);
      if (al > maxAbsL) maxAbsL = al;
      if (ar > maxAbsR) maxAbsR = ar;
    }

    assert.ok(
      maxAbsL > 0.05 && maxAbsL <= 1.0,
      `${preset.id} left 무음/클리핑 기준 위반: maxAbs=${maxAbsL}`
    );
    assert.ok(
      maxAbsR > 0.05 && maxAbsR <= 1.0,
      `${preset.id} right 무음/클리핑 기준 위반: maxAbs=${maxAbsR}`
    );

    samplesSnapshot.push(pcm.left.slice(0, 128));
  }

  // 알 수 없는 프리셋은 기본 bright-kids-marimba로 안전 폴백
  const fallbackPcm = synthesizePresetPcm('non-existent-preset', 2.0, 48000);
  const marimbaPcm = synthesizePresetPcm('bright-kids-marimba', 2.0, 48000);
  assert.equal(fallbackPcm.left.length, 96000);
  assert.deepEqual(fallbackPcm.left, marimbaPcm.left);
  assert.deepEqual(fallbackPcm.right, marimbaPcm.right);
});

test('pcmToAudioBuffer: 스테레오 Float32Array를 AudioBuffer에 정확히 복사', () => {
  const ctx = createMockAudioContext(2, 4, 48000);
  const pcm = {
    left: new Float32Array([0.1, -0.2, 0.3, -0.4]),
    right: new Float32Array([-0.1, 0.2, -0.3, 0.4]),
    sampleRate: 48000,
  };
  const buf = pcmToAudioBuffer(ctx, pcm);
  assert.equal(buf.numberOfChannels, 2);
  assert.equal(buf.length, 4);
  assert.equal(buf.sampleRate, 48000);
  assert.deepEqual(Array.from(buf.getChannelData(0)), Array.from(pcm.left));
  assert.deepEqual(Array.from(buf.getChannelData(1)), Array.from(pcm.right));
});

test('buildMixPlan: 음소거·배속 클립 필터링 및 루프 BGM·페이드 클램핑 검증', () => {
  let project = createEmptyProject({
    brand: {
      intro: { enabled: true, duration: 2.0 },
      outro: { enabled: true, duration: 2.0 },
    },
    clips: [
      {
        id: 'clp_auto_mute',
        assetId: 'ast_1',
        kind: 'video',
        trimStart: 0,
        trimEnd: 4,
        duration: 4,
        speed: 1.0,
        volume: 0.9,
        muted: false,
      },
      {
        id: 'clp_sped_unmuted',
        assetId: 'ast_2',
        kind: 'video',
        trimStart: 1.0,
        trimEnd: 4.0,
        duration: 3.0,
        speed: 1.5,
        volume: 0.75,
        muted: false,
      },
      {
        id: 'clp_img',
        assetId: 'ast_3',
        kind: 'image',
        trimStart: 0,
        trimEnd: 3,
        duration: 3,
        speed: 1.0,
        volume: 1.0,
        muted: false,
      },
    ],
    audioTracks: [
      {
        id: 'trk_bgm',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'bright-kids-marimba',
        start: 0,
        duration: 4.0,
        loop: true,
        volume: 0.35,
        muted: false,
        fadeIn: 1.0,
        fadeOut: 1.5,
      },
      {
        id: 'trk_sfx_clamp',
        role: 'sfx',
        sourceType: 'builtin',
        presetId: 'pop',
        start: 8.5,
        duration: 0.4,
        loop: false,
        volume: 0.8,
        muted: false,
        fadeIn: 2.0,
        fadeOut: 2.0,
      },
      {
        id: 'trk_muted',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'warm-piano',
        start: 0,
        duration: 4.0,
        loop: true,
        volume: 0.5,
        muted: true,
      },
    ],
  });

  // clp_auto_mute 배속 변경 시 자동 음소거됨
  project = setClipSpeed(project, 'clp_auto_mute', 2.0);
  // totalDuration: intro(2.0) + clp_auto_mute(4/2=2.0) + clp_sped_unmuted(3/1.5=2.0) + clp_img(3.0) + outro(2.0) = 11.0
  const plan = buildMixPlan(project);
  assert.equal(plan.totalDuration, 11.0);

  // 음소거된 clp_auto_mute와 이미지 clp_img 제외, clp_sped_unmuted만 포함
  assert.equal(plan.clipEntries.length, 1);
  assert.deepEqual(plan.clipEntries[0], {
    clipId: 'clp_sped_unmuted',
    assetId: 'ast_2',
    timelineStart: 4.0,
    duration: 2.0,
    trimStart: 1.0,
    trimEnd: 4.0,
    playbackRate: 1.5,
    volume: 0.75,
  });

  // 음소거된 trk_muted 제외, trk_bgm + trk_sfx_clamp 포함
  assert.equal(plan.trackEntries.length, 2);

  const bgm = plan.trackEntries[0];
  assert.equal(bgm.id, 'trk_bgm');
  assert.equal(bgm.loop, true);
  assert.equal(bgm.fadeIn, 1.0);
  assert.equal(bgm.fadeOut, 1.5);
  assert.deepEqual(bgm.segments, [
    { when: 0, offset: 0, duration: 4.0 },
    { when: 4.0, offset: 0, duration: 4.0 },
    { when: 8.0, offset: 0, duration: 3.0 },
  ]);

  const sfx = plan.trackEntries[1];
  assert.equal(sfx.id, 'trk_sfx_clamp');
  assert.deepEqual(sfx.segments, [{ when: 8.5, offset: 0, duration: 0.4 }]);
  // 유효 구간 길이(0.4s) 이내로 fadeIn/fadeOut 클램핑 및 합 <= 0.4
  assert.ok(sfx.fadeIn >= 0 && sfx.fadeIn <= 0.4);
  assert.ok(sfx.fadeOut >= 0 && sfx.fadeOut <= 0.4);
  assert.ok(sfx.fadeIn + sfx.fadeOut <= 0.4 + 1e-6);
});

test('renderOfflineMix: 클립 배속·게인, 내장 BGM 페이드 램프, 누락 오디오 경고 처리 검증', async () => {
  const project = createEmptyProject({
    brand: {
      intro: { enabled: true, duration: 1.0 },
      outro: { enabled: false },
    },
    clips: [
      {
        id: 'clp_ok',
        assetId: 'ast_ok',
        kind: 'video',
        trimStart: 1.0,
        trimEnd: 4.0,
        duration: 3.0,
        speed: 1.5,
        volume: 0.8,
        muted: false,
      },
      {
        id: 'clp_missing',
        assetId: 'ast_missing',
        kind: 'video',
        trimStart: 0,
        trimEnd: 2.0,
        duration: 2.0,
        speed: 1.0,
        volume: 0.6,
        muted: false,
      },
    ],
    audioTracks: [
      {
        id: 'trk_bgm',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'warm-piano',
        start: 0,
        duration: 2.5,
        loop: true,
        volume: 0.4,
        muted: false,
        fadeIn: 0.5,
        fadeOut: 1.0,
      },
      {
        id: 'trk_upload_missing',
        role: 'sfx',
        sourceType: 'upload',
        assetId: 'ast_sfx_missing',
        start: 1.0,
        duration: 1.0,
        loop: false,
        volume: 0.9,
        muted: false,
      },
    ],
  });

  // totalDuration: intro(1.0) + clp_ok(3/1.5=2.0) + clp_missing(2.0) = 5.0
  let createdCtx = null;
  function MockOfflineAudioContext(ch, len, sr) {
    createdCtx = createMockAudioContext(ch, len, sr);
    return createdCtx;
  }

  const clipBufferOk = createMockAudioBuffer(2, 48000 * 6, 48000);
  const warnings = [];

  const result = await renderOfflineMix(
    project,
    {
      async getClipAudioBuffer(assetId) {
        if (assetId === 'ast_ok') return clipBufferOk;
        return null;
      },
      async getTrackAudioBuffer() {
        return null;
      },
    },
    {
      sampleRate: 48000,
      OfflineAudioContextCtor: MockOfflineAudioContext,
      onWarning(msg) {
        warnings.push(msg);
      },
    }
  );

  assert.ok(result && result.length === 48000 * 5);
  assert.equal(createdCtx.sampleRate, 48000);

  // 누락된 클립 및 업로드 트랙 경고 2건
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /ast_missing/);
  assert.match(warnings[1], /ast_sfx_missing/);

  // clp_ok(1개) + trk_bgm 루프 2개 구간(0~2.5, 2.5~5.0) = 총 3개 BufferSourceNode
  assert.equal(createdCtx._sources.length, 3);

  const clipSource = createdCtx._sources[0];
  assert.equal(clipSource.buffer, clipBufferOk);
  assert.equal(clipSource.playbackRate.value, 1.5);
  assert.deepEqual(clipSource.startCalls, [{ when: 1.0, offset: 1.0, duration: 3.0 }]);

  // 첫 번째 GainNode는 clp_ok 볼륨 0.8
  assert.equal(createdCtx._gains[0].gain.value, 0.8);

  // BGM 루프 세그먼트 확인
  const bgmSeg1 = createdCtx._sources[1];
  const bgmSeg2 = createdCtx._sources[2];
  assert.deepEqual(bgmSeg1.startCalls, [{ when: 0, offset: 0, duration: 2.5 }]);
  assert.deepEqual(bgmSeg2.startCalls, [{ when: 2.5, offset: 0, duration: 2.5 }]);

  // BGM GainNode fadeIn(0->0.5) & fadeOut(4.0->5.0) 램프 확인
  const bgmGainCalls = createdCtx._gains[1]._calls;
  assert.deepEqual(bgmGainCalls, [
    { op: 'setValueAtTime', value: 0, time: 0 },
    { op: 'linearRampToValueAtTime', value: 0.4, time: 0.5 },
    { op: 'setValueAtTime', value: 0.4, time: 4.0 },
    { op: 'linearRampToValueAtTime', value: 0, time: 5.0 },
  ]);
});

test('createPreviewAudioController: 재생·시크·정지·해제 라이프사이클 및 노드 정리', async () => {
  let ctxInstance = null;
  function MockAudioContext() {
    ctxInstance = createMockAudioContext(2, 48000, 48000);
    return ctxInstance;
  }

  const project = createEmptyProject({
    brand: { intro: { enabled: true, duration: 2.0 }, outro: { enabled: false } },
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_1',
        kind: 'video',
        trimStart: 0,
        trimEnd: 4.0,
        duration: 4.0,
        speed: 1.0,
        muted: false,
      },
    ],
    audioTracks: [
      {
        id: 'trk_bgm',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'activity-beat',
        start: 0,
        duration: 3.0,
        loop: true,
        volume: 0.5,
        muted: false,
        fadeIn: 0.5,
        fadeOut: 0.5,
      },
    ],
  });

  const controller = createPreviewAudioController({ AudioContextCtor: MockAudioContext });

  await controller.start(project, 1.0, {});
  assert.ok(ctxInstance);
  assert.equal(ctxInstance._resumed, true);
  // 1.0초 시크 상태에서: 0~3s 세그먼트는 offset=1.0, dur=2.0으로 즉시 시작, 3~6s 세그먼트는 when=+2.0, offset=0, dur=3.0
  assert.equal(ctxInstance._sources.length, 2);
  assert.deepEqual(ctxInstance._sources[0].startCalls, [{ when: 0, offset: 1.0, duration: 2.0 }]);
  assert.deepEqual(ctxInstance._sources[1].startCalls, [{ when: 2.0, offset: 0, duration: 3.0 }]);

  // 일시정지 동기화 시 활성 노드 정리
  await controller.sync(project, 1.5, false, {});
  assert.equal(ctxInstance._sources[0].stopCalls.length, 1);
  assert.equal(ctxInstance._sources[0].disconnected, true);

  // 비동기 resume 대기 중 연속 sync() 호출에도 중복 취소되지 않고 시크 시에만 재스케줄링
  let resolveResume;
  ctxInstance.state = 'suspended';
  ctxInstance.resume = () =>
    new Promise((resolve) => {
      resolveResume = () => {
        ctxInstance.state = 'running';
        resolve();
      };
    });
  const countBefore = ctxInstance._sources.length;
  const p1 = controller.sync(project, 0, true, {});
  const p2 = controller.sync(project, 0.05, true, {});
  resolveResume();
  await Promise.all([p1, p2]);
  assert.equal(ctxInstance._sources.length - countBefore, 2);

  // 큰 시크(3.5s) 시 기존 노드 정지 후 재스케줄링
  await controller.sync(project, 3.5, true, {});
  assert.equal(ctxInstance._sources[countBefore].stopCalls.length, 1);

  // 해제 시 AudioContext close
  controller.dispose();
  assert.equal(ctxInstance._closed, true);
});

test('회귀 1: createPreviewAudioController는 클립 길이 변경으로 totalDuration/마지막 세그먼트 길이가 바뀌면 재스케줄링', async () => {
  let ctxInstance = null;
  function MockAudioContext() {
    ctxInstance = createMockAudioContext(2, 48000, 48000);
    ctxInstance.state = 'running';
    return ctxInstance;
  }

  const project = createEmptyProject({
    brand: { intro: { enabled: false }, outro: { enabled: false } },
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_1',
        kind: 'video',
        trimStart: 0,
        trimEnd: 5.0,
        duration: 5.0,
        speed: 1.0,
        muted: false,
      },
    ],
    audioTracks: [
      {
        id: 'trk_bgm',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'bright-kids-marimba',
        start: 0,
        duration: 3.0,
        loop: true,
        volume: 0.5,
        muted: false,
        fadeIn: 0,
        fadeOut: 1.0,
      },
    ],
  });

  const controller = createPreviewAudioController({ AudioContextCtor: MockAudioContext });
  await controller.sync(project, 0, true, {});
  assert.equal(ctxInstance._sources.length, 2);
  assert.deepEqual(ctxInstance._sources[1].startCalls, [{ when: 3.0, offset: 0, duration: 2.0 }]);

  // segments.length(2개)는 동일하지만 마지막 세그먼트 duration이 2.0 -> 1.2로 축소
  const trimmedProject = createEmptyProject({
    ...project,
    clips: [{ ...project.clips[0], trimEnd: 4.2, duration: 4.2 }],
  });
  await controller.sync(trimmedProject, 0.05, true, {});
  assert.equal(ctxInstance._sources[0].stopCalls.length, 1);
  assert.equal(ctxInstance._sources[1].stopCalls.length, 1);
  assert.equal(ctxInstance._sources.length, 4);
  assert.deepEqual(ctxInstance._sources[3].startCalls, [{ when: 2.95, offset: 0, duration: 1.2 }]);
  controller.dispose();
});

test('회귀 2: buildMixPlan은 clip.trimEnd === null 또는 ""일 때 clip.duration 폴백 사용', () => {
  const project = createEmptyProject({
    brand: { intro: { enabled: false }, outro: { enabled: false } },
    clips: [
      {
        id: 'clp_null_trim',
        assetId: 'ast_null',
        kind: 'video',
        trimStart: 0.5,
        trimEnd: null,
        duration: 3.5,
        speed: 1.0,
        volume: 0.9,
        muted: false,
      },
      {
        id: 'clp_empty_trim',
        assetId: 'ast_empty',
        kind: 'video',
        trimStart: 0,
        trimEnd: '',
        duration: 2.0,
        speed: 1.0,
        volume: 0.7,
        muted: false,
      },
    ],
  });

  const plan = buildMixPlan(project);
  assert.equal(plan.clipEntries.length, 2);
  assert.equal(plan.clipEntries[0].trimStart, 0.5);
  assert.equal(plan.clipEntries[0].trimEnd, 4.0);
  assert.equal(plan.clipEntries[1].trimStart, 0);
  assert.equal(plan.clipEntries[1].trimEnd, 2.0);
});

test('회귀 3: getClipAudioBuffer / getTrackAudioBuffer 예외 발생 시 경고 후 해당 항목만 안전하게 스킵', async () => {
  let offlineCtx = null;
  function MockOfflineAudioContext(ch, len, sr) {
    offlineCtx = createMockAudioContext(ch, len, sr);
    return offlineCtx;
  }

  const project = createEmptyProject({
    brand: { intro: { enabled: false }, outro: { enabled: false } },
    clips: [
      {
        id: 'clp_throw',
        assetId: 'ast_throw',
        kind: 'video',
        trimStart: 0,
        trimEnd: 2.0,
        duration: 2.0,
        speed: 1.0,
        volume: 1.0,
        muted: false,
      },
      {
        id: 'clp_ok',
        assetId: 'ast_ok',
        kind: 'video',
        trimStart: 0,
        trimEnd: 2.0,
        duration: 2.0,
        speed: 1.0,
        volume: 0.6,
        muted: false,
      },
    ],
    audioTracks: [
      {
        id: 'trk_throw',
        role: 'sfx',
        sourceType: 'upload',
        assetId: 'ast_trk_throw',
        start: 0.5,
        duration: 1.0,
        loop: false,
        volume: 0.8,
        muted: false,
      },
      {
        id: 'trk_ok_bgm',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'pop',
        start: 1.0,
        duration: 0.35,
        loop: false,
        volume: 0.5,
        muted: false,
      },
    ],
  });

  const okBuffer = createMockAudioBuffer(2, 48000 * 3, 48000);
  const offlineWarnings = [];
  const res = await renderOfflineMix(
    project,
    {
      async getClipAudioBuffer(assetId) {
        if (assetId === 'ast_throw') throw new Error('silent video no audio');
        return okBuffer;
      },
      async getTrackAudioBuffer(assetId) {
        if (assetId === 'ast_trk_throw') throw new Error('corrupt audio file');
        return null;
      },
    },
    {
      sampleRate: 48000,
      OfflineAudioContextCtor: MockOfflineAudioContext,
      onWarning(msg) {
        offlineWarnings.push(msg);
      },
    }
  );

  assert.ok(res);
  assert.equal(offlineWarnings.length, 2);
  assert.match(offlineWarnings[0], /ast_throw/);
  assert.match(offlineWarnings[1], /ast_trk_throw/);
  // clp_ok(1) + trk_ok_bgm(1) = 2개 노드는 정상 스케줄링
  assert.equal(offlineCtx._sources.length, 2);

  // createPreviewAudioController에서도 getTrackAudioBuffer 예외 시 중단되지 않고 다음 트랙 계속 재생
  let previewCtx = null;
  function MockPreviewAudioContext() {
    previewCtx = createMockAudioContext(2, 48000, 48000);
    previewCtx.state = 'running';
    return previewCtx;
  }
  const previewWarnings = [];
  const controller = createPreviewAudioController({
    AudioContextCtor: MockPreviewAudioContext,
    onWarning(msg) {
      previewWarnings.push(msg);
    },
  });
  await controller.start(project, 0, {
    async getTrackAudioBuffer() {
      throw new Error('decodeAudioData failed');
    },
  });
  assert.equal(previewWarnings.length, 1);
  assert.match(previewWarnings[0], /ast_trk_throw/);
  assert.equal(previewCtx._sources.length, 1);
  controller.dispose();
});

test('분할 오디오(sourceOffset): buildMixPlan 비루프·루프 오프셋 계산 및 하위 호환 검증', () => {
  const project = createEmptyProject({
    brand: { intro: { enabled: false }, outro: { enabled: false } },
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_1',
        kind: 'image',
        trimStart: 0,
        trimEnd: 10.0,
        duration: 10.0,
        speed: 1.0,
      },
    ],
    audioTracks: [
      // 1) 비루프 분할 뒤쪽 트랙 (sourceOffset=3.0, start=3.0, duration=4.5)
      {
        id: 'trk_split_right',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'bright-kids-marimba',
        start: 3.0,
        duration: 4.5,
        sourceOffset: 3.0,
        loop: false,
        volume: 0.6,
        muted: false,
      },
      // 2) 루프 트랙 + sourceOffset=5.5 (naturalDur=4.0 -> 첫 오프셋 1.5, 첫 길이 2.5, 이후 0부터 순환)
      {
        id: 'trk_loop_offset',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'warm-piano',
        start: 2.0,
        duration: 4.0,
        sourceOffset: 5.5,
        loop: true,
        volume: 0.5,
        muted: false,
      },
      // 3) 기존 sourceOffset 없는 트랙 (기본 0 하위 호환)
      {
        id: 'trk_legacy',
        role: 'sfx',
        sourceType: 'builtin',
        presetId: 'chime',
        start: 0.5,
        duration: 1.2,
        loop: false,
        volume: 0.8,
        muted: false,
      },
    ],
  });

  const plan = buildMixPlan(project);
  assert.equal(plan.totalDuration, 10.0);
  assert.equal(plan.trackEntries.length, 3);

  const splitRight = plan.trackEntries[0];
  assert.equal(splitRight.sourceOffset, 3.0);
  assert.deepEqual(splitRight.segments, [{ when: 3.0, offset: 3.0, duration: 4.5 }]);

  const loopOffset = plan.trackEntries[1];
  assert.equal(loopOffset.sourceOffset, 5.5);
  assert.deepEqual(loopOffset.segments, [
    { when: 2.0, offset: 1.5, duration: 2.5 },
    { when: 4.5, offset: 0, duration: 4.0 },
    { when: 8.5, offset: 0, duration: 1.5 },
  ]);

  const legacy = plan.trackEntries[2];
  assert.equal(legacy.sourceOffset, 0);
  assert.deepEqual(legacy.segments, [{ when: 0.5, offset: 0, duration: 1.2 }]);
});

test('분할 오디오(sourceOffset): renderOfflineMix 내장 BGM 합성 길이 확보 · 업로드 클램핑 · 미리듣기 시그니처 재스케줄링', async () => {
  const project = createEmptyProject({
    brand: { intro: { enabled: false }, outro: { enabled: false } },
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_1',
        kind: 'image',
        trimStart: 0,
        trimEnd: 8.0,
        duration: 8.0,
        speed: 1.0,
      },
    ],
    audioTracks: [
      // 내장 BGM 분할 뒤쪽 트랙: duration=5.0이지만 sourceOffset=3.0이므로 합성 버퍼 >= 8.0s 확보 필요
      {
        id: 'trk_builtin_right',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'festival-rhythm',
        start: 3.0,
        duration: 5.0,
        sourceOffset: 3.0,
        loop: false,
        volume: 0.5,
        muted: false,
      },
      // 업로드 오디오 분할 뒤쪽 트랙: 버퍼 5.0s, sourceOffset=3.5, duration=3.0 -> 남은 1.5s로 안전 클램핑
      {
        id: 'trk_upload_right',
        role: 'bgm',
        sourceType: 'upload',
        assetId: 'ast_up_1',
        start: 3.5,
        duration: 3.0,
        sourceOffset: 3.5,
        loop: false,
        volume: 0.7,
        muted: false,
      },
    ],
  });

  let offlineCtx = null;
  function MockOfflineAudioContext(ch, len, sr) {
    offlineCtx = createMockAudioContext(ch, len, sr);
    return offlineCtx;
  }

  const uploadBuf = createMockAudioBuffer(2, 48000 * 5, 48000);
  await renderOfflineMix(
    project,
    {
      async getTrackAudioBuffer(assetId) {
        return assetId === 'ast_up_1' ? uploadBuf : null;
      },
    },
    {
      sampleRate: 48000,
      OfflineAudioContextCtor: MockOfflineAudioContext,
    }
  );

  assert.equal(offlineCtx._sources.length, 2);

  // 내장 BGM 뒤쪽 트랙: 합성 버퍼 길이가 8.0초(3.0 + 5.0)이며 offset=3.0에서 5.0초 전체 재생
  const builtinSrc = offlineCtx._sources[0];
  assert.equal(builtinSrc.buffer.duration, 8.0);
  assert.deepEqual(builtinSrc.startCalls, [{ when: 3.0, offset: 3.0, duration: 5.0 }]);

  // 업로드 오디오 뒤쪽 트랙: 버퍼 길이(5.0s) 초과하지 않고 남은 1.5s만 재생
  const uploadSrc = offlineCtx._sources[1];
  assert.deepEqual(uploadSrc.startCalls, [{ when: 3.5, offset: 3.5, duration: 1.5 }]);

  // createPreviewAudioController: sourceOffset 변경 시 시그니처 변화 감지해 재스케줄링 + 내장 버퍼 8.0s 확보
  let previewCtx = null;
  function MockPreviewAudioContext() {
    previewCtx = createMockAudioContext(2, 48000, 48000);
    previewCtx.state = 'running';
    return previewCtx;
  }
  const controller = createPreviewAudioController({ AudioContextCtor: MockPreviewAudioContext });
  const singleBuiltinProj = createEmptyProject({
    ...project,
    audioTracks: [project.audioTracks[0]],
  });

  await controller.sync(singleBuiltinProj, 4.0, true, {});
  assert.equal(previewCtx._sources.length, 1);
  assert.equal(previewCtx._sources[0].buffer.duration, 8.0);
  // t=4.0s 시크(트랙 start=3.0, offset=3.0) => delta=1.0, playOffset=4.0, playDur=4.0
  assert.deepEqual(previewCtx._sources[0].startCalls, [{ when: 0, offset: 4.0, duration: 4.0 }]);

  // sourceOffset을 3.0 -> 2.0으로 변경하면 시그니처 변경으로 즉시 재스케줄링
  const shiftedProj = createEmptyProject({
    ...singleBuiltinProj,
    audioTracks: [{ ...singleBuiltinProj.audioTracks[0], sourceOffset: 2.0 }],
  });
  await controller.sync(shiftedProj, 4.0, true, {});
  assert.equal(previewCtx._sources[0].stopCalls.length, 1);
  assert.equal(previewCtx._sources.length, 2);
  assert.equal(previewCtx._sources[1].buffer.duration, 7.0);
  assert.deepEqual(previewCtx._sources[1].startCalls, [{ when: 0, offset: 3.0, duration: 4.0 }]);
  controller.dispose();
});

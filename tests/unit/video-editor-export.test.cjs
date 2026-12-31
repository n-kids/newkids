'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const stateApi = require('../../video-editor-state.js');
const exportApi = require('../../video-editor-export.js');

const { createEmptyProject } = stateApi;
const {
  LIMITS,
  detectCapabilities,
  validateExportProject,
  demuxMp4WithMp4Box,
  extractClipAudioBuffer,
  exportProject,
  exportThumbnailWebp,
} = exportApi;

function createMockCanvas2D(width, height) {
  const ops = [];
  const ctx = {
    canvas: null,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    filter: 'none',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetY: 0,
    imageSmoothingEnabled: true,
    save() { ops.push('save'); },
    restore() { ops.push('restore'); },
    beginPath() {},
    closePath() {},
    rect() {},
    ellipse() {},
    arc() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    clip() {},
    fill() {},
    stroke() {},
    fillRect() { ops.push('fillRect'); },
    strokeRect() {},
    clearRect() {},
    drawImage() { ops.push('drawImage'); },
    fillText() {},
    strokeText() {},
    translate() {},
    scale() {},
    setLineDash() {},
    measureText(str) { return { width: String(str || '').length * 14 }; },
    createLinearGradient() {
      return { addColorStop() {} };
    },
  };

  const canvas = {
    width,
    height,
    _ops: ops,
    _toBlobCalls: [],
    getContext(type) {
      return type === '2d' ? ctx : null;
    },
    captureStream(fps) {
      canvas._captureFps = fps;
      const track = {
        kind: 'video',
        stopped: false,
        requestFrameCount: 0,
        requestFrame() { this.requestFrameCount += 1; },
        stop() { this.stopped = true; },
      };
      canvas._videoTrack = track;
      return {
        getTracks() { return [track]; },
        getVideoTracks() { return [track]; },
        getAudioTracks() { return []; },
      };
    },
    toBlob(cb, mimeType, quality) {
      canvas._toBlobCalls.push({ mimeType, quality });
      const blob = new Blob([new Uint8Array([82, 73, 70, 70])], { type: mimeType || 'image/webp' });
      cb(blob);
    },
    toDataURL(mimeType, quality) {
      canvas._toDataUrlArgs = { mimeType, quality };
      return `data:${mimeType || 'image/webp'};base64,UklGRg==`;
    },
  };
  ctx.canvas = canvas;
  return canvas;
}

function createMockAudioBuffer(channels, length, sampleRate) {
  const data = Array.from({ length: channels }, (_, ch) => {
    const arr = new Float32Array(length);
    for (let i = 0; i < length; i += 1) {
      arr[i] = Math.sin((i / sampleRate) * 440 * Math.PI * 2 + ch) * 0.25;
    }
    return arr;
  });
  return {
    numberOfChannels: channels,
    length,
    sampleRate,
    duration: length / sampleRate,
    getChannelData(ch) { return data[ch]; },
    copyToChannel(src, ch) { data[ch].set(src); },
  };
}

function createMockOfflineAudioContextCtor() {
  return function MockOfflineAudioContext(channels, length, sampleRate) {
    const rendered = createMockAudioBuffer(channels || 2, length || 4800, sampleRate || 48000);
    return {
      sampleRate: sampleRate || 48000,
      destination: { kind: 'destination' },
      createBuffer(ch, len, sr) {
        return createMockAudioBuffer(ch, len, sr);
      },
      createBufferSource() {
        return {
          buffer: null,
          playbackRate: { value: 1 },
          connect() {},
          start() {},
        };
      },
      createGain() {
        return {
          gain: {
            value: 1,
            setValueAtTime() {},
            linearRampToValueAtTime() {},
          },
          connect() {},
        };
      },
      async startRendering() {
        return rendered;
      },
    };
  };
}

function createMockWebCodecsEnv(overrides) {
  const ov = overrides || {};
  const createdVideoFrames = [];
  const createdAudioData = [];
  const createdVideoEncoders = [];
  const createdAudioEncoders = [];
  const createdMuxers = [];

  class MockVideoFrame {
    constructor(source, init) {
      this.source = source;
      this.timestamp = init && init.timestamp;
      this.duration = init && init.duration;
      this.closed = false;
      this.closeCount = 0;
      createdVideoFrames.push(this);
    }
    close() {
      this.closed = true;
      this.closeCount += 1;
    }
  }

  class MockAudioData {
    constructor(init) {
      this.init = init;
      this.timestamp = init && init.timestamp;
      this.numberOfFrames = init && init.numberOfFrames;
      this.numberOfChannels = init && init.numberOfChannels;
      this.sampleRate = init && init.sampleRate;
      this.closed = false;
      this.closeCount = 0;
      createdAudioData.push(this);
    }
    close() {
      this.closed = true;
      this.closeCount += 1;
    }
  }

  class MockVideoEncoder {
    constructor(init) {
      this._output = init.output;
      this._error = init.error;
      this.state = 'unconfigured';
      this.encodeQueueSize = 0;
      this.encodedCount = 0;
      this.flushed = false;
      this.closed = false;
      this.config = null;
      createdVideoEncoders.push(this);
    }
    static async isConfigSupported(cfg) {
      if (typeof ov.videoConfigSupported === 'function') {
        return ov.videoConfigSupported(cfg);
      }
      return { supported: cfg.codec === 'avc1.4d002a' || cfg.codec === 'avc1.42001f' };
    }
    configure(cfg) {
      this.config = cfg;
      this.state = 'configured';
    }
    encode(frame, opts) {
      this.encodedCount += 1;
      if (this._output) {
        this._output(
          { type: opts && opts.keyFrame ? 'key' : 'delta', timestamp: frame.timestamp, duration: frame.duration, byteLength: 16 },
          { decoderConfig: { codec: this.config && this.config.codec } }
        );
      }
    }
    async flush() {
      this.flushed = true;
    }
    close() {
      this.closed = true;
      this.state = 'closed';
    }
  }

  class MockAudioEncoder {
    constructor(init) {
      this._output = init.output;
      this._error = init.error;
      this.state = 'unconfigured';
      this.encodeQueueSize = 0;
      this.encodedCount = 0;
      this.flushed = false;
      this.closed = false;
      this.config = null;
      createdAudioEncoders.push(this);
    }
    static async isConfigSupported(cfg) {
      if (typeof ov.audioConfigSupported === 'function') {
        return ov.audioConfigSupported(cfg);
      }
      return { supported: cfg.codec === 'mp4a.40.2' };
    }
    configure(cfg) {
      this.config = cfg;
      this.state = 'configured';
    }
    encode(audioData) {
      this.encodedCount += 1;
      if (this._output) {
        this._output(
          { type: 'key', timestamp: audioData.timestamp, duration: 21333, byteLength: 8 },
          {}
        );
      }
    }
    async flush() {
      this.flushed = true;
    }
    close() {
      this.closed = true;
      this.state = 'closed';
    }
  }

  class MockArrayBufferTarget {
    constructor() {
      this.buffer = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]).buffer;
    }
  }

  class MockMuxer {
    constructor(opts) {
      this.opts = opts;
      this.videoChunks = [];
      this.audioChunks = [];
      this.finalized = false;
      createdMuxers.push(this);
    }
    addVideoChunk(chunk, meta) {
      this.videoChunks.push({ chunk, meta });
    }
    addAudioChunk(chunk, meta) {
      this.audioChunks.push({ chunk, meta });
    }
    finalize() {
      this.finalized = true;
    }
  }

  const env = {
    VideoEncoder: MockVideoEncoder,
    AudioEncoder: MockAudioEncoder,
    VideoFrame: MockVideoFrame,
    AudioData: MockAudioData,
    OfflineAudioContext: createMockOfflineAudioContextCtor(),
    Mp4Muxer: {
      Muxer: MockMuxer,
      ArrayBufferTarget: MockArrayBufferTarget,
    },
    Blob,
    document: {
      createElement(tag) {
        if (tag === 'canvas') return createMockCanvas2D(1920, 1080);
        return {};
      },
    },
    ...ov.envOverrides,
  };

  return {
    env,
    createdVideoFrames,
    createdAudioData,
    createdVideoEncoders,
    createdAudioEncoders,
    createdMuxers,
  };
}

test('벤더 번들 확인: vendor/mp4-muxer.min.js(Mp4Muxer) 및 vendor/mp4box.all.min.js(MP4Box) 전역 노출', () => {
  const rootDir = path.resolve(__dirname, '../..');
  const muxerPath = path.join(rootDir, 'vendor', 'mp4-muxer.min.js');
  const mp4boxPath = path.join(rootDir, 'vendor', 'mp4box.all.min.js');

  assert.ok(fs.existsSync(muxerPath), 'vendor/mp4-muxer.min.js 파일이 존재해야 합니다.');
  assert.ok(fs.existsSync(mp4boxPath), 'vendor/mp4box.all.min.js 파일이 존재해야 합니다.');

  const ctx = {
    console,
    Uint8Array,
    ArrayBuffer,
    DataView,
    Int8Array,
    Uint16Array,
    Int16Array,
    Uint32Array,
    Int32Array,
    Float32Array,
    Float64Array,
    TextDecoder,
    TextEncoder,
    Map,
    Set,
    Date,
    Math,
    Object,
    Array,
    String,
    Number,
    Error,
    TypeError,
    RangeError,
    RegExp,
    JSON,
    Promise,
    setTimeout,
    clearTimeout,
  };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);

  vm.runInContext(fs.readFileSync(muxerPath, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(mp4boxPath, 'utf8'), ctx);

  assert.equal(typeof ctx.Mp4Muxer, 'object');
  assert.equal(typeof ctx.Mp4Muxer.Muxer, 'function');
  assert.equal(typeof ctx.Mp4Muxer.ArrayBufferTarget, 'function');
  assert.equal(typeof ctx.MP4Box, 'object');
  assert.equal(typeof ctx.MP4Box.createFile, 'function');
});

test('LIMITS 상수 및 validateExportProject: 0초 빈 타임라인 차단 및 5분/500MB 경고 반환', () => {
  assert.equal(LIMITS.MAX_WARN_DURATION_SEC, 300);
  assert.equal(LIMITS.MAX_WARN_FILE_BYTES, 500 * 1024 * 1024);

  // 1) 빈 타임라인 (0초) -> 차단
  const emptyProject = createEmptyProject({
    brand: {
      intro: { enabled: false },
      outro: { enabled: false },
    },
    clips: [],
  });
  const emptyRes = validateExportProject(emptyProject);
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.error, '내보낼 영상이나 사진(또는 인트로/아웃트로)을 먼저 추가해 주세요.');
  assert.deepEqual(emptyRes.warnings, []);

  // 2) 310초 + 520MB 파일 -> ok: true, warnings >= 2
  const heavyProject = createEmptyProject({
    brand: {
      intro: { enabled: false },
      outro: { enabled: false },
    },
    assets: [{ id: 'ast_heavy', name: '행사원본.mp4', kind: 'video' }],
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_heavy',
        kind: 'video',
        trimStart: 0,
        trimEnd: 310,
        duration: 310,
        speed: 1.0,
      },
    ],
  });
  const heavyRes = validateExportProject(heavyProject, new Map([['ast_heavy', 520 * 1024 * 1024]]));
  assert.equal(heavyRes.ok, true);
  assert.ok(heavyRes.warnings.length >= 2, `경고가 2건 이상이어야 함: ${JSON.stringify(heavyRes.warnings)}`);
  assert.ok(heavyRes.warnings.some((w) => /5분|300/.test(w)), '5분 초과 경고가 포함되어야 함');
  assert.ok(heavyRes.warnings.some((w) => /500MB|520/.test(w)), '500MB 초과 경고가 포함되어야 함');

  // 3) 정상 범위 -> 경고 없음
  const okProject = createEmptyProject({
    brand: {
      intro: { enabled: true, duration: 2.0 },
      outro: { enabled: false },
    },
    clips: [],
  });
  const okRes = validateExportProject(okProject, { ast_small: 10 * 1024 * 1024 });
  assert.equal(okRes.ok, true);
  assert.deepEqual(okRes.warnings, []);
});

test('detectCapabilities: WebCodecs 지원 → mp4, 미지원/false + MediaRecorder → webm, 모두 없음 → none', async () => {
  // 1) WebCodecs + MediaRecorder 모두 지원
  const fullEnv = {
    VideoEncoder: {
      async isConfigSupported(cfg) {
        return { supported: cfg.codec === 'avc1.4d002a' };
      },
    },
    AudioEncoder: {
      async isConfigSupported(cfg) {
        return { supported: cfg.codec === 'mp4a.40.2' };
      },
    },
    MediaRecorder: {
      isTypeSupported(mime) {
        return mime === 'video/webm;codecs=vp9,opus';
      },
    },
  };
  const capFull = await detectCapabilities(fullEnv);
  assert.equal(capFull.webcodecs, true);
  assert.equal(capFull.videoCodec, 'avc1.4d002a');
  assert.equal(capFull.audioCodec, 'mp4a.40.2');
  assert.equal(capFull.mediaRecorder, true);
  assert.equal(capFull.mediaRecorderMime, 'video/webm;codecs=vp9,opus');
  assert.equal(capFull.preferredFormat, 'mp4');

  // 2) avc1.4d002a 미지원, avc1.42001f 지원
  const baselineEnv = {
    VideoEncoder: {
      async isConfigSupported(cfg) {
        return { supported: cfg.codec === 'avc1.42001f' };
      },
    },
    AudioEncoder: {
      async isConfigSupported() {
        return { supported: false };
      },
    },
  };
  const capBaseline = await detectCapabilities(baselineEnv);
  assert.equal(capBaseline.webcodecs, true);
  assert.equal(capBaseline.videoCodec, 'avc1.42001f');
  assert.equal(capBaseline.audioCodec, null);
  assert.equal(capBaseline.preferredFormat, 'mp4');

  // 3) VideoEncoder 없음 + MediaRecorder 있음 -> webm
  const noWcEnv = {
    MediaRecorder: {
      isTypeSupported(mime) {
        return mime === 'video/webm;codecs=vp8,opus';
      },
    },
  };
  const capNoWc = await detectCapabilities(noWcEnv);
  assert.equal(capNoWc.webcodecs, false);
  assert.equal(capNoWc.videoCodec, null);
  assert.equal(capNoWc.mediaRecorder, true);
  assert.equal(capNoWc.mediaRecorderMime, 'video/webm;codecs=vp8,opus');
  assert.equal(capNoWc.preferredFormat, 'webm');

  // 4) VideoEncoder.isConfigSupported === false + MediaRecorder 있음 -> webm
  const falseWcEnv = {
    VideoEncoder: {
      async isConfigSupported() {
        return { supported: false };
      },
    },
    MediaRecorder: {
      isTypeSupported(mime) {
        return mime === 'video/webm';
      },
    },
  };
  const capFalseWc = await detectCapabilities(falseWcEnv);
  assert.equal(capFalseWc.webcodecs, false);
  assert.equal(capFalseWc.preferredFormat, 'webm');
  assert.equal(capFalseWc.mediaRecorderMime, 'video/webm');

  // 5) 둘 다 없음 -> none
  const noneCap = await detectCapabilities({});
  assert.equal(noneCap.webcodecs, false);
  assert.equal(noneCap.mediaRecorder, false);
  assert.equal(noneCap.preferredFormat, 'none');
});

test('demuxMp4WithMp4Box: 비디오·오디오 트랙, 샘플 및 decoder description 추출', async () => {
  class MockDataStream {
    constructor() {
      this.buffer = new Uint8Array([0, 0, 0, 12, 97, 118, 99, 67, 1, 100, 0, 42]).buffer;
    }
  }
  MockDataStream.BIG_ENDIAN = false;

  const mockMp4Box = {
    createFile() {
      const file = {
        onReady: null,
        onSamples: null,
        onError: null,
        _extractionTracks: [],
        getTrackById(id) {
          if (id === 1) {
            return {
              mdia: {
                minf: {
                  stbl: {
                    stsd: {
                      entries: [
                        {
                          avcC: {
                            write(stream) {
                              // MockDataStream already has 8-byte header + 4-byte payload [1,100,0,42]
                              assert.ok(stream instanceof MockDataStream);
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              },
            };
          }
          if (id === 2) {
            return {
              mdia: {
                minf: {
                  stbl: {
                    stsd: {
                      entries: [
                        {
                          esds: {
                            esd: {
                              descs: [
                                {
                                  descs: [{ data: new Uint8Array([0x11, 0x90]) }],
                                },
                              ],
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              },
            };
          }
          return null;
        },
        setExtractionOptions(id) {
          file._extractionTracks.push(id);
        },
        releaseUsedSamples() {},
        start() {},
        appendBuffer(buf) {
          assert.equal(buf.fileStart, 0);
          if (file.onReady) {
            file.onReady({
              videoTracks: [{ id: 1, codec: 'avc1.4d002a', timescale: 90000, duration: 90000, nb_samples: 1, video: { width: 1280, height: 720 } }],
              audioTracks: [{ id: 2, codec: 'mp4a.40.2', timescale: 48000, duration: 48000, nb_samples: 1, audio: { sample_rate: 48000, channel_count: 2 } }],
            });
          }
        },
        flush() {
          if (file.onSamples) {
            file.onSamples(1, null, [
              { number: 0, cts: 0, dts: 0, duration: 3000, timescale: 90000, is_sync: true, data: new Uint8Array([1, 2, 3]) },
            ]);
            file.onSamples(2, null, [
              { number: 0, cts: 0, dts: 0, duration: 1024, timescale: 48000, is_sync: true, data: new Uint8Array([4, 5]) },
            ]);
          }
        },
      };
      return file;
    },
  };

  const res = await demuxMp4WithMp4Box(new Uint8Array([0, 0, 0, 8, 102, 116, 121, 112]).buffer, {
    env: { MP4Box: mockMp4Box, DataStream: MockDataStream },
  });

  assert.equal(res.videoTrack.id, 1);
  assert.equal(res.videoTrack.codec, 'avc1.4d002a');
  assert.deepEqual(Array.from(res.videoTrack.description), [1, 100, 0, 42]);
  assert.equal(res.audioTrack.id, 2);
  assert.deepEqual(Array.from(res.audioTrack.description), [0x11, 0x90]);
  assert.equal(res.videoSamples.length, 1);
  assert.equal(res.videoSamples[0].is_sync, true);
  assert.equal(res.audioSamples.length, 1);
});

test('extractClipAudioBuffer: MP4Box+AudioDecoder 우선 추출, 비-MP4 폴백, 실패 시 경고 후 null 반환', async () => {
  // 1) 비-MP4 파일 -> AudioContext.decodeAudioData 폴백
  let closedCtx = false;
  const decodedBuf = createMockAudioBuffer(2, 24000, 48000);
  const envFallback = {
    AudioContext: function MockAudioContext() {
      return {
        sampleRate: 48000,
        async decodeAudioData() {
          return decodedBuf;
        },
        async close() {
          closedCtx = true;
        },
      };
    },
  };
  const webmFile = {
    name: 'clip.webm',
    type: 'video/webm',
    async arrayBuffer() {
      return new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]).buffer;
    },
  };
  const fbRes = await extractClipAudioBuffer(webmFile, { env: envFallback });
  assert.equal(fbRes, decodedBuf);
  assert.equal(closedCtx, true);

  // 2) 디코딩 완전 실패 -> onWarning 호출 + null 반환 (예외 미발생)
  const warnings = [];
  const envFail = {
    AudioContext: function FailingAudioContext() {
      return {
        async decodeAudioData() {
          throw new Error('decode failed');
        },
        async close() {},
      };
    },
  };
  const failRes = await extractClipAudioBuffer(webmFile, {
    env: envFail,
    onWarning(msg) {
      warnings.push(msg);
    },
  });
  assert.equal(failRes, null);
  assert.equal(warnings.length, 1);
});

test('exportProject MP4 정상 경로: 모든 VideoFrame·AudioData 즉시 close 및 mp4 Blob 반환', async () => {
  const mock = createMockWebCodecsEnv();
  const project = createEmptyProject({
    name: '봄 원어민 행사 홍보',
    brand: {
      intro: { enabled: true, duration: 0.2 },
      outro: { enabled: false },
    },
    clips: [],
    audioTracks: [
      {
        id: 'trk_bgm',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'bright-kids-marimba',
        start: 0,
        duration: 0.2,
        loop: false,
        volume: 0.5,
        muted: false,
      },
    ],
  });

  const progressEvents = [];
  const result = await exportProject(
    project,
    {
      getFile() { return null; },
      getMediaElement() { return null; },
      getLogoImage() { return null; },
    },
    {
      quality: '720p',
      fps: 10,
      env: mock.env,
      onProgress(evt) {
        progressEvents.push(evt);
      },
    }
  );

  assert.equal(result.format, 'mp4');
  assert.ok(result.blob instanceof Blob);
  assert.equal(result.blob.type, 'video/mp4');
  assert.ok(result.filename.endsWith('.mp4'));
  assert.equal(result.durationSec, 0.2);

  // 0.2s * 10fps = 2 frames
  assert.equal(mock.createdVideoFrames.length, 2);
  for (const frame of mock.createdVideoFrames) {
    assert.equal(frame.closed, true, '모든 VideoFrame이 close()되어야 합니다.');
  }

  assert.ok(mock.createdAudioData.length > 0, 'AudioData가 1개 이상 인코딩되어야 합니다.');
  for (const ad of mock.createdAudioData) {
    assert.equal(ad.closed, true, '모든 AudioData가 close()되어야 합니다.');
  }

  assert.equal(mock.createdVideoEncoders.length, 1);
  assert.equal(mock.createdVideoEncoders[0].flushed, true);
  assert.equal(mock.createdVideoEncoders[0].closed, true);

  assert.equal(mock.createdAudioEncoders.length, 1);
  assert.equal(mock.createdAudioEncoders[0].flushed, true);
  assert.equal(mock.createdAudioEncoders[0].closed, true);

  assert.equal(mock.createdMuxers.length, 1);
  assert.equal(mock.createdMuxers[0].finalized, true);
  assert.equal(mock.createdMuxers[0].videoChunks.length, 2);
  assert.ok(mock.createdMuxers[0].audioChunks.length > 0);
  assert.ok(progressEvents.some((e) => e.percent === 100));
});

test('exportProject 취소 경로: 5프레임 중 2프레임째 AbortSignal 취소 시 AbortError 및 모든 자원 close()', async () => {
  const mock = createMockWebCodecsEnv();
  const project = createEmptyProject({
    brand: {
      intro: { enabled: true, duration: 0.5 },
      outro: { enabled: false },
    },
    clips: [],
    audioTracks: [
      {
        id: 'trk_bgm',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'warm-piano',
        start: 0,
        duration: 0.5,
        loop: false,
        volume: 0.5,
        muted: false,
      },
    ],
  });

  const controller = new AbortController();

  await assert.rejects(
    () =>
      exportProject(
        project,
        {
          getFile() { return null; },
          getMediaElement() { return null; },
          getLogoImage() { return null; },
        },
        {
          quality: '720p',
          fps: 10, // 0.5s * 10fps = 5 frames
          env: mock.env,
          signal: controller.signal,
          onProgress(evt) {
            if (evt.stage === 'video' && evt.frame === 2) {
              controller.abort();
            }
          },
        }
      ),
    (err) => {
      assert.equal(err.name, 'AbortError');
      return true;
    }
  );

  // 2프레임까지만 생성되었고 모두 close()됨
  assert.equal(mock.createdVideoFrames.length, 2);
  for (const frame of mock.createdVideoFrames) {
    assert.equal(frame.closed, true, '취소 시 생성된 모든 VideoFrame이 close()되어야 합니다.');
  }

  // VideoEncoder와 AudioEncoder 모두 close()됨
  assert.equal(mock.createdVideoEncoders.length, 1);
  assert.equal(mock.createdVideoEncoders[0].closed, true, '취소 시 videoEncoder.close()가 호출되어야 합니다.');
  assert.equal(mock.createdAudioEncoders.length, 1);
  assert.equal(mock.createdAudioEncoders[0].closed, true, '취소 시 audioEncoder.close()가 호출되어야 합니다.');

  // 취소되었으므로 finalize()는 호출되지 않음
  assert.equal(mock.createdMuxers[0].finalized, false);
});

test('exportProject WebM 폴백 경로: WebCodecs 미지원 환경에서 MediaRecorder로 webm Blob 반환', async () => {
  const recorderInstances = [];

  class MockMediaRecorder {
    constructor(stream, opts) {
      this.stream = stream;
      this.mimeType = (opts && opts.mimeType) || 'video/webm';
      this.state = 'inactive';
      this.ondataavailable = null;
      this.onstop = null;
      this.onerror = null;
      recorderInstances.push(this);
    }
    static isTypeSupported(mime) {
      return mime === 'video/webm;codecs=vp9,opus';
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      if (this.state === 'inactive') return;
      this.state = 'inactive';
      if (this.ondataavailable) {
        this.ondataavailable({
          data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: this.mimeType }),
        });
      }
      if (this.onstop) {
        this.onstop();
      }
    }
  }

  const env = {
    MediaRecorder: MockMediaRecorder,
    Blob,
    document: {
      createElement(tag) {
        if (tag === 'canvas') return createMockCanvas2D(1280, 720);
        return {};
      },
    },
  };

  const project = createEmptyProject({
    name: '폴백 테스트',
    brand: {
      intro: { enabled: true, duration: 0.3 },
      outro: { enabled: false },
    },
    clips: [],
  });

  const res = await exportProject(
    project,
    {
      getFile() { return null; },
      getMediaElement() { return null; },
      getLogoImage() { return null; },
    },
    {
      quality: '720p',
      fps: 10,
      env,
    }
  );

  assert.equal(res.format, 'webm');
  assert.ok(res.blob instanceof Blob);
  assert.ok(res.blob.size > 0);
  assert.ok(res.filename.endsWith('.webm'));
  assert.equal(res.durationSec, 0.3);
  assert.equal(recorderInstances.length, 1);
  assert.equal(recorderInstances[0].mimeType, 'video/webm;codecs=vp9,opus');
});

test('exportThumbnailWebp: 1280x720 오프스크린 캔버스에 renderThumbnail 호출 후 webp Blob 생성', async () => {
  let createdCanvas = null;
  const env = {
    document: {
      createElement(tag) {
        if (tag === 'canvas') {
          createdCanvas = createMockCanvas2D(0, 0);
          return createdCanvas;
        }
        return {};
      },
    },
  };

  const thumb = await exportThumbnailWebp(
    { width: 1920, height: 1080 },
    {
      title: '원어민 봄 체험 행사',
      badge: '원어민 행사',
      env,
    }
  );

  assert.equal(thumb.width, 1280);
  assert.equal(thumb.height, 720);
  assert.equal(createdCanvas.width, 1280);
  assert.equal(createdCanvas.height, 720);
  assert.ok(thumb.blob instanceof Blob);
  assert.equal(thumb.blob.type, 'image/webp');
  assert.equal(createdCanvas._toBlobCalls[0].mimeType, 'image/webp');
  assert.equal(createdCanvas._toBlobCalls[0].quality, 0.88);
  assert.ok(thumb.dataUrl.startsWith('data:image/webp'));
});

test('extractClipAudioBuffer MP4Box+AudioDecoder 경로: PCM 추출 및 AudioData·AudioDecoder 즉시 close', async () => {
  const closedAudioData = [];
  let decoderClosed = false;

  class MockEncodedAudioChunk {
    constructor(init) {
      this.init = init;
    }
  }

  class MockAudioDecoder {
    constructor(init) {
      this._output = init.output;
      this._error = init.error;
      this.state = 'unconfigured';
    }
    static async isConfigSupported() {
      return { supported: true };
    }
    configure() {
      this.state = 'configured';
    }
    decode() {
      const ad = {
        format: 'f32-planar',
        sampleRate: 48000,
        numberOfFrames: 4,
        numberOfChannels: 2,
        closed: false,
        copyTo(dest, opts) {
          const val = opts && opts.planeIndex === 0 ? 0.25 : -0.25;
          dest.fill(val);
        },
        close() {
          this.closed = true;
          closedAudioData.push(this);
        },
      };
      this._output(ad);
    }
    async flush() {}
    close() {
      decoderClosed = true;
      this.state = 'closed';
    }
  }

  const mockMp4Box = {
    createFile() {
      const file = {
        onReady: null,
        onSamples: null,
        onError: null,
        getTrackById() { return null; },
        setExtractionOptions() {},
        releaseUsedSamples() {},
        start() {},
        appendBuffer() {
          file.onReady({
            videoTracks: [],
            audioTracks: [{ id: 2, codec: 'mp4a.40.2', timescale: 48000, nb_samples: 1, audio: { sample_rate: 48000, channel_count: 2 } }],
          });
        },
        flush() {
          file.onSamples(2, null, [
            { number: 0, cts: 0, duration: 1024, timescale: 48000, is_sync: true, data: new Uint8Array([1, 2]) },
          ]);
        },
      };
      return file;
    },
  };

  const mp4File = {
    name: 'clip.mp4',
    type: 'video/mp4',
    async arrayBuffer() {
      return new Uint8Array([0, 0, 0, 8, 102, 116, 121, 112]).buffer;
    },
  };

  const buf = await extractClipAudioBuffer(mp4File, {
    env: {
      MP4Box: mockMp4Box,
      AudioDecoder: MockAudioDecoder,
      EncodedAudioChunk: MockEncodedAudioChunk,
      OfflineAudioContext: createMockOfflineAudioContextCtor(),
    },
  });

  assert.ok(buf);
  assert.equal(buf.numberOfChannels, 2);
  assert.equal(buf.length, 4);
  assert.equal(buf.getChannelData(0)[0], 0.25);
  assert.equal(buf.getChannelData(1)[0], -0.25);
  assert.equal(closedAudioData.length, 1);
  assert.equal(closedAudioData[0].closed, true);
  assert.equal(decoderClosed, true);
});

test('exportProject 빈 타임라인 거부 및 MP4 VideoDecoder 취소 시 디코더·프레임 완전 정리', async () => {
  const emptyProject = createEmptyProject({
    brand: { intro: { enabled: false }, outro: { enabled: false } },
    clips: [],
  });
  await assert.rejects(
    () => exportProject(emptyProject, {}, { env: createMockWebCodecsEnv().env }),
    /먼저 추가해 주세요/
  );

  // MP4 클립 VideoDecoder 취소 시 decoder.close() 및 디코딩된 VideoFrame.close() 검증
  const decodedFrames = [];
  const createdVideoDecoders = [];

  class MockEncodedVideoChunk {
    constructor(init) {
      this.init = init;
    }
  }

  class MockVideoDecoder {
    constructor(init) {
      this._output = init.output;
      this.state = 'unconfigured';
      this.closed = false;
      createdVideoDecoders.push(this);
    }
    static async isConfigSupported() {
      return { supported: true };
    }
    configure() {
      this.state = 'configured';
    }
    decode(chunk) {
      const f = {
        timestamp: chunk.init.timestamp,
        duration: chunk.init.duration,
        codedWidth: 1280,
        codedHeight: 720,
        closed: false,
        close() {
          this.closed = true;
        },
      };
      decodedFrames.push(f);
      this._output(f);
    }
    async flush() {}
    close() {
      this.closed = true;
      this.state = 'closed';
    }
  }

  const mockMp4Box = {
    createFile() {
      const file = {
        onReady: null,
        onSamples: null,
        onError: null,
        getTrackById() { return null; },
        setExtractionOptions() {},
        releaseUsedSamples() {},
        start() {},
        appendBuffer() {
          file.onReady({
            videoTracks: [{ id: 1, codec: 'avc1.4d002a', timescale: 10, nb_samples: 5, video: { width: 1280, height: 720 } }],
            audioTracks: [],
          });
        },
        flush() {
          file.onSamples(1, null, [
            { number: 0, cts: 0, duration: 1, timescale: 10, is_sync: true, data: new Uint8Array([1]) },
            { number: 1, cts: 1, duration: 1, timescale: 10, is_sync: false, data: new Uint8Array([2]) },
            { number: 2, cts: 2, duration: 1, timescale: 10, is_sync: false, data: new Uint8Array([3]) },
            { number: 3, cts: 3, duration: 1, timescale: 10, is_sync: false, data: new Uint8Array([4]) },
            { number: 4, cts: 4, duration: 1, timescale: 10, is_sync: false, data: new Uint8Array([5]) },
          ]);
        },
      };
      return file;
    },
  };

  const mock = createMockWebCodecsEnv({
    envOverrides: {
      MP4Box: mockMp4Box,
      VideoDecoder: MockVideoDecoder,
      EncodedVideoChunk: MockEncodedVideoChunk,
    },
  });

  const clipProject = createEmptyProject({
    brand: { intro: { enabled: false }, outro: { enabled: false } },
    assets: [{ id: 'ast_v1', name: 'video.mp4', kind: 'video', width: 1280, height: 720 }],
    clips: [
      {
        id: 'clp_v1',
        assetId: 'ast_v1',
        kind: 'video',
        trimStart: 0,
        trimEnd: 0.5,
        duration: 0.5,
        speed: 1.0,
        muted: true,
      },
    ],
  });

  const ac = new AbortController();
  await assert.rejects(
    () =>
      exportProject(
        clipProject,
        {
          getFile() {
            return {
              name: 'video.mp4',
              type: 'video/mp4',
              async arrayBuffer() {
                return new Uint8Array([0, 0, 0, 8, 102, 116, 121, 112]).buffer;
              },
            };
          },
          getMediaElement() { return null; },
          getLogoImage() { return null; },
        },
        {
          quality: '720p',
          fps: 10,
          env: mock.env,
          signal: ac.signal,
          onProgress(evt) {
            if (evt.stage === 'video' && evt.frame === 2) {
              ac.abort();
            }
          },
        }
      ),
    (err) => err && err.name === 'AbortError'
  );

  assert.equal(createdVideoDecoders.length, 1);
  assert.equal(createdVideoDecoders[0].closed, true);
  assert.ok(decodedFrames.length > 0);
  for (const df of decodedFrames) {
    assert.equal(df.closed, true, '디코딩된 모든 VideoFrame이 취소 시 close()되어야 합니다.');
  }
  for (const ef of mock.createdVideoFrames) {
    assert.equal(ef.closed, true, '인코딩용 VideoFrame도 모두 close()되어야 합니다.');
  }
});

test('exportProject WebM 폴백 취소 경로: AbortSignal 시 recorder.stop() 호출 및 AbortError 발생', async () => {
  let stopCalled = false;

  class MockMediaRecorder {
    constructor(stream, opts) {
      this.stream = stream;
      this.mimeType = (opts && opts.mimeType) || 'video/webm';
      this.state = 'inactive';
      this.ondataavailable = null;
      this.onstop = null;
    }
    static isTypeSupported(mime) {
      return mime === 'video/webm';
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      stopCalled = true;
      this.state = 'inactive';
      if (this.onstop) this.onstop();
    }
  }

  const env = {
    MediaRecorder: MockMediaRecorder,
    Blob,
    document: {
      createElement(tag) {
        if (tag === 'canvas') return createMockCanvas2D(1280, 720);
        return {};
      },
    },
  };

  const project = createEmptyProject({
    brand: { intro: { enabled: true, duration: 0.5 }, outro: { enabled: false } },
    clips: [],
  });

  const ac = new AbortController();
  await assert.rejects(
    () =>
      exportProject(
        project,
        {
          getFile() { return null; },
          getMediaElement() { return null; },
          getLogoImage() { return null; },
        },
        {
          quality: '720p',
          fps: 10,
          env,
          signal: ac.signal,
          onProgress(evt) {
            if (evt.stage === 'video' && evt.frame === 2) {
              ac.abort();
            }
          },
        }
      ),
    (err) => err && err.name === 'AbortError'
  );

  assert.equal(stopCalled, true, 'WebM 취소 시 MediaRecorder.stop()이 호출되어야 합니다.');
});

test('회귀(Fix Round 1 - #1): 720p만 지원하고 1080p 미지원 환경에서 1080p 내보내기 시 WebM 자동 폴백', async () => {
  const probedConfigs = [];
  const recorderInstances = [];

  class MockMediaRecorder {
    constructor(stream, opts) {
      this.stream = stream;
      this.mimeType = (opts && opts.mimeType) || 'video/webm';
      this.state = 'inactive';
      this.ondataavailable = null;
      this.onstop = null;
      recorderInstances.push(this);
    }
    static isTypeSupported(mime) {
      return mime === 'video/webm;codecs=vp9,opus';
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      if (this.state === 'inactive') return;
      this.state = 'inactive';
      if (this.ondataavailable) {
        this.ondataavailable({
          data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: this.mimeType }),
        });
      }
      if (this.onstop) this.onstop();
    }
  }

  const mock = createMockWebCodecsEnv({
    videoConfigSupported(cfg) {
      probedConfigs.push({ codec: cfg.codec, width: cfg.width, height: cfg.height });
      // 720p 이하만 지원(avc1.42001f 상한 시뮬레이션), 1080p는 미지원
      const ok = cfg.width <= 1280 && cfg.height <= 720;
      return { supported: ok };
    },
    envOverrides: {
      MediaRecorder: MockMediaRecorder,
    },
  });

  const project = createEmptyProject({
    name: '1080p 폴백 테스트',
    brand: { intro: { enabled: true, duration: 0.2 }, outro: { enabled: false } },
    clips: [],
  });

  const res = await exportProject(
    project,
    { getFile() { return null; }, getMediaElement() { return null; }, getLogoImage() { return null; } },
    { quality: '1080p', fps: 10, env: mock.env }
  );

  assert.equal(res.format, 'webm');
  assert.ok(res.blob instanceof Blob);
  assert.equal(recorderInstances.length, 1);
  assert.equal(mock.createdVideoEncoders.length, 0, '1080p 미지원 시 VideoEncoder를 생성하지 않고 폴백해야 함');
  assert.ok(
    probedConfigs.some((c) => c.width === 1920 && c.height === 1080),
    '실제 출력 해상도(1920x1080)로 isConfigSupported를 재검증해야 함'
  );
  assert.ok(res.warnings.some((w) => /1920×1080|WebM/.test(w)));
});

test('회귀(Fix Round 1 - #2): 순차 MP4 디코더는 경계 타임스탬프(curTs + curDur === targetUs)에서 다음 프레임으로 전진', async () => {
  const renderedTimestamps = [];

  class MockEncodedVideoChunk {
    constructor(init) {
      this.init = init;
    }
  }

  class MockVideoDecoder {
    constructor(init) {
      this._output = init.output;
      this.state = 'unconfigured';
      this.decodedCount = 0;
    }
    static async isConfigSupported() {
      return { supported: true };
    }
    configure() {
      this.state = 'configured';
    }
    decode(chunk) {
      this.decodedCount += 1;
      const f = {
        timestamp: chunk.init.timestamp,
        duration: chunk.init.duration,
        codedWidth: 1280,
        codedHeight: 720,
        closed: false,
        close() {
          this.closed = true;
        },
      };
      this._output(f);
    }
    async flush() {}
    close() {
      this.state = 'closed';
    }
  }

  const mockMp4Box = {
    createFile() {
      const file = {
        onReady: null,
        onSamples: null,
        onError: null,
        getTrackById() { return null; },
        setExtractionOptions() {},
        releaseUsedSamples() {},
        start() {},
        appendBuffer() {
          file.onReady({
            videoTracks: [{ id: 1, codec: 'avc1.4d002a', timescale: 10, nb_samples: 3, video: { width: 1280, height: 720 } }],
            audioTracks: [],
          });
        },
        flush() {
          // 10fps 정확 경계: ts=0 dur=100000, ts=100000 dur=100000, ts=200000 dur=100000
          file.onSamples(1, null, [
            { number: 0, cts: 0, duration: 1, timescale: 10, is_sync: true, data: new Uint8Array([1]) },
            { number: 1, cts: 1, duration: 1, timescale: 10, is_sync: false, data: new Uint8Array([2]) },
            { number: 2, cts: 2, duration: 1, timescale: 10, is_sync: false, data: new Uint8Array([3]) },
          ]);
        },
      };
      return file;
    },
  };

  // canvas drawImage 호출 시 전달된 VideoFrame.timestamp를 기록해 경계 중복 여부 검증
  const mock = createMockWebCodecsEnv({
    envOverrides: {
      MP4Box: mockMp4Box,
      VideoDecoder: MockVideoDecoder,
      EncodedVideoChunk: MockEncodedVideoChunk,
      document: {
        createElement(tag) {
          if (tag !== 'canvas') return {};
          const c = createMockCanvas2D(1280, 720);
          const ctx = c.getContext('2d');
          const origDrawImage = ctx.drawImage.bind(ctx);
          ctx.drawImage = function (img, ...rest) {
            if (img && typeof img.timestamp === 'number') {
              renderedTimestamps.push(img.timestamp);
            }
            return origDrawImage(img, ...rest);
          };
          return c;
        },
      },
    },
  });

  const clipProject = createEmptyProject({
    brand: { intro: { enabled: false }, outro: { enabled: false } },
    assets: [{ id: 'ast_v1', name: 'boundary.mp4', kind: 'video', width: 1280, height: 720 }],
    clips: [
      {
        id: 'clp_v1',
        assetId: 'ast_v1',
        kind: 'video',
        trimStart: 0,
        trimEnd: 0.3,
        duration: 0.3,
        speed: 1.0,
        fitMode: 'contain',
        muted: true,
      },
    ],
  });

  const res = await exportProject(
    clipProject,
    {
      getFile() {
        return {
          name: 'boundary.mp4',
          type: 'video/mp4',
          async arrayBuffer() {
            return new Uint8Array([0, 0, 0, 8, 102, 116, 121, 112]).buffer;
          },
        };
      },
      getMediaElement() { return null; },
      getLogoImage() { return null; },
    },
    { quality: '720p', fps: 10, env: mock.env }
  );

  assert.equal(res.format, 'mp4');
  // 3개 출력 프레임이 각각 0us, 100000us, 200000us 프레임을 정확히 그려야 함 (경계 중복 없음)
  assert.deepEqual(renderedTimestamps, [0, 100000, 200000]);
});

test('회귀(Fix Round 1 - #3): File.arrayBuffer() 기반 MP4 디먹싱 시 불필요한 ArrayBuffer.slice 복사 없음', async () => {
  const originalBuf = new Uint8Array([0, 0, 0, 8, 102, 116, 121, 112]).buffer;
  let sliceCalls = 0;
  const origSlice = originalBuf.slice.bind(originalBuf);
  originalBuf.slice = function (...args) {
    sliceCalls += 1;
    return origSlice(...args);
  };

  let receivedBuf = null;
  const mockMp4Box = {
    createFile() {
      const file = {
        onReady: null,
        onSamples: null,
        onError: null,
        getTrackById() { return null; },
        setExtractionOptions() {},
        releaseUsedSamples() {},
        start() {},
        appendBuffer(buf) {
          receivedBuf = buf;
          file.onReady({ videoTracks: [{ id: 1, codec: 'avc1.4d002a', timescale: 90000 }], audioTracks: [] });
        },
        flush() {},
      };
      return file;
    },
  };

  class MockAudioDecoder {
    constructor() {}
    static async isConfigSupported() { return { supported: true }; }
    close() {}
  }
  class MockEncodedAudioChunk {}

  const mp4File = {
    name: 'large.mp4',
    type: 'video/mp4',
    async arrayBuffer() {
      return originalBuf;
    },
  };

  const res = await extractClipAudioBuffer(mp4File, {
    env: {
      MP4Box: mockMp4Box,
      AudioDecoder: MockAudioDecoder,
      EncodedAudioChunk: MockEncodedAudioChunk,
    },
  });

  assert.equal(res, null);
  assert.equal(receivedBuf, originalBuf, '내부 MP4Box 디먹싱은 독립 버퍼를 재사용해야 함');
  assert.equal(sliceCalls, 0, 'File.arrayBuffer() 결과에 대해 중복 slice() 복사가 발생하면 안 됨');
});

test('회귀(Fix Round 1 - #4): muxer.addVideoChunk 예외 시 에러 전파 및 인코더·프레임 close() 보장', async () => {
  const mock = createMockWebCodecsEnv();
  const OrigMuxer = mock.env.Mp4Muxer.Muxer;

  class FailingMuxer extends OrigMuxer {
    addVideoChunk() {
      throw new Error('muxer write failure');
    }
  }
  mock.env.Mp4Muxer.Muxer = FailingMuxer;

  const project = createEmptyProject({
    brand: { intro: { enabled: true, duration: 0.3 }, outro: { enabled: false } },
    clips: [],
    audioTracks: [
      {
        id: 'trk_bgm',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'bright-kids-marimba',
        start: 0,
        duration: 0.3,
        loop: false,
        volume: 0.5,
        muted: false,
      },
    ],
  });

  await assert.rejects(
    () =>
      exportProject(
        project,
        { getFile() { return null; }, getMediaElement() { return null; }, getLogoImage() { return null; } },
        { quality: '720p', fps: 10, env: mock.env }
      ),
    /muxer write failure/
  );

  assert.equal(mock.createdVideoFrames.length, 1, '첫 프레임 muxer 실패 시 즉시 중단되어야 함');
  assert.equal(mock.createdVideoFrames[0].closed, true);
  assert.equal(mock.createdVideoEncoders[0].closed, true);
  assert.equal(mock.createdAudioEncoders[0].closed, true);
  assert.equal(mock.createdMuxers[0].finalized, false);
});

test('encodeAudioBufferToWav & extractAudioWavFromAsset: RIFF PCM WAV 인코딩, 트림 슬라이스, 무음 폴백', async () => {
  const { encodeAudioBufferToWav, extractAudioWavFromAsset } = require('../../video-editor-export.js');
  const sr = 16000;
  const len = sr * 2; // 2초 스테레오
  const ch0 = new Float32Array(len);
  const ch1 = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    ch0[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.5;
    ch1[i] = Math.cos((2 * Math.PI * 440 * i) / sr) * 0.5;
  }
  const fakeBuf = {
    sampleRate: sr,
    numberOfChannels: 2,
    length: len,
    getChannelData: (c) => (c === 0 ? ch0 : ch1),
  };

  // 1) 전체 인코딩
  const fullWav = encodeAudioBufferToWav(fakeBuf);
  assert.equal(fullWav.sampleRate, sr);
  assert.equal(fullWav.numberOfChannels, 2);
  assert.equal(fullWav.duration, 2);
  assert.equal(fullWav.byteLength, 44 + len * 2 * 2);
  const dv = new DataView(fullWav.arrayBuffer);
  const header = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  const wave = String.fromCharCode(dv.getUint8(8), dv.getUint8(9), dv.getUint8(10), dv.getUint8(11));
  assert.equal(header, 'RIFF');
  assert.equal(wave, 'WAVE');
  assert.equal(dv.getUint16(22, true), 2);
  assert.equal(dv.getUint32(24, true), sr);
  assert.equal(dv.getUint16(34, true), 16);

  // 2) 트림 구간(0.5s ~ 1.5s -> 정확히 1.0초) 슬라이스 인코딩
  const trimmedWav = encodeAudioBufferToWav(fakeBuf, { trimStart: 0.5, trimEnd: 1.5, volume: 1.2 });
  assert.equal(trimmedWav.duration, 1);
  assert.equal(trimmedWav.byteLength, 44 + sr * 2 * 2);

  // 3) extractAudioWavFromAsset: 오디오 디코딩 성공 및 무음 영상 안전 폴백
  const mockAudioCtx = {
    async decodeAudioData() {
      return fakeBuf;
    },
  };
  const fakeFile = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'video/webm' });
  const okRes = await extractAudioWavFromAsset(fakeFile, { audioContext: mockAudioCtx, trimStart: 0, trimEnd: 0.5 });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.duration, 0.5);
  assert.ok(okRes.blob instanceof Blob);

  const emptyCtx = {
    async decodeAudioData() {
      throw new Error('no audio track');
    },
  };
  const silentRes = await extractAudioWavFromAsset(fakeFile, { audioContext: emptyCtx });
  assert.equal(silentRes.ok, false);
  assert.equal(silentRes.reason, 'no_audio');
  assert.equal(silentRes.blob, null);
});

test('captureVisualFrameImage: 원본 해상도 PNG / WebP 프레임 캡처', async () => {
  const { captureVisualFrameImage } = require('../../video-editor-export.js');
  const env = {
    document: {
      createElement(tag) {
        if (tag === 'canvas') return createMockCanvas2D(640, 360);
        return {};
      },
    },
  };
  const fakeVideo = { videoWidth: 1920, videoHeight: 1080 };
  const pngRes = await captureVisualFrameImage(fakeVideo, { format: 'png', env });
  assert.equal(pngRes.ext, 'png');
  assert.equal(pngRes.mimeType, 'image/png');
  assert.equal(pngRes.width, 1920);
  assert.equal(pngRes.height, 1080);
  assert.ok(pngRes.blob instanceof Blob);

  const webpRes = await captureVisualFrameImage(fakeVideo, { format: 'webp', width: 640, height: 360, env });
  assert.equal(webpRes.ext, 'webp');
  assert.equal(webpRes.width, 640);
  assert.equal(webpRes.height, 360);
});

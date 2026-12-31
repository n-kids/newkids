/**
 * 뉴키즈 홍보 동영상 편집기 — WebCodecs MP4 / MP4Box 디먹서 / MediaRecorder WebM 폴백 내보내기 엔진
 * GitHub Pages 정적 호스팅 호환 (COOP/COEP 불필요, SharedArrayBuffer 불필요, 순수 Vanilla JS)
 * UMD-lite: 브라우저 window.NKVideoExport / Node CommonJS 공용
 */
(function (root, factory) {
  'use strict';
  const stateApi =
    typeof module === 'object' && module.exports && typeof require === 'function'
      ? require('./video-editor-state.js')
      : root && root.NKVideoState;
  const renderApi =
    typeof module === 'object' && module.exports && typeof require === 'function'
      ? require('./video-editor-render.js')
      : root && root.NKVideoRender;
  const audioApi =
    typeof module === 'object' && module.exports && typeof require === 'function'
      ? require('./video-editor-audio.js')
      : root && root.NKVideoAudio;

  const api = factory(root, stateApi, renderApi, audioApi);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.NKVideoExport = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root, stateApi, renderApi, audioApi) {
  'use strict';

  if (!stateApi || !renderApi || !audioApi) {
    throw new Error(
      'NKVideoExport 모듈은 NKVideoState, NKVideoRender, NKVideoAudio가 먼저 로드되어야 합니다.'
    );
  }

  const { computeTimeline, setAspect } = stateApi;
  const { renderFrame, renderThumbnail } = renderApi;
  const { renderOfflineMix, DEFAULT_SAMPLE_RATE } = audioApi;

  const LIMITS = Object.freeze({
    MAX_WARN_DURATION_SEC: 300,
    MAX_WARN_FILE_BYTES: 500 * 1024 * 1024,
  });

  const VIDEO_CODEC_CANDIDATES = Object.freeze(['avc1.4d002a', 'avc1.42001f']);
  const AUDIO_CODEC_CANDIDATE = 'mp4a.40.2';
  const WEBM_MIME_CANDIDATES = Object.freeze([
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ]);
  const AUDIO_CHUNK_FRAMES = 4096;

  function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  function createAbortError(message) {
    const msg = message || '내보내기가 취소되었습니다.';
    if (typeof DOMException === 'function') {
      try {
        return new DOMException(msg, 'AbortError');
      } catch (_) {
        // 구형 환경 폴백
      }
    }
    const err = new Error(msg);
    err.name = 'AbortError';
    return err;
  }

  function isAbortError(err) {
    return Boolean(err && err.name === 'AbortError');
  }

  function throwIfAborted(signal) {
    if (signal && signal.aborted) {
      throw createAbortError();
    }
  }

  function safeClose(resource) {
    if (!resource || typeof resource.close !== 'function') return;
    try {
      if (resource.state === 'closed') return;
    } catch (_) {
      // state 접근 예외 무시
    }
    try {
      resource.close();
    } catch (_) {
      // 이미 닫힌 자원 예외 무시
    }
  }

  function warnSafely(onWarning, message) {
    if (typeof onWarning === 'function') {
      try {
        onWarning(message);
      } catch (_) {
        // 경고 콜백 오류 무시
      }
    }
  }

  function resolveEnv(env) {
    return env && typeof env === 'object' ? env : root || {};
  }

  function createOffscreenCanvas(width, height, env) {
    const e = resolveEnv(env);
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));

    if (typeof e.createCanvas === 'function') {
      const c = e.createCanvas(w, h);
      if (c) {
        c.width = w;
        c.height = h;
        return c;
      }
    }
    if (e.document && typeof e.document.createElement === 'function') {
      const c = e.document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }
    if (typeof e.OffscreenCanvas === 'function') {
      return new e.OffscreenCanvas(w, h);
    }
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }
    if (typeof OffscreenCanvas === 'function') {
      return new OffscreenCanvas(w, h);
    }
    throw new Error('오프스크린 캔버스를 생성할 수 없는 환경입니다.');
  }

  function buildExportFilename(project, format) {
    const rawName =
      project && typeof project.name === 'string' && project.name.trim()
        ? project.name.trim()
        : 'newkids-promo';
    const sanitized = rawName
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 60);
    const aspect =
      project && project.settings && project.settings.aspect === '9:16' ? '9x16' : '16x9';
    const ext = format === 'webm' ? 'webm' : 'mp4';
    return `${sanitized || 'newkids-promo'}_${aspect}.${ext}`;
  }

  function toFreshArrayBuffer(input) {
    if (input instanceof ArrayBuffer) {
      return input.slice(0);
    }
    if (ArrayBuffer.isView(input)) {
      return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
    }
    throw new Error('유효한 ArrayBuffer 데이터가 필요합니다.');
  }

  async function readFileAsArrayBuffer(assetFile) {
    if (!assetFile) return null;
    if (assetFile instanceof ArrayBuffer) {
      return assetFile.slice(0);
    }
    if (ArrayBuffer.isView(assetFile)) {
      return toFreshArrayBuffer(assetFile);
    }
    if (typeof assetFile.arrayBuffer === 'function') {
      const buf = await assetFile.arrayBuffer();
      if (buf instanceof ArrayBuffer) {
        return buf;
      }
      return toFreshArrayBuffer(buf);
    }
    return null;
  }

  async function probeVideoCodec(VideoEncoderCtor, config) {
    if (
      !VideoEncoderCtor ||
      (typeof VideoEncoderCtor !== 'function' && typeof VideoEncoderCtor !== 'object') ||
      typeof VideoEncoderCtor.isConfigSupported !== 'function'
    ) {
      return null;
    }
    for (let i = 0; i < VIDEO_CODEC_CANDIDATES.length; i += 1) {
      const codec = VIDEO_CODEC_CANDIDATES[i];
      try {
        const support = await VideoEncoderCtor.isConfigSupported({
          codec,
          width: config.width,
          height: config.height,
          bitrate: config.bitrate,
          framerate: config.framerate,
        });
        if (support && support.supported) {
          return codec;
        }
      } catch (_) {
        // 다음 코덱 후보로 계속 진행
      }
    }
    return null;
  }

  function isMp4OrMovBuffer(assetFile, arrayBuffer) {
    const name = assetFile && typeof assetFile.name === 'string' ? assetFile.name : '';
    const type = assetFile && typeof assetFile.type === 'string' ? assetFile.type.toLowerCase() : '';
    if (/\.(mp4|m4v|mov|m4a)$/i.test(name)) return true;
    if (type.includes('mp4') || type.includes('quicktime')) return true;

    if (arrayBuffer && arrayBuffer.byteLength >= 8) {
      const bytes = new Uint8Array(arrayBuffer, 4, 4);
      // ISO Base Media File Format 'ftyp' 시그니처 확인
      if (bytes[0] === 0x66 && bytes[1] === 0x74 && bytes[2] === 0x79 && bytes[3] === 0x70) {
        return true;
      }
    }
    return false;
  }

  /**
   * 브라우저 WebCodecs(H.264/AAC) 및 MediaRecorder(WebM) 지원 여부 프로빙
   * @param {object} [env]
   */
  async function detectCapabilities(env) {
    const e = resolveEnv(env);
    const VideoEncoderCtor = e.VideoEncoder;
    const AudioEncoderCtor = e.AudioEncoder;
    const MediaRecorderCtor = e.MediaRecorder;

    const videoCodec = await probeVideoCodec(VideoEncoderCtor, {
      width: 1280,
      height: 720,
      bitrate: 4_000_000,
      framerate: 30,
    });

    let audioCodec = null;
    if (
      AudioEncoderCtor &&
      (typeof AudioEncoderCtor === 'function' || typeof AudioEncoderCtor === 'object') &&
      typeof AudioEncoderCtor.isConfigSupported === 'function'
    ) {
      try {
        const support = await AudioEncoderCtor.isConfigSupported({
          codec: AUDIO_CODEC_CANDIDATE,
          sampleRate: DEFAULT_SAMPLE_RATE,
          numberOfChannels: 2,
          bitrate: 128_000,
        });
        if (support && support.supported) {
          audioCodec = AUDIO_CODEC_CANDIDATE;
        }
      } catch (_) {
        audioCodec = null;
      }
    }

    const webcodecs = Boolean(videoCodec);

    let mediaRecorder = false;
    let mediaRecorderMime = null;
    if (
      MediaRecorderCtor &&
      (typeof MediaRecorderCtor === 'function' || typeof MediaRecorderCtor === 'object')
    ) {
      if (typeof MediaRecorderCtor.isTypeSupported === 'function') {
        for (let i = 0; i < WEBM_MIME_CANDIDATES.length; i += 1) {
          const mime = WEBM_MIME_CANDIDATES[i];
          try {
            if (MediaRecorderCtor.isTypeSupported(mime)) {
              mediaRecorder = true;
              mediaRecorderMime = mime;
              break;
            }
          } catch (_) {
            // 다음 MIME 후보 확인
          }
        }
      } else {
        mediaRecorder = true;
        mediaRecorderMime = 'video/webm';
      }
    }

    let preferredFormat = 'none';
    if (webcodecs) {
      preferredFormat = 'mp4';
    } else if (mediaRecorder) {
      preferredFormat = 'webm';
    }

    return {
      webcodecs,
      videoCodec,
      audioCodec,
      mediaRecorder,
      mediaRecorderMime,
      preferredFormat,
    };
  }

  /**
   * 내보내기 전 프로젝트 검증 (0초 빈 타임라인 차단, 5분/500MB 초과 경고)
   * @param {object} project
   * @param {Map<string, number>|Record<string, number>} [assetSizesMap]
   */
  function validateExportProject(project, assetSizesMap) {
    const tl = computeTimeline(project);
    if (!tl || !Number.isFinite(tl.totalDuration) || tl.totalDuration <= 0) {
      return {
        ok: false,
        error: '내보낼 영상이나 사진(또는 인트로/아웃트로)을 먼저 추가해 주세요.',
        warnings: [],
      };
    }

    const warnings = [];
    if (tl.totalDuration > LIMITS.MAX_WARN_DURATION_SEC) {
      warnings.push(
        `총 영상 길이(${Math.round(tl.totalDuration)}초)가 권장 기준 5분(300초)을 초과합니다. 브라우저 내보내기 시간이 길어질 수 있습니다.`
      );
    }

    const assetsById = new Map();
    const assets = project && Array.isArray(project.assets) ? project.assets : [];
    for (let i = 0; i < assets.length; i += 1) {
      const a = assets[i];
      if (a && a.id) assetsById.set(a.id, a);
    }

    const sizeEntries = new Map();
    for (let i = 0; i < assets.length; i += 1) {
      const a = assets[i];
      if (!a || !a.id) continue;
      const bytes = Number(a.size || a.fileSize || a.bytes || 0);
      if (Number.isFinite(bytes) && bytes > 0) {
        sizeEntries.set(a.id, bytes);
      }
    }

    if (assetSizesMap instanceof Map) {
      assetSizesMap.forEach((bytes, assetId) => {
        const num = Number(bytes);
        if (Number.isFinite(num) && num > 0) {
          sizeEntries.set(assetId, num);
        }
      });
    } else if (assetSizesMap && typeof assetSizesMap === 'object') {
      const keys = Object.keys(assetSizesMap);
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i];
        const num = Number(assetSizesMap[key]);
        if (Number.isFinite(num) && num > 0) {
          sizeEntries.set(key, num);
        }
      }
    }

    sizeEntries.forEach((bytes, assetId) => {
      if (bytes > LIMITS.MAX_WARN_FILE_BYTES) {
        const asset = assetsById.get(assetId);
        const label = (asset && asset.name) || assetId;
        const sizeMb = Math.round(bytes / (1024 * 1024));
        warnings.push(
          `개별 파일 '${label}'(${sizeMb}MB)이 권장 기준 500MB를 초과합니다. 메모리 사용량이 높아질 수 있습니다.`
        );
      }
    });

    return {
      ok: true,
      warnings,
    };
  }

  function extractMp4BoxDescription(mp4boxfile, trackId, kind, env) {
    if (!mp4boxfile || typeof mp4boxfile.getTrackById !== 'function') return null;
    const trak = mp4boxfile.getTrackById(trackId);
    const entries =
      trak &&
      trak.mdia &&
      trak.mdia.minf &&
      trak.mdia.minf.stbl &&
      trak.mdia.minf.stbl.stsd &&
      trak.mdia.minf.stbl.stsd.entries;
    if (!Array.isArray(entries) || entries.length === 0) return null;

    const MP4BoxRef = (env && env.MP4Box) || (root && root.MP4Box);
    const DataStreamCtor =
      (MP4BoxRef && MP4BoxRef.DataStream) || (env && env.DataStream) || (root && root.DataStream);

    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!entry) continue;

      if (kind === 'video') {
        const box = entry.avcC || entry.hvcC || entry.vpcC || entry.av1C;
        if (box) {
          if (box.data instanceof Uint8Array) return box.data.slice(0);
          if (typeof box.write === 'function' && typeof DataStreamCtor === 'function') {
            const endian = DataStreamCtor.BIG_ENDIAN !== undefined ? DataStreamCtor.BIG_ENDIAN : false;
            const stream = new DataStreamCtor(undefined, 0, endian);
            box.write(stream);
            if (stream.buffer && stream.buffer.byteLength > 8) {
              return new Uint8Array(stream.buffer.slice(8));
            }
          }
        }
      } else if (kind === 'audio' && entry.esds) {
        const esd = entry.esds.esd;
        if (esd && Array.isArray(esd.descs)) {
          for (let d = 0; d < esd.descs.length; d += 1) {
            const decCfg = esd.descs[d];
            if (decCfg && Array.isArray(decCfg.descs)) {
              for (let s = 0; s < decCfg.descs.length; s += 1) {
                const decSpec = decCfg.descs[s];
                if (decSpec && decSpec.data) {
                  return decSpec.data instanceof Uint8Array
                    ? decSpec.data.slice(0)
                    : new Uint8Array(decSpec.data);
                }
              }
            }
          }
        }
        if (entry.esds.data) {
          return entry.esds.data instanceof Uint8Array
            ? entry.esds.data.slice(0)
            : new Uint8Array(entry.esds.data);
        }
      }
    }
    return null;
  }

  /**
   * MP4Box.js로 MP4/MOV 컨테이너의 비디오·오디오 트랙 및 샘플/디코더 description 추출
   * @param {ArrayBuffer|ArrayBufferView} arrayBuffer
   * @param {object} [options]
   */
  function demuxMp4WithMp4Box(arrayBuffer, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const e = resolveEnv(opts.env);
    const MP4BoxRef = opts.MP4Box || e.MP4Box || (root && root.MP4Box);

    return new Promise((resolve, reject) => {
      try {
        throwIfAborted(opts.signal);
      } catch (err) {
        reject(err);
        return;
      }

      if (!MP4BoxRef || typeof MP4BoxRef.createFile !== 'function') {
        reject(new Error('MP4Box 모듈을 사용할 수 없습니다.'));
        return;
      }

      let buf;
      try {
        buf =
          opts.reuseBuffer && arrayBuffer instanceof ArrayBuffer
            ? arrayBuffer
            : toFreshArrayBuffer(arrayBuffer);
      } catch (err) {
        reject(err);
        return;
      }

      const mp4boxfile = MP4BoxRef.createFile();
      let settled = false;
      let readyFired = false;
      let videoTrack = null;
      let audioTrack = null;
      const videoSamples = [];
      const audioSamples = [];

      function finishResolve() {
        if (settled) return;
        settled = true;
        resolve({
          videoTrack,
          audioTrack,
          videoSamples,
          audioSamples,
        });
      }

      function finishReject(err) {
        if (settled) return;
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err || 'MP4 디먹싱 오류')));
      }

      mp4boxfile.onError = function (err) {
        finishReject(err);
      };

      mp4boxfile.onReady = function (info) {
        readyFired = true;
        const rawVideo = info && Array.isArray(info.videoTracks) && info.videoTracks[0] ? info.videoTracks[0] : null;
        const rawAudio = info && Array.isArray(info.audioTracks) && info.audioTracks[0] ? info.audioTracks[0] : null;

        if (rawVideo) {
          const desc = extractMp4BoxDescription(mp4boxfile, rawVideo.id, 'video', e);
          videoTrack = Object.assign({}, rawVideo, {
            description: desc,
          });
          if (typeof mp4boxfile.setExtractionOptions === 'function') {
            mp4boxfile.setExtractionOptions(rawVideo.id, null, {
              nbSamples: Math.max(1000, rawVideo.nb_samples || 1000),
            });
          }
        }

        if (rawAudio) {
          const desc = extractMp4BoxDescription(mp4boxfile, rawAudio.id, 'audio', e);
          audioTrack = Object.assign({}, rawAudio, {
            description: desc,
          });
          if (typeof mp4boxfile.setExtractionOptions === 'function') {
            mp4boxfile.setExtractionOptions(rawAudio.id, null, {
              nbSamples: Math.max(1000, rawAudio.nb_samples || 1000),
            });
          }
        }

        if ((rawVideo || rawAudio) && typeof mp4boxfile.start === 'function') {
          mp4boxfile.start();
        }
      };

      mp4boxfile.onSamples = function (trackId, _user, samples) {
        if (!Array.isArray(samples) || samples.length === 0) return;
        const isVideo = videoTrack && trackId === videoTrack.id;
        const isAudio = audioTrack && trackId === audioTrack.id;
        if (!isVideo && !isAudio) return;

        const targetArr = isVideo ? videoSamples : audioSamples;
        const fallbackScale = isVideo
          ? (videoTrack && videoTrack.timescale) || 90000
          : (audioTrack && audioTrack.timescale) || DEFAULT_SAMPLE_RATE;

        for (let i = 0; i < samples.length; i += 1) {
          const s = samples[i];
          if (!s || !s.data) continue;
          const ts = Number.isFinite(s.timescale) && s.timescale > 0 ? s.timescale : fallbackScale;
          const cts = Number.isFinite(s.cts) ? s.cts : Number.isFinite(s.dts) ? s.dts : 0;
          const dur = Number.isFinite(s.duration) ? s.duration : 0;
          targetArr.push({
            number: s.number,
            cts,
            dts: Number.isFinite(s.dts) ? s.dts : cts,
            duration: dur,
            timescale: ts,
            timestampUs: Math.round((cts * 1_000_000) / ts),
            durationUs: Math.round((dur * 1_000_000) / ts),
            is_sync: Boolean(s.is_sync),
            data: s.data instanceof Uint8Array ? s.data : new Uint8Array(s.data),
          });
        }

        const last = samples[samples.length - 1];
        if (last && Number.isFinite(last.number) && typeof mp4boxfile.releaseUsedSamples === 'function') {
          try {
            mp4boxfile.releaseUsedSamples(trackId, last.number);
          } catch (_) {
            // 메모리 해제 실패 무시
          }
        }
      };

      try {
        buf.fileStart = 0;
        mp4boxfile.appendBuffer(buf);
        if (typeof mp4boxfile.flush === 'function') {
          mp4boxfile.flush();
        }
        Promise.resolve().then(() => {
          if (settled) return;
          if (!readyFired) {
            finishReject(new Error('MP4 헤더(moov)를 파싱할 수 없습니다.'));
            return;
          }
          finishResolve();
        });
      } catch (err) {
        finishReject(err);
      }
    });
  }

  function createFallbackAudioBufferObject(channels, length, sampleRate, channelArrays) {
    const data =
      channelArrays || Array.from({ length: channels }, () => new Float32Array(Math.max(1, length)));
    return {
      numberOfChannels: data.length,
      length: data[0].length,
      sampleRate,
      duration: data[0].length / sampleRate,
      getChannelData(ch) {
        return data[ch];
      },
      copyToChannel(src, ch) {
        data[ch].set(src);
      },
    };
  }

  function allocateAudioBuffer(channels, length, sampleRate, env) {
    const e = resolveEnv(env);
    const OfflineCtx = e.OfflineAudioContext || e.webkitOfflineAudioContext;
    if (typeof OfflineCtx === 'function') {
      try {
        const tmp = new OfflineCtx(channels, Math.max(1, length), sampleRate);
        if (tmp && typeof tmp.createBuffer === 'function') {
          return tmp.createBuffer(channels, Math.max(1, length), sampleRate);
        }
      } catch (_) {
        // 아래 폴백 진행
      }
    }
    return createFallbackAudioBufferObject(channels, length, sampleRate);
  }

  function extractPlanarChannelsFromAudioData(audioData) {
    const numFrames = audioData.numberOfFrames || 0;
    const numChannels = Math.max(1, audioData.numberOfChannels || 1);
    const channels = Array.from({ length: numChannels }, () => new Float32Array(numFrames));
    if (numFrames === 0) return channels;

    const format = audioData.format || 'f32-planar';

    // 우선 f32-planar 변환 복사 시도 (WebCodecs 스펙 표준)
    if (format === 'f32-planar') {
      for (let ch = 0; ch < numChannels; ch += 1) {
        audioData.copyTo(channels[ch], { planeIndex: ch, format: 'f32-planar' });
      }
      return channels;
    }

    if (format === 'f32') {
      const interleaved = new Float32Array(numFrames * numChannels);
      audioData.copyTo(interleaved, { planeIndex: 0, format: 'f32' });
      for (let i = 0; i < numFrames; i += 1) {
        for (let ch = 0; ch < numChannels; ch += 1) {
          channels[ch][i] = interleaved[i * numChannels + ch];
        }
      }
      return channels;
    }

    if (format === 's16-planar') {
      const tmp = new Int16Array(numFrames);
      for (let ch = 0; ch < numChannels; ch += 1) {
        audioData.copyTo(tmp, { planeIndex: ch });
        for (let i = 0; i < numFrames; i += 1) {
          channels[ch][i] = tmp[i] / 32768;
        }
      }
      return channels;
    }

    if (format === 's16') {
      const tmp = new Int16Array(numFrames * numChannels);
      audioData.copyTo(tmp, { planeIndex: 0 });
      for (let i = 0; i < numFrames; i += 1) {
        for (let ch = 0; ch < numChannels; ch += 1) {
          channels[ch][i] = tmp[i * numChannels + ch] / 32768;
        }
      }
      return channels;
    }

    // 그 외 포맷은 f32-planar 요청으로 시도
    for (let ch = 0; ch < numChannels; ch += 1) {
      audioData.copyTo(channels[ch], { planeIndex: ch, format: 'f32-planar' });
    }
    return channels;
  }

  async function decodeMp4AudioWithWebCodecs(arrayBuffer, options) {
    const opts = options || {};
    const e = resolveEnv(opts.env);
    const AudioDecoderCtor = e.AudioDecoder;
    const EncodedAudioChunkCtor = e.EncodedAudioChunk;
    const MP4BoxRef = opts.MP4Box || e.MP4Box || (root && root.MP4Box);

    if (
      typeof AudioDecoderCtor !== 'function' ||
      typeof EncodedAudioChunkCtor !== 'function' ||
      !MP4BoxRef ||
      typeof MP4BoxRef.createFile !== 'function'
    ) {
      return { handled: false, buffer: null };
    }

    const demux = await demuxMp4WithMp4Box(arrayBuffer, {
      env: e,
      MP4Box: MP4BoxRef,
      signal: opts.signal,
      reuseBuffer: true,
    });
    if (!demux.audioTrack || demux.audioSamples.length === 0) {
      // 무음 MP4 영상(오디오 트랙 없음)은 정상적으로 null 반환
      return { handled: Boolean(demux.videoTrack), buffer: null };
    }

    const track = demux.audioTrack;
    const sampleRate = (track.audio && track.audio.sample_rate) || track.timescale || DEFAULT_SAMPLE_RATE;
    const numberOfChannels = (track.audio && track.audio.channel_count) || 2;
    const config = {
      codec: track.codec || AUDIO_CODEC_CANDIDATE,
      sampleRate,
      numberOfChannels,
    };
    if (track.description && track.description.byteLength > 0) {
      config.description = track.description;
    }

    if (typeof AudioDecoderCtor.isConfigSupported === 'function') {
      const sup = await AudioDecoderCtor.isConfigSupported(config);
      if (!sup || !sup.supported) {
        return { handled: false, buffer: null };
      }
    }

    const decodedChunks = [];
    let outSampleRate = sampleRate;
    let outChannels = numberOfChannels;
    let decoderError = null;
    let decoder = null;

    try {
      decoder = new AudioDecoderCtor({
        output(audioData) {
          try {
            outSampleRate = audioData.sampleRate || outSampleRate;
            outChannels = Math.max(1, audioData.numberOfChannels || outChannels);
            decodedChunks.push(extractPlanarChannelsFromAudioData(audioData));
          } catch (err) {
            decoderError = err;
          } finally {
            safeClose(audioData);
          }
        },
        error(err) {
          decoderError = err;
        },
      });

      decoder.configure(config);

      for (let i = 0; i < demux.audioSamples.length; i += 1) {
        throwIfAborted(opts.signal);
        if (decoderError) throw decoderError;
        const s = demux.audioSamples[i];
        const chunk = new EncodedAudioChunkCtor({
          type: s.is_sync ? 'key' : 'delta',
          timestamp: s.timestampUs,
          duration: s.durationUs,
          data: s.data,
        });
        decoder.decode(chunk);
      }

      throwIfAborted(opts.signal);
      await decoder.flush();
      if (decoderError) throw decoderError;
    } finally {
      safeClose(decoder);
    }

    if (decodedChunks.length === 0) {
      return { handled: true, buffer: null };
    }

    let totalFrames = 0;
    for (let i = 0; i < decodedChunks.length; i += 1) {
      totalFrames += decodedChunks[i][0].length;
    }
    if (totalFrames === 0) {
      return { handled: true, buffer: null };
    }

    const outChannelCount = Math.max(1, Math.min(2, outChannels));
    const merged = Array.from({ length: outChannelCount }, () => new Float32Array(totalFrames));
    let offset = 0;
    for (let i = 0; i < decodedChunks.length; i += 1) {
      const chData = decodedChunks[i];
      const len = chData[0].length;
      for (let ch = 0; ch < outChannelCount; ch += 1) {
        const src = chData[Math.min(ch, chData.length - 1)];
        merged[ch].set(src, offset);
      }
      offset += len;
    }

    const audioBuffer = allocateAudioBuffer(outChannelCount, totalFrames, outSampleRate, e);
    for (let ch = 0; ch < outChannelCount; ch += 1) {
      if (typeof audioBuffer.copyToChannel === 'function') {
        audioBuffer.copyToChannel(merged[ch], ch);
      } else {
        audioBuffer.getChannelData(ch).set(merged[ch]);
      }
    }

    return { handled: true, buffer: audioBuffer };
  }

  /**
   * 클립/오디오 파일에서 AudioBuffer 추출
   * - MP4/MOV: mp4box.js + WebCodecs AudioDecoder 우선
   * - 실패 또는 비-MP4: AudioContext.decodeAudioData 폴백
   * - 모두 실패 시 경고 콜백 호출 후 null 반환(내보내기 중단하지 않음)
   * @param {File|Blob|ArrayBuffer|object} assetFile
   * @param {object} [options]
   * @returns {Promise<AudioBuffer|null>}
   */
  async function extractClipAudioBuffer(assetFile, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const e = resolveEnv(opts.env);
    throwIfAborted(opts.signal);

    if (!assetFile) return null;

    let arrayBuffer;
    try {
      arrayBuffer = await readFileAsArrayBuffer(assetFile);
    } catch (err) {
      warnSafely(
        opts.onWarning,
        `오디오 파일 읽기에 실패하여 건너뜁니다: ${err && err.message ? err.message : String(err)}`
      );
      return null;
    }
    if (!arrayBuffer || arrayBuffer.byteLength === 0) return null;

    // 1) MP4/MOV 우선 경로: mp4box.js + WebCodecs AudioDecoder
    if (isMp4OrMovBuffer(assetFile, arrayBuffer)) {
      try {
        const wcRes = await decodeMp4AudioWithWebCodecs(arrayBuffer, opts);
        if (wcRes.handled) {
          return wcRes.buffer;
        }
      } catch (err) {
        if (isAbortError(err)) throw err;
        // WebCodecs 추출 실패 시 decodeAudioData 폴백으로 진행
      }
    }

    throwIfAborted(opts.signal);

    // 2) AudioContext.decodeAudioData 폴백
    let createdCtx = null;
    const audioCtx = opts.audioContext || null;
    try {
      let ctx = audioCtx;
      if (!ctx) {
        const AudioCtxCtor = e.AudioContext || e.webkitAudioContext;
        if (typeof AudioCtxCtor === 'function') {
          ctx = new AudioCtxCtor();
          createdCtx = ctx;
        } else {
          const OfflineCtxCtor = e.OfflineAudioContext || e.webkitOfflineAudioContext;
          if (typeof OfflineCtxCtor === 'function') {
            ctx = new OfflineCtxCtor(2, 1, opts.sampleRate || DEFAULT_SAMPLE_RATE);
          }
        }
      }

      if (!ctx || typeof ctx.decodeAudioData !== 'function') {
        warnSafely(opts.onWarning, '이 환경에서는 오디오 디코딩(AudioContext.decodeAudioData)을 지원하지 않아 원본 소리를 건너뜁니다.');
        return null;
      }

      const decoded = await ctx.decodeAudioData(arrayBuffer);
      return decoded || null;
    } catch (err) {
      if (isAbortError(err)) throw err;
      warnSafely(
        opts.onWarning,
        `오디오 트랙을 디코딩할 수 없어 음소거 상태로 계속 진행합니다: ${
          err && err.message ? err.message : String(err)
        }`
      );
      return null;
    } finally {
      if (createdCtx && typeof createdCtx.close === 'function') {
        try {
          const p = createdCtx.close();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {
          // 임시 컨텍스트 정리 오류 무시
        }
      }
    }
  }

  /**
   * MP4Box + WebCodecs VideoDecoder 기반 순차 프레임 디코더 (브라우저 MP4 클립 고속 정확 디코딩)
   */
  async function createSequentialMp4VideoDecoder(assetFile, env, signal, openDecoders, openFrames) {
    const e = resolveEnv(env);
    const VideoDecoderCtor = e.VideoDecoder;
    const EncodedVideoChunkCtor = e.EncodedVideoChunk;
    const MP4BoxRef = e.MP4Box || (root && root.MP4Box);

    if (
      !assetFile ||
      typeof VideoDecoderCtor !== 'function' ||
      typeof EncodedVideoChunkCtor !== 'function' ||
      !MP4BoxRef ||
      typeof MP4BoxRef.createFile !== 'function'
    ) {
      return null;
    }

    let arrayBuffer;
    try {
      arrayBuffer = await readFileAsArrayBuffer(assetFile);
    } catch (_) {
      return null;
    }
    if (!arrayBuffer || !isMp4OrMovBuffer(assetFile, arrayBuffer)) {
      return null;
    }

    let demux;
    try {
      demux = await demuxMp4WithMp4Box(arrayBuffer, {
        env: e,
        MP4Box: MP4BoxRef,
        signal,
        reuseBuffer: true,
      });
    } catch (err) {
      if (isAbortError(err)) throw err;
      return null;
    }

    if (!demux.videoTrack || demux.videoSamples.length === 0) {
      return null;
    }

    const track = demux.videoTrack;
    const config = {
      codec: track.codec,
      codedWidth: (track.video && track.video.width) || track.track_width || undefined,
      codedHeight: (track.video && track.video.height) || track.track_height || undefined,
    };
    if (track.description && track.description.byteLength > 0) {
      config.description = track.description;
    }

    if (typeof VideoDecoderCtor.isConfigSupported === 'function') {
      try {
        const sup = await VideoDecoderCtor.isConfigSupported(config);
        if (!sup || !sup.supported) return null;
      } catch (_) {
        return null;
      }
    }

    const samples = demux.videoSamples;
    const decodedQueue = [];
    let currentFrame = null;
    let nextSampleIdx = 0;
    let flushed = false;
    let decoderError = null;
    let waiters = [];

    function notifyWaiters() {
      const list = waiters;
      waiters = [];
      for (let i = 0; i < list.length; i += 1) {
        list[i]();
      }
    }

    const decoder = new VideoDecoderCtor({
      output(frame) {
        openFrames.add(frame);
        decodedQueue.push(frame);
        notifyWaiters();
      },
      error(err) {
        decoderError = err;
        notifyWaiters();
      },
    });
    openDecoders.add(decoder);

    try {
      decoder.configure(config);
    } catch (_) {
      openDecoders.delete(decoder);
      safeClose(decoder);
      return null;
    }

    function releaseFrame(frame) {
      if (!frame) return;
      openFrames.delete(frame);
      safeClose(frame);
    }

    function waitForOutput() {
      if (decodedQueue.length > 0 || decoderError || flushed) {
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        waiters.push(resolve);
      });
    }

    async function getFrameAt(localTimeSec) {
      throwIfAborted(signal);
      if (decoderError) throw decoderError;

      const targetUs = Math.max(0, Math.round(localTimeSec * 1_000_000));

      // 트림 시작점이 0초 이후인 경우 targetUs 이전의 마지막 키프레임부터 디코딩 시작
      if (nextSampleIdx === 0 && targetUs > 0) {
        let keyIdx = 0;
        for (let i = 0; i < samples.length; i += 1) {
          if (samples[i].is_sync && samples[i].timestampUs <= targetUs) {
            keyIdx = i;
          }
        }
        nextSampleIdx = keyIdx;
      }

      while (true) {
        throwIfAborted(signal);
        if (decoderError) throw decoderError;

        // 큐에 있는 프레임 중 targetUs에 가장 가까운 최신 프레임으로 전진
        while (decodedQueue.length > 0) {
          const next = decodedQueue[0];
          const nextTs = Number.isFinite(next.timestamp) ? next.timestamp : 0;
          if (!currentFrame || nextTs <= targetUs) {
            decodedQueue.shift();
            if (currentFrame) releaseFrame(currentFrame);
            currentFrame = next;
          } else {
            return currentFrame;
          }
        }

        if (currentFrame) {
          const curTs = Number.isFinite(currentFrame.timestamp) ? currentFrame.timestamp : 0;
          const curDur = Number.isFinite(currentFrame.duration) && currentFrame.duration > 0 ? currentFrame.duration : 33333;
          if (curTs + curDur > targetUs) {
            return currentFrame;
          }
        }

        if (nextSampleIdx < samples.length) {
          const batchEnd = Math.min(samples.length, nextSampleIdx + 6);
          for (; nextSampleIdx < batchEnd; nextSampleIdx += 1) {
            const s = samples[nextSampleIdx];
            decoder.decode(
              new EncodedVideoChunkCtor({
                type: s.is_sync ? 'key' : 'delta',
                timestamp: s.timestampUs,
                duration: s.durationUs,
                data: s.data,
              })
            );
          }
          if (nextSampleIdx >= samples.length && !flushed) {
            flushed = true;
            await decoder.flush();
          } else if (decodedQueue.length === 0) {
            await Promise.race([
              waitForOutput(),
              new Promise((r) => setTimeout(r, 10)),
            ]);
          }
        } else {
          if (!flushed) {
            flushed = true;
            await decoder.flush();
          }
          if (decodedQueue.length > 0) {
            continue;
          }
          return currentFrame;
        }
      }
    }

    function close() {
      releaseFrame(currentFrame);
      currentFrame = null;
      while (decodedQueue.length > 0) {
        releaseFrame(decodedQueue.shift());
      }
      openDecoders.delete(decoder);
      safeClose(decoder);
      notifyWaiters();
    }

    return { getFrameAt, close };
  }

  /**
   * HTMLVideoElement 안전 시크 (폴백 및 WebM 경로)
   */
  function seekVideoElement(videoEl, targetTimeSec, fps, signal) {
    if (!videoEl || typeof videoEl !== 'object') return Promise.resolve();
    if (typeof videoEl.currentTime !== 'number' || typeof videoEl.addEventListener !== 'function') {
      return Promise.resolve();
    }
    const safeTarget = Math.max(0, Number.isFinite(targetTimeSec) ? targetTimeSec : 0);
    const tolerance = 1 / Math.max(10, (fps || 30) * 4);
    if (Math.abs(videoEl.currentTime - safeTarget) <= tolerance) {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(createAbortError());
        return;
      }

      let done = false;
      const timer = setTimeout(() => {
        cleanup();
        resolve();
      }, 1500);

      function cleanup() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (typeof videoEl.removeEventListener === 'function') {
          videoEl.removeEventListener('seeked', onSeeked);
        }
        if (signal && typeof signal.removeEventListener === 'function') {
          signal.removeEventListener('abort', onAbort);
        }
      }

      function onSeeked() {
        cleanup();
        resolve();
      }

      function onAbort() {
        cleanup();
        reject(createAbortError());
      }

      videoEl.addEventListener('seeked', onSeeked, { once: true });
      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      try {
        videoEl.currentTime = safeTarget;
      } catch (_) {
        cleanup();
        resolve();
      }
    });
  }

  function findSegmentAtTime(segments, timeSec) {
    if (!Array.isArray(segments) || segments.length === 0) return null;
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      const isLast = i === segments.length - 1;
      if (timeSec >= seg.start && (isLast ? timeSec <= seg.end : timeSec < seg.end)) {
        return seg;
      }
    }
    return segments[segments.length - 1];
  }

  function projectNeedsAudio(project) {
    const clips = project && Array.isArray(project.clips) ? project.clips : [];
    const hasClipAudio = clips.some(
      (c) => c && c.kind === 'video' && !c.muted && (c.volume === undefined || Number(c.volume) > 0)
    );
    const tracks = project && Array.isArray(project.audioTracks) ? project.audioTracks : [];
    const hasTrackAudio = tracks.some(
      (t) => t && !t.muted && (t.volume === undefined || Number(t.volume) > 0)
    );
    return hasClipAudio || hasTrackAudio;
  }

  function createAudioResolverBridge(mediaResolver, env, signal, warnings) {
    const cache = new Map();
    const onWarning = (msg) => {
      if (msg) warnings.push(msg);
    };

    async function resolveAudioBuffer(assetId) {
      if (!assetId) return null;
      if (cache.has(assetId)) return cache.get(assetId);

      let buf = null;
      if (mediaResolver && typeof mediaResolver.getAudioBuffer === 'function') {
        try {
          buf = await mediaResolver.getAudioBuffer(assetId);
        } catch (err) {
          if (isAbortError(err)) throw err;
          onWarning(`오디오 버퍼 조회 실패(${assetId}): ${err && err.message ? err.message : String(err)}`);
        }
      }

      if (!buf && mediaResolver && typeof mediaResolver.getFile === 'function') {
        const file = await mediaResolver.getFile(assetId);
        if (file) {
          buf = await extractClipAudioBuffer(file, {
            env,
            signal,
            onWarning,
          });
        }
      }

      cache.set(assetId, buf || null);
      return buf || null;
    }

    return {
      getClipAudioBuffer: resolveAudioBuffer,
      getTrackAudioBuffer: resolveAudioBuffer,
    };
  }

  function emitProgress(onProgress, payload) {
    if (typeof onProgress !== 'function') return;
    onProgress(payload);
  }

  /**
   * MP4 내보내기 경로 (WebCodecs VideoEncoder/AudioEncoder + mp4-muxer)
   */
  async function exportProjectMp4(renderProject, timeline, mediaResolver, caps, opts, warnings) {
    const e = resolveEnv(opts.env);
    const signal = opts.signal;
    const fps = renderProject.settings.fps;
    const width = renderProject.settings.width;
    const height = renderProject.settings.height;
    const durationSec = timeline.totalDuration;
    const totalFrames = Math.max(1, Math.ceil(durationSec * fps));

    const VideoEncoderCtor = e.VideoEncoder;
    const AudioEncoderCtor = e.AudioEncoder;
    const VideoFrameCtor = e.VideoFrame;
    const AudioDataCtor = e.AudioData;
    const Mp4MuxerRef = e.Mp4Muxer || (root && root.Mp4Muxer);
    const BlobCtor = e.Blob || Blob;

    if (typeof VideoEncoderCtor !== 'function' || typeof VideoFrameCtor !== 'function') {
      throw new Error('WebCodecs VideoEncoder / VideoFrame을 사용할 수 없습니다.');
    }
    if (!Mp4MuxerRef || typeof Mp4MuxerRef.Muxer !== 'function' || typeof Mp4MuxerRef.ArrayBufferTarget !== 'function') {
      throw new Error('Mp4Muxer 모듈을 사용할 수 없습니다.');
    }

    const openFrames = new Set();
    const openDecoders = new Set();
    const clipDecoders = new Map();
    let videoEncoder = null;
    let audioEncoder = null;
    let encoderError = null;

    const startWallMs = Date.now();

    try {
      throwIfAborted(signal);

      const canvas = createOffscreenCanvas(width, height, e);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('2D 캔버스 컨텍스트를 생성할 수 없습니다.');
      }

      // 전환 효과용 이전 세그먼트 마지막 프레임 스냅샷 캔버스
      const prevFrameCanvas = createOffscreenCanvas(width, height, e);
      const prevFrameCtx = prevFrameCanvas.getContext('2d');
      let lastSegmentId = null;
      let prevSnapshotSegmentId = null;

      // 1) 오프라인 오디오 믹싱 (48kHz 스테레오)
      emitProgress(opts.onProgress, {
        percent: 2,
        stage: 'audio',
        frame: 0,
        totalFrames,
        etaSec: null,
      });

      let mixedAudioBuffer = null;
      const OfflineCtxCtor = e.OfflineAudioContext || e.webkitOfflineAudioContext;
      const wantsAudio =
        Boolean(caps.audioCodec) &&
        typeof AudioEncoderCtor === 'function' &&
        typeof AudioDataCtor === 'function' &&
        typeof OfflineCtxCtor === 'function' &&
        projectNeedsAudio(renderProject);

      if (wantsAudio) {
        try {
          const audioSources = createAudioResolverBridge(mediaResolver, e, signal, warnings);
          mixedAudioBuffer = await renderOfflineMix(renderProject, audioSources, {
            sampleRate: DEFAULT_SAMPLE_RATE,
            OfflineAudioContextCtor: OfflineCtxCtor,
            onWarning(msg) {
              if (msg) warnings.push(msg);
            },
          });
        } catch (err) {
          if (isAbortError(err)) throw err;
          warnings.push(
            `오디오 믹싱 중 오류가 발생하여 무음 영상으로 내보냅니다: ${
              err && err.message ? err.message : String(err)
            }`
          );
          mixedAudioBuffer = null;
        }
      }

      throwIfAborted(signal);

      // 2) Muxer + VideoEncoder / AudioEncoder 초기화
      const hasAudioTrack = Boolean(mixedAudioBuffer && mixedAudioBuffer.length > 0);
      const audioChannels = hasAudioTrack ? Math.max(1, mixedAudioBuffer.numberOfChannels || 2) : 2;
      const audioSampleRate = hasAudioTrack
        ? mixedAudioBuffer.sampleRate || DEFAULT_SAMPLE_RATE
        : DEFAULT_SAMPLE_RATE;

      const target = new Mp4MuxerRef.ArrayBufferTarget();
      const muxerConfig = {
        target,
        video: {
          codec: 'avc',
          width,
          height,
        },
        fastStart: 'in-memory',
        firstTimestampBehavior: 'offset',
      };
      if (hasAudioTrack) {
        muxerConfig.audio = {
          codec: 'aac',
          numberOfChannels: audioChannels,
          sampleRate: audioSampleRate,
        };
      }
      const muxer = new Mp4MuxerRef.Muxer(muxerConfig);

      videoEncoder = new VideoEncoderCtor({
        output(chunk, meta) {
          try {
            muxer.addVideoChunk(chunk, meta);
          } catch (err) {
            encoderError = err;
          }
        },
        error(err) {
          encoderError = err;
        },
      });
      const videoBitrate = renderProject.settings.quality === '720p' ? 4_500_000 : 8_000_000;
      videoEncoder.configure({
        codec: caps.videoCodec,
        width,
        height,
        bitrate: videoBitrate,
        framerate: fps,
      });

      if (hasAudioTrack) {
        audioEncoder = new AudioEncoderCtor({
          output(chunk, meta) {
            try {
              muxer.addAudioChunk(chunk, meta);
            } catch (err) {
              encoderError = err;
            }
          },
          error(err) {
            encoderError = err;
          },
        });
        audioEncoder.configure({
          codec: caps.audioCodec,
          numberOfChannels: audioChannels,
          sampleRate: audioSampleRate,
          bitrate: 128_000,
        });
      }

      const clipsById = new Map();
      const clips = Array.isArray(renderProject.clips) ? renderProject.clips : [];
      for (let i = 0; i < clips.length; i += 1) {
        if (clips[i] && clips[i].id) clipsById.set(clips[i].id, clips[i]);
      }

      let activeDecodedFrame = null;
      let activeDecodedAssetId = null;

      const renderSources = {
        getMediaElement(assetId) {
          if (activeDecodedFrame && assetId === activeDecodedAssetId) {
            return activeDecodedFrame;
          }
          return mediaResolver && typeof mediaResolver.getMediaElement === 'function'
            ? mediaResolver.getMediaElement(assetId)
            : null;
        },
        getLogoImage() {
          return mediaResolver && typeof mediaResolver.getLogoImage === 'function'
            ? mediaResolver.getLogoImage()
            : null;
        },
        getPrevFrameCanvas(prevSegId) {
          return prevSegId && prevSegId === prevSnapshotSegmentId ? prevFrameCanvas : null;
        },
        createOffscreenCanvas(w, h) {
          return createOffscreenCanvas(w, h, e);
        },
      };

      // 3) 비디오 프레임 순차 렌더링 및 인코딩 루프
      const frameDurationUs = Math.round(1_000_000 / fps);
      const keyFrameInterval = Math.max(1, Math.round(fps * 2));

      for (let frameIdx = 0; frameIdx < totalFrames; frameIdx += 1) {
        throwIfAborted(signal);
        if (encoderError) throw encoderError;

        const timeSec = Math.min(durationSec, frameIdx / fps);
        const seg = findSegmentAtTime(timeline.segments, timeSec);

        // 세그먼트 전환 경계에서 직전 세그먼트의 마지막 렌더 결과를 스냅샷으로 보존
        if (seg && lastSegmentId && seg.id !== lastSegmentId) {
          if (prevFrameCtx && typeof prevFrameCtx.drawImage === 'function') {
            prevFrameCtx.clearRect(0, 0, width, height);
            prevFrameCtx.drawImage(canvas, 0, 0, width, height);
            prevSnapshotSegmentId = lastSegmentId;
          }
          // 이전 클립의 순차 디코더 즉시 정리
          if (clipDecoders.has(lastSegmentId)) {
            const oldDec = clipDecoders.get(lastSegmentId);
            if (oldDec && typeof oldDec.close === 'function') oldDec.close();
            clipDecoders.delete(lastSegmentId);
          }
        }
        if (seg) lastSegmentId = seg.id;

        activeDecodedFrame = null;
        activeDecodedAssetId = null;

        if (seg && seg.kind === 'clip') {
          const clip = clipsById.get(seg.clipId);
          if (clip && clip.kind === 'video') {
            const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
            const trimEnd = Number.isFinite(clip.trimEnd)
              ? clip.trimEnd
              : trimStart + (Number.isFinite(clip.duration) ? clip.duration : seg.duration);
            const localTime = clamp(trimStart + (timeSec - seg.start) * (seg.speed || 1), 0, trimEnd);

            let seqDecoder = clipDecoders.get(seg.id);
            if (seqDecoder === undefined) {
              const file =
                mediaResolver && typeof mediaResolver.getFile === 'function'
                  ? await mediaResolver.getFile(clip.assetId)
                  : null;
              seqDecoder = file
                ? await createSequentialMp4VideoDecoder(file, e, signal, openDecoders, openFrames)
                : null;
              clipDecoders.set(seg.id, seqDecoder);
            }

            if (seqDecoder) {
              try {
                const decoded = await seqDecoder.getFrameAt(localTime);
                if (decoded) {
                  activeDecodedFrame = decoded;
                  activeDecodedAssetId = clip.assetId;
                }
              } catch (err) {
                if (isAbortError(err)) throw err;
                seqDecoder.close();
                clipDecoders.set(seg.id, null);
              }
            }

            if (!activeDecodedFrame) {
              const el =
                mediaResolver && typeof mediaResolver.getMediaElement === 'function'
                  ? mediaResolver.getMediaElement(clip.assetId)
                  : null;
              await seekVideoElement(el, localTime, fps, signal);
            }
          }
        }

        throwIfAborted(signal);

        renderFrame(ctx, renderProject, timeSec, renderSources, {
          showOverlayHandles: false,
        });

        const timestampUs = Math.round((frameIdx * 1_000_000) / fps);
        const videoFrame = new VideoFrameCtor(canvas, {
          timestamp: timestampUs,
          duration: frameDurationUs,
        });
        openFrames.add(videoFrame);
        try {
          videoEncoder.encode(videoFrame, {
            keyFrame: frameIdx === 0 || frameIdx % keyFrameInterval === 0,
          });
        } finally {
          openFrames.delete(videoFrame);
          safeClose(videoFrame);
        }
        if (encoderError) throw encoderError;

        // 인코더 백프레셔 제어
        while (videoEncoder.encodeQueueSize > 8) {
          throwIfAborted(signal);
          if (encoderError) throw encoderError;
          await new Promise((r) => setTimeout(r, 4));
        }

        const completed = frameIdx + 1;
        const elapsedSec = (Date.now() - startWallMs) / 1000;
        const rate = completed > 0 ? elapsedSec / completed : 0;
        const etaSec = completed < totalFrames ? Math.max(0, Math.round(rate * (totalFrames - completed))) : 0;
        const percent = Math.min(88, Math.round(5 + (completed / totalFrames) * 83));

        emitProgress(opts.onProgress, {
          percent,
          stage: 'video',
          frame: completed,
          totalFrames,
          etaSec,
        });
      }

      // 모든 클립 순차 디코더 정리
      clipDecoders.forEach((dec) => {
        if (dec && typeof dec.close === 'function') dec.close();
      });
      clipDecoders.clear();

      // 4) 믹싱된 오디오 청크 단위 인코딩
      if (hasAudioTrack && audioEncoder) {
        throwIfAborted(signal);
        emitProgress(opts.onProgress, {
          percent: 90,
          stage: 'audio-encode',
          frame: totalFrames,
          totalFrames,
          etaSec: 1,
        });

        const totalAudioFrames = mixedAudioBuffer.length;
        const channelSlices = Array.from({ length: audioChannels }, (_, ch) =>
          mixedAudioBuffer.getChannelData(ch)
        );

        for (let offset = 0; offset < totalAudioFrames; offset += AUDIO_CHUNK_FRAMES) {
          throwIfAborted(signal);
          if (encoderError) throw encoderError;

          const count = Math.min(AUDIO_CHUNK_FRAMES, totalAudioFrames - offset);
          const planar = new Float32Array(count * audioChannels);
          for (let ch = 0; ch < audioChannels; ch += 1) {
            planar.set(channelSlices[ch].subarray(offset, offset + count), ch * count);
          }

          const timestampUs = Math.round((offset * 1_000_000) / audioSampleRate);
          const audioData = new AudioDataCtor({
            format: 'f32-planar',
            sampleRate: audioSampleRate,
            numberOfFrames: count,
            numberOfChannels: audioChannels,
            timestamp: timestampUs,
            data: planar,
          });
          openFrames.add(audioData);
          try {
            audioEncoder.encode(audioData);
          } finally {
            openFrames.delete(audioData);
            safeClose(audioData);
          }
          if (encoderError) throw encoderError;

          // 오디오 인코더 백프레셔 제어
          while (audioEncoder.encodeQueueSize > 16) {
            throwIfAborted(signal);
            if (encoderError) throw encoderError;
            await new Promise((r) => setTimeout(r, 4));
          }
        }
      }

      // 5) Flush 및 MP4 컨테이너 마무리
      throwIfAborted(signal);
      emitProgress(opts.onProgress, {
        percent: 95,
        stage: 'mux',
        frame: totalFrames,
        totalFrames,
        etaSec: 0,
      });

      await videoEncoder.flush();
      if (audioEncoder) {
        await audioEncoder.flush();
      }
      if (encoderError) throw encoderError;
      throwIfAborted(signal);

      muxer.finalize();
      const blob = new BlobCtor([target.buffer], { type: 'video/mp4' });
      const filename = buildExportFilename(renderProject, 'mp4');

      emitProgress(opts.onProgress, {
        percent: 100,
        stage: 'done',
        frame: totalFrames,
        totalFrames,
        etaSec: 0,
      });

      return {
        blob,
        format: 'mp4',
        filename,
        warnings,
        durationSec,
      };
    } finally {
      clipDecoders.forEach((dec) => {
        if (dec && typeof dec.close === 'function') {
          try {
            dec.close();
          } catch (_) {
            // 디코더 정리 오류 무시
          }
        }
      });
      clipDecoders.clear();

      openFrames.forEach((item) => safeClose(item));
      openFrames.clear();

      openDecoders.forEach((dec) => safeClose(dec));
      openDecoders.clear();

      safeClose(videoEncoder);
      safeClose(audioEncoder);
    }
  }

  /**
   * WebM 폴백 내보내기 경로 (Canvas captureStream + MediaRecorder)
   */
  async function exportProjectWebm(renderProject, timeline, mediaResolver, caps, opts, warnings) {
    const e = resolveEnv(opts.env);
    const signal = opts.signal;
    const fps = renderProject.settings.fps;
    const width = renderProject.settings.width;
    const height = renderProject.settings.height;
    const durationSec = timeline.totalDuration;
    const totalFrames = Math.max(1, Math.ceil(durationSec * fps));

    const MediaRecorderCtor = e.MediaRecorder;
    const BlobCtor = e.Blob || Blob;

    if (typeof MediaRecorderCtor !== 'function') {
      throw new Error('MediaRecorder를 사용할 수 없는 환경입니다.');
    }

    const canvas = createOffscreenCanvas(width, height, e);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D 캔버스 컨텍스트를 생성할 수 없습니다.');
    }
    if (typeof canvas.captureStream !== 'function') {
      throw new Error('이 브라우저는 canvas.captureStream을 지원하지 않습니다.');
    }

    const prevFrameCanvas = createOffscreenCanvas(width, height, e);
    const prevFrameCtx = prevFrameCanvas.getContext('2d');
    let lastSegmentId = null;
    let prevSnapshotSegmentId = null;

    let videoStream = null;
    let combinedStream = null;
    let audioCtx = null;
    let audioSrcNode = null;
    let recorder = null;
    let onAbort = null;

    const startWallMs = Date.now();
    // 테스트용 주입 env에서는 불필요한 실시간 대기를 생략하고, 실제 브라우저에서는 1000/fps 페이싱
    const frameIntervalMs =
      opts.frameIntervalMs !== undefined
        ? Math.max(0, Number(opts.frameIntervalMs) || 0)
        : opts.env && opts.env !== root
          ? 0
          : Math.round(1000 / fps);

    try {
      throwIfAborted(signal);

      videoStream = canvas.captureStream(fps);
      combinedStream = videoStream;

      // 가능하면 오디오 믹스 트랙을 MediaStreamDestination으로 결합
      const AudioCtxCtor = e.AudioContext || e.webkitAudioContext;
      const OfflineCtxCtor = e.OfflineAudioContext || e.webkitOfflineAudioContext;
      const MediaStreamCtor = e.MediaStream;

      if (
        typeof AudioCtxCtor === 'function' &&
        typeof OfflineCtxCtor === 'function' &&
        typeof MediaStreamCtor === 'function' &&
        projectNeedsAudio(renderProject)
      ) {
        try {
          const audioSources = createAudioResolverBridge(mediaResolver, e, signal, warnings);
          const mixed = await renderOfflineMix(renderProject, audioSources, {
            sampleRate: DEFAULT_SAMPLE_RATE,
            OfflineAudioContextCtor: OfflineCtxCtor,
            onWarning(msg) {
              if (msg) warnings.push(msg);
            },
          });

          if (mixed && mixed.length > 0) {
            audioCtx = new AudioCtxCtor();
            if (typeof audioCtx.createMediaStreamDestination === 'function') {
              const dest = audioCtx.createMediaStreamDestination();
              audioSrcNode = audioCtx.createBufferSource();
              audioSrcNode.buffer = mixed;
              audioSrcNode.connect(dest);
              const tracks = []
                .concat(
                  typeof videoStream.getVideoTracks === 'function' ? videoStream.getVideoTracks() : []
                )
                .concat(
                  dest.stream && typeof dest.stream.getAudioTracks === 'function'
                    ? dest.stream.getAudioTracks()
                    : []
                );
              combinedStream = new MediaStreamCtor(tracks);
            }
          }
        } catch (err) {
          if (isAbortError(err)) throw err;
          warnings.push(
            `WebM 오디오 합성에 실패하여 무음 WebM으로 내보냅니다: ${
              err && err.message ? err.message : String(err)
            }`
          );
        }
      }

      throwIfAborted(signal);

      const mimeType = caps.mediaRecorderMime || 'video/webm';
      const chunks = [];
      let recorderErr = null;

      recorder = new MediaRecorderCtor(combinedStream, mimeType ? { mimeType } : undefined);
      recorder.ondataavailable = function (ev) {
        if (ev && ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };
      recorder.onerror = function (ev) {
        recorderErr = (ev && ev.error) || new Error('MediaRecorder 녹화 중 오류가 발생했습니다.');
      };

      const stopPromise = new Promise((resolve, reject) => {
        recorder.onstop = function () {
          if (recorderErr) {
            reject(recorderErr);
          } else {
            resolve();
          }
        };
      });
      // 중단/예외로 stopPromise를 await하지 않고 빠져나갈 때 unhandledRejection 방지
      stopPromise.catch(() => {});

      onAbort = function () {
        if (recorder && recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch (_) {
            // 정지 예외 무시
          }
        }
      };
      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      const clipsById = new Map();
      const clips = Array.isArray(renderProject.clips) ? renderProject.clips : [];
      for (let i = 0; i < clips.length; i += 1) {
        if (clips[i] && clips[i].id) clipsById.set(clips[i].id, clips[i]);
      }

      const renderSources = {
        getMediaElement(assetId) {
          return mediaResolver && typeof mediaResolver.getMediaElement === 'function'
            ? mediaResolver.getMediaElement(assetId)
            : null;
        },
        getLogoImage() {
          return mediaResolver && typeof mediaResolver.getLogoImage === 'function'
            ? mediaResolver.getLogoImage()
            : null;
        },
        getPrevFrameCanvas(prevSegId) {
          return prevSegId && prevSegId === prevSnapshotSegmentId ? prevFrameCanvas : null;
        },
        createOffscreenCanvas(w, h) {
          return createOffscreenCanvas(w, h, e);
        },
      };

      if (audioSrcNode && audioCtx && audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        try {
          await audioCtx.resume();
        } catch (_) {
          // resume 실패 무시
        }
      }
      throwIfAborted(signal);
      recorder.start();
      if (audioSrcNode && typeof audioSrcNode.start === 'function') {
        audioSrcNode.start(0);
      }

      const videoTrack =
        typeof videoStream.getVideoTracks === 'function' ? videoStream.getVideoTracks()[0] : null;
      const loopStartMs = Date.now();

      for (let frameIdx = 0; frameIdx < totalFrames; frameIdx += 1) {
        throwIfAborted(signal);
        if (recorderErr) throw recorderErr;

        const timeSec = Math.min(durationSec, frameIdx / fps);
        const seg = findSegmentAtTime(timeline.segments, timeSec);

        if (seg && lastSegmentId && seg.id !== lastSegmentId) {
          if (prevFrameCtx && typeof prevFrameCtx.drawImage === 'function') {
            prevFrameCtx.clearRect(0, 0, width, height);
            prevFrameCtx.drawImage(canvas, 0, 0, width, height);
            prevSnapshotSegmentId = lastSegmentId;
          }
        }
        if (seg) lastSegmentId = seg.id;

        if (seg && seg.kind === 'clip') {
          const clip = clipsById.get(seg.clipId);
          if (clip && clip.kind === 'video') {
            const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
            const trimEnd = Number.isFinite(clip.trimEnd)
              ? clip.trimEnd
              : trimStart + (Number.isFinite(clip.duration) ? clip.duration : seg.duration);
            const localTime = clamp(trimStart + (timeSec - seg.start) * (seg.speed || 1), 0, trimEnd);
            const el = renderSources.getMediaElement(clip.assetId);
            await seekVideoElement(el, localTime, fps, signal);
          }
        }

        throwIfAborted(signal);

        renderFrame(ctx, renderProject, timeSec, renderSources, {
          showOverlayHandles: false,
        });

        if (videoTrack && typeof videoTrack.requestFrame === 'function') {
          videoTrack.requestFrame();
        }

        const completed = frameIdx + 1;
        const elapsedSec = (Date.now() - startWallMs) / 1000;
        const rate = completed > 0 ? elapsedSec / completed : 0;
        const etaSec = completed < totalFrames ? Math.max(0, Math.round(rate * (totalFrames - completed))) : 0;
        const percent = Math.min(94, Math.round(5 + (completed / totalFrames) * 89));

        emitProgress(opts.onProgress, {
          percent,
          stage: 'video',
          frame: completed,
          totalFrames,
          etaSec,
        });

        if (frameIntervalMs > 0) {
          const targetElapsed = completed * frameIntervalMs;
          const remainingMs = targetElapsed - (Date.now() - loopStartMs);
          if (remainingMs > 0) {
            await new Promise((r) => setTimeout(r, remainingMs));
          }
        }
      }

      throwIfAborted(signal);

      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      await stopPromise;
      throwIfAborted(signal);

      const blob = new BlobCtor(chunks, { type: mimeType });
      const filename = buildExportFilename(renderProject, 'webm');

      emitProgress(opts.onProgress, {
        percent: 100,
        stage: 'done',
        frame: totalFrames,
        totalFrames,
        etaSec: 0,
      });

      return {
        blob,
        format: 'webm',
        filename,
        warnings,
        durationSec,
      };
    } finally {
      if (signal && onAbort && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch (_) {
          // 정지 오류 무시
        }
      }
      if (audioSrcNode) {
        try {
          if (typeof audioSrcNode.stop === 'function') audioSrcNode.stop(0);
          if (typeof audioSrcNode.disconnect === 'function') audioSrcNode.disconnect();
        } catch (_) {
          // 오디오 노드 정리 무시
        }
      }
      if (audioCtx && typeof audioCtx.close === 'function') {
        try {
          const p = audioCtx.close();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {
          // AudioContext 종료 무시
        }
      }
      const stopTracks = (stream) => {
        if (!stream || typeof stream.getTracks !== 'function') return;
        const tracks = stream.getTracks();
        for (let i = 0; i < tracks.length; i += 1) {
          try {
            if (tracks[i] && typeof tracks[i].stop === 'function') tracks[i].stop();
          } catch (_) {
            // 트랙 정지 무시
          }
        }
      };
      stopTracks(combinedStream);
      if (videoStream !== combinedStream) stopTracks(videoStream);
    }
  }

  /**
   * 프로젝트 전체 내보내기 (WebCodecs MP4 우선, 미지원 시 MediaRecorder WebM 자동 폴백)
   * @param {object} project
   * @param {object} mediaResolver
   * @param {object} [options]
   */
  async function exportProject(project, mediaResolver, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const e = resolveEnv(opts.env);

    const validation = validateExportProject(project, opts.assetSizesMap);
    if (!validation.ok) {
      throw new Error(validation.error);
    }
    const warnings = validation.warnings.slice();

    throwIfAborted(opts.signal);

    const quality = opts.quality || (project && project.settings && project.settings.quality) || '1080p';
    const rawFps = Number(opts.fps || (project && project.settings && project.settings.fps) || 30);
    const fps = Number.isFinite(rawFps) && rawFps > 0 ? clamp(Math.round(rawFps), 1, 60) : 30;
    const aspect = (project && project.settings && project.settings.aspect) || '16:9';

    const renderProject = setAspect(project, aspect, quality);
    renderProject.settings.fps = fps;

    const timeline = computeTimeline(renderProject);
    const caps = await detectCapabilities(e);
    const Mp4MuxerRef = e.Mp4Muxer || (root && root.Mp4Muxer);
    const hasMp4Runtime =
      caps.preferredFormat === 'mp4' &&
      typeof e.VideoFrame === 'function' &&
      Mp4MuxerRef &&
      typeof Mp4MuxerRef.Muxer === 'function' &&
      typeof Mp4MuxerRef.ArrayBufferTarget === 'function';

    let targetVideoCodec = null;
    if (hasMp4Runtime) {
      const targetBitrate = renderProject.settings.quality === '720p' ? 4_500_000 : 8_000_000;
      targetVideoCodec = await probeVideoCodec(e.VideoEncoder, {
        width: renderProject.settings.width,
        height: renderProject.settings.height,
        bitrate: targetBitrate,
        framerate: fps,
      });
    }

    if (hasMp4Runtime && targetVideoCodec) {
      const effectiveCaps = Object.assign({}, caps, { videoCodec: targetVideoCodec });
      return exportProjectMp4(renderProject, timeline, mediaResolver || {}, effectiveCaps, opts, warnings);
    }

    if (caps.mediaRecorder) {
      if (caps.preferredFormat === 'mp4' && !hasMp4Runtime) {
        warnings.push('MP4 먹서(mp4-muxer)를 찾을 수 없어 WebM(MediaRecorder) 형식으로 폴백합니다.');
      } else if (hasMp4Runtime && !targetVideoCodec) {
        warnings.push(
          `현재 브라우저 WebCodecs 인코더가 출력 해상도(${renderProject.settings.width}×${renderProject.settings.height})를 지원하지 않아 WebM(MediaRecorder) 형식으로 폴백합니다.`
        );
      }
      return exportProjectWebm(renderProject, timeline, mediaResolver || {}, caps, opts, warnings);
    }

    if (hasMp4Runtime && !targetVideoCodec) {
      throw new Error(
        `현재 출력 해상도(${renderProject.settings.width}×${renderProject.settings.height})를 지원하는 동영상 인코더가 없습니다.`
      );
    }

    throw new Error('이 브라우저는 동영상 내보내기(WebCodecs 및 MediaRecorder)를 지원하지 않습니다.');
  }

  async function blobToDataUrl(blob, mimeType) {
    if (typeof FileReader === 'function') {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('Blob DataURL 변환 실패'));
        reader.readAsDataURL(blob);
      });
    }
    const buf = await blob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (typeof Buffer === 'function') {
      return `data:${mimeType};base64,${Buffer.from(bytes).toString('base64')}`;
    }
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return `data:${mimeType};base64,${btoa(binary)}`;
  }

  /**
   * 1280×720 대표 썸네일 합성 및 image/webp(0.88) Blob 생성
   * @param {CanvasImageSource|null} sourceImageOrVideo
   * @param {object} [options]
   */
  async function exportThumbnailWebp(sourceImageOrVideo, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const width = 1280;
    const height = 720;
    const mimeType = 'image/webp';
    const quality = 0.88;

    const canvas = createOffscreenCanvas(width, height, opts.env);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('썸네일 2D 캔버스 컨텍스트를 생성할 수 없습니다.');
    }

    renderThumbnail(ctx, sourceImageOrVideo, Object.assign({}, opts, { width, height }));

    let blob = null;
    if (typeof canvas.toBlob === 'function') {
      blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else reject(new Error('썸네일 WebP Blob 생성에 실패했습니다.'));
          },
          mimeType,
          quality
        );
      });
    } else if (typeof canvas.convertToBlob === 'function') {
      blob = await canvas.convertToBlob({ type: mimeType, quality });
    } else {
      throw new Error('캔버스에서 WebP Blob을 추출할 수 없습니다.');
    }

    let dataUrl = '';
    if (typeof canvas.toDataURL === 'function') {
      dataUrl = canvas.toDataURL(mimeType, quality);
    } else {
      dataUrl = await blobToDataUrl(blob, mimeType);
    }

    return {
      blob,
      dataUrl,
      width,
      height,
    };
  }

  /**
   * AudioBuffer(또는 getChannelData 호환 객체)를 표준 16-bit PCM RIFF WAV로 인코딩
   * @param {AudioBuffer|{sampleRate:number,numberOfChannels:number,length:number,getChannelData:function}} audioBuffer
   * @param {{ trimStart?: number, trimEnd?: number, volume?: number }} [options]
   */
  function encodeAudioBufferToWav(audioBuffer, options) {
    if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') {
      throw new Error('WAV로 변환할 유효한 오디오 버퍼가 없습니다.');
    }
    const opts = options && typeof options === 'object' ? options : {};
    const sampleRate = Math.max(8000, Math.round(Number(audioBuffer.sampleRate) || DEFAULT_SAMPLE_RATE));
    const numChannels = Math.min(2, Math.max(1, Math.round(Number(audioBuffer.numberOfChannels) || 1)));
    const totalLength = Math.max(0, Math.floor(Number(audioBuffer.length) || 0));
    if (totalLength <= 0) {
      throw new Error('변환할 오디오 샘플이 비어 있습니다.');
    }

    const rawStartSec = Number.isFinite(opts.trimStart) ? Math.max(0, opts.trimStart) : 0;
    const rawEndSec = Number.isFinite(opts.trimEnd) && opts.trimEnd > 0 ? opts.trimEnd : totalLength / sampleRate;
    const startSample = Math.min(totalLength - 1, Math.max(0, Math.floor(rawStartSec * sampleRate)));
    const endSample = Math.min(totalLength, Math.max(startSample + 1, Math.ceil(rawEndSec * sampleRate)));
    const frameCount = Math.max(1, endSample - startSample);
    const gain = Number.isFinite(opts.volume) ? Math.max(0, Math.min(2, opts.volume)) : 1.0;

    const channels = [];
    for (let ch = 0; ch < numChannels; ch += 1) {
      channels.push(audioBuffer.getChannelData(ch));
    }

    const bytesPerSample = 2;
    const blockAlign = numChannels * bytesPerSample;
    const byteRate = sampleRate * blockAlign;
    const dataSize = frameCount * blockAlign;
    const arrayBuffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(arrayBuffer);

    function writeAscii(offset, text) {
      for (let i = 0; i < text.length; i += 1) {
        view.setUint8(offset + i, text.charCodeAt(i));
      }
    }

    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM fmt chunk size
    view.setUint16(20, 1, true); // PCM linear format
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true); // 16-bit
    writeAscii(36, 'data');
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (let i = 0; i < frameCount; i += 1) {
      const srcIdx = startSample + i;
      for (let ch = 0; ch < numChannels; ch += 1) {
        const raw = (channels[ch][srcIdx] || 0) * gain;
        const clamped = raw > 1 ? 1 : raw < -1 ? -1 : raw;
        const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
        view.setInt16(offset, int16, true);
        offset += 2;
      }
    }

    const blob = typeof Blob === 'function' ? new Blob([arrayBuffer], { type: 'audio/wav' }) : null;
    return {
      blob,
      arrayBuffer,
      sampleRate,
      numberOfChannels: numChannels,
      duration: Math.round((frameCount / sampleRate) * 1000) / 1000,
      byteLength: arrayBuffer.byteLength,
    };
  }

  /**
   * 원본 영상(또는 오디오) 파일에서 오디오 트랙을 디코딩해 WAV Blob으로 추출
   * - trimStart / trimEnd가 주어지면 해당 구간만 정확히 잘라내어 WAV 생성
   * - 오디오 트랙이 없는 무음 영상이면 예외 없이 { ok: false, reason: 'no_audio', blob: null } 반환
   */
  async function extractAudioWavFromAsset(assetFile, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const buf = await extractClipAudioBuffer(assetFile, opts);
    if (!buf || !buf.length || buf.length <= 0) {
      return {
        ok: false,
        reason: 'no_audio',
        blob: null,
        arrayBuffer: null,
        duration: 0,
        sampleRate: 0,
        numberOfChannels: 0,
        byteLength: 0,
      };
    }
    const encoded = encodeAudioBufferToWav(buf, {
      trimStart: opts.trimStart,
      trimEnd: opts.trimEnd,
      volume: opts.volume,
    });
    return Object.assign({ ok: true, reason: null }, encoded);
  }

  /**
   * 원본 영상/사진 엘리먼트 또는 편집 프리뷰 캔버스에서 현재 시점 프레임 이미지를 PNG/WebP Blob으로 추출
   * @param {HTMLVideoElement|HTMLImageElement|HTMLCanvasElement|object} source
   * @param {{ format?: 'png'|'webp', quality?: number, width?: number, height?: number, env?: object }} [options]
   */
  async function captureVisualFrameImage(source, options) {
    if (!source) {
      throw new Error('캡처할 영상 또는 이미지 소스가 없습니다.');
    }
    const opts = options && typeof options === 'object' ? options : {};
    const srcW =
      (Number.isFinite(source.videoWidth) && source.videoWidth > 0 && source.videoWidth) ||
      (Number.isFinite(source.naturalWidth) && source.naturalWidth > 0 && source.naturalWidth) ||
      (Number.isFinite(source.width) && source.width > 0 && source.width) ||
      0;
    const srcH =
      (Number.isFinite(source.videoHeight) && source.videoHeight > 0 && source.videoHeight) ||
      (Number.isFinite(source.naturalHeight) && source.naturalHeight > 0 && source.naturalHeight) ||
      (Number.isFinite(source.height) && source.height > 0 && source.height) ||
      0;
    const width = Math.max(1, Math.round(Number.isFinite(opts.width) && opts.width > 0 ? opts.width : srcW));
    const height = Math.max(1, Math.round(Number.isFinite(opts.height) && opts.height > 0 ? opts.height : srcH));
    if (width <= 1 || height <= 1) {
      throw new Error('원본 프레임 해상도를 확인할 수 없습니다. 영상이 로드된 뒤 다시 시도해 주세요.');
    }

    const fmt = opts.format === 'webp' ? 'webp' : 'png';
    const mimeType = fmt === 'webp' ? 'image/webp' : 'image/png';
    const quality = fmt === 'webp' ? (Number.isFinite(opts.quality) ? opts.quality : 0.92) : undefined;

    const canvas = createOffscreenCanvas(width, height, opts.env);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('프레임 캡처용 2D 캔버스 컨텍스트를 생성할 수 없습니다.');
    }
    ctx.drawImage(source, 0, 0, width, height);

    let blob = null;
    if (typeof canvas.toBlob === 'function') {
      blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else reject(new Error('프레임 이미지 생성에 실패했습니다.'));
          },
          mimeType,
          quality
        );
      });
    } else if (typeof canvas.convertToBlob === 'function') {
      blob = await canvas.convertToBlob(quality !== undefined ? { type: mimeType, quality } : { type: mimeType });
    } else {
      throw new Error('캔버스에서 이미지 Blob을 추출할 수 없습니다.');
    }

    return {
      blob,
      mimeType,
      ext: fmt,
      width,
      height,
    };
  }

  return {
    LIMITS,
    detectCapabilities,
    validateExportProject,
    demuxMp4WithMp4Box,
    extractClipAudioBuffer,
    encodeAudioBufferToWav,
    extractAudioWavFromAsset,
    captureVisualFrameImage,
    exportProject,
    exportThumbnailWebp,
  };
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const stateApi = require('../../video-editor-state.js');
const subApi = require('../../video-editor-subtitles.js');

const { createEmptyProject, BRAND_TEMPLATES } = stateApi;
const {
  SUBTITLE_PRESETS,
  SUBTITLE_PRESET_LIST,
  STYLE_KEYS,
  SUBTITLE_ANIMATIONS,
  SUBTITLE_OUT_ANIMATIONS,
  applySubtitlePreset,
  applyStyleToAllSubtitles,
  splitSubtitle,
  duplicateSubtitle,
  parseScriptToSubtitles,
  parseSrtVtt,
  exportSrt,
  exportVtt,
  parseStyledTokens,
  formatTimestamp,
} = subApi;

const REQUIRED_PRESET_KEYS = [
  'default',
  'youtube',
  'clean-bar',
  'badge',
  'cinema',
  'pastel',
  'impact',
];

const REQUIRED_VISUAL_STYLE_FIELDS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'italic',
  'color',
  'highlightColor',
  'bgColor',
  'bgOpacity',
  'borderRadius',
  'strokeEnabled',
  'strokeColor',
  'strokeWidth',
  'shadowEnabled',
  'align',
  'letterSpacing',
  'lineHeight',
  'animation',
  'outAnimation',
];

test('SUBTITLE_PRESETS & STYLE_KEYS: 7종 프리셋 완비 및 비스타일 필드 보호', () => {
  assert.deepEqual(Object.keys(SUBTITLE_PRESETS), REQUIRED_PRESET_KEYS);
  assert.equal(SUBTITLE_PRESET_LIST.length, 7);

  for (const key of REQUIRED_PRESET_KEYS) {
    const preset = SUBTITLE_PRESETS[key];
    assert.equal(preset.key, key);
    assert.ok(typeof preset.label === 'string' && preset.label.length > 0);
    for (const field of REQUIRED_VISUAL_STYLE_FIELDS) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(preset, field),
        `프리셋 "${key}"에 필수 스타일 필드 "${field}"가 누락됨`
      );
      assert.ok(STYLE_KEYS.includes(field), `STYLE_KEYS에 "${field}" 포함 필요`);
    }
  }

  for (const protectedKey of ['id', 'text', 'start', 'end', 'x', 'y']) {
    assert.equal(
      STYLE_KEYS.includes(protectedKey),
      false,
      `STYLE_KEYS에 비스타일 필드 "${protectedKey}"가 포함되면 안 됨`
    );
  }

  assert.ok(SUBTITLE_ANIMATIONS.some((a) => a.value === 'typewriter'));
  assert.ok(SUBTITLE_ANIMATIONS.some((a) => a.value === 'bounce'));
  assert.ok(SUBTITLE_OUT_ANIMATIONS.some((a) => a.value === 'fade'));
});

test('applySubtitlePreset: 프리셋 적용 시 불변성 유지 및 id/text/start/end/x/y 보존', () => {
  const original = {
    id: 'sub_orig',
    text: '뉴키즈 **원어민 마술쇼**',
    start: 1.5,
    end: 4.5,
    x: 0.42,
    y: 0.8,
    fontSize: 40,
    color: '#111111',
  };

  const styled = applySubtitlePreset(original, 'youtube');
  assert.notEqual(styled, original);
  assert.equal(original.fontSize, 40, '원본 자막 객체가 변형되면 안 됨');

  // 내용·시간·위치 보존
  assert.equal(styled.id, 'sub_orig');
  assert.equal(styled.text, '뉴키즈 **원어민 마술쇼**');
  assert.equal(styled.start, 1.5);
  assert.equal(styled.end, 4.5);
  assert.equal(styled.x, 0.42);
  assert.equal(styled.y, 0.8);

  // 프리셋 스타일 반영
  assert.equal(styled.presetKey, 'youtube');
  assert.equal(styled.color, SUBTITLE_PRESETS.youtube.color);
  assert.equal(styled.strokeWidth, SUBTITLE_PRESETS.youtube.strokeWidth);
  assert.equal(styled.bgColor, 'transparent');

  // 미존재 프리셋 키는 default로 폴백
  const fallback = applySubtitlePreset(original, 'non-existent-preset');
  assert.equal(fallback.presetKey, 'default');
  assert.equal(fallback.bgColor, SUBTITLE_PRESETS.default.bgColor);
});

test('applyStyleToAllSubtitles: 기준 자막 ID 및 스타일 객체로 전체 일괄 적용', () => {
  const project = createEmptyProject({
    subtitles: [
      {
        id: 'sub_1',
        text: '첫 번째 자막',
        start: 0,
        end: 2.5,
        x: 0.5,
        y: 0.86,
        ...SUBTITLE_PRESETS.badge,
      },
      {
        id: 'sub_2',
        text: '두 번째 자막',
        start: 2.6,
        end: 5.0,
        x: 0.3,
        y: 0.2,
        ...SUBTITLE_PRESETS.cinema,
      },
    ],
  });

  // 1) 기준 자막 ID로 일괄 적용
  const updatedById = applyStyleToAllSubtitles(project, 'sub_1');
  assert.notEqual(updatedById, project);
  assert.equal(project.subtitles[1].bgColor, 'transparent', '원본 프로젝트 불변 유지');

  const s2 = updatedById.subtitles[1];
  assert.equal(s2.id, 'sub_2');
  assert.equal(s2.text, '두 번째 자막');
  assert.equal(s2.start, 2.6);
  assert.equal(s2.end, 5.0);
  assert.equal(s2.x, 0.3);
  assert.equal(s2.y, 0.2);
  assert.equal(s2.bgColor, SUBTITLE_PRESETS.badge.bgColor);
  assert.equal(s2.borderRadius, SUBTITLE_PRESETS.badge.borderRadius);
  assert.equal(s2.animation, SUBTITLE_PRESETS.badge.animation);

  // 2) 스타일 객체로 일괄 적용 (id/text가 실수로 포함돼도 무시되어야 함)
  const updatedByObj = applyStyleToAllSubtitles(project, {
    id: 'hack_id',
    text: '덮어쓰면 안됨',
    start: 99,
    fontSize: 64,
    italic: true,
    align: 'left',
  });
  for (let i = 0; i < updatedByObj.subtitles.length; i += 1) {
    assert.equal(updatedByObj.subtitles[i].id, project.subtitles[i].id);
    assert.equal(updatedByObj.subtitles[i].text, project.subtitles[i].text);
    assert.equal(updatedByObj.subtitles[i].start, project.subtitles[i].start);
    assert.equal(updatedByObj.subtitles[i].fontSize, 64);
    assert.equal(updatedByObj.subtitles[i].italic, true);
    assert.equal(updatedByObj.subtitles[i].align, 'left');
  }

  // 3) 프리셋 키 문자열도 직접 지원
  const updatedByPreset = applyStyleToAllSubtitles(project, 'pastel');
  assert.equal(updatedByPreset.subtitles[0].bgColor, SUBTITLE_PRESETS.pastel.bgColor);
  assert.equal(updatedByPreset.subtitles[1].color, SUBTITLE_PRESETS.pastel.color);
});

test('splitSubtitle: 정상 분할(기본 텍스트 양쪽 유지), splitText 옵션, 0.1초 경계 보호', () => {
  const project = createEmptyProject({
    subtitles: [
      {
        id: 'sub_a',
        text: '첫째 줄 내용\n둘째 줄 내용',
        start: 1.0,
        end: 5.0,
        x: 0.5,
        y: 0.85,
        fontSize: 54,
        color: '#fde047',
      },
    ],
  });

  // 기본 분할 (양쪽 전체 텍스트 유지)
  const res = splitSubtitle(project, 'sub_a', 2.5, { makeId: () => 'sub_b' });
  assert.equal(res.didSplit, true);
  assert.equal(res.leftId, 'sub_a');
  assert.equal(res.rightId, 'sub_b');
  assert.equal(project.subtitles.length, 1, '원본 프로젝트 불변');
  assert.equal(res.project.subtitles.length, 2);

  const [left, right] = res.project.subtitles;
  assert.equal(left.id, 'sub_a');
  assert.equal(left.start, 1.0);
  assert.equal(left.end, 2.5);
  assert.equal(left.text, '첫째 줄 내용\n둘째 줄 내용');
  assert.equal(right.id, 'sub_b');
  assert.equal(right.start, 2.5);
  assert.equal(right.end, 5.0);
  assert.equal(right.text, '첫째 줄 내용\n둘째 줄 내용');
  assert.equal(right.fontSize, 54);
  assert.equal(right.color, '#fde047');

  // splitText=true 옵션 (줄바꿈 분할)
  const splitLineRes = splitSubtitle(project, 'sub_a', 3.0, { splitText: true });
  assert.equal(splitLineRes.didSplit, true);
  assert.equal(splitLineRes.project.subtitles[0].text, '첫째 줄 내용');
  assert.equal(splitLineRes.project.subtitles[1].text, '둘째 줄 내용');

  // 양쪽 0.1초 미만 경계 거부
  const tooEarly = splitSubtitle(project, 'sub_a', 1.05);
  assert.equal(tooEarly.didSplit, false);
  assert.equal(tooEarly.rightId, null);
  assert.equal(tooEarly.project.subtitles.length, 1);

  const tooLate = splitSubtitle(project, 'sub_a', 4.95);
  assert.equal(tooLate.didSplit, false);
  assert.equal(tooLate.project.subtitles.length, 1);

  // 정확히 0.1초 경계는 허용
  const exactEdge = splitSubtitle(project, 'sub_a', 1.1);
  assert.equal(exactEdge.didSplit, true);
  assert.equal(exactEdge.project.subtitles[0].end, 1.1);

  // 존재하지 않는 ID
  const missing = splitSubtitle(project, 'sub_missing', 2.5);
  assert.equal(missing.didSplit, false);
  assert.equal(missing.leftId, null);
});

test('duplicateSubtitle: 원본 종료 직후 배치 및 offset/gap 옵션 지원', () => {
  const project = createEmptyProject({
    subtitles: [
      {
        id: 'sub_1',
        text: '즐거운 영어 놀이',
        start: 2.0,
        end: 4.5,
        x: 0.5,
        y: 0.86,
        fontSize: 56,
      },
    ],
  });

  // 기본: 원본 end(4.5) 직후에 동일 길이(2.5초) 배치
  const dup1 = duplicateSubtitle(project, 'sub_1', { makeId: () => 'sub_dup1' });
  assert.equal(dup1.newId, 'sub_dup1');
  assert.equal(project.subtitles.length, 1, '원본 프로젝트 불변');
  assert.equal(dup1.project.subtitles.length, 2);
  assert.equal(dup1.project.subtitles[1].start, 4.5);
  assert.equal(dup1.project.subtitles[1].end, 7.0);
  assert.equal(dup1.project.subtitles[1].text, '즐거운 영어 놀이');
  assert.equal(dup1.project.subtitles[1].fontSize, 56);

  // offset: +0.5s
  const dupOffset = duplicateSubtitle(project, 'sub_1', { offset: 0.5 });
  assert.equal(dupOffset.project.subtitles[1].start, 2.5);
  assert.equal(dupOffset.project.subtitles[1].end, 5.0);

  // gap: +0.2s
  const dupGap = duplicateSubtitle(project, 'sub_1', { gap: 0.2 });
  assert.equal(dupGap.project.subtitles[1].start, 4.7);
  assert.equal(dupGap.project.subtitles[1].end, 7.2);

  // 존재하지 않는 ID
  const dupMissing = duplicateSubtitle(project, 'nope');
  assert.equal(dupMissing.newId, null);
  assert.equal(dupMissing.project.subtitles.length, 1);
});

test('parseScriptToSubtitles: 한글 대본 다중 줄 변환 · 빈 줄 스킵 · 템플릿/스타일 상속', () => {
  const script = '\uFEFF\n  우리 원 **원어민 행사**가 시작됩니다!  \r\n\r\n아이들과 함께하는 마술 체험\n   \n지금 바로 상담 문의하세요';
  const subs = parseScriptToSubtitles(script, {
    startTime: 2.5,
    durationPerLine: 2.0,
    gap: 0.2,
    templateKey: 'season',
    style: { fontSize: 58, animation: 'bounce' },
  });

  assert.equal(subs.length, 3);
  assert.equal(subs[0].text, '우리 원 **원어민 행사**가 시작됩니다!');
  assert.equal(subs[0].start, 2.5);
  assert.equal(subs[0].end, 4.5);
  assert.equal(subs[1].start, 4.7);
  assert.equal(subs[1].end, 6.7);
  assert.equal(subs[2].start, 6.9);
  assert.equal(subs[2].end, 8.9);

  // 브랜드 템플릿(season) 배경색 상속 + style 오버라이드 적용
  assert.equal(subs[0].bgColor, BRAND_TEMPLATES.season.subtitleBgColor);
  assert.equal(subs[0].fontSize, 58);
  assert.equal(subs[0].animation, 'bounce');
  assert.equal(subs[0].x, 0.5);
  assert.equal(subs[0].y, 0.86);

  assert.deepEqual(parseScriptToSubtitles('   \n\n  '), []);
});

test('SRT / VTT 왕복 변환(exportSrt/exportVtt <-> parseSrtVtt) 및 HTML 태그 안전 제거', () => {
  const sampleSubs = [
    {
      id: 'sub_2',
      text: '둘째 줄 포함\n**강조 키워드** 테스트',
      start: 65.25,
      end: 68.5,
    },
    {
      id: 'sub_1',
      text: '안녕하세요 뉴키즈입니다!',
      start: 1.5,
      end: 4.0,
    },
  ];

  // SRT 내보내기 (시간순 정렬 + 쉼표 밀리초)
  const srt = exportSrt(sampleSubs);
  assert.match(srt, /^1\n00:00:01,500 --> 00:00:04,000\n안녕하세요 뉴키즈입니다!/);
  assert.match(srt, /2\n00:01:05,250 --> 00:01:08,500\n둘째 줄 포함\n\*\*강조 키워드\*\* 테스트/);

  const parsedSrt = parseSrtVtt(srt, { presetKey: 'clean-bar' });
  assert.equal(parsedSrt.length, 2);
  assert.equal(parsedSrt[0].start, 1.5);
  assert.equal(parsedSrt[0].end, 4.0);
  assert.equal(parsedSrt[0].text, '안녕하세요 뉴키즈입니다!');
  assert.equal(parsedSrt[0].presetKey, 'clean-bar');
  assert.equal(parsedSrt[1].start, 65.25);
  assert.equal(parsedSrt[1].end, 68.5);
  assert.equal(parsedSrt[1].text, '둘째 줄 포함\n**강조 키워드** 테스트');

  // VTT 내보내기 (WEBVTT 헤더 + 마침표 밀리초)
  const vtt = exportVtt(sampleSubs);
  assert.ok(vtt.startsWith('WEBVTT\n\n'));
  assert.match(vtt, /00:00:01\.500 --> 00:00:04\.000/);
  assert.match(vtt, /00:01:05\.250 --> 00:01:08\.500/);

  const parsedVtt = parseSrtVtt(vtt);
  assert.equal(parsedVtt.length, 2);
  assert.equal(parsedVtt[0].start, 1.5);
  assert.equal(parsedVtt[1].end, 68.5);
  assert.equal(parsedVtt[1].text, '둘째 줄 포함\n**강조 키워드** 테스트');

  // 복잡한 VTT: MM:SS.mmm, HH:MM:SS.mmm, NOTE/STYLE 블록, 큐 설정, HTML 태그, 엔티티, BOM
  const complexVtt = [
    '\uFEFFWEBVTT - 뉴키즈 샘플',
    '',
    'NOTE 편집자 주석은 무시되어야 함',
    '',
    'STYLE',
    '::cue { color: yellow; }',
    '',
    'cue-1',
    '00:02.500 --> 00:05.750 align:center position:50%',
    '<v 선생님><i>즐거운</i> <c.yellow>**영어** &amp; 놀이</c>',
    '',
    '01:02:03.5 --> 01:02:06.050',
    '<font color="#fff">두 번째</font><br/>줄 &lt;체험&gt;',
  ].join('\r\n');

  const parsedComplex = parseSrtVtt(complexVtt);
  assert.equal(parsedComplex.length, 2);
  assert.equal(parsedComplex[0].start, 2.5);
  assert.equal(parsedComplex[0].end, 5.75);
  assert.equal(parsedComplex[0].text, '즐거운 **영어** & 놀이');
  assert.equal(parsedComplex[1].start, 3723.5);
  assert.equal(parsedComplex[1].end, 3726.05);
  assert.equal(parsedComplex[1].text, '두 번째\n줄 <체험>');

  // 빈 배열 내보내기
  assert.equal(exportSrt([]), '');
  assert.equal(exportVtt([]), 'WEBVTT\n');
  assert.equal(formatTimestamp(3661.005, ','), '01:01:01,005');
  assert.equal(formatTimestamp(3661.005, '.'), '01:01:01.005');
});

test('parseStyledTokens: **강조** 인라인 문법, 개행 보존, 닫히지 않은 ** 안전 처리', () => {
  assert.deepEqual(parseStyledTokens(''), []);
  assert.deepEqual(parseStyledTokens('일반 자막 문구'), [
    { text: '일반 자막 문구', highlight: false },
  ]);

  assert.deepEqual(parseStyledTokens('뉴키즈 **원어민 마술쇼** 오픈!'), [
    { text: '뉴키즈 ', highlight: false },
    { text: '원어민 마술쇼', highlight: true },
    { text: ' 오픈!', highlight: false },
  ]);

  assert.deepEqual(parseStyledTokens('**첫째**\n**둘째**'), [
    { text: '첫째', highlight: true },
    { text: '\n', highlight: false },
    { text: '둘째', highlight: true },
  ]);

  assert.deepEqual(parseStyledTokens('**여러 줄\n강조** 끝'), [
    { text: '여러 줄\n강조', highlight: true },
    { text: ' 끝', highlight: false },
  ]);

  // 닫히지 않은 ** 는 일반 문자로 안전 처리
  assert.deepEqual(parseStyledTokens('닫히지 않은 **강조 문구'), [
    { text: '닫히지 않은 **강조 문구', highlight: false },
  ]);

  // 빈 **** 는 일반 문자로 안전 처리
  assert.deepEqual(parseStyledTokens('빈 **** 표기'), [
    { text: '빈 **** 표기', highlight: false },
  ]);
});

/**
 * 표준 서버 시간 및 시험·실습 타이머 애플리케이션 (app.js)
 * - KRISS / 공용 NTP 동기화 (Cristian 알고리즘 기반 네트워크 지연 보정)
 * - 원형 게이지 표준 서버 시간 디스플레이 (SVG + 동적 노브)
 * - 시험/실습 전용 카운트다운, 스톱워치 및 Web Audio 사운드 알림
 */

(function () {
  'use strict';

  // =========================================================================
  // 1. 상태 관리 객체 (State)
  // =========================================================================
  const state = {
    // 동기화 관련
    sync: {
      offsetMs: 0,           // 서버시간 - 로컬시스템시간 (밀리초)
      manualOffsetMs: 0,     // 사용자 수동 미세조정 오차
      rttMs: 0,              // 네트워크 왕복 지연
      serverName: '국내 표준시(KRISS) 확인중',
      method: '국내 표준시 API',
      status: 'initial',     // 'synced', 'local', 'syncing', 'error'
      lastSyncTime: null,
      serverUrl: 'http://localhost:8000/api/time',
      autoSyncIntervalId: null,
      showMilliseconds: false
    },

    // 현재 선택된 주 모드 ('clock', 'exam', 'lab', 'period')
    mainMode: 'clock',

    // 시계 모드 기본 라벨 (표준 시계 모드에서는 미사용)
    clockTarget: '',

    // 시험 타이머 상태
    exam: {
      status: 'idle',        // 'idle', 'running', 'paused', 'finished'
      title: '중간고사',
      notice: '시험 중 전자기기 사용 금지',
      type: 'duration',      // 'duration' 또는 'targetTime'
      totalSeconds: 50 * 60, // 기본 50분
      remainingSeconds: 50 * 60,
      startTimestamp: null,
      endTimestamp: null,
      pauseTimestamp: null,
      alarmsPlayed: {
        tenMin: false,
        fiveMin: false,
        oneMin: false,
        end: false
      },
      alarmConfig: {
        tenMin: true,
        fiveMin: true,
        oneMin: true,
        end: true
      }
    },

    // 실습 모드 상태
    lab: {
      status: 'idle',
      totalSeconds: 0,
      elapsedSeconds: 0,
      targetSeconds: 0,      // 0이면 자유 스톱워치
      startTimestamp: null,
      pauseTimestamp: null
    },

    // 전역 오디오 음소거 여부
    soundMuted: false,

    // 화면 다크모드 여부
    isDarkMode: false
  };

  // =========================================================================
  // 2. DOM 요소 캐싱
  // =========================================================================
  const DOM = {
    appContainer: document.getElementById('appContainer'),
    pageMainTitle: document.getElementById('pageMainTitle'),
    syncStatusBadge: document.getElementById('syncStatusBadge'),
    syncBadgeText: document.getElementById('syncBadgeText'),
    soundToggleBtn: document.getElementById('soundToggleBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    fullscreenBtn: document.getElementById('fullscreenBtn'),
    menuToggleBtn: document.getElementById('menuToggleBtn'),

    // 탭 및 알약 컨테이너
    tabModeClock: document.getElementById('tabModeClock'),
    tabModeExam: document.getElementById('tabModeExam'),
    tabModeLab: document.getElementById('tabModeLab'),
    pillBarWrapper: document.getElementById('pillBarWrapper'),
    examPillContainer: document.getElementById('examPillContainer'),
    labPillContainer: document.getElementById('labPillContainer'),

    // 공지 배너
    examNoticeBanner: document.getElementById('examNoticeBanner'),
    bannerTag: document.getElementById('bannerTag'),
    bannerMessage: document.getElementById('bannerMessage'),

    // 원형 다이얼 SVG 요소
    dialTicks: document.getElementById('dialTicks'),
    dialProgress: document.getElementById('dialProgress'),
    dialKnob: document.getElementById('dialKnob'),
    dialTargetLabel: document.getElementById('dialTargetLabel'),
    timeHHMM: document.getElementById('timeHHMM'),
    timeSS: document.getElementById('timeSS'),
    timeMS: document.getElementById('timeMS'),
    timeSubInfo: document.getElementById('timeSubInfo'),
    examProgressBadge: document.getElementById('examProgressBadge'),
    examPercentText: document.getElementById('examPercentText'),

    // 타이머 조작 패널
    timerControlPanel: document.getElementById('timerControlPanel'),
    timerGuideMessage: document.getElementById('timerGuideMessage'),
    btnTimerStart: document.getElementById('btnTimerStart'),
    btnTimerPause: document.getElementById('btnTimerPause'),
    btnTimerReset: document.getElementById('btnTimerReset'),
    btnTimerSettingModal: document.getElementById('btnTimerSettingModal'),

    // 하단 푸터
    footerNoticeText: document.getElementById('footerNoticeText'),
    btnOpenSyncModal: document.getElementById('btnOpenSyncModal'),
    syncSourceChip: document.getElementById('syncSourceChip'),
    syncOffsetChip: document.getElementById('syncOffsetChip'),
    btnQuickSync: document.getElementById('btnQuickSync'),

    // 모달들
    syncModalBackdrop: document.getElementById('syncModalBackdrop'),
    btnCloseSyncModal: document.getElementById('btnCloseSyncModal'),
    btnConfirmSyncModal: document.getElementById('btnConfirmSyncModal'),
    modalSyncBadge: document.getElementById('modalSyncBadge'),
    modalSyncMethod: document.getElementById('modalSyncMethod'),
    modalSyncServer: document.getElementById('modalSyncServer'),
    modalSyncOffset: document.getElementById('modalSyncOffset'),
    modalSyncDelay: document.getElementById('modalSyncDelay'),
    modalSyncLastTime: document.getElementById('modalSyncLastTime'),
    syncServerUrlInput: document.getElementById('syncServerUrlInput'),
    btnModalSyncNow: document.getElementById('btnModalSyncNow'),
    toggleMilliseconds: document.getElementById('toggleMilliseconds'),
    manualOffsetValue: document.getElementById('manualOffsetValue'),
    btnOffsetMinus100: document.getElementById('btnOffsetMinus100'),
    btnOffsetMinus10: document.getElementById('btnOffsetMinus10'),
    btnOffsetPlus10: document.getElementById('btnOffsetPlus10'),
    btnOffsetPlus100: document.getElementById('btnOffsetPlus100'),
    btnOffsetReset: document.getElementById('btnOffsetReset'),

    // 시험 설정 모달
    examConfigModalBackdrop: document.getElementById('examConfigModalBackdrop'),
    btnCloseExamModal: document.getElementById('btnCloseExamModal'),
    btnCancelExamModal: document.getElementById('btnCancelExamModal'),
    btnApplyExamModal: document.getElementById('btnApplyExamModal'),
    examTitleInput: document.getElementById('examTitleInput'),
    examNoticeInput: document.getElementById('examNoticeInput'),
    radioDuration: document.getElementById('radioDuration'),
    radioTargetTime: document.getElementById('radioTargetTime'),
    durationSettingBox: document.getElementById('durationSettingBox'),
    targetTimeSettingBox: document.getElementById('targetTimeSettingBox'),
    examMinutesInput: document.getElementById('examMinutesInput'),
    examTargetTimeInput: document.getElementById('examTargetTimeInput'),
    alarmCheck10m: document.getElementById('alarmCheck10m'),
    alarmCheck5m: document.getElementById('alarmCheck5m'),
    alarmCheck1m: document.getElementById('alarmCheck1m'),
    alarmCheckEnd: document.getElementById('alarmCheckEnd'),
    btnTestSoundChime: document.getElementById('btnTestSoundChime'),
    btnTestSoundEnd: document.getElementById('btnTestSoundEnd'),
    pillExamCustom: document.getElementById('pillExamCustom')
  };

  // =========================================================================
  // 3. Web Audio API 사운드 합성 엔진
  // =========================================================================
  let audioCtx = null;

  function getAudioContext() {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  }

  // 부드러운 차임벨 (시험 10분전/5분전/1분전 알림)
  function playChime(type) {
    if (state.soundMuted) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      // 톤 주파수 구성
      let notes = [523.25, 659.25]; // C5, E5 (기본 알림)
      if (type === '5min') {
        notes = [523.25, 659.25, 783.99]; // C5, E5, G5 (3중음)
      } else if (type === '1min') {
        notes = [659.25, 880.00, 1046.50]; // E5, A5, C6 (경고성 고음)
      }

      notes.forEach((freq, idx) => {
        const startTime = now + idx * 0.18;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, startTime);

        gain.gain.setValueAtTime(0.001, startTime);
        gain.gain.exponentialRampToValueAtTime(0.3, startTime + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.9);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(startTime);
        osc.stop(startTime + 0.95);
      });
    } catch (e) {
      console.warn('오디오 재생 실패:', e);
    }
  }

  // 시험 종료 타종음 (종소리 배음 합성)
  function playFinishBell() {
    if (state.soundMuted) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      // 교회/학교 종소리 배음 주파수 비율
      const baseFreq = 440; // A4
      const harmonics = [
        { f: baseFreq * 0.5, gain: 0.35, decay: 3.5 }, // 험 톤
        { f: baseFreq * 1.0, gain: 0.40, decay: 2.8 }, // 기본음
        { f: baseFreq * 1.2, gain: 0.25, decay: 2.2 }, // 단3도
        { f: baseFreq * 1.5, gain: 0.20, decay: 1.8 }, // 완전5도
        { f: baseFreq * 2.0, gain: 0.15, decay: 1.2 }  // 옥타브
      ];

      harmonics.forEach(h => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(h.f, now);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(h.gain, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + h.decay);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        osc.stop(now + h.decay + 0.05);
      });
    } catch (e) {
      console.warn('종료음 재생 실패:', e);
    }
  }

  // =========================================================================
  // 4. 고정밀 시간 동기화 엔진 (Cristian's Algorithm & NTP)
  // =========================================================================

  // 현재 동기화 보정된 정확한 타임스탬프 (밀리초) 반환
  function getSynchronizedNow() {
    return Date.now() + state.sync.offsetMs + state.sync.manualOffsetMs;
  }

  // 동기화 요청 실행 (국내 API 우선, 없는 경우 즉시 로컬 시스템 시계 사용)
  async function performTimeSync() {
    state.sync.status = 'syncing';
    updateSyncUI();

    const t0 = performance.now();
    const clientSendEpoch = Date.now();

    // 1차: 국내 표준시 API (KRISS 연동 서버) 동기화 시도
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);

      const response = await fetch(`${state.sync.serverUrl}?client_time=${clientSendEpoch}`, {
        cache: 'no-store',
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (response.ok) {
        const t3 = performance.now();
        const data = await response.json();
        const rtt = t3 - t0;

        // 서버에서 제공한 보정 타임스탬프 (초 -> ms)
        const serverTimeMs = data.server_time * 1000;
        const estimatedServerNow = serverTimeMs + (rtt / 2);
        const measuredOffset = estimatedServerNow - Date.now();

        state.sync.offsetMs = Math.round(measuredOffset);
        state.sync.rttMs = Math.round(rtt * 100) / 100;
        state.sync.serverName = data.ntp_status.server_name || 'KRISS (한국표준과학연구원)';
        state.sync.method = '국내 KRISS 표준시 API 동기화';
        state.sync.status = 'synced';
        state.sync.lastSyncTime = new Date();

        updateSyncUI();
        return;
      }
    } catch (e) {
      console.info('국내 시간 동기화 API 미감지, 로컬 시스템 시계를 사용합니다.');
    }

    // 2차: 국내 API가 없는 경우 즉시 로컬 시스템 시계 사용
    state.sync.offsetMs = 0;
    state.sync.rttMs = 0;
    state.sync.serverName = '로컬 PC 시스템 시계 (국내 API 미연결)';
    state.sync.method = '로컬 시스템 기준';
    state.sync.status = 'local';
    state.sync.lastSyncTime = new Date();
    updateSyncUI();
  }

  // 동기화 상태 UI 반영
  function updateSyncUI() {
    const totalOffset = state.sync.offsetMs + state.sync.manualOffsetMs;
    const sign = totalOffset >= 0 ? '+' : '';
    const offsetStr = `${sign}${totalOffset} ms`;

    // 헤더 상태 배지
    const dot = DOM.syncStatusBadge.querySelector('.status-dot');
    dot.className = 'status-dot';

    if (state.sync.status === 'synced') {
      dot.classList.add('online');
      DOM.syncBadgeText.textContent = `국내 표준시 동기화됨 (${sign}${(totalOffset / 1000).toFixed(2)}s)`;
      DOM.modalSyncBadge.textContent = '동기화 완료';
      DOM.modalSyncBadge.className = 'badge';
    } else if (state.sync.status === 'syncing') {
      dot.classList.add('warning');
      DOM.syncBadgeText.textContent = '동기화 진행중...';
      DOM.modalSyncBadge.textContent = '동기화 중';
    } else {
      dot.classList.add('warning');
      DOM.syncBadgeText.textContent = '로컬 시계 사용중';
      DOM.modalSyncBadge.textContent = '로컬 시계 (국내 API 미연결)';
    }

    // 푸터 미니 칩
    DOM.syncSourceChip.textContent = `기준: ${state.sync.serverName}`;
    DOM.syncOffsetChip.textContent = `오차: ${offsetStr}`;

    // 모달 내부 상세 항목
    DOM.modalSyncMethod.textContent = state.sync.method;
    DOM.modalSyncServer.textContent = state.sync.serverName;
    DOM.modalSyncOffset.textContent = offsetStr;
    DOM.modalSyncDelay.textContent = `${state.sync.rttMs} ms`;
    DOM.modalSyncLastTime.textContent = state.sync.lastSyncTime
      ? state.sync.lastSyncTime.toLocaleTimeString('ko-KR')
      : '-';

    DOM.manualOffsetValue.textContent = `${state.sync.manualOffsetMs >= 0 ? '+' : ''}${state.sync.manualOffsetMs} ms`;
  }

  // =========================================================================
  // 5. 원형 다이얼 게이지 렌더링 (SVG 시계 눈금 및 아크)
  // =========================================================================
  const DIAL_RADIUS = 162;
  const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS; // 약 1017.88
  const DIAL_CENTER_X = 180;
  const DIAL_CENTER_Y = 180;

  // 12개 시계 눈금 도트 생성 (이미지의 점 눈금 디자인)
  function initDialTicks() {
    DOM.dialTicks.innerHTML = '';
    const tickCount = 12;
    const tickRadius = 142;

    for (let i = 0; i < tickCount; i++) {
      const angle = (i * (360 / tickCount) - 90) * (Math.PI / 180);
      const cx = DIAL_CENTER_X + tickRadius * Math.cos(angle);
      const cy = DIAL_CENTER_Y + tickRadius * Math.sin(angle);

      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', cx.toFixed(2));
      circle.setAttribute('cy', cy.toFixed(2));
      circle.setAttribute('r', '2.5');
      circle.setAttribute('class', 'dial-tick-dot');
      circle.dataset.tickIndex = i;
      DOM.dialTicks.appendChild(circle);
    }
  }

  // 원형 게이지 업데이트 (비율 0.0 ~ 1.0)
  function updateDialProgress(ratio) {
    // 0~1 클램핑
    const clampedRatio = Math.max(0, Math.min(1, ratio));

    // stroke-dashoffset 계산 (시계방향 진행)
    const offset = DIAL_CIRCUMFERENCE * (1 - clampedRatio);
    DOM.dialProgress.style.strokeDashoffset = offset;

    // 애니메이션의 앞쪽(선두 헤드) 좌표 계산 (12시 방향 -90도 기준 시계방향 회전)
    const angleRad = clampedRatio * 2 * Math.PI - (Math.PI / 2);
    const headX = DIAL_CENTER_X + DIAL_RADIUS * Math.cos(angleRad);
    const headY = DIAL_CENTER_Y + DIAL_RADIUS * Math.sin(angleRad);

    if (DOM.dialKnob) {
      DOM.dialKnob.setAttribute('cx', headX.toFixed(2));
      DOM.dialKnob.setAttribute('cy', headY.toFixed(2));
    }

    // 12개 시계 눈금 도트: 0초부터 5초 단위로 도달한 도트까지 녹색 활성화 (비율이 0이면 모두 비활성화)
    const tickCount = 12;
    const activeIndex = clampedRatio <= 0 ? -1 : Math.floor(clampedRatio * tickCount);
    const ticks = DOM.dialTicks.querySelectorAll('.dial-tick-dot');
    ticks.forEach((tick, i) => {
      if (activeIndex >= 0 && i <= activeIndex) {
        tick.classList.add('tick-active');
      } else {
        tick.classList.remove('tick-active');
      }
    });
  }

  // =========================================================================
  // 6. 메인 렌더 루프 및 모드별 디스플레이
  // =========================================================================

  function renderClockMode(nowMs) {
    const d = new Date(nowMs);
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    const seconds = String(d.getSeconds()).padStart(2, '0');
    const ms = d.getMilliseconds();

    // 메인 시간 표시 (HH:MM: + SS)
    DOM.timeHHMM.textContent = `${hours}:${minutes}:`;
    DOM.timeSS.textContent = seconds;

    if (state.sync.showMilliseconds) {
      DOM.timeMS.style.display = 'block';
      DOM.timeMS.textContent = `.${String(Math.floor(ms / 10)).padStart(2, '0')}`;
    } else {
      DOM.timeMS.style.display = 'none';
    }

    // 날짜 표시 (예: 2026.10.15. 목요일)
    const weekdays = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const weekday = weekdays[d.getDay()];
    DOM.timeSubInfo.textContent = `${year}.${month}.${day}. ${weekday}`;

    // 게이지 비율: 0초부터 60초까지 시계방향 회전
    const secondRatio = (d.getSeconds() + ms / 1000) / 60;
    updateDialProgress(secondRatio);

    DOM.dialTargetLabel.style.display = 'none';
    DOM.dialTargetLabel.textContent = '';
    DOM.examProgressBadge.style.display = 'none';
    DOM.timerControlPanel.style.display = 'none';
  }

  function renderExamMode(nowMs) {
    const exam = state.exam;

    let remaining = exam.remainingSeconds;
    let secondRatio = 0;

    if (exam.status === 'running') {
      const elapsedMs = Math.max(0, nowMs - exam.startTimestamp);
      const elapsedSec = Math.floor(elapsedMs / 1000);
      remaining = Math.max(0, exam.totalSeconds - elapsedSec);
      exam.remainingSeconds = remaining;

      // 60초 주기 부드러운 다이얼 애니메이션 비율 (밀리초 정밀도)
      secondRatio = (elapsedMs % 60000) / 60000;

      // 시간별 알림 체크
      checkExamAlarms(remaining);

      // 종료 판정
      if (remaining <= 0) {
        exam.status = 'finished';
        secondRatio = 1.0;
        if (exam.alarmConfig.end && !exam.alarmsPlayed.end) {
          playFinishBell();
          exam.alarmsPlayed.end = true;
        }
        updateTimerControls();
      }
    } else if (exam.status === 'paused') {
      // 일시정지 상태: 일시정지된 시점의 각도 유지
      const elapsedMs = Math.max(0, (exam.pauseTimestamp || nowMs) - exam.startTimestamp);
      secondRatio = (elapsedMs % 60000) / 60000;
    } else if (exam.status === 'finished') {
      secondRatio = 1.0;
    } else {
      // 시작하지 않은 대기(idle) 상태: 애니메이션을 진행하지 않고 12시 정위치 정지
      secondRatio = 0;
    }

    // 남은 시간 포맷팅
    const h = Math.floor(remaining / 3600);
    const m = Math.floor((remaining % 3600) / 60);
    const s = remaining % 60;

    if (h > 0) {
      DOM.timeHHMM.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:`;
      DOM.timeSS.textContent = String(s).padStart(2, '0');
    } else {
      DOM.timeHHMM.textContent = `${String(m).padStart(2, '0')}:`;
      DOM.timeSS.textContent = String(s).padStart(2, '0');
    }

    // 밀리초 표시 옵션 지원
    if (state.sync.showMilliseconds && exam.status === 'running') {
      const ms = Math.floor((nowMs - exam.startTimestamp) % 1000);
      DOM.timeMS.style.display = 'block';
      DOM.timeMS.textContent = `.${String(Math.floor(ms / 10)).padStart(2, '0')}`;
    } else {
      DOM.timeMS.style.display = 'none';
    }

    // 원형 다이얼 게이지 애니메이션 업데이트 (선두 노브 회전 및 5초 단위 눈금 도트 점등)
    updateDialProgress(secondRatio);

    // 하단 정보 텍스트 및 시작 버튼 위 가이드 안내문
    const percent = Math.min(100, Math.round(((exam.totalSeconds - remaining) / exam.totalSeconds) * 100));
    DOM.dialTargetLabel.style.display = 'block';
    DOM.dialTargetLabel.textContent = exam.title;
    DOM.examProgressBadge.style.display = 'inline-block';
    DOM.examPercentText.textContent = `${percent}% 경과 (${Math.ceil(remaining / 60)}분 남음)`;

    const totalMin = Math.round(exam.totalSeconds / 60);
    if (exam.status === 'running' && exam.endTimestamp) {
      const endD = new Date(exam.endTimestamp);
      const endStr = `${String(endD.getHours()).padStart(2, '0')}:${String(endD.getMinutes()).padStart(2, '0')}:${String(endD.getSeconds()).padStart(2, '0')}`;
      DOM.timeSubInfo.textContent = `종료 예정: ${endStr}`;
      if (DOM.timerGuideMessage) {
        DOM.timerGuideMessage.textContent = `시험 진행 중: 종료 예정 ${endStr} (총 ${totalMin}분)`;
      }
    } else if (exam.status === 'paused') {
      DOM.timeSubInfo.textContent = '시험 일시정지됨';
      if (DOM.timerGuideMessage) {
        DOM.timerGuideMessage.textContent = `시험 일시정지됨: 이어하기 버튼을 누르면 시험 타이머가 계속 진행됩니다 (남은 시간: ${Math.ceil(remaining / 60)}분)`;
      }
    } else if (exam.status === 'finished') {
      DOM.timeSubInfo.textContent = '시험 종료';
      if (DOM.timerGuideMessage) {
        DOM.timerGuideMessage.textContent = '시험이 종료되었습니다. 답안지를 검토하고 제출하세요.';
      }
    } else {
      DOM.timeSubInfo.textContent = `총 시험 시간: ${totalMin}분`;
      if (DOM.timerGuideMessage) {
        DOM.timerGuideMessage.textContent = `총 시험 시간 ${totalMin}분: 시작 버튼을 누르면 시험 타이머가 진행됩니다`;
      }
    }

    DOM.timerControlPanel.style.display = 'flex';
  }

  function checkExamAlarms(remaining) {
    const alarms = state.exam.alarmsPlayed;
    const config = state.exam.alarmConfig;

    if (config.tenMin && !alarms.tenMin && remaining <= 600 && remaining > 590) {
      playChime('10min');
      alarms.tenMin = true;
    }
    if (config.fiveMin && !alarms.fiveMin && remaining <= 300 && remaining > 290) {
      playChime('5min');
      alarms.fiveMin = true;
    }
    if (config.oneMin && !alarms.oneMin && remaining <= 60 && remaining > 50) {
      playChime('1min');
      alarms.oneMin = true;
    }
  }

  function renderLabMode(nowMs) {
    const lab = state.lab;
    let elapsed = lab.elapsedSeconds;
    let secondRatio = 0;

    if (lab.status === 'running') {
      const elapsedMs = Math.max(0, nowMs - lab.startTimestamp);
      elapsed = Math.floor(elapsedMs / 1000);
      lab.elapsedSeconds = elapsed;

      // 60초 주기 부드러운 다이얼 애니메이션 비율 (밀리초 정밀도)
      secondRatio = (elapsedMs % 60000) / 60000;

      // 목표 시간 설정 시 종료 판정
      if (lab.targetSeconds > 0 && elapsed >= lab.targetSeconds) {
        lab.status = 'finished';
        secondRatio = 1.0;
        playFinishBell();
        updateTimerControls();
      }
    } else if (lab.status === 'paused') {
      // 일시정지 상태: 일시정지 시점 각도 유지
      const elapsedMs = Math.max(0, (lab.pauseTimestamp || nowMs) - lab.startTimestamp);
      secondRatio = (elapsedMs % 60000) / 60000;
    } else if (lab.status === 'finished') {
      secondRatio = 1.0;
    } else {
      // 시작하지 않은 대기(idle) 상태: 애니메이션을 진행하지 않고 12시 정위치 정지
      secondRatio = 0;
    }

    const h = Math.floor(elapsed / 3600);
    const m = Math.floor((elapsed % 3600) / 60);
    const s = elapsed % 60;

    if (h > 0) {
      DOM.timeHHMM.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:`;
      DOM.timeSS.textContent = String(s).padStart(2, '0');
    } else {
      DOM.timeHHMM.textContent = `${String(m).padStart(2, '0')}:`;
      DOM.timeSS.textContent = String(s).padStart(2, '0');
    }

    // 밀리초 표시 옵션 지원
    if (state.sync.showMilliseconds && lab.status === 'running') {
      const ms = Math.floor((nowMs - lab.startTimestamp) % 1000);
      DOM.timeMS.style.display = 'block';
      DOM.timeMS.textContent = `.${String(Math.floor(ms / 10)).padStart(2, '0')}`;
    } else {
      DOM.timeMS.style.display = 'none';
    }

    // 원형 다이얼 게이지 애니메이션 업데이트 (선두 노브 회전 및 5초 단위 눈금 도트 점등)
    updateDialProgress(secondRatio);

    // 하단 정보 텍스트 및 시작 버튼 위 가이드 안내문
    if (lab.targetSeconds > 0) {
      const totalRatio = Math.min(1, elapsed / lab.targetSeconds);
      const remaining = Math.max(0, lab.targetSeconds - elapsed);
      const targetMin = Math.round(lab.targetSeconds / 60);
      DOM.examProgressBadge.style.display = 'inline-block';
      DOM.examPercentText.textContent = `${Math.round(totalRatio * 100)}% 완료 (${Math.ceil(remaining / 60)}분 남음)`;

      if (lab.status === 'running') {
        DOM.timeSubInfo.textContent = `목표: ${targetMin}분`;
        if (DOM.timerGuideMessage) {
          DOM.timerGuideMessage.textContent = `실습 진행 중: 목표 ${targetMin}분 (남은 시간: ${Math.ceil(remaining / 60)}분)`;
        }
      } else if (lab.status === 'paused') {
        DOM.timeSubInfo.textContent = '실습 일시정지됨';
        if (DOM.timerGuideMessage) {
          DOM.timerGuideMessage.textContent = `실습 일시정지됨: 이어하기 버튼을 누르면 측정이 계속 진행됩니다 (남은 시간: ${Math.ceil(remaining / 60)}분)`;
        }
      } else if (lab.status === 'finished') {
        DOM.timeSubInfo.textContent = '목표 시간 달성';
        if (DOM.timerGuideMessage) {
          DOM.timerGuideMessage.textContent = '목표 실습 시간이 완료되었습니다.';
        }
      } else {
        DOM.timeSubInfo.textContent = `목표: ${targetMin}분`;
        if (DOM.timerGuideMessage) {
          DOM.timerGuideMessage.textContent = `목표 시간 ${targetMin}분: 시작 버튼을 누르면 측정이 시작됩니다`;
        }
      }
    } else {
      DOM.examProgressBadge.style.display = 'none';
      if (lab.status === 'running') {
        DOM.timeSubInfo.textContent = '스톱워치 측정 중';
        if (DOM.timerGuideMessage) {
          DOM.timerGuideMessage.textContent = '자유 실습 시간 측정 중 (스톱워치)';
        }
      } else if (lab.status === 'paused') {
        DOM.timeSubInfo.textContent = '측정 일시정지됨';
        if (DOM.timerGuideMessage) {
          DOM.timerGuideMessage.textContent = '실습 측정 일시정지됨: 이어하기 버튼을 누르면 계속 측정됩니다';
        }
      } else {
        DOM.timeSubInfo.textContent = '자유 실습 스톱워치';
        if (DOM.timerGuideMessage) {
          DOM.timerGuideMessage.textContent = '자유 실습 스톱워치: 시작 버튼을 누르면 측정이 시작됩니다';
        }
      }
    }

    DOM.dialTargetLabel.style.display = 'block';
    DOM.dialTargetLabel.textContent = '실습 타이머';
    DOM.timerControlPanel.style.display = 'flex';
  }


  // 1초 단위/프레임 애니메이션 루프
  function animationLoop() {
    const nowMs = getSynchronizedNow();

    switch (state.mainMode) {
      case 'clock':
        renderClockMode(nowMs);
        break;
      case 'exam':
        renderExamMode(nowMs);
        break;
      case 'lab':
        renderLabMode(nowMs);
        break;
    }

    requestAnimationFrame(animationLoop);
  }

  // =========================================================================
  // 7. 컨트롤 버튼 이벤트 및 타이머 핸들러
  // =========================================================================

  function updateTimerControls() {
    const isExam = state.mainMode === 'exam';
    const currentStatus = isExam ? state.exam.status : state.lab.status;

    if (currentStatus === 'running') {
      DOM.btnTimerStart.style.display = 'none';
      DOM.btnTimerPause.style.display = 'inline-flex';
    } else {
      DOM.btnTimerStart.style.display = 'inline-flex';
      DOM.btnTimerPause.style.display = 'none';
      DOM.btnTimerStart.textContent = currentStatus === 'paused' ? '이어하기' : '시작';
    }
  }

  // 타이머 시작
  function handleTimerStart() {
    getAudioContext(); // 브라우저 자동재생 정책 해제
    const now = getSynchronizedNow();

    if (state.mainMode === 'exam') {
      const exam = state.exam;
      if (exam.status === 'paused') {
        const pausedDuration = now - exam.pauseTimestamp;
        exam.startTimestamp += pausedDuration;
        exam.endTimestamp += pausedDuration;
        exam.pauseTimestamp = null;
      } else {
        exam.startTimestamp = now;
        exam.endTimestamp = now + exam.totalSeconds * 1000;
        exam.remainingSeconds = exam.totalSeconds;
        exam.alarmsPlayed = { tenMin: false, fiveMin: false, oneMin: false, end: false };
      }
      exam.status = 'running';
    } else if (state.mainMode === 'lab') {
      const lab = state.lab;
      if (lab.status === 'paused') {
        const pausedDuration = now - lab.pauseTimestamp;
        lab.startTimestamp += pausedDuration;
        lab.pauseTimestamp = null;
      } else {
        lab.startTimestamp = now;
        lab.elapsedSeconds = 0;
      }
      lab.status = 'running';
    }

    updateTimerControls();
    saveAppState();
  }

  // 타이머 일시정지
  function handleTimerPause() {
    const now = getSynchronizedNow();
    if (state.mainMode === 'exam') {
      state.exam.status = 'paused';
      state.exam.pauseTimestamp = now;
    } else if (state.mainMode === 'lab') {
      state.lab.status = 'paused';
      state.lab.pauseTimestamp = now;
    }
    updateTimerControls();
    saveAppState();
  }

  // 타이머 리셋
  function handleTimerReset() {
    if (state.mainMode === 'exam') {
      state.exam.status = 'idle';
      state.exam.remainingSeconds = state.exam.totalSeconds;
      state.exam.startTimestamp = null;
      state.exam.endTimestamp = null;
      state.exam.pauseTimestamp = null;
      state.exam.alarmsPlayed = { tenMin: false, fiveMin: false, oneMin: false, end: false };
    } else if (state.mainMode === 'lab') {
      state.lab.status = 'idle';
      state.lab.elapsedSeconds = 0;
      state.lab.startTimestamp = null;
      state.lab.pauseTimestamp = null;
    }
    updateTimerControls();
    saveAppState();
  }

  // =========================================================================
  // 8. 상태 영속성 관리 (localStorage 기반 새로고침 복원)
  // =========================================================================
  const STORAGE_KEY = 'codemetrics_app_state_v1';

  function saveAppState() {
    try {
      const dataToSave = {
        mainMode: state.mainMode,
        soundMuted: state.soundMuted,
        showMilliseconds: state.sync.showMilliseconds,
        manualOffsetMs: state.sync.manualOffsetMs,
        offsetMs: state.sync.offsetMs,
        exam: {
          status: state.exam.status,
          title: state.exam.title,
          notice: state.exam.notice,
          type: state.exam.type,
          totalSeconds: state.exam.totalSeconds,
          remainingSeconds: state.exam.remainingSeconds,
          startTimestamp: state.exam.startTimestamp,
          endTimestamp: state.exam.endTimestamp,
          pauseTimestamp: state.exam.pauseTimestamp,
          alarmConfig: state.exam.alarmConfig,
          alarmsPlayed: state.exam.alarmsPlayed
        },
        lab: {
          status: state.lab.status,
          totalSeconds: state.lab.totalSeconds,
          elapsedSeconds: state.lab.elapsedSeconds,
          targetSeconds: state.lab.targetSeconds,
          startTimestamp: state.lab.startTimestamp,
          pauseTimestamp: state.lab.pauseTimestamp
        }
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(dataToSave));
    } catch (e) {
      console.warn('상태 로컬 저장 실패:', e);
    }
  }

  function restoreAppState() {
    try {
      const savedRaw = localStorage.getItem(STORAGE_KEY);
      if (!savedRaw) {
        switchMainMode(state.mainMode || 'clock');
        return;
      }
      const saved = JSON.parse(savedRaw);

      if (typeof saved.soundMuted === 'boolean') {
        state.soundMuted = saved.soundMuted;
        if (DOM.soundToggleBtn) DOM.soundToggleBtn.classList.toggle('muted', state.soundMuted);
        const waves = document.getElementById('soundWaves');
        if (waves) {
          waves.style.display = state.soundMuted ? 'none' : 'block';
        }
      }
      if (typeof saved.showMilliseconds === 'boolean') {
        state.sync.showMilliseconds = saved.showMilliseconds;
        if (DOM.toggleMilliseconds) DOM.toggleMilliseconds.checked = saved.showMilliseconds;
      }
      if (typeof saved.manualOffsetMs === 'number') {
        state.sync.manualOffsetMs = saved.manualOffsetMs;
      }
      if (typeof saved.offsetMs === 'number') {
        state.sync.offsetMs = saved.offsetMs;
      }

      // 시험 타이머 상태 복원
      if (saved.exam) {
        state.exam.title = saved.exam.title || state.exam.title;
        state.exam.notice = saved.exam.notice || state.exam.notice;
        state.exam.type = saved.exam.type || state.exam.type;
        state.exam.totalSeconds = Number(saved.exam.totalSeconds) || (50 * 60);
        state.exam.alarmConfig = saved.exam.alarmConfig || state.exam.alarmConfig;

        const savedStatus = saved.exam.status;
        const now = getSynchronizedNow();

        if (savedStatus === 'running' && saved.exam.endTimestamp) {
          if (now < saved.exam.endTimestamp) {
            state.exam.status = 'running';
            state.exam.startTimestamp = saved.exam.startTimestamp;
            state.exam.endTimestamp = saved.exam.endTimestamp;
            state.exam.remainingSeconds = Math.max(0, Math.floor((saved.exam.endTimestamp - now) / 1000));
          } else {
            state.exam.status = 'finished';
            state.exam.remainingSeconds = 0;
          }
        } else if (savedStatus === 'paused') {
          state.exam.status = 'paused';
          state.exam.startTimestamp = saved.exam.startTimestamp;
          state.exam.endTimestamp = saved.exam.endTimestamp;
          state.exam.pauseTimestamp = saved.exam.pauseTimestamp || now;
          state.exam.remainingSeconds = Number(saved.exam.remainingSeconds) || state.exam.totalSeconds;
        } else {
          state.exam.status = 'idle';
          state.exam.remainingSeconds = state.exam.totalSeconds;
        }

        if (saved.exam.alarmsPlayed) {
          state.exam.alarmsPlayed = saved.exam.alarmsPlayed;
        } else {
          state.exam.alarmsPlayed = {
            tenMin: state.exam.remainingSeconds <= 600,
            fiveMin: state.exam.remainingSeconds <= 300,
            oneMin: state.exam.remainingSeconds <= 60,
            end: state.exam.remainingSeconds <= 0
          };
        }

        // 시험 분 알약 활성화 상태 동기화
        const examMin = Math.round(state.exam.totalSeconds / 60);
        if (DOM.examPillContainer) {
          let matched = false;
          DOM.examPillContainer.querySelectorAll('.pill-btn').forEach(btn => {
            const isMatch = Number(btn.dataset.examMin) === examMin;
            btn.classList.toggle('active', isMatch);
            if (isMatch) matched = true;
          });
          if (!matched) {
            const customExamPill = DOM.examPillContainer.querySelector('#pillExamCustom');
            if (customExamPill) customExamPill.classList.add('active');
          }
        }
      }

      // 실습 타이머 상태 복원
      if (saved.lab) {
        state.lab.targetSeconds = Number(saved.lab.targetSeconds) || 0;
        state.lab.totalSeconds = Number(saved.lab.totalSeconds) || state.lab.targetSeconds;
        const savedLabStatus = saved.lab.status;
        const now = getSynchronizedNow();

        if (savedLabStatus === 'running' && saved.lab.startTimestamp) {
          const elapsed = Math.max(0, Math.floor((now - saved.lab.startTimestamp) / 1000));
          if (state.lab.targetSeconds > 0 && elapsed >= state.lab.targetSeconds) {
            state.lab.status = 'finished';
            state.lab.elapsedSeconds = state.lab.targetSeconds;
          } else {
            state.lab.status = 'running';
            state.lab.startTimestamp = saved.lab.startTimestamp;
            state.lab.elapsedSeconds = elapsed;
          }
        } else if (savedLabStatus === 'paused') {
          state.lab.status = 'paused';
          state.lab.startTimestamp = saved.lab.startTimestamp;
          state.lab.pauseTimestamp = saved.lab.pauseTimestamp || now;
          state.lab.elapsedSeconds = Number(saved.lab.elapsedSeconds) || 0;
        } else {
          state.lab.status = 'idle';
          state.lab.elapsedSeconds = 0;
        }

        // 실습 분 알약 활성화 상태 동기화
        const labMin = Math.round(state.lab.targetSeconds / 60);
        if (DOM.labPillContainer) {
          let matched = false;
          DOM.labPillContainer.querySelectorAll('.pill-btn').forEach(btn => {
            const isMatch = Number(btn.dataset.labMin) === labMin;
            btn.classList.toggle('active', isMatch);
            if (isMatch) matched = true;
          });
          if (!matched) {
            const customLabPill = DOM.labPillContainer.querySelector('#pillLabCustom');
            if (customLabPill) customLabPill.classList.add('active');
          }
        }
      }

      // 저장된 모드가 있으면 복원 (기본값 'clock' 대신 마지막 모드로 이동)
      const targetMode = (saved.mainMode && ['clock', 'exam', 'lab'].includes(saved.mainMode))
        ? saved.mainMode
        : (state.mainMode || 'clock');
      switchMainMode(targetMode);
    } catch (e) {
      console.warn('상태 복원 중 오류 발생:', e);
      switchMainMode(state.mainMode || 'clock');
    }
  }

  // =========================================================================
  // 9. 탭 네비게이션 및 알약(Pill) 선택 이벤트 바인딩
  // =========================================================================

  function switchMainMode(newMode) {
    state.mainMode = newMode;

    // 네비게이션 탭 액티브 토글
    document.querySelectorAll('.mode-tab').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.mainMode === newMode);
    });

    // 알약 컨테이너 노출 전환 (표준 시계 모드에서는 숨김, 시험/실습 모드에서만 노출)
    const hasPills = newMode !== 'clock';
    if (DOM.pillBarWrapper) {
      DOM.pillBarWrapper.style.display = hasPills ? 'block' : 'none';
    }
    if (DOM.examPillContainer) DOM.examPillContainer.style.display = newMode === 'exam' ? 'flex' : 'none';
    if (DOM.labPillContainer) DOM.labPillContainer.style.display = newMode === 'lab' ? 'flex' : 'none';

    // 공지 배너 제어
    if (newMode === 'exam' || newMode === 'lab') {
      DOM.examNoticeBanner.style.display = 'flex';
      DOM.bannerTag.textContent = newMode === 'exam' ? '시험 안내' : '실습 안내';
      DOM.bannerMessage.textContent = state.exam.notice;
    } else {
      DOM.examNoticeBanner.style.display = 'none';
    }

    // 제목 업데이트
    if (newMode === 'clock') {
      DOM.pageMainTitle.textContent = '서버 시간';
      DOM.footerNoticeText.textContent = '서버 시간 기준이며, 오차가 있을 수 있습니다.';
    } else if (newMode === 'exam') {
      DOM.pageMainTitle.textContent = '시험 타이머';
      DOM.footerNoticeText.textContent = '표준 NTP 동기화 시간 기준 카운트다운 타이머입니다.';
    } else if (newMode === 'lab') {
      DOM.pageMainTitle.textContent = '실습 타이머';
      DOM.footerNoticeText.textContent = '실습 및 과제 시간 측정용 스톱워치입니다.';
    }

    updateTimerControls();
    saveAppState();
  }

  // 알약 버튼 클릭 이벤트 등록
  function initPillEvents() {
    // 1) 시험 분 프리셋 알약
    if (DOM.examPillContainer) {
      DOM.examPillContainer.addEventListener('click', e => {
        const pill = e.target.closest('.pill-btn');
        if (!pill) return;
        if (pill.id === 'pillExamCustom') {
          openExamConfigModal();
          return;
        }
        DOM.examPillContainer.querySelectorAll('.pill-btn').forEach(btn => btn.classList.remove('active'));
        pill.classList.add('active');
        const min = Number(pill.dataset.examMin) || 50;
        state.exam.totalSeconds = min * 60;
        state.exam.remainingSeconds = state.exam.totalSeconds;
        state.exam.startTimestamp = null;
        state.exam.endTimestamp = null;
        state.exam.pauseTimestamp = null;
        state.exam.status = 'idle';
        updateTimerControls();
        saveAppState();
      });
    }

    // 3) 실습 알약
    DOM.labPillContainer.addEventListener('click', e => {
      const pill = e.target.closest('.pill-btn');
      if (!pill) return;
      DOM.labPillContainer.querySelectorAll('.pill-btn').forEach(btn => btn.classList.remove('active'));
      pill.classList.add('active');
      const min = Number(pill.dataset.labMin) || 0;
      state.lab.targetSeconds = min * 60;
      state.lab.elapsedSeconds = 0;
      state.lab.startTimestamp = null;
      state.lab.pauseTimestamp = null;
      state.lab.status = 'idle';
      updateTimerControls();
      saveAppState();
    });
  }

  // =========================================================================
  // 9. 모달 및 설정 제어
  // =========================================================================

  function openSyncModal() {
    updateSyncUI();
    DOM.syncModalBackdrop.style.display = 'flex';
  }

  function closeSyncModal() {
    DOM.syncModalBackdrop.style.display = 'none';
  }

  function openExamConfigModal() {
    DOM.examTitleInput.value = state.exam.title;
    DOM.examNoticeInput.value = state.exam.notice;
    DOM.examMinutesInput.value = Math.round(state.exam.totalSeconds / 60);

    DOM.alarmCheck10m.checked = state.exam.alarmConfig.tenMin;
    DOM.alarmCheck5m.checked = state.exam.alarmConfig.fiveMin;
    DOM.alarmCheck1m.checked = state.exam.alarmConfig.oneMin;
    DOM.alarmCheckEnd.checked = state.exam.alarmConfig.end;

    DOM.examConfigModalBackdrop.style.display = 'flex';
  }

  function closeExamConfigModal() {
    DOM.examConfigModalBackdrop.style.display = 'none';
  }

  function applyExamConfig() {
    state.exam.title = DOM.examTitleInput.value.trim() || '시험 타이머';
    state.exam.notice = DOM.examNoticeInput.value.trim() || '공지사항이 없습니다.';

    const isDuration = DOM.radioDuration.checked;
    if (isDuration) {
      const min = Math.max(1, Number(DOM.examMinutesInput.value) || 50);
      state.exam.totalSeconds = min * 60;
      state.exam.remainingSeconds = state.exam.totalSeconds;
    } else {
      // 종료 시각 직접 지정
      const timeVal = DOM.examTargetTimeInput.value;
      if (timeVal) {
        const [targetH, targetM, targetS = 0] = timeVal.split(':').map(Number);
        const now = new Date(getSynchronizedNow());
        const targetDate = new Date(now);
        targetDate.setHours(targetH, targetM, targetS, 0);

        if (targetDate <= now) {
          targetDate.setDate(targetDate.getDate() + 1); // 다음 날
        }
        const diffSec = Math.floor((targetDate.getTime() - now.getTime()) / 1000);
        state.exam.totalSeconds = diffSec;
        state.exam.remainingSeconds = diffSec;
        state.exam.endTimestamp = targetDate.getTime();
      }
    }

    state.exam.alarmConfig.tenMin = DOM.alarmCheck10m.checked;
    state.exam.alarmConfig.fiveMin = DOM.alarmCheck5m.checked;
    state.exam.alarmConfig.oneMin = DOM.alarmCheck1m.checked;
    state.exam.alarmConfig.end = DOM.alarmCheckEnd.checked;

    DOM.bannerMessage.textContent = state.exam.notice;
    state.exam.status = 'idle';

    // 분 알약 선택 동기화
    const examMin = Math.round(state.exam.totalSeconds / 60);
    if (DOM.examPillContainer) {
      let matched = false;
      DOM.examPillContainer.querySelectorAll('.pill-btn').forEach(btn => {
        const isMatch = Number(btn.dataset.examMin) === examMin;
        btn.classList.toggle('active', isMatch);
        if (isMatch) matched = true;
      });
      if (!matched) {
        const customExamPill = DOM.examPillContainer.querySelector('#pillExamCustom');
        if (customExamPill) customExamPill.classList.add('active');
      }
    }

    updateTimerControls();
    closeExamConfigModal();
    saveAppState();
  }

  // =========================================================================
  // 10. 상단 헤더 기능 (전체화면, 사운드, 다크모드)
  // =========================================================================

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => {
        document.body.classList.add('fullscreen-active');
      }).catch(err => console.warn('전체화면 전환 실패:', err));
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().then(() => {
          document.body.classList.remove('fullscreen-active');
        });
      }
    }
  }

  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) {
      document.body.classList.remove('fullscreen-active');
    }
  });

  function toggleSound() {
    state.soundMuted = !state.soundMuted;
    DOM.soundToggleBtn.classList.toggle('muted', state.soundMuted);
    const waves = document.getElementById('soundWaves');
    if (waves) {
      waves.style.display = state.soundMuted ? 'none' : 'block';
    }
    saveAppState();
  }

  function toggleTheme() {
    state.isDarkMode = !state.isDarkMode;
    document.body.classList.toggle('dark-mode', state.isDarkMode);

    const moon = DOM.themeToggleBtn.querySelector('.moon-icon');
    const sun = DOM.themeToggleBtn.querySelector('.sun-icon');
    if (moon && sun) {
      moon.style.display = state.isDarkMode ? 'none' : 'block';
      sun.style.display = state.isDarkMode ? 'block' : 'none';
    }
    localStorage.setItem('timer_theme_dark', state.isDarkMode ? '1' : '0');
  }

  // =========================================================================
  // 11. 초기화 및 이벤트 리스너 바인딩
  // =========================================================================

  function init() {
    initDialTicks();
    initPillEvents();

    // 테마 복원
    if (localStorage.getItem('timer_theme_dark') === '1') {
      toggleTheme();
    }

    // 주 모드 탭 이벤트
    DOM.tabModeClock.addEventListener('click', () => switchMainMode('clock'));
    DOM.tabModeExam.addEventListener('click', () => switchMainMode('exam'));
    DOM.tabModeLab.addEventListener('click', () => switchMainMode('lab'));

    // 타이머 버튼
    DOM.btnTimerStart.addEventListener('click', handleTimerStart);
    DOM.btnTimerPause.addEventListener('click', handleTimerPause);
    DOM.btnTimerReset.addEventListener('click', handleTimerReset);
    DOM.btnTimerSettingModal.addEventListener('click', openExamConfigModal);

    // 헤더 버튼
    DOM.soundToggleBtn.addEventListener('click', toggleSound);
    DOM.themeToggleBtn.addEventListener('click', toggleTheme);
    DOM.fullscreenBtn.addEventListener('click', toggleFullscreen);
    DOM.menuToggleBtn.addEventListener('click', openSyncModal);

    // 하단 푸터 동기화 버튼
    DOM.btnOpenSyncModal.addEventListener('click', openSyncModal);
    DOM.btnQuickSync.addEventListener('click', performTimeSync);

    // 동기화 모달 이벤트
    DOM.btnCloseSyncModal.addEventListener('click', closeSyncModal);
    DOM.btnConfirmSyncModal.addEventListener('click', closeSyncModal);
    DOM.btnModalSyncNow.addEventListener('click', () => {
      const customUrl = DOM.syncServerUrlInput.value.trim();
      if (customUrl) state.sync.serverUrl = customUrl;
      performTimeSync();
    });

    // 밀리초 토글
    DOM.toggleMilliseconds.addEventListener('change', e => {
      state.sync.showMilliseconds = e.target.checked;
      saveAppState();
    });

    // 수동 오차 미세조정 버튼
    DOM.btnOffsetMinus100.addEventListener('click', () => { state.sync.manualOffsetMs -= 100; updateSyncUI(); saveAppState(); });
    DOM.btnOffsetMinus10.addEventListener('click', () => { state.sync.manualOffsetMs -= 10; updateSyncUI(); saveAppState(); });
    DOM.btnOffsetPlus10.addEventListener('click', () => { state.sync.manualOffsetMs += 10; updateSyncUI(); saveAppState(); });
    DOM.btnOffsetPlus100.addEventListener('click', () => { state.sync.manualOffsetMs += 100; updateSyncUI(); saveAppState(); });
    DOM.btnOffsetReset.addEventListener('click', () => { state.sync.manualOffsetMs = 0; updateSyncUI(); saveAppState(); });

    // 시험 설정 모달 이벤트
    DOM.btnCloseExamModal.addEventListener('click', closeExamConfigModal);
    DOM.btnCancelExamModal.addEventListener('click', closeExamConfigModal);
    DOM.btnApplyExamModal.addEventListener('click', applyExamConfig);

    // 방식 라디오 버튼 전환
    DOM.radioDuration.addEventListener('change', () => {
      DOM.durationSettingBox.style.display = 'block';
      DOM.targetTimeSettingBox.style.display = 'none';
    });
    DOM.radioTargetTime.addEventListener('change', () => {
      DOM.durationSettingBox.style.display = 'none';
      DOM.targetTimeSettingBox.style.display = 'block';
    });

    // 퀵 칩 (30분, 50분 등)
    document.querySelectorAll('.quick-chips .chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const val = chip.dataset.setMin;
        if (val) DOM.examMinutesInput.value = val;
      });
    });

    // 사운드 미리듣기
    DOM.btnTestSoundChime.addEventListener('click', () => playChime('5min'));
    DOM.btnTestSoundEnd.addEventListener('click', playFinishBell);

    // 상태 복원 (주 모드, 타이머 진행 상태, 알약 선택 등)
    restoreAppState();

    // 창 닫힘/새로고침 시 직전 상태 자동 저장
    window.addEventListener('beforeunload', saveAppState);

    // 초기 동기화 및 5분 주기 자동 동기화
    performTimeSync();
    state.sync.autoSyncIntervalId = setInterval(performTimeSync, 5 * 60 * 1000);

    // 최초 렌더 루프 가동
    requestAnimationFrame(animationLoop);
  }

  // DOM 로드 완료 시 구동
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

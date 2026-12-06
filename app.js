(() => {
  'use strict';

  /* =========================================================
   * НАСТРОЙКИ — просто замени файлы рядом с index.html:
   * 1) coin.png   — картинка твоей монеты
   * 2) rocket.tgs — твоя TGS-анимация ракеты
   * ========================================================= */
  const CONFIG = {
    COIN_IMAGE: './coin.png',
    ROCKET_TGS: './rocket.tgs',
    START_BALANCE: 100,
    MIN_BET: 0.1,
    MAX_MULTIPLIER: 1000.0,
    COUNTDOWN_SECONDS: 5,
    CRASH_PAUSE_MS: 2600,
    STORAGE_KEY: 'tg_crash_state_v1'
  };

  // Заглушка монеты, пока ты сам не загрузишь coin.png в репозиторий
  const FALLBACK_COIN_SVG =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
        <defs>
          <radialGradient id="g" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stop-color="#fff099"/>
            <stop offset="55%" stop-color="#f7b924"/>
            <stop offset="100%" stop-color="#c27803"/>
          </radialGradient>
        </defs>
        <circle cx="32" cy="32" r="30" fill="url(#g)" stroke="#ffdf6e" stroke-width="3"/>
        <circle cx="32" cy="32" r="23" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="2"/>
        <polygon points="32,16 36.8,26.2 48,27.6 39.8,35.4 41.8,46.6 32,41.2 22.2,46.6 24.2,35.4 16,27.6 27.2,26.2" fill="#fff7cc"/>
      </svg>`
    );

  /* ===== DOM ===== */
  const el = {
    stage: document.getElementById('gameStage'),
    canvas: document.getElementById('spaceCanvas'),
    countdownLayer: document.getElementById('countdownLayer'),
    countdownNum: document.getElementById('countdownNum'),
    ringProgress: document.getElementById('ringProgress'),
    multiplierWrap: document.getElementById('multiplierWrap'),
    multiplierText: document.getElementById('multiplierText'),
    crashSubtext: document.getElementById('crashSubtext'),
    rocketWrap: document.getElementById('rocketWrap'),
    rocketLottie: document.getElementById('rocketLottie'),
    rocketFallback: document.getElementById('rocketFallback'),
    historyBar: document.getElementById('historyBar'),
    userAvatar: document.getElementById('userAvatar'),
    userName: document.getElementById('userName'),
    balanceVal: document.getElementById('balanceVal'),
    refillBtn: document.getElementById('refillBtn'),
    soundBtn: document.getElementById('soundBtn'),
    soundIconOn: document.getElementById('soundIconOn'),
    soundIconOff: document.getElementById('soundIconOff'),
    betInput: document.getElementById('betInput'),
    betMinus: document.getElementById('betMinus'),
    betPlus: document.getElementById('betPlus'),
    betHalf: document.getElementById('betHalf'),
    betDouble: document.getElementById('betDouble'),
    mainActionBtn: document.getElementById('mainActionBtn'),
    ctaTitle: document.getElementById('ctaTitle'),
    ctaSub: document.getElementById('ctaSub'),
    ctaIcon: document.getElementById('ctaIcon'),
    autoOpenBtn: document.getElementById('autoOpenBtn'),
    autoBadge: document.getElementById('autoBadge'),
    betsCount: document.getElementById('betsCount'),
    betsList: document.getElementById('betsList'),
    toastContainer: document.getElementById('toastContainer'),
    // Модалка автовывода
    autoModal: document.getElementById('autoModal'),
    autoCloseBtn: document.getElementById('autoCloseBtn'),
    autoToggle: document.getElementById('autoToggle'),
    autoInput: document.getElementById('autoInput'),
    autoMinus: document.getElementById('autoMinus'),
    autoPlus: document.getElementById('autoPlus'),
    autoSaveBtn: document.getElementById('autoSaveBtn'),
    // Модалка правил
    rulesBtn: document.getElementById('rulesBtn'),
    rulesModal: document.getElementById('rulesModal'),
    rulesCloseBtn: document.getElementById('rulesCloseBtn'),
    rulesOkBtn: document.getElementById('rulesOkBtn')
  };

  /* ===== Состояние игры ===== */
  const state = {
    user: {
      name: 'Игрок',
      avatarUrl: ''
    },
    balance: CONFIG.START_BALANCE,
    soundEnabled: true,
    autoCashoutEnabled: false,
    autoCashoutAt: 2.0,
    phase: 'COUNTDOWN', // COUNTDOWN | FLYING | CRASHED
    phaseStartTime: 0,
    crashPoint: 2.0,
    currentMultiplier: 1.0,
    history: [2.41, 1.18, 5.73, 1.44, 1.03, 11.24, 1.87],
    // Текущая ставка в этом раунде: { amount, status: 'waiting'|'flying'|'won'|'lost', cashoutMult, payout }
    activeBet: null,
    // Ставка, поставленная во время полёта на следующий раунд
    queuedBetAmount: 0,
    // Данные графики
    coinSrc: CONFIG.COIN_IMAGE,
    rocketLottieAnim: null,
    crashBurstAlpha: 0
  };

  /* ===== Telegram WebApp ===== */
  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

  function initTelegram() {
    if (tg) {
      try {
        tg.ready();
        tg.expand();
        if (tg.setHeaderColor) tg.setHeaderColor('#080810');
        if (tg.setBackgroundColor) tg.setBackgroundColor('#080810');
      } catch (_) {}

      const tgUser = tg.initDataUnsafe && tg.initDataUnsafe.user;
      if (tgUser) {
        if (tgUser.username) {
          state.user.name = tgUser.username;
        } else {
          const full = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim();
          state.user.name = full || `user_${tgUser.id}`;
        }
        if (tgUser.photo_url) {
          state.user.avatarUrl = tgUser.photo_url;
        }
      }
    }
    renderUserHeader();
  }

  function haptic(type, style = 'light') {
    if (!tg || !tg.HapticFeedback) return;
    try {
      if (type === 'impact') tg.HapticFeedback.impactOccurred(style);
      if (type === 'notification') tg.HapticFeedback.notificationOccurred(style);
      if (type === 'selection') tg.HapticFeedback.selectionChanged();
    } catch (_) {}
  }

  /* ===== Web Audio (лёгкие синтезированные звуки без доп. файлов) ===== */
  let audioCtx = null;
  function getAudioCtx() {
    if (!state.soundEnabled) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = 'sine', volume = 0.08, slideTo = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      }
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    } catch (_) {}
  }

  const SFX = {
    bet: () => playTone(440, 0.09, 'triangle', 0.07, 620),
    launch: () => playTone(210, 0.25, 'sine', 0.06, 520),
    cashout: () => {
      playTone(587, 0.12, 'triangle', 0.09, 784);
      setTimeout(() => playTone(880, 0.18, 'triangle', 0.09, 1175), 90);
    },
    crash: () => playTone(190, 0.28, 'sawtooth', 0.07, 52)
  };

  /* ===== Сохранение состояния ===== */
  function loadSavedState() {
    try {
      const raw = localStorage.getItem(CONFIG.STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (typeof parsed.balance === 'number' && Number.isFinite(parsed.balance) && parsed.balance >= 0) {
        state.balance = round2(parsed.balance);
      }
      if (typeof parsed.soundEnabled === 'boolean') {
        state.soundEnabled = parsed.soundEnabled;
      }
      if (typeof parsed.autoCashoutEnabled === 'boolean') {
        state.autoCashoutEnabled = parsed.autoCashoutEnabled;
      }
      if (typeof parsed.autoCashoutAt === 'number' && parsed.autoCashoutAt >= 1.01) {
        state.autoCashoutAt = clamp(round2(parsed.autoCashoutAt), 1.01, CONFIG.MAX_MULTIPLIER);
      }
      if (Array.isArray(parsed.history) && parsed.history.length > 0) {
        state.history = parsed.history.slice(0, 20);
      }
    } catch (_) {}
  }

  function saveState() {
    try {
      localStorage.setItem(
        CONFIG.STORAGE_KEY,
        JSON.stringify({
          balance: round2(state.balance),
          soundEnabled: state.soundEnabled,
          autoCashoutEnabled: state.autoCashoutEnabled,
          autoCashoutAt: state.autoCashoutAt,
          history: state.history.slice(0, 20)
        })
      );
    } catch (_) {}
  }

  /* ===== Утилиты ===== */
  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function formatCoins(val) {
    return round2(val).toFixed(2);
  }

  function formatBetDisplay(val) {
    const r = round2(val);
    return Number.isInteger(r) ? String(r) : String(r);
  }

  function getInitial(name) {
    const clean = (name || 'И').replace(/^@/, '').trim();
    return (clean[0] || 'И').toUpperCase();
  }

  function buildAvatarHTML(name, url) {
    if (url) {
      return `<img src="${url}" alt="" onerror="this.remove()" />`;
    }
    return getInitial(name);
  }

  function showToast(text, kind = 'info') {
    const node = document.createElement('div');
    node.className = `toast ${kind}`;
    node.textContent = text;
    el.toastContainer.appendChild(node);
    setTimeout(() => {
      node.style.opacity = '0';
      node.style.transform = 'translateY(-6px)';
      node.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      setTimeout(() => node.remove(), 220);
    }, 2300);
  }

  /* ===== Иконка монеты с авто-заглушкой ===== */
  function setupCoinImages() {
    const probe = new Image();
    probe.onload = () => {
      state.coinSrc = CONFIG.COIN_IMAGE;
      applyCoinImages();
    };
    probe.onerror = () => {
      state.coinSrc = FALLBACK_COIN_SVG;
      applyCoinImages();
    };
    probe.src = CONFIG.COIN_IMAGE;
  }

  function applyCoinImages() {
    document.querySelectorAll('.js-coin-img').forEach((img) => {
      img.src = state.coinSrc;
    });
  }

  /* ===== Загрузка .tgs ракеты ===== */
  async function loadRocketTGS() {
    if (!window.lottie) return;
    try {
      const response = await fetch(CONFIG.ROCKET_TGS, { cache: 'no-cache' });
      if (!response.ok) return;

      const buffer = await response.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let jsonString = '';

      // Проверяем gzip-заголовок (0x1f 0x8b): стандартный .tgs всегда сжат gzip
      const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
      if (isGzip) {
        if (!window.pako) return;
        jsonString = window.pako.ungzip(bytes, { to: 'string' });
      } else {
        jsonString = new TextDecoder('utf-8').decode(bytes);
      }

      const animationData = JSON.parse(jsonString);
      el.rocketFallback.style.display = 'none';
      el.rocketLottie.style.display = 'block';

      state.rocketLottieAnim = window.lottie.loadAnimation({
        container: el.rocketLottie,
        renderer: 'svg',
        loop: true,
        autoplay: true,
        animationData
      });
    } catch (_) {
      // Если rocket.tgs ещё не добавлен — работает встроенная SVG-ракета
    }
  }

  /* ===== Генерация честного реалистичного краш-икса (1.00 — 1000.00) =====
   * Распределение с тяжёлым хвостом (как в реальных краш-играх):
   * ~3% мгновенный краш на 1.00x
   * ~51% ниже 2.00x
   * ~19% выше 5.00x
   * ~9.7% выше 10.00x
   * редкие залёты до 100x — 1000x
   */
  function generateCrashPoint() {
    const r = Math.random();
    if (r < 0.03) return 1.0;
    const raw = 0.97 / (1 - Math.random());
    const floored = Math.floor(raw * 100) / 100;
    return clamp(floored, 1.0, CONFIG.MAX_MULTIPLIER);
  }

  /* Плавная кривая роста множителя по времени t (в секундах) */
  function multiplierAtTime(sec) {
    const val = Math.exp(0.072 * sec + 0.0021 * sec * sec);
    return Math.min(CONFIG.MAX_MULTIPLIER, val);
  }

  /* ===== Проверка авто-пополнения тестового баланса ===== */
  function checkAutoRefill() {
    const hasOpenBet =
      (state.activeBet && (state.activeBet.status === 'waiting' || state.activeBet.status === 'flying')) ||
      state.queuedBetAmount > 0;

    if (!hasOpenBet && state.balance < CONFIG.MIN_BET) {
      state.balance = CONFIG.START_BALANCE;
      saveState();
      renderBalance();
      showToast(`Монеты закончились — баланс пополнен до ${CONFIG.START_BALANCE}!`, 'info');
      haptic('notification', 'success');
    }
  }

  /* ===== Рендер UI ===== */
  function renderUserHeader() {
    el.userName.textContent = state.user.name;
    el.userAvatar.innerHTML = buildAvatarHTML(state.user.name, state.user.avatarUrl);
  }

  function renderBalance() {
    el.balanceVal.textContent = formatCoins(state.balance);
  }

  function renderSoundToggle() {
    el.soundIconOn.classList.toggle('hidden', !state.soundEnabled);
    el.soundIconOff.classList.toggle('hidden', state.soundEnabled);
  }

  function renderAutoBadge() {
    el.autoOpenBtn.classList.toggle('active', state.autoCashoutEnabled);
    if (state.autoCashoutEnabled) {
      el.autoBadge.textContent = `x${state.autoCashoutAt.toFixed(2)}`;
      el.autoBadge.classList.remove('hidden');
    } else {
      el.autoBadge.classList.add('hidden');
    }
  }

  function renderHistory() {
    el.historyBar.innerHTML = '';
    state.history.slice(0, 18).forEach((val) => {
      const pill = document.createElement('div');
      let tier = 'low';
      if (val >= 5) tier = 'high';
      else if (val >= 2) tier = 'mid';
      pill.className = `history-pill ${tier}`;
      pill.textContent = `x${val.toFixed(2)}`;
      el.historyBar.appendChild(pill);
    });
  }

  function renderBetsList() {
    const items = [];
    if (state.activeBet) {
      items.push({ ...state.activeBet, isQueue: false });
    }
    if (state.queuedBetAmount > 0) {
      items.push({
        amount: state.queuedBetAmount,
        status: 'waiting',
        cashoutMult: null,
        payout: 0,
        isQueue: true
      });
    }

    el.betsCount.textContent = String(items.length);
    el.betsList.innerHTML = '';

    items.forEach((bet) => {
      const row = document.createElement('div');
      let rowStatusClass = '';
      let statusText = bet.isQueue ? 'На след. раунд' : 'Ждёт взлёта';
      let statusTextClass = '';
      let rightHTML = `<img class="coin-icon sm js-coin-img" src="${state.coinSrc}" alt="" /><span>${formatBetDisplay(bet.amount)}</span>`;

      if (bet.status === 'flying') {
        rowStatusClass = 'status-flying';
        const liveWin = round2(bet.amount * state.currentMultiplier);
        statusText = `В полёте • x${state.currentMultiplier.toFixed(2)}`;
        statusTextClass = 'flying';
        rightHTML = `
          <img class="coin-icon sm js-coin-img" src="${state.coinSrc}" alt="" />
          <span>${formatBetDisplay(bet.amount)}</span>
          <span class="bet-arrow">→</span>
          <span class="bet-payout">${formatCoins(liveWin)}</span>
        `;
      } else if (bet.status === 'won') {
        rowStatusClass = 'status-won';
        statusText = `x${bet.cashoutMult.toFixed(2)}`;
        statusTextClass = 'won';
        rightHTML = `
          <img class="coin-icon sm js-coin-img" src="${state.coinSrc}" alt="" />
          <span>${formatBetDisplay(bet.amount)}</span>
          <span class="bet-arrow">→</span>
          <img class="coin-icon sm js-coin-img" src="${state.coinSrc}" alt="" />
          <span class="bet-payout">${formatCoins(bet.payout)}</span>
        `;
      } else if (bet.status === 'lost') {
        rowStatusClass = 'status-lost';
        statusText = `x${state.crashPoint.toFixed(2)}`;
        statusTextClass = 'lost';
      }

      row.className = `bet-row ${rowStatusClass}`;
      row.innerHTML = `
        <div class="bet-row-left">
          <div class="avatar">${buildAvatarHTML(state.user.name, state.user.avatarUrl)}</div>
          <div class="bet-user-meta">
            <div class="bet-user-name">${escapeHtml(state.user.name)}</div>
            <div class="bet-user-status ${statusTextClass}">${statusText}</div>
          </div>
        </div>
        <div class="bet-row-right">${rightHTML}</div>
      `;
      el.betsList.appendChild(row);
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateMainButton() {
    const btn = el.mainActionBtn;
    btn.classList.remove('state-cashout', 'state-cancel', 'state-queued');

    // 1. В полёте с активной ставкой -> Забрать!
    if (state.phase === 'FLYING' && state.activeBet && state.activeBet.status === 'flying') {
      const livePayout = round2(state.activeBet.amount * state.currentMultiplier);
      btn.classList.add('state-cashout');
      el.ctaTitle.innerHTML = `Забрать <img class="coin-icon sm js-coin-img" src="${state.coinSrc}" alt="" /> ${formatCoins(livePayout)}`;
      el.ctaSub.textContent = `Множитель x${state.currentMultiplier.toFixed(2)}`;
      return;
    }

    // 2. Отсчёт + уже стоит ставка -> Отменить
    if (state.phase === 'COUNTDOWN' && state.activeBet && state.activeBet.status === 'waiting') {
      btn.classList.add('state-cancel');
      el.ctaTitle.textContent = 'Отменить ставку';
      el.ctaSub.textContent = `В игре: ${formatBetDisplay(state.activeBet.amount)}`;
      return;
    }

    // 3. Есть отложенная ставка на следующий раунд -> Отменить очередь
    if (state.queuedBetAmount > 0) {
      btn.classList.add('state-cancel');
      el.ctaTitle.textContent = 'Отменить очередь';
      el.ctaSub.textContent = `На след. раунд: ${formatBetDisplay(state.queuedBetAmount)}`;
      return;
    }

    // 4. Во время полёта / краша без активной ставки -> поставить на следующий раунд
    if (state.phase === 'FLYING' || state.phase === 'CRASHED') {
      btn.classList.add('state-queued');
      el.ctaTitle.textContent = 'Ставка на след. раунд';
      el.ctaSub.textContent = `Ставка: ${formatBetDisplay(getBetInputValue())}`;
      return;
    }

    // 5. Обычная ставка во время отсчёта
    const betVal = getBetInputValue();
    el.ctaTitle.textContent = 'Поставить';
    el.ctaSub.textContent =
      betVal > state.balance
        ? 'Недостаточно монет'
        : `Ставка: ${formatBetDisplay(betVal)}`;
  }

  /* ===== Логика ставок ===== */
  function getBetInputValue() {
    const raw = parseFloat(String(el.betInput.value).replace(',', '.'));
    if (!Number.isFinite(raw) || raw < CONFIG.MIN_BET) return CONFIG.MIN_BET;
    return round2(raw);
  }

  function setBetInputValue(val) {
    const maxAllowed = Math.max(CONFIG.MIN_BET, round2(state.balance));
    const next = clamp(round2(val), CONFIG.MIN_BET, Math.max(maxAllowed, 100000));
    el.betInput.value = formatBetDisplay(next);
    updateMainButton();
  }

  function stepBet(dir) {
    const current = getBetInputValue();
    let step = 0.1;
    if (current >= 50) step = 10;
    else if (current >= 10) step = 1;
    else if (current >= 1) step = 0.5;
    else step = 0.1;

    if (dir < 0 && current <= 1) step = 0.1;
    const next = clamp(round2(current + dir * step), CONFIG.MIN_BET, Math.max(CONFIG.MIN_BET, state.balance));
    setBetInputValue(next);
    haptic('selection');
  }

  function handleMainAction() {
    // 1. Забрать выигрыш в полёте
    if (state.phase === 'FLYING' && state.activeBet && state.activeBet.status === 'flying') {
      cashOut(state.currentMultiplier, false);
      return;
    }

    // 2. Отменить ставку на отсчёте
    if (state.phase === 'COUNTDOWN' && state.activeBet && state.activeBet.status === 'waiting') {
      state.balance = round2(state.balance + state.activeBet.amount);
      state.activeBet = null;
      saveState();
      renderBalance();
      renderBetsList();
      updateMainButton();
      haptic('impact', 'light');
      return;
    }

    // 3. Отменить отложенную ставку
    if (state.queuedBetAmount > 0) {
      state.balance = round2(state.balance + state.queuedBetAmount);
      state.queuedBetAmount = 0;
      saveState();
      renderBalance();
      renderBetsList();
      updateMainButton();
      haptic('impact', 'light');
      return;
    }

    // 4. Поставить новую ставку
    let amount = getBetInputValue();
    if (amount < CONFIG.MIN_BET) {
      amount = CONFIG.MIN_BET;
      setBetInputValue(amount);
    }

    if (amount > state.balance) {
      if (state.balance >= CONFIG.MIN_BET) {
        amount = round2(state.balance);
        setBetInputValue(amount);
        showToast('Ставка подстроена под остаток баланса', 'warn');
      } else {
        checkAutoRefill();
        return;
      }
    }

    state.balance = round2(state.balance - amount);

    if (state.phase === 'COUNTDOWN') {
      state.activeBet = {
        amount,
        status: 'waiting',
        cashoutMult: null,
        payout: 0
      };
    } else {
      state.queuedBetAmount = amount;
      showToast('Ставка принята на следующий раунд', 'info');
    }

    SFX.bet();
    haptic('impact', 'medium');
    saveState();
    renderBalance();
    renderBetsList();
    updateMainButton();
  }

  function cashOut(atMultiplier, isAuto) {
    if (!state.activeBet || state.activeBet.status !== 'flying') return;

    const lockedMult = round2(atMultiplier);
    const payout = round2(state.activeBet.amount * lockedMult);

    state.activeBet.status = 'won';
    state.activeBet.cashoutMult = lockedMult;
    state.activeBet.payout = payout;
    state.balance = round2(state.balance + payout);

    SFX.cashout();
    haptic('notification', 'success');
    saveState();
    renderBalance();
    renderBetsList();
    updateMainButton();

    const prefix = isAuto ? 'Автовывод' : 'Выигрыш';
    showToast(`${prefix}: +${formatCoins(payout)} (x${lockedMult.toFixed(2)})`, 'win');
  }

  /* ===== Цикл раундов ===== */
  const RING_CIRCUMFERENCE = 2 * Math.PI * 50;
  el.ringProgress.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;

  function startCountdownPhase(now) {
    state.phase = 'COUNTDOWN';
    state.phaseStartTime = now;
    state.currentMultiplier = 1.0;
    state.crashBurstAlpha = 0;

    // Если была ставка в очереди — переносим в текущий раунд
    if (state.queuedBetAmount > 0) {
      state.activeBet = {
        amount: state.queuedBetAmount,
        status: 'waiting',
        cashoutMult: null,
        payout: 0
      };
      state.queuedBetAmount = 0;
    } else {
      state.activeBet = null;
    }

    checkAutoRefill();

    el.countdownLayer.classList.add('visible');
    el.multiplierWrap.classList.remove('visible');
    el.crashSubtext.classList.remove('visible');
    el.rocketWrap.classList.remove('visible');
    el.multiplierText.className = 'multiplier-text';

    renderBetsList();
    updateMainButton();
  }

  function startFlyingPhase(now) {
    state.phase = 'FLYING';
    state.phaseStartTime = now;
    state.currentMultiplier = 1.0;
    state.crashPoint = generateCrashPoint();

    if (state.activeBet && state.activeBet.status === 'waiting') {
      state.activeBet.status = 'flying';
    }

    el.countdownLayer.classList.remove('visible');
    el.multiplierWrap.classList.add('visible');
    el.crashSubtext.classList.remove('visible');
    el.multiplierText.className = 'multiplier-text';
    el.multiplierText.textContent = 'x1.00';
    el.rocketWrap.classList.add('visible');

    if (state.rocketLottieAnim) {
      state.rocketLottieAnim.play();
    }

    SFX.launch();
    renderBetsList();
    updateMainButton();
  }

  function triggerCrashPhase(now) {
    state.phase = 'CRASHED';
    state.phaseStartTime = now;
    state.currentMultiplier = state.crashPoint;
    state.crashBurstAlpha = 1;

    el.multiplierText.textContent = `x${state.crashPoint.toFixed(2)}`;
    el.multiplierText.className = 'multiplier-text crashed';
    el.crashSubtext.classList.add('visible');
    el.rocketWrap.classList.remove('visible');

    if (state.rocketLottieAnim) {
      state.rocketLottieAnim.pause();
    }

    // Если игрок не успел забрать
    if (state.activeBet && state.activeBet.status === 'flying') {
      state.activeBet.status = 'lost';
      haptic('notification', 'error');
    }

    // Добавляем результат в историю
    state.history.unshift(state.crashPoint);
    if (state.history.length > 20) state.history.pop();
    saveState();

    SFX.crash();
    renderHistory();
    renderBetsList();
    updateMainButton();
    checkAutoRefill();
  }

  /* ===== Canvas: звёздное небо, линии скорости и траектория ракеты ===== */
  const ctx = el.canvas.getContext('2d');
  let stageW = 360;
  let stageH = 300;
  const stars = [];
  const streaks = [];

  function initParticles() {
    stars.length = 0;
    streaks.length = 0;
    for (let i = 0; i < 62; i++) {
      stars.push({
        x: Math.random() * stageW,
        y: Math.random() * stageH,
        r: Math.random() * 1.6 + 0.5,
        alpha: Math.random() * 0.7 + 0.25,
        twinkle: Math.random() * Math.PI * 2,
        speed: Math.random() * 0.4 + 0.2
      });
    }
    for (let i = 0; i < 14; i++) {
      streaks.push({
        x: Math.random() * stageW,
        y: Math.random() * stageH,
        len: Math.random() * 34 + 18,
        speed: Math.random() * 2.4 + 1.8,
        alpha: Math.random() * 0.26 + 0.08
      });
    }
  }

  function resizeCanvas() {
    const rect = el.stage.getBoundingClientRect();
    stageW = rect.width;
    stageH = rect.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.canvas.width = Math.round(stageW * dpr);
    el.canvas.height = Math.round(stageH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (stars.length === 0) initParticles();
  }

  function getCurveColors(mult) {
    if (mult >= 5) {
      return {
        stroke: '#f7c948',
        glow: 'rgba(247, 201, 72, 0.75)',
        fillTop: 'rgba(245, 185, 66, 0.24)'
      };
    }
    if (mult >= 2) {
      return {
        stroke: '#f056c7',
        glow: 'rgba(240, 86, 199, 0.72)',
        fillTop: 'rgba(240, 86, 199, 0.2)'
      };
    }
    return {
      stroke: '#b565ff',
      glow: 'rgba(181, 101, 255, 0.72)',
      fillTop: 'rgba(155, 92, 255, 0.2)'
    };
  }

  function getRocketCoords(elapsedSec) {
    // Плавно ведём ракету от нижнего левого угла к верхней правой зоне с лёгким покачиванием
    const progress = 1 - Math.exp(-elapsedSec * 0.24);
    const startX = 28;
    const startY = stageH - 58;
    const endX = stageW * 0.72;
    const endY = stageH * 0.36;

    const bob = Math.sin(elapsedSec * 2.6) * 5 * progress;
    const x = startX + (endX - startX) * progress;
    const y = startY - (startY - endY) * Math.pow(progress, 0.85) + bob;

    // Угол наклона по касательной к кривой
    const angleDeg = -20 - 18 * progress + Math.cos(elapsedSec * 2.6) * 2.2;
    return { x, y, progress, angleDeg };
  }

  function drawScene(now, dt) {
    ctx.clearRect(0, 0, stageW, stageH);

    // Лёгкая туманность в фоне
    const nebGrad = ctx.createRadialGradient(
      stageW * 0.3,
      stageH * 0.75,
      10,
      stageW * 0.5,
      stageH * 0.5,
      stageW * 0.9
    );
    if (state.phase === 'CRASHED') {
      nebGrad.addColorStop(0, `rgba(255, 72, 88, ${0.14 + state.crashBurstAlpha * 0.16})`);
      nebGrad.addColorStop(1, 'rgba(8, 8, 16, 0)');
    } else if (state.phase === 'FLYING' && state.currentMultiplier >= 5) {
      nebGrad.addColorStop(0, 'rgba(245, 185, 66, 0.16)');
      nebGrad.addColorStop(1, 'rgba(8, 8, 16, 0)');
    } else {
      nebGrad.addColorStop(0, 'rgba(130, 62, 235, 0.16)');
      nebGrad.addColorStop(1, 'rgba(8, 8, 16, 0)');
    }
    ctx.fillStyle = nebGrad;
    ctx.fillRect(0, 0, stageW, stageH);

    // Скорость движения звёзд зависит от фазы
    const speedFactor =
      state.phase === 'FLYING'
        ? 1.5 + Math.min(Math.log2(state.currentMultiplier + 1) * 1.4, 7)
        : 0.22;

    // Звёзды
    for (const s of stars) {
      s.x -= s.speed * speedFactor * dt * 28;
      s.y += s.speed * speedFactor * dt * 11;
      s.twinkle += dt * 2.5;
      if (s.x < -4) s.x = stageW + 4;
      if (s.y > stageH + 4) s.y = -4;

      const a = clamp(s.alpha + Math.sin(s.twinkle) * 0.2, 0.1, 0.95);
      ctx.fillStyle = `rgba(235, 230, 255, ${a})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Линии скорости во время полёта
    if (state.phase === 'FLYING') {
      ctx.save();
      ctx.lineCap = 'round';
      for (const st of streaks) {
        st.x -= st.speed * speedFactor * dt * 55;
        st.y += st.speed * speedFactor * dt * 22;
        if (st.x < -st.len || st.y > stageH + st.len) {
          st.x = Math.random() * stageW * 1.3 + stageW * 0.2;
          st.y = Math.random() * stageH * 0.7 - 20;
        }
        ctx.strokeStyle = `rgba(255, 255, 255, ${st.alpha})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(st.x, st.y);
        ctx.lineTo(st.x + st.len, st.y - st.len * 0.4);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Траектория ракеты в полёте
    if (state.phase === 'FLYING') {
      const elapsedSec = (now - state.phaseStartTime) / 1000;
      const { x, y, angleDeg } = getRocketCoords(elapsedSec);
      const startX = 24;
      const startY = stageH - 58;
      const ctrlX = startX + (x - startX) * 0.58;
      const ctrlY = startY + 8;

      const colors = getCurveColors(state.currentMultiplier);

      // Мягкая заливка под кривой
      const areaGrad = ctx.createLinearGradient(0, y, 0, stageH - 42);
      areaGrad.addColorStop(0, colors.fillTop);
      areaGrad.addColorStop(1, 'rgba(8, 8, 16, 0)');
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(ctrlX, ctrlY, x, y);
      ctx.lineTo(x, stageH - 42);
      ctx.lineTo(startX, stageH - 42);
      ctx.closePath();
      ctx.fillStyle = areaGrad;
      ctx.fill();

      // Светящаяся линия
      ctx.save();
      ctx.strokeStyle = colors.stroke;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.shadowColor = colors.glow;
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(ctrlX, ctrlY, x, y);
      ctx.stroke();

      // Светящаяся точка в конце хвоста
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Позиционируем DOM-обёртку ракеты (.tgs / SVG)
      el.rocketWrap.style.transform = `translate3d(${x - 44}px, ${y - 52}px, 0) rotate(${angleDeg}deg)`;
    }

    // Точка краша (как на скриншоте при мгновенном/обычном краше)
    if (state.phase === 'CRASHED') {
      state.crashBurstAlpha = Math.max(0, state.crashBurstAlpha - dt * 1.4);
      const dotX = 24;
      const dotY = stageH - 58;
      ctx.save();
      ctx.fillStyle = 'rgba(255, 99, 107, 0.25)';
      ctx.beginPath();
      ctx.arc(dotX, dotY, 11 + state.crashBurstAlpha * 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#ff636b';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(dotX, dotY, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /* ===== Главный игровой цикл (60 FPS) ===== */
  let lastFrameTime = performance.now();
  let lastBetRowRefresh = 0;

  function tick(now) {
    const dt = Math.min((now - lastFrameTime) / 1000, 0.1);
    lastFrameTime = now;

    if (state.phase === 'COUNTDOWN') {
      const elapsed = (now - state.phaseStartTime) / 1000;
      const remaining = Math.max(0, CONFIG.COUNTDOWN_SECONDS - elapsed);
      const frac = remaining / CONFIG.COUNTDOWN_SECONDS;

      el.ringProgress.style.strokeDashoffset = `${RING_CIRCUMFERENCE * (1 - frac)}`;
      el.countdownNum.textContent = String(Math.max(1, Math.ceil(remaining)));

      // На последних 3 секундах кольцо становится розовым (как на скриншоте)
      el.ringProgress.style.stroke = remaining <= 3 ? '#f056c7' : '#b565ff';

      if (elapsed >= CONFIG.COUNTDOWN_SECONDS) {
        startFlyingPhase(now);
      }
    } else if (state.phase === 'FLYING') {
      const elapsed = (now - state.phaseStartTime) / 1000;
      const nextMult = multiplierAtTime(elapsed);

      if (nextMult >= state.crashPoint) {
        // Проверка автовывода прямо на границе, если цель <= точки краша
        if (
          state.autoCashoutEnabled &&
          state.activeBet &&
          state.activeBet.status === 'flying' &&
          state.autoCashoutAt <= state.crashPoint
        ) {
          cashOut(state.autoCashoutAt, true);
        }
        triggerCrashPhase(now);
      } else {
        state.currentMultiplier = nextMult;
        el.multiplierText.textContent = `x${nextMult.toFixed(2)}`;

        if (nextMult >= 5) {
          el.multiplierText.className = 'multiplier-text tier-gold';
        } else if (nextMult >= 2) {
          el.multiplierText.className = 'multiplier-text tier-mid';
        } else {
          el.multiplierText.className = 'multiplier-text';
        }

        // Автовывод
        if (
          state.autoCashoutEnabled &&
          state.activeBet &&
          state.activeBet.status === 'flying' &&
          nextMult >= state.autoCashoutAt
        ) {
          cashOut(state.autoCashoutAt, true);
        }

        // Плавное обновление суммы на кнопке и в карточке ставки
        if (state.activeBet && state.activeBet.status === 'flying') {
          updateMainButton();
          if (now - lastBetRowRefresh > 90) {
            renderBetsList();
            lastBetRowRefresh = now;
          }
        }
      }
    } else if (state.phase === 'CRASHED') {
      if (now - state.phaseStartTime >= CONFIG.CRASH_PAUSE_MS) {
        startCountdownPhase(now);
      }
    }

    drawScene(now, dt);
    requestAnimationFrame(tick);
  }

  /* ===== Обработчики событий ===== */
  function bindEvents() {
    window.addEventListener('resize', resizeCanvas);

    el.betMinus.addEventListener('click', () => stepBet(-1));
    el.betPlus.addEventListener('click', () => stepBet(1));

    el.betHalf.addEventListener('click', () => {
      setBetInputValue(Math.max(CONFIG.MIN_BET, getBetInputValue() / 2));
      haptic('selection');
    });

    el.betDouble.addEventListener('click', () => {
      setBetInputValue(Math.min(Math.max(CONFIG.MIN_BET, state.balance), getBetInputValue() * 2));
      haptic('selection');
    });

    el.betInput.addEventListener('input', () => updateMainButton());
    el.betInput.addEventListener('blur', () => setBetInputValue(getBetInputValue()));

    el.mainActionBtn.addEventListener('click', handleMainAction);

    // Кнопка + у баланса (быстрый тест-сброс до 100, если меньше 100)
    el.refillBtn.addEventListener('click', () => {
      if (state.balance < CONFIG.START_BALANCE) {
        state.balance = CONFIG.START_BALANCE;
        saveState();
        renderBalance();
        updateMainButton();
        showToast(`Тестовый баланс восстановлен до ${CONFIG.START_BALANCE}`, 'info');
      } else {
        showToast('Тестовый баланс автоматически обновится до 100, когда монеты закончатся', 'info');
      }
      haptic('impact', 'light');
    });

    // Звук
    el.soundBtn.addEventListener('click', () => {
      state.soundEnabled = !state.soundEnabled;
      saveState();
      renderSoundToggle();
      haptic('selection');
    });

    // Модалка автовывода
    el.autoOpenBtn.addEventListener('click', () => {
      el.autoToggle.checked = state.autoCashoutEnabled;
      el.autoInput.value = state.autoCashoutAt.toFixed(2);
      el.autoModal.classList.remove('hidden');
      haptic('selection');
    });

    el.autoCloseBtn.addEventListener('click', () => el.autoModal.classList.add('hidden'));
    el.autoModal.addEventListener('click', (e) => {
      if (e.target === el.autoModal) el.autoModal.classList.add('hidden');
    });

    el.autoMinus.addEventListener('click', () => {
      const cur = parseFloat(el.autoInput.value) || 2.0;
      const step = cur <= 2 ? 0.1 : cur <= 10 ? 0.5 : 1;
      el.autoInput.value = clamp(round2(cur - step), 1.01, CONFIG.MAX_MULTIPLIER).toFixed(2);
      haptic('selection');
    });

    el.autoPlus.addEventListener('click', () => {
      const cur = parseFloat(el.autoInput.value) || 2.0;
      const step = cur < 2 ? 0.1 : cur < 10 ? 0.5 : 1;
      el.autoInput.value = clamp(round2(cur + step), 1.01, CONFIG.MAX_MULTIPLIER).toFixed(2);
      haptic('selection');
    });

    el.autoSaveBtn.addEventListener('click', () => {
      const val = parseFloat(String(el.autoInput.value).replace(',', '.'));
      state.autoCashoutAt = clamp(round2(Number.isFinite(val) ? val : 2.0), 1.01, CONFIG.MAX_MULTIPLIER);
      state.autoCashoutEnabled = el.autoToggle.checked;
      saveState();
      renderAutoBadge();
      el.autoModal.classList.add('hidden');
      haptic('notification', 'success');
      showToast(
        state.autoCashoutEnabled
          ? `Автовывод включён на x${state.autoCashoutAt.toFixed(2)}`
          : 'Автовывод выключен',
        'info'
      );
    });

    // Модалка правил
    el.rulesBtn.addEventListener('click', () => {
      el.rulesModal.classList.remove('hidden');
      haptic('selection');
    });
    el.rulesCloseBtn.addEventListener('click', () => el.rulesModal.classList.add('hidden'));
    el.rulesOkBtn.addEventListener('click', () => el.rulesModal.classList.add('hidden'));
    el.rulesModal.addEventListener('click', (e) => {
      if (e.target === el.rulesModal) el.rulesModal.classList.add('hidden');
    });
  }

  /* ===== Старт ===== */
  function init() {
    loadSavedState();
    initTelegram();
    setupCoinImages();
    loadRocketTGS();
    resizeCanvas();
    renderBalance();
    renderSoundToggle();
    renderAutoBadge();
    renderHistory();
    bindEvents();
    startCountdownPhase(performance.now());
    requestAnimationFrame(tick);
  }

  init();
})();

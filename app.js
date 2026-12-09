/* ==========================================================================
   HKDSE ECON 5** 全範圍 MC 刷題與智能四宮格錯題簿 - 核心引擎 (app.js)
   ========================================================================== */

(function () {
  "use strict";

  const STORAGE_KEY = "hkdse_econ_5star_spa_v2";
  const ENGINE_CONFIG_KEY = "hkdse_econ_5star_engine_v1";
  const SET_SIZE = 20;
  const SETS_PER_CYCLE = 5;
  const ERROR_REASONS = [
    "概念混淆",
    "文字陷阱",
    "計算／圖表推論錯誤",
    "忽略隱含條件",
    "定義不清",
    "審題粗心"
  ];

  const SOURCE_LABELS = {
    HKEAA: "考評局樣本/練習卷",
    HKCEE: "歷屆會考 CEE",
    HKDSE: "歷屆 DSE PP",
    DYNAMIC: "動態無限題庫（5** 運算模型）",
    AI: "AI 5** 原創模擬題"
  };

  // Build lookup maps
  const QUESTIONS = window.ECON_QUESTIONS || [];
  const UNITS = window.ECON_UNITS || [];
  const Q_MAP = new Map(QUESTIONS.map((q) => [q.id, q]));
  const UNIT_MAP = new Map(UNITS.map((u) => [u.id, u]));
  const MICRO_UNIT_IDS = [1, 2, 3, 4, 5, 6, 7];
  const MACRO_UNIT_IDS = [8, 9, 10, 11, 12];
  const UNIT_DISPLAY_LABELS = {
    5: "單元 05：生產與成本（含廠商所有權與規模經濟）",
    10: "單元 10：貨幣與銀行（含存款創造與貨幣數量論）"
  };

  // Engine Configuration (persisted in localStorage)
  let engineConfig = loadEngineConfig();

  // Application State
  let state = loadState();
  let currentView = "quiz";
  let activeNotebookId = null;
  let activeMistakeFilter = "all";
  let isGeneratingAiSet = false;

  function loadEngineConfig() {
    const defaults = {
      mode: "offline_hybrid", // "offline_hybrid" | "ai_gemini"
      geminiApiKey: "",
      geminiModel: "gemini-2.5-flash"
    };
    try {
      const raw = localStorage.getItem(ENGINE_CONFIG_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        mode: parsed.mode === "ai_gemini" ? "ai_gemini" : "offline_hybrid",
        geminiApiKey: typeof parsed.geminiApiKey === "string" ? parsed.geminiApiKey : "",
        geminiModel: parsed.geminiModel || "gemini-2.5-flash"
      };
    } catch (e) {
      return defaults;
    }
  }

  function saveEngineConfig() {
    try {
      localStorage.setItem(ENGINE_CONFIG_KEY, JSON.stringify(engineConfig));
    } catch (e) {
      console.warn("Failed to save engine config:", e);
    }
  }

  function getQuestionById(qId) {
    if (Q_MAP.has(qId)) return Q_MAP.get(qId);
    if (state && state.customQuestions && state.customQuestions[qId]) {
      return state.customQuestions[qId];
    }
    return null;
  }

  // ==================== UTILITIES ====================
  function formatDate(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}/${m}/${day}`;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function renderStars(n) {
    const full = Math.max(1, Math.min(5, Number(n) || 4));
    return "★".repeat(full) + "☆".repeat(5 - full);
  }

  function showToast(msg) {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(8px)";
      el.style.transition = "opacity 0.25s ease, transform 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 2600);
  }

  // ==================== 5-SET (100 Q) FULL-COVERAGE & DUAL-ENGINE GENERATOR ====================
  /**
   * Generates a 5-Set × 20-slot unit quota plan (100 total slots):
   * - Each of the 12 units is guaranteed 8 slots (96 total)
   * - 4 extra random distinct units receive 1 extra slot -> 100 slots
   * - Shuffled and split into 5 Sets of 20 unitIds.
   */
  function generateCycleUnitQuotas() {
    const unitPool = [];
    UNITS.forEach((u) => {
      for (let k = 0; k < 8; k++) unitPool.push(u.id);
    });
    const extraUnits = shuffle(UNITS.map((u) => u.id)).slice(0, 4);
    const all100Units = shuffle(unitPool.concat(extraUnits));
    const quotas = [];
    for (let i = 0; i < SETS_PER_CYCLE; i++) {
      quotas.push(all100Units.slice(i * SET_SIZE, (i + 1) * SET_SIZE));
    }
    return quotas;
  }

  /**
   * Engine 1: Offline Hybrid Infinite Engine
   * Mixes unseen 108 static 5** questions + 24 dynamic parametric templates.
   * Guarantees zero duplicates within a cycle and infinite non-repeating Sets forever.
   */
  function buildOfflineHybridSet(unitQuotaList, targetCustomStore, seenStaticSet) {
    const usedInThisSet = new Set();
    const ids = [];
    const canDyn = typeof window.generateDynamicQuestion === "function";

    unitQuotaList.forEach((unitId) => {
      const unseenStatic = QUESTIONS.filter(
        (q) => q.unitId === unitId && !seenStaticSet.has(q.id) && !usedInThisSet.has(q.id)
      );
      // Mix ~60% static (while unseen static remain) + ~40% dynamic parametric; 100% dynamic once static exhausted
      const chooseDynamic = canDyn && (unseenStatic.length === 0 || Math.random() < 0.4);

      if (!chooseDynamic && unseenStatic.length > 0) {
        const picked = unseenStatic[Math.floor(Math.random() * unseenStatic.length)];
        usedInThisSet.add(picked.id);
        seenStaticSet.add(picked.id);
        ids.push(picked.id);
      } else if (canDyn) {
        const dynQ = window.generateDynamicQuestion(unitId);
        targetCustomStore[dynQ.id] = dynQ;
        usedInThisSet.add(dynQ.id);
        ids.push(dynQ.id);
      } else {
        // Safety fallback strictly within the requested unitId
        const sameUnitQs = QUESTIONS.filter((q) => q.unitId === unitId);
        const unusedSame = sameUnitQs.filter((q) => !usedInThisSet.has(q.id));
        const pool = unusedSame.length > 0 ? unusedSame : sameUnitQs;
        const picked = pool[Math.floor(Math.random() * pool.length)] || QUESTIONS[0];
        usedInThisSet.add(picked.id);
        ids.push(picked.id);
      }
    });

    return ids;
  }

  function generateCycleSets(customStore = {}, seenStaticArr = []) {
    const quotas = generateCycleUnitQuotas();
    const seenSet = new Set(seenStaticArr);
    return quotas.map((qList) => buildOfflineHybridSet(qList, customStore, seenSet));
  }

  /**
   * Engine 2: AI Cloud Infinite Engine (Google Gemini API)
   * Generates fresh HKDSE 5** scenario MC questions matching the exact unit quota for the Set.
   * Automatically falls back to Engine 1 (Offline Hybrid Infinite) if offline or API fails.
   */
  async function fetchGeminiBatch(unitIdsBatch, apiKey, model) {
    const unitListDesc = unitIdsBatch
      .map((uid, idx) => `第 ${idx + 1} 題：unitId=${uid}（${UNIT_MAP.get(uid)?.name || ""}）`)
      .join("\n");

    const prompt = `你係香港 HKDSE 經濟科（Economics）5** 級別首席出題專家。請嚴格按照以下指定的單元順序，即時原創 ${unitIdsBatch.length} 條全新、高鑑別度、絕無送分題嘅 HKDSE 經濟科 5** 級別繁體中文 MC 題（核心經濟學術語附英文對照）。

題目單元配額：
${unitListDesc}

請只回傳一個合法 JSON 陣列（長度必須為 ${unitIdsBatch.length}），每個元素必須包含以下欄位：
{
  "unitId": 數字(1-12),
  "difficulty": 4 或 5,
  "question": "完整情境題幹（繁體中文）",
  "options": { "A": "...", "B": "...", "C": "...", "D": "..." },
  "correctAnswer": "A" 或 "B" 或 "C" 或 "D",
  "defaultErrorReason": "從以下六項擇一：概念混淆 / 文字陷阱 / 計算／圖表推論錯誤 / 忽略隱含條件 / 定義不清 / 審題粗心",
  "distractorDiagnosis": { "A": "盲點或正解分析", "B": "...", "C": "...", "D": "..." },
  "stepByStepLogic": ["1. 推論步驟一", "2. 推論步驟二", "3. 結論"],
  "examKeywords": ["關鍵詞1", "關鍵詞2", "關鍵詞3"],
  "pitfallTip": "一句精煉避坑口訣"
}`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.85,
          responseMimeType: "application/json"
        }
      })
    });

    if (!resp.ok) {
      throw new Error(`Gemini API HTTP ${resp.status}`);
    }

    const data = await resp.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const cleaned = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned);
    if (!Array.isArray(parsed)) throw new Error("Gemini response is not a JSON array");
    return parsed;
  }

  function sanitizeAiQuestion(raw, fallbackUnitId, idx) {
    if (!raw || typeof raw !== "object") return null;
    if (!raw.question || !raw.options || !["A", "B", "C", "D"].includes(raw.correctAnswer)) return null;
    for (const k of ["A", "B", "C", "D"]) {
      if (!raw.options[k]) return null;
    }
    // Strictly enforce requested fallbackUnitId so topic-locked Sets never leak unselected units
    const uid = UNIT_MAP.has(Number(fallbackUnitId)) ? Number(fallbackUnitId) : Number(raw.unitId) || 1;
    const diag = raw.distractorDiagnosis || {};
    const safeDiag = {
      A: diag.A || "請核對本選項與題目條件之邏輯關係。",
      B: diag.B || "請核對本選項與題目條件之邏輯關係。",
      C: diag.C || "請核對本選項與題目條件之邏輯關係。",
      D: diag.D || "請核對本選項與題目條件之邏輯關係。"
    };
    const steps = Array.isArray(raw.stepByStepLogic) && raw.stepByStepLogic.length > 0
      ? raw.stepByStepLogic.map(String)
      : ["1. 釐清題目核心經濟概念與條件。", "2. 逐一排除干擾選項並核對最終答案。"];
    const keywords = Array.isArray(raw.examKeywords) && raw.examKeywords.length > 0
      ? raw.examKeywords.map(String)
      : ["HKDSE 5** 情境分析"];
    const errReason = ERROR_REASONS.includes(raw.defaultErrorReason) ? raw.defaultErrorReason : "概念混淆";

    return {
      id: `AI-U${String(uid).padStart(2, "0")}-${Date.now().toString(36)}-${idx}-${Math.floor(Math.random() * 90 + 10)}`,
      unitId: uid,
      unit: UNIT_MAP.get(uid)?.name || `單元 ${uid}`,
      difficulty: raw.difficulty === 4 ? 4 : 5,
      sourceType: "AI",
      source: "AI 5** 原創模擬題",
      question: String(raw.question),
      options: {
        A: String(raw.options.A),
        B: String(raw.options.B),
        C: String(raw.options.C),
        D: String(raw.options.D)
      },
      correctAnswer: raw.correctAnswer,
      defaultErrorReason: errReason,
      distractorDiagnosis: safeDiag,
      stepByStepLogic: steps,
      examKeywords: keywords,
      pitfallTip: String(raw.pitfallTip || "細閱題幹限制條件，小心概念混淆與字眼陷阱！")
    };
  }

  async function buildAiSetWithFallback(unitQuotaList) {
    const apiKey = (engineConfig.geminiApiKey || "").trim();
    const model = engineConfig.geminiModel || "gemini-2.5-flash";
    if (!apiKey || !navigator.onLine) {
      throw new Error(!navigator.onLine ? "目前處於離線狀態" : "尚未填入 Gemini API Key");
    }

    // Split 20 questions into 2 parallel batches of 10 for speed & JSON reliability
    const batch1Units = unitQuotaList.slice(0, 10);
    const batch2Units = unitQuotaList.slice(10, 20);
    const [res1, res2] = await Promise.all([
      fetchGeminiBatch(batch1Units, apiKey, model),
      fetchGeminiBatch(batch2Units, apiKey, model)
    ]);

    const combined = res1.slice(0, 10).concat(res2.slice(0, 10));
    const finalIds = [];
    const seenSet = new Set(state.seenStaticIds || []);

    for (let i = 0; i < unitQuotaList.length; i++) {
      const uid = unitQuotaList[i];
      const validQ = sanitizeAiQuestion(combined[i], uid, i);
      if (validQ) {
        state.customQuestions[validQ.id] = validQ;
        finalIds.push(validQ.id);
      } else {
        // Fill any malformed slot seamlessly via Offline Infinite Engine
        const [fallbackId] = buildOfflineHybridSet([uid], state.customQuestions, seenSet);
        finalIds.push(fallbackId);
      }
    }

    state.seenStaticIds = Array.from(seenSet);
    return finalIds;
  }

  // ==================== STATE MANAGEMENT ====================
  function createFreshState() {
    const customQuestions = {};
    const cycleUnitQuotas = generateCycleUnitQuotas();
    const seenSet = new Set();
    const firstSetIds = buildOfflineHybridSet(cycleUnitQuotas[0], customQuestions, seenSet);
    return {
      version: 4,
      cycleNumber: 1,
      globalSetCounter: 1,
      customSetCounter: 1,
      currentSetIndex: 0, // 0..4 within current 5-Set cycle
      selectedUnitIds: UNITS.map((u) => u.id),
      filterCollapsed: false,
      unitHistory: {}, // { [unitId]: { total, correct } }
      cycleUnitQuotas: cycleUnitQuotas,
      cycleSets: [firstSetIds, [], [], [], []],
      customQuestions: customQuestions,
      seenStaticIds: Array.from(seenSet),
      cycleAnswers: {}, // { [qId]: { unitId, isCorrect, selected, errorReason } } for current cycle
      activeSession: {
        mode: "cycle", // "cycle" | "custom" | "drill"
        setNumber: 1,
        cycleNumber: 1,
        customUnitIds: null,
        drillUnitId: null,
        drillUnitName: null,
        questionIds: firstSetIds.slice(),
        currentIndex: 0,
        answers: {}, // { [qId]: { selected, isCorrect } }
        completed: false
      },
      notebooks: [],
      diagnosticReports: []
    };
  }

  function backfillUnitHistory(parsed) {
    const hist = {};
    if (Array.isArray(parsed.diagnosticReports)) {
      parsed.diagnosticReports.forEach((rep) => {
        (rep.units || []).forEach((u) => {
          if (!hist[u.unitId]) hist[u.unitId] = { total: 0, correct: 0 };
          hist[u.unitId].total += Number(u.total) || 0;
          hist[u.unitId].correct += Number(u.correct) || 0;
        });
      });
    }
    if (parsed.cycleAnswers && typeof parsed.cycleAnswers === "object") {
      Object.values(parsed.cycleAnswers).forEach((rec) => {
        if (!rec || !rec.unitId) return;
        if (!hist[rec.unitId]) hist[rec.unitId] = { total: 0, correct: 0 };
        hist[rec.unitId].total += 1;
        if (rec.isCorrect) hist[rec.unitId].correct += 1;
      });
    }
    return hist;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createFreshState();
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.activeSession || !Array.isArray(parsed.activeSession.questionIds)) {
        return createFreshState();
      }
      // Migrate older saved states gracefully without losing any localStorage records
      if (!parsed.customQuestions) parsed.customQuestions = {};
      if (!Array.isArray(parsed.seenStaticIds)) parsed.seenStaticIds = [];
      if (!Array.isArray(parsed.cycleUnitQuotas) || parsed.cycleUnitQuotas.length !== 5) {
        parsed.cycleUnitQuotas = generateCycleUnitQuotas();
      }
      if (!Array.isArray(parsed.selectedUnitIds)) {
        parsed.selectedUnitIds = UNITS.map((u) => u.id);
      }
      if (typeof parsed.customSetCounter !== "number" || parsed.customSetCounter < 1) {
        parsed.customSetCounter = 1;
      }
      if (typeof parsed.filterCollapsed !== "boolean") {
        parsed.filterCollapsed = false;
      }
      if (!parsed.unitHistory || typeof parsed.unitHistory !== "object") {
        parsed.unitHistory = backfillUnitHistory(parsed);
      }
      const hasAllActive = parsed.activeSession.questionIds.every(
        (id) => Q_MAP.has(id) || Boolean(parsed.customQuestions[id])
      );
      if (!hasAllActive) return createFreshState();
      return parsed;
    } catch (e) {
      return createFreshState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("Failed to persist state:", e);
    }
  }

  // ==================== MICRO-ANIMATIONS ====================
  function spawnConfetti() {
    const layer = document.getElementById("confetti-layer");
    if (!layer) return;
    const colors = ["#10b981", "#3b82f6", "#f59e0b", "#ec4899", "#06b6d4", "#8b5cf6"];
    const count = 24;
    for (let i = 0; i < count; i++) {
      const p = document.createElement("span");
      p.className = "confetti-piece";
      const startX = 15 + Math.random() * 70;
      const dx = (Math.random() - 0.5) * 220;
      const dy = 110 + Math.random() * 190;
      const rot = (Math.random() - 0.5) * 520;
      p.style.left = `${startX}vw`;
      p.style.top = `${10 + Math.random() * 24}px`;
      p.style.background = colors[i % colors.length];
      p.style.setProperty("--dx", `${dx}px`);
      p.style.setProperty("--dy", `${dy}px`);
      p.style.setProperty("--rot", `${rot}deg`);
      if (i % 3 === 0) {
        p.style.borderRadius = "50%";
      }
      layer.appendChild(p);
      setTimeout(() => p.remove(), 820);
    }
  }

  function spawnFlyingMistakeCard(sourceEl) {
    const flyLayer = document.getElementById("fly-layer");
    const targetBtn = document.getElementById("nav-notebooks");
    if (!flyLayer || !sourceEl || !targetBtn) return;

    const srcRect = sourceEl.getBoundingClientRect();
    const tgtRect = targetBtn.getBoundingClientRect();

    const card = document.createElement("div");
    card.className = "flying-card";
    card.textContent = "錯題";
    card.style.left = `${srcRect.left + srcRect.width * 0.5 - 17}px`;
    card.style.top = `${srcRect.top + srcRect.height * 0.5 - 21}px`;
    flyLayer.appendChild(card);

    const dx = tgtRect.left + tgtRect.width * 0.5 - (srcRect.left + srcRect.width * 0.5);
    const dy = tgtRect.top + tgtRect.height * 0.5 - (srcRect.top + srcRect.height * 0.5);

    requestAnimationFrame(() => {
      card.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(0.32) rotate(14deg)`;
      card.style.opacity = "0.15";
    });

    setTimeout(() => {
      card.remove();
      const badge = document.getElementById("nav-mistake-count");
      if (badge) {
        badge.classList.remove("bump");
        void badge.offsetWidth;
        badge.classList.add("bump");
      }
    }, 640);
  }

  // ==================== HEADER & CYCLE RIBBON ====================
  function getCoveredUnitsInCurrentCycle() {
    const covered = new Set();
    Object.values(state.cycleAnswers).forEach((rec) => {
      if (rec && rec.unitId) covered.add(rec.unitId);
    });
    return covered;
  }

  function getTotalMistakesCount() {
    return state.notebooks.reduce((sum, nb) => sum + nb.mistakes.length, 0);
  }

  function updateChrome() {
    // Nav badges
    const mistakeCountEl = document.getElementById("nav-mistake-count");
    if (mistakeCountEl) {
      mistakeCountEl.textContent = String(getTotalMistakesCount());
    }
    const reportCountEl = document.getElementById("nav-report-count");
    if (reportCountEl) {
      const rCount = state.diagnosticReports.length;
      reportCountEl.textContent = String(rCount);
      reportCountEl.hidden = rCount === 0;
    }

    const engineDot = document.getElementById("nav-engine-dot");
    if (engineDot) {
      const isAi = engineConfig.mode === "ai_gemini" && Boolean((engineConfig.geminiApiKey || "").trim());
      engineDot.textContent = isAi ? "AI" : "∞";
      engineDot.classList.toggle("ai-active", isAi);
    }

    // Cycle ribbon
    const cycleBadge = document.getElementById("cycle-badge");
    const cycleText = document.getElementById("cycle-status-text");
    const cycleDots = document.getElementById("cycle-dots");

    const coveredUnits = getCoveredUnitsInCurrentCycle().size;
    const displaySetIdx = Math.min(state.currentSetIndex + 1, SETS_PER_CYCLE);

    if (cycleBadge) {
      cycleBadge.textContent = `第 ${state.cycleNumber} 輪大循環`;
    }
    if (cycleText) {
      cycleText.textContent = `大循環進度：第 ${displaySetIdx} / ${SETS_PER_CYCLE} Set（已覆蓋 ${coveredUnits}/12 單元）`;
    }

    if (cycleDots) {
      let dotsHtml = "";
      for (let i = 0; i < SETS_PER_CYCLE; i++) {
        const setNumInCycle = i + 1;
        let cls = "cycle-dot";
        let icon = "";
        if (i < state.currentSetIndex) {
          cls += " done";
          icon = "✓ ";
        } else if (i === state.currentSetIndex) {
          cls += " current";
          icon = "● ";
        }
        dotsHtml += `<span class="${cls}">${icon}Set ${setNumInCycle}</span>`;
      }
      cycleDots.innerHTML = dotsHtml;
    }
  }

  // ==================== VIEW NAVIGATION ====================
  function switchView(viewName) {
    currentView = viewName;
    document.querySelectorAll(".view-section").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `view-${viewName}`);
    });
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });

    if (viewName === "quiz") {
      renderQuizView();
    } else if (viewName === "notebooks") {
      if (activeNotebookId && state.notebooks.some((n) => n.id === activeNotebookId)) {
        renderNotebookDetail(activeNotebookId);
      } else {
        activeNotebookId = null;
        renderNotebooksShelf();
      }
    } else if (viewName === "reports") {
      renderReportsView();
    } else if (viewName === "settings") {
      renderSettingsView();
    }
    updateChrome();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ==================== QUIZ VIEW ====================
  function renderQuizView(animateSlide = false) {
    const session = state.activeSession;
    const quizStage = document.getElementById("quiz-stage");
    const summaryStage = document.getElementById("set-summary-stage");
    const setTag = document.getElementById("quiz-set-tag");
    const progressLabel = document.getElementById("quiz-progress-label");
    const liveScore = document.getElementById("quiz-live-score");
    const progressFill = document.getElementById("quiz-progress-fill");
    const exitDrillBtn = document.getElementById("btn-exit-drill");

    if (isGeneratingAiSet) {
      quizStage.hidden = false;
      summaryStage.hidden = true;
      quizStage.innerHTML = `
        <div class="ai-loading-card">
          <div class="ai-spinner"></div>
          <h3 style="margin:0 0 8px;">✨ AI 雲端無限引擎正在即時出題...</h3>
          <p style="margin:0; color:var(--ink-secondary); font-size:0.9rem;">
            正按第 ${state.cycleNumber} 輪 5-Set 大循環單元配額生成 20 題全新 HKDSE 5** 情境分析題（如遇離線或限額將自動無縫切換至本地離線無限引擎）
          </p>
        </div>
      `;
      return;
    }

    if (session.completed) {
      quizStage.hidden = true;
      summaryStage.hidden = false;
      renderSetSummary();
      return;
    }

    quizStage.hidden = false;
    summaryStage.hidden = true;

    const total = session.questionIds.length;
    const idx = Math.min(session.currentIndex, total - 1);
    const qId = session.questionIds[idx];
    const q = getQuestionById(qId);
    if (!q) {
      startNextCycleSet();
      return;
    }

    const answeredList = Object.values(session.answers);
    const correctSoFar = answeredList.filter((a) => a.isCorrect).length;
    const wrongSoFar = answeredList.length - correctSoFar;

    if (session.mode === "drill") {
      setTag.textContent = `弱項加練 10 題 · ${session.drillUnitName}`;
      setTag.classList.add("drill-mode");
      exitDrillBtn.hidden = false;
    } else if (session.mode === "custom") {
      const lockCount = Array.isArray(session.customUnitIds) ? session.customUnitIds.length : 0;
      setTag.textContent = `🎯 專項特訓 Set #${session.setNumber} · 鎖定 ${lockCount} 個課題`;
      setTag.classList.add("drill-mode");
      exitDrillBtn.hidden = false;
    } else {
      setTag.textContent = `Set #${session.setNumber} · 全範圍綜合卷（第 ${state.currentSetIndex + 1}/5 Set）`;
      setTag.classList.remove("drill-mode");
      exitDrillBtn.hidden = true;
    }

    renderTopicFilter();

    progressLabel.textContent = `第 ${idx + 1} / ${total} 題`;
    liveScore.textContent = `正確：${correctSoFar} ｜ 錯題：${wrongSoFar}`;
    const pct = Math.round(((idx + (session.answers[qId] ? 1 : 0)) / total) * 100);
    progressFill.style.width = `${Math.max(5, pct)}%`;

    const existingAns = session.answers[qId];
    const isAnswered = Boolean(existingAns);
    const isLastQuestion = idx === total - 1;

    const optionsHtml = ["A", "B", "C", "D"]
      .map((letter) => {
        let cls = "option-btn";
        let mark = "";
        if (isAnswered) {
          if (letter === q.correctAnswer) {
            cls += " is-correct";
            mark = "✓";
          } else if (letter === existingAns.selected) {
            cls += " is-wrong";
            mark = "✗";
          }
        }
        return `
          <button class="${cls}" data-option="${letter}" ${isAnswered ? "disabled" : ""}>
            <span class="option-letter">${letter}</span>
            <span class="option-text">${escapeHtml(q.options[letter])}</span>
            <span class="option-mark">${mark}</span>
          </button>
        `;
      })
      .join("");

    let explanationHtml = "";
    if (isAnswered) {
      const ok = existingAns.isCorrect;
      const chosenDiagnosis = q.distractorDiagnosis[existingAns.selected] || "";
      const nextBtnText = isLastQuestion
        ? session.mode === "drill"
          ? "完成 10 題弱項加練並結算"
          : session.mode === "custom"
          ? `完成專項特訓 Set #${session.setNumber} 並生成錯題簿 📒`
          : "完成本 Set 並生成錯題簿 📒"
        : "下一題 →";

      explanationHtml = `
        <div class="explanation-box ${ok ? "correct-theme" : "wrong-theme"}">
          <div class="exp-header">
            <span class="exp-verdict ${ok ? "ok" : "err"}">
              ${ok ? "✓ 答對！5** 思維精準到位" : `✗ 答錯（你選了 ${existingAns.selected}，正確答案為 ${q.correctAnswer}）— 已自動收錄至本 Set 錯題簿`}
            </span>
          </div>

          <div class="exp-section">
            <h4>${ok ? "選項分析" : `錯因盲點分析（為何誤選 ${existingAns.selected}？）`}</h4>
            <div class="${ok ? "" : "exp-blindspot"}">${escapeHtml(chosenDiagnosis)}</div>
          </div>

          <div class="exp-section">
            <h4>5** 級別標準推論步驟</h4>
            <ol class="exp-steps">
              ${q.stepByStepLogic.map((s) => `<li>${escapeHtml(s.replace(/^\d+\.\s*/, ""))}</li>`).join("")}
            </ol>
          </div>

          <div class="exp-section">
            <h4>考評局核心關鍵詞</h4>
            <div class="keyword-chips">
              ${q.examKeywords.map((kw) => `<span class="keyword-chip">${escapeHtml(kw)}</span>`).join("")}
            </div>
          </div>

          <div class="exp-pitfall">💡 避坑口訣：${escapeHtml(q.pitfallTip)}</div>

          <div class="exp-actions">
            <button class="${isLastQuestion ? "btn-success" : "btn-primary"}" id="btn-next-question">
              ${nextBtnText}
            </button>
          </div>
        </div>
      `;
    }

    quizStage.innerHTML = `
      <article class="question-card ${animateSlide ? "slide-in-right" : ""}" id="active-question-card">
        <div class="q-badges">
          <div class="q-badges-left">
            <span class="badge badge-unit">${escapeHtml(q.unit)}</span>
            <span class="badge badge-source-${q.sourceType}">${escapeHtml(
              q.sourceType === "DYNAMIC" || q.sourceType === "AI"
                ? q.source
                : `${SOURCE_LABELS[q.sourceType]} · ${q.source}`
            )}</span>
          </div>
          <span class="difficulty-stars" title="難度 ${q.difficulty}/5">難度 ${renderStars(q.difficulty)}</span>
        </div>

        <p class="q-stem">${escapeHtml(q.question)}</p>

        <div class="options-list">
          ${optionsHtml}
        </div>

        ${explanationHtml}
      </article>
    `;

    // Bind option clicks
    if (!isAnswered) {
      quizStage.querySelectorAll(".option-btn").forEach((btn) => {
        btn.addEventListener("click", () => handleAnswerSelect(q, btn.dataset.option, btn));
      });
    } else {
      const nextBtn = document.getElementById("btn-next-question");
      if (nextBtn) {
        nextBtn.addEventListener("click", () => handleNextOrFinish());
      }
    }
  }

  function handleAnswerSelect(q, selectedLetter, clickedBtn) {
    const session = state.activeSession;
    if (session.answers[q.id]) return;

    const isCorrect = selectedLetter === q.correctAnswer;
    session.answers[q.id] = {
      selected: selectedLetter,
      isCorrect: isCorrect,
      timestamp: Date.now()
    };

    // Record cumulative per-unit historical stats for Topic Filter badges
    if (!state.unitHistory) state.unitHistory = {};
    if (!state.unitHistory[q.unitId]) state.unitHistory[q.unitId] = { total: 0, correct: 0 };
    state.unitHistory[q.unitId].total += 1;
    if (isCorrect) state.unitHistory[q.unitId].correct += 1;

    // Record into current 5-Set cycle coverage if in cycle mode
    if (session.mode === "cycle") {
      state.cycleAnswers[q.id] = {
        unitId: q.unitId,
        isCorrect: isCorrect,
        selected: selectedLetter,
        errorReason: q.defaultErrorReason || "概念混淆"
      };
    }

    saveState();
    updateChrome();

    // Trigger micro-animations before re-rendering explanation
    if (isCorrect) {
      clickedBtn.classList.add("is-correct", "pulse-success");
      spawnConfetti();
    } else {
      clickedBtn.classList.add("is-wrong", "shake-error");
      spawnFlyingMistakeCard(clickedBtn);
    }

    // Re-render with full explanation after crisp feedback beat
    setTimeout(() => {
      renderQuizView(false);
    }, isCorrect ? 220 : 340);
  }

  function handleNextOrFinish() {
    const session = state.activeSession;
    const total = session.questionIds.length;

    if (session.currentIndex < total - 1) {
      const card = document.getElementById("active-question-card");
      if (card) {
        card.classList.add("slide-out-left");
      }
      setTimeout(() => {
        session.currentIndex += 1;
        saveState();
        renderQuizView(true);
      }, 200);
    } else {
      finalizeCurrentSet();
    }
  }

  function finalizeCurrentSet() {
    const session = state.activeSession;
    session.completed = true;

    const totalCount = session.questionIds.length;
    const mistakes = [];
    let correctCount = 0;

    session.questionIds.forEach((qId) => {
      const ans = session.answers[qId];
      const q = getQuestionById(qId);
      if (ans && ans.isCorrect) {
        correctCount += 1;
      } else if (ans && q) {
        mistakes.push({
          questionId: qId,
          selectedOption: ans.selected,
          errorReason: q.defaultErrorReason || "概念混淆",
          customNote: "",
          reviewStatus: "unmastered" // default ☑ 未懂
        });
      }
    });

    const isPerfect = mistakes.length === 0;
    const today = formatDate();
    const nbId = `nb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const notebook = {
      id: nbId,
      mode: session.mode,
      setNumber: session.setNumber,
      cycleNumber: session.cycleNumber,
      customUnitIds: session.customUnitIds ? session.customUnitIds.slice() : null,
      drillUnitName: session.drillUnitName || null,
      date: today,
      totalCount: totalCount,
      correctCount: correctCount,
      isPerfect: isPerfect,
      mistakes: mistakes
    };

    state.notebooks.unshift(notebook);
    session.lastCreatedNotebookId = nbId;

    let justGeneratedReport = null;

    if (session.mode === "custom") {
      state.customSetCounter = (state.customSetCounter || 1) + 1;
    } else if (session.mode === "cycle") {
      // Advance cycle progress
      const finishedSetIdx = state.currentSetIndex;
      if (finishedSetIdx === SETS_PER_CYCLE - 1) {
        // Completed 5th Set of the Cycle! Generate 5-Set (100 Q) Diagnostic Report
        justGeneratedReport = buildDiagnosticReport(state.cycleNumber);
        state.diagnosticReports.unshift(justGeneratedReport);
        session.lastGeneratedReportId = justGeneratedReport.id;

        // Prepare next cycle
        state.cycleNumber += 1;
        state.currentSetIndex = 0;
        state.cycleUnitQuotas = generateCycleUnitQuotas();
        state.cycleSets = [[], [], [], [], []];
        state.cycleAnswers = {};
      } else {
        state.currentSetIndex += 1;
      }
      state.globalSetCounter += 1;
    }

    saveState();
    updateChrome();
    renderQuizView();

    if (isPerfect) {
      spawnConfetti();
      showToast(`🏆 滿分通關！已頒發 Set #${notebook.setNumber} 全對滿分勳章！`);
    } else {
      showToast(`📒 已生成錯題簿（收錄 ${mistakes.length} 題四宮格錯題）`);
    }

    if (justGeneratedReport) {
      setTimeout(() => {
        openDiagnosticModal(justGeneratedReport);
      }, 450);
    }
  }

  function renderSetSummary() {
    const session = state.activeSession;
    const summaryStage = document.getElementById("set-summary-stage");
    const nb = state.notebooks.find((n) => n.id === session.lastCreatedNotebookId);
    if (!nb) return;

    const acc = Math.round((nb.correctCount / nb.totalCount) * 100);
    const titleLabel =
      nb.mode === "drill"
        ? `弱項加練完成：${nb.drillUnitName}`
        : nb.mode === "custom"
        ? `專項特訓 Set #${nb.setNumber} 結算完成！`
        : `Set #${nb.setNumber} 結算完成！`;

    summaryStage.innerHTML = `
      <div class="summary-card">
        <div class="summary-icon">${nb.isPerfect ? "🏆" : "📒"}</div>
        <h2>${escapeHtml(titleLabel)}</h2>
        <p class="summary-sub">
          ${
            nb.isPerfect
              ? "20 題全對！已獲頒「Set 全對滿分勳章」，實力直逼 HKDSE 5**！"
              : `本冊錯題已自動打包為獨立四宮格錯題簿（共 ${nb.mistakes.length} 題），隨時可匯出 Goodnotes PDF。`
          }
        </p>

        <div class="summary-metrics">
          <div class="metric-box">
            <div class="metric-val green">${nb.correctCount} / ${nb.totalCount}</div>
            <div class="metric-lbl">答對題數</div>
          </div>
          <div class="metric-box">
            <div class="metric-val">${acc}%</div>
            <div class="metric-lbl">本卷正確率</div>
          </div>
          <div class="metric-box">
            <div class="metric-val red">${nb.mistakes.length} 題</div>
            <div class="metric-lbl">收錄錯題</div>
          </div>
        </div>

        <div class="summary-actions">
          ${
            !nb.isPerfect
              ? `<button class="btn-primary" id="btn-open-new-nb">📒 打開本 Set 四宮格錯題簿</button>`
              : `<button class="btn-secondary" id="btn-goto-shelf">🏆 前往錯題簿書架查看勳章</button>`
          }
          ${
            session.lastGeneratedReportId
              ? `<button class="btn-success" id="btn-reopen-diag">📊 重溫第 ${nb.cycleNumber} 輪 5-Set 診斷報告</button>`
              : ""
          }
          ${
            nb.mode === "custom" && Array.isArray(nb.customUnitIds) && nb.customUnitIds.length > 0
              ? `<button class="btn-success" id="btn-continue-custom-set">🔁 繼續專項特訓 Set #${state.customSetCounter}（鎖定 ${nb.customUnitIds.length} 個課題）</button>`
              : ""
          }
          <button class="btn-secondary" id="btn-start-next-set">
            ▶ 開始下一份大循環 Set #${state.globalSetCounter}（第 ${state.currentSetIndex + 1}/5 Set）
          </button>
        </div>
      </div>
    `;

    const openNbBtn = document.getElementById("btn-open-new-nb");
    if (openNbBtn) {
      openNbBtn.addEventListener("click", () => {
        activeNotebookId = nb.id;
        activeMistakeFilter = "all";
        switchView("notebooks");
      });
    }

    const shelfBtn = document.getElementById("btn-goto-shelf");
    if (shelfBtn) {
      shelfBtn.addEventListener("click", () => {
        activeNotebookId = null;
        switchView("notebooks");
      });
    }

    const diagBtn = document.getElementById("btn-reopen-diag");
    if (diagBtn) {
      diagBtn.addEventListener("click", () => {
        const rep = state.diagnosticReports.find((r) => r.id === session.lastGeneratedReportId);
        if (rep) openDiagnosticModal(rep);
      });
    }

    const contCustomBtn = document.getElementById("btn-continue-custom-set");
    if (contCustomBtn) {
      contCustomBtn.addEventListener("click", () => startCustomTopicSet(nb.customUnitIds));
    }

    const nextSetBtn = document.getElementById("btn-start-next-set");
    if (nextSetBtn) {
      nextSetBtn.addEventListener("click", () => {
        state.selectedUnitIds = UNITS.map((u) => u.id);
        startNextCycleSet();
      });
    }
  }

  async function startNextCycleSet() {
    if (!Array.isArray(state.cycleUnitQuotas) || state.cycleUnitQuotas.length !== 5) {
      state.cycleUnitQuotas = generateCycleUnitQuotas();
    }
    const unitQuotaList = state.cycleUnitQuotas[state.currentSetIndex];
    const useAi = engineConfig.mode === "ai_gemini" && Boolean((engineConfig.geminiApiKey || "").trim());

    let newSetIds = [];

    if (useAi) {
      isGeneratingAiSet = true;
      switchView("quiz");
      try {
        newSetIds = await buildAiSetWithFallback(unitQuotaList);
        showToast("✨ AI 雲端無限引擎已成功生成 20 題全新 5** 試題！");
      } catch (err) {
        const seenSet = new Set(state.seenStaticIds || []);
        newSetIds = buildOfflineHybridSet(unitQuotaList, state.customQuestions, seenSet);
        state.seenStaticIds = Array.from(seenSet);
        showToast(`⚡ AI 引擎暫時不可用（${err.message}），已自動無縫切換至離線無限混合引擎！`);
      } finally {
        isGeneratingAiSet = false;
      }
    } else {
      const seenSet = new Set(state.seenStaticIds || []);
      newSetIds = buildOfflineHybridSet(unitQuotaList, state.customQuestions, seenSet);
      state.seenStaticIds = Array.from(seenSet);
    }

    state.cycleSets[state.currentSetIndex] = newSetIds.slice();
    state.activeSession = {
      mode: "cycle",
      setNumber: state.globalSetCounter,
      cycleNumber: state.cycleNumber,
      drillUnitId: null,
      drillUnitName: null,
      questionIds: newSetIds.slice(),
      currentIndex: 0,
      answers: {},
      completed: false
    };
    saveState();
    updateChrome();
    switchView("quiz");
  }

  /**
   * Topic-Locked Infinite Special Training Mode (20 questions strictly locked to selectedUnitIds)
   * Supports both Engine 1 (Offline Hybrid Infinite) and Engine 2 (Gemini AI Cloud + Seamless Fallback).
   */
  async function startCustomTopicSet(selectedIds) {
    const validIds = Array.from(new Set((selectedIds || []).map(Number))).filter((id) => UNIT_MAP.has(id));
    if (validIds.length === 0) {
      showToast("⚠️ 請至少勾選 1 個溫習課題");
      return;
    }

    // Build 20-slot unit quota strictly from selectedIds (balanced round-robin, then shuffled)
    const unitQuotaList = [];
    for (let i = 0; i < SET_SIZE; i++) {
      unitQuotaList.push(validIds[i % validIds.length]);
    }
    const shuffledQuota = shuffle(unitQuotaList);

    const useAi = engineConfig.mode === "ai_gemini" && Boolean((engineConfig.geminiApiKey || "").trim());
    let newSetIds = [];

    if (useAi) {
      isGeneratingAiSet = true;
      switchView("quiz");
      try {
        newSetIds = await buildAiSetWithFallback(shuffledQuota);
        showToast(`✨ AI 雲端引擎已生成 20 題鎖定 ${validIds.length} 個課題嘅專項特訓試題！`);
      } catch (err) {
        const seenSet = new Set(state.seenStaticIds || []);
        newSetIds = buildOfflineHybridSet(shuffledQuota, state.customQuestions, seenSet);
        state.seenStaticIds = Array.from(seenSet);
        showToast(`⚡ AI 引擎暫時不可用（${err.message}），已無縫切換至離線無限引擎生成專項特訓！`);
      } finally {
        isGeneratingAiSet = false;
      }
    } else {
      const seenSet = new Set(state.seenStaticIds || []);
      newSetIds = buildOfflineHybridSet(shuffledQuota, state.customQuestions, seenSet);
      state.seenStaticIds = Array.from(seenSet);
    }

    state.activeSession = {
      mode: "custom",
      setNumber: state.customSetCounter || 1,
      cycleNumber: state.cycleNumber,
      customUnitIds: validIds.slice(),
      drillUnitId: null,
      drillUnitName: null,
      questionIds: newSetIds.slice(),
      currentIndex: 0,
      answers: {},
      completed: false
    };
    saveState();
    updateChrome();
    switchView("quiz");
    showToast(`🎯 已啟動專項特訓 Set #${state.activeSession.setNumber}（嚴格鎖定 ${validIds.length} 個課題）`);
  }

  // ==================== MICRO / MACRO TOPIC FILTER UI ====================
  function getUnitHistoricalBadge(unitId) {
    const rec = state.unitHistory && state.unitHistory[unitId];
    // Also check if unit has any unmastered mistake in notebooks
    const hasUnmastered = state.notebooks.some((nb) =>
      nb.mistakes.some((m) => {
        const q = getQuestionById(m.questionId);
        return q && q.unitId === unitId && m.reviewStatus === "unmastered";
      })
    );
    if (!rec || rec.total === 0) {
      return { dot: "⚪", text: "未作答", cls: "", isWeak: hasUnmastered };
    }
    const pct = Math.round((rec.correct / rec.total) * 100);
    if (pct < 60) {
      return { dot: "🔴", text: `${pct}%`, cls: "stat-red", isWeak: true };
    }
    if (pct < 85) {
      return { dot: "🟡", text: `${pct}%`, cls: "stat-yellow", isWeak: hasUnmastered };
    }
    return { dot: "🟢", text: `${pct}%`, cls: "stat-green", isWeak: hasUnmastered };
  }

  function renderTopicFilter() {
    const card = document.getElementById("topic-filter-card");
    const microEl = document.getElementById("topic-list-micro");
    const macroEl = document.getElementById("topic-list-macro");
    const modePill = document.getElementById("topic-mode-pill");
    const collapseLbl = document.getElementById("topic-collapse-label");
    const hintEl = document.getElementById("topic-selection-hint");
    const toggleBtn = document.getElementById("topic-filter-toggle");
    if (!card || !microEl || !macroEl) return;

    const selectedSet = new Set(state.selectedUnitIds || []);
    const count = selectedSet.size;

    card.classList.toggle("collapsed", Boolean(state.filterCollapsed));
    if (collapseLbl) collapseLbl.textContent = state.filterCollapsed ? "展開篩選 ▾" : "收起 ▴";
    if (toggleBtn) toggleBtn.setAttribute("aria-expanded", String(!state.filterCollapsed));

    if (modePill) {
      modePill.classList.remove("locked-mode", "empty-mode");
      if (count === UNITS.length) {
        modePill.textContent = `全範圍 5-Set 大循環（12/12 課題）`;
      } else if (count > 0) {
        modePill.textContent = `目前鎖定：${count} 個課題專項無限刷題`;
        modePill.classList.add("locked-mode");
      } else {
        modePill.textContent = "未選擇課題（請至少勾選 1 個）";
        modePill.classList.add("empty-mode");
      }
    }

    if (hintEl) {
      if (count === UNITS.length) {
        hintEl.textContent = "已全選 12 個課題：套用後維持「5-Set 大循環（100 題全課題覆蓋）」模式。";
      } else if (count > 0) {
        hintEl.textContent = `已鎖定 ${count} 個課題：套用後進入【專項鎖定無限特訓模式】，100% 只出已選課題！`;
      } else {
        hintEl.textContent = "⚠️ 尚未勾選任何課題，請至少勾選 1 個溫習課題。";
      }
    }

    const renderGroup = (unitIds, container) => {
      container.innerHTML = unitIds
        .map((uid) => {
          const u = UNIT_MAP.get(uid);
          if (!u) return "";
          const checked = selectedSet.has(uid);
          const stat = getUnitHistoricalBadge(uid);
          const label = UNIT_DISPLAY_LABELS[uid] || u.name;
          return `
            <label class="topic-item-card ${checked ? "checked" : ""}" data-unit-id="${uid}">
              <span class="topic-item-left">
                <input type="checkbox" class="topic-checkbox" value="${uid}" ${checked ? "checked" : ""} />
                <span class="topic-item-name">${escapeHtml(label)}</span>
              </span>
              <span class="topic-item-stat ${stat.cls}" title="歷史作答狀態">${stat.dot} ${escapeHtml(stat.text)}</span>
            </label>
          `;
        })
        .join("");

      container.querySelectorAll(".topic-checkbox").forEach((cb) => {
        cb.addEventListener("change", () => {
          const uid = Number(cb.value);
          const next = new Set(state.selectedUnitIds || []);
          if (cb.checked) next.add(uid);
          else next.delete(uid);
          state.selectedUnitIds = Array.from(next).sort((a, b) => a - b);
          saveState();
          renderTopicFilter();
        });
      });
    };

    renderGroup(MICRO_UNIT_IDS, microEl);
    renderGroup(MACRO_UNIT_IDS, macroEl);
  }

  function startTargetedUnitDrill(unitId) {
    const unitObj = UNIT_MAP.get(unitId);
    if (!unitObj) return;

    // Pull 6 static questions of this unit + 4 fresh dynamic parametric questions of this unit = 10-question targeted drill
    const unitStaticIds = shuffle(QUESTIONS.filter((q) => q.unitId === unitId).map((q) => q.id)).slice(0, 6);
    const dynIds = [];
    if (typeof window.generateDynamicQuestion === "function") {
      for (let i = 0; i < 4; i++) {
        const dq = window.generateDynamicQuestion(unitId);
        state.customQuestions[dq.id] = dq;
        dynIds.push(dq.id);
      }
    }
    const drillIds = shuffle(unitStaticIds.concat(dynIds));
    while (drillIds.length < 10) {
      const fallback = QUESTIONS.find((q) => q.unitId === unitId && !drillIds.includes(q.id)) || QUESTIONS[0];
      drillIds.push(fallback.id);
    }

    state.activeSession = {
      mode: "drill",
      setNumber: state.globalSetCounter,
      cycleNumber: state.cycleNumber,
      drillUnitId: unitId,
      drillUnitName: unitObj.name,
      questionIds: drillIds,
      currentIndex: 0,
      answers: {},
      completed: false
    };
    saveState();
    closeDiagnosticModal();
    switchView("quiz");
    showToast(`⚡ 已啟動「${unitObj.name}」10 題弱項精準加練（含動態運算新題）！`);
  }

  // ==================== 5-SET DIAGNOSTIC ENGINE ====================
  function buildDiagnosticReport(cycleNumber) {
    const cycleNbs = state.notebooks.filter((n) => n.mode === "cycle" && n.cycleNumber === cycleNumber);
    const mistakeLookup = new Map();
    cycleNbs.forEach((nb) => {
      nb.mistakes.forEach((m) => {
        mistakeLookup.set(m.questionId, m);
      });
    });

    let totalQuestions = 0;
    let totalCorrect = 0;

    const unitStats = UNITS.map((u) => {
      const entries = Object.entries(state.cycleAnswers).filter(([, rec]) => rec.unitId === u.id);
      const count = entries.length;
      const correct = entries.filter(([, rec]) => rec.isCorrect).length;
      totalQuestions += count;
      totalCorrect += correct;

      const accuracy = count > 0 ? Math.round((correct / count) * 100) : 0;

      // Error reason frequency & review status check
      const reasonCounts = {};
      let unmasteredCount = 0;
      let partialCount = 0;
      const trapKeywords = [];

      entries.forEach(([qId, rec]) => {
        if (!rec.isCorrect) {
          const m = mistakeLookup.get(qId);
          const reason = (m && m.errorReason) || rec.errorReason || "概念混淆";
          reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
          if (!m || m.reviewStatus === "unmastered") unmasteredCount += 1;
          else if (m.reviewStatus === "partial") partialCount += 1;

          const q = getQuestionById(qId);
          if (q && q.examKeywords && q.examKeywords[0]) {
            trapKeywords.push(q.examKeywords[0]);
          }
        }
      });

      const topReason =
        Object.entries(reasonCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "無明顯錯因";

      // Classify into 3 tiers per specification:
      // Red: accuracy < 60% OR has unmastered mistakes
      // Yellow: (accuracy 60% - 84% OR has partial mistakes) AND not Red
      // Green: accuracy >= 85% AND no unresolved mistakes
      let tier = "green";
      if (accuracy < 60 || unmasteredCount > 0) {
        tier = "red";
      } else if (accuracy < 85 || partialCount > 0) {
        tier = "yellow";
      } else {
        tier = "green";
      }

      return {
        unitId: u.id,
        unitName: u.name,
        total: count,
        correct: correct,
        accuracy: accuracy,
        unmasteredCount: unmasteredCount,
        partialCount: partialCount,
        topReason: topReason,
        trapKeywords: Array.from(new Set(trapKeywords)).slice(0, 3),
        tier: tier
      };
    });

    const overallAccuracy = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;

    return {
      id: `rep_cycle_${cycleNumber}_${Date.now()}`,
      cycleNumber: cycleNumber,
      date: formatDate(),
      totalQuestions: totalQuestions,
      totalCorrect: totalCorrect,
      overallAccuracy: overallAccuracy,
      units: unitStats
    };
  }

  function getEstimatedDseGrade(acc) {
    if (acc >= 90) return "預計 HKDSE 等級：5**（頂尖穩奪）";
    if (acc >= 80) return "預計 HKDSE 等級：5*（衝刺 5**）";
    if (acc >= 70) return "預計 HKDSE 等級：5（穩固提分）";
    if (acc >= 58) return "預計 HKDSE 等級：4（需補盲點）";
    return "預計 HKDSE 等級：3 或以下（建議集中清錯題）";
  }

  function renderDiagnosticReportHTML(report) {
    const redUnits = report.units.filter((u) => u.tier === "red");
    const yellowUnits = report.units.filter((u) => u.tier === "yellow");
    const greenUnits = report.units.filter((u) => u.tier === "green");

    const radius = 46;
    const circumference = 2 * Math.PI * radius;
    const targetOffset = circumference * (1 - report.overallAccuracy / 100);

    return `
      <div class="report-card">
        <div class="report-hero">
          <div class="ring-wrap">
            <svg class="ring-svg" viewBox="0 0 112 112">
              <circle class="ring-bg" cx="56" cy="56" r="${radius}"></circle>
              <circle class="ring-fg" cx="56" cy="56" r="${radius}"
                stroke-dasharray="${circumference.toFixed(1)}"
                stroke-dashoffset="${circumference.toFixed(1)}"
                data-target-offset="${targetOffset.toFixed(1)}"></circle>
            </svg>
            <div class="ring-center">
              <span class="ring-pct">${report.overallAccuracy}%</span>
              <span class="ring-sub">${report.totalCorrect}/${report.totalQuestions}</span>
            </div>
          </div>

          <div class="report-hero-info">
            <h3>第 ${report.cycleNumber} 輪 5-Set（${report.totalQuestions} 題）全盤能力診斷</h3>
            <p class="report-hero-meta">
              完成日期：${escapeHtml(report.date)} ｜ 覆蓋單元：12 / 12 必修單元（無重複題目）
            </p>
            <span class="dse-grade-pill">🎯 ${escapeHtml(getEstimatedDseGrade(report.overallAccuracy))}</span>
          </div>
        </div>

        <div class="diag-tiers">
          <!-- RED TIER -->
          <div class="diag-tier tier-red">
            <h4 class="diag-tier-title">
              <span>🔴 唔熟悉嘅位置（正確率 &lt; 60% 或仍有「未懂」錯題）</span>
              <span>${redUnits.length} 個單元</span>
            </h4>
            ${
              redUnits.length === 0
                ? `<p class="diag-unit-detail">太出色了！本輪沒有單元落入紅區，所有單元均無「未懂」盲點。</p>`
                : `<div class="diag-unit-list">
                    ${redUnits
                      .map(
                        (u) => `
                      <div class="diag-unit-item">
                        <div class="diag-unit-top">
                          <span>${escapeHtml(u.unitName)}</span>
                          <span style="color: var(--coral);">${u.accuracy}% (${u.correct}/${u.total})</span>
                        </div>
                        <div class="diag-unit-detail">
                          常見錯因：<strong>${escapeHtml(u.topReason)}</strong>${
                          u.unmasteredCount > 0 ? ` ｜ 尚有 <strong>${u.unmasteredCount} 題未懂</strong>` : ""
                        }
                        </div>
                        <button class="btn-danger btn-sm btn-drill-unit" data-unit-id="${u.unitId}">
                          ⚡ 一鍵針對此弱項加練 10 題
                        </button>
                      </div>
                    `
                      )
                      .join("")}
                  </div>`
            }
          </div>

          <!-- YELLOW TIER -->
          <div class="diag-tier tier-yellow">
            <h4 class="diag-tier-title">
              <span>🟡 可以進步嘅位置（正確率 60% – 84% 或標記「半懂」）</span>
              <span>${yellowUnits.length} 個單元</span>
            </h4>
            ${
              yellowUnits.length === 0
                ? `<p class="diag-unit-detail">本輪沒有單元處於黃區。</p>`
                : `<div class="diag-unit-list">
                    ${yellowUnits
                      .map(
                        (u) => `
                      <div class="diag-unit-item">
                        <div class="diag-unit-top">
                          <span>${escapeHtml(u.unitName)}</span>
                          <span style="color: var(--amber);">${u.accuracy}% (${u.correct}/${u.total})</span>
                        </div>
                        <div class="diag-unit-detail">
                          易中陷阱點：${
                            u.trapKeywords.length > 0
                              ? escapeHtml(u.trapKeywords.join("、"))
                              : "複合敘述題與字眼辨析"
                          }。建議重溫該單元四宮格避坑口訣，再衝破 85% 門檻！
                        </div>
                      </div>
                    `
                      )
                      .join("")}
                  </div>`
            }
          </div>

          <!-- GREEN TIER -->
          <div class="diag-tier tier-green">
            <h4 class="diag-tier-title">
              <span>🟢 經已掌握嘅位置（正確率 ≥ 85% 且無未解決錯題）</span>
              <span>${greenUnits.length} 個單元</span>
            </h4>
            ${
              greenUnits.length === 0
                ? `<p class="diag-unit-detail">繼續清理錯題簿並將「未懂」標記轉為「已掌握」，即可解鎖 5** 穩定勳章！</p>`
                : `<div class="diag-unit-list">
                    ${greenUnits
                      .map(
                        (u) => `
                      <div class="diag-unit-item">
                        <div class="diag-unit-top">
                          <span>${escapeHtml(u.unitName)}</span>
                          <span style="color: var(--emerald);">🏅 ${u.accuracy}% (5** 穩定)</span>
                        </div>
                        <div class="diag-unit-detail">已達 HKDSE 5** 穩定水準，表現極佳！</div>
                      </div>
                    `
                      )
                      .join("")}
                  </div>`
            }
          </div>
        </div>
      </div>
    `;
  }

  function animateDiagnosticRings(container) {
    if (!container) return;
    requestAnimationFrame(() => {
      setTimeout(() => {
        container.querySelectorAll(".ring-fg[data-target-offset]").forEach((circle) => {
          circle.style.strokeDashoffset = circle.dataset.targetOffset;
        });
      }, 60);
    });
  }

  function bindDrillButtons(container) {
    if (!container) return;
    container.querySelectorAll(".btn-drill-unit").forEach((btn) => {
      btn.addEventListener("click", () => {
        const unitId = Number(btn.dataset.unitId);
        startTargetedUnitDrill(unitId);
      });
    });
  }

  function openDiagnosticModal(report) {
    const modal = document.getElementById("diagnostic-modal");
    const title = document.getElementById("modal-report-title");
    const body = document.getElementById("modal-report-body");
    if (!modal || !body) return;

    title.textContent = `第 ${report.cycleNumber} 輪 5-Set（${report.totalQuestions} 題）學習診斷報告`;
    body.innerHTML = renderDiagnosticReportHTML(report);
    modal.hidden = false;
    animateDiagnosticRings(body);
    bindDrillButtons(body);
  }

  function closeDiagnosticModal() {
    const modal = document.getElementById("diagnostic-modal");
    if (modal) modal.hidden = true;
  }

  function renderReportsView() {
    const overviewEl = document.getElementById("current-cycle-overview");
    const reportsEl = document.getElementById("reports-container");

    // Current Cycle Live Coverage
    const coveredMap = new Map();
    Object.values(state.cycleAnswers).forEach((rec) => {
      if (!rec) return;
      const cur = coveredMap.get(rec.unitId) || { total: 0, correct: 0 };
      cur.total += 1;
      if (rec.isCorrect) cur.correct += 1;
      coveredMap.set(rec.unitId, cur);
    });

    overviewEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
        <div>
          <h3 style="margin:0;">🔄 進行中：第 ${state.cycleNumber} 輪 5-Set 大循環（已完成 ${state.currentSetIndex} / 5 Set）</h3>
          <p class="section-desc" style="margin-top:4px;">完成第 5 Set（滿 100 題）後將自動結算並彈出本輪全盤能力診斷報告。</p>
        </div>
        <span class="cycle-pill">已覆蓋 ${coveredMap.size} / 12 單元</span>
      </div>
      <div class="unit-coverage-grid">
        ${UNITS.map((u) => {
          const stat = coveredMap.get(u.id);
          const cls = stat ? "unit-cov-pill covered" : "unit-cov-pill";
          const rightText = stat ? `${stat.correct}/${stat.total} 題` : "待抽題";
          return `<div class="${cls}"><span>${escapeHtml(u.name.replace(/^單元 \d+：/, `${u.code} `))}</span><strong>${rightText}</strong></div>`;
        }).join("")}
      </div>
    `;

    // Archived Reports
    if (state.diagnosticReports.length === 0) {
      reportsEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📊</div>
          <h3>尚未生成 5-Set 診斷報告</h3>
          <p>連續完成 5 個 Set（共 100 題全範圍綜合卷）後，系統將自動生成你的專屬 12 單元三層能力診斷報告。</p>
        </div>
      `;
    } else {
      reportsEl.innerHTML = state.diagnosticReports.map((r) => renderDiagnosticReportHTML(r)).join("");
      animateDiagnosticRings(reportsEl);
      bindDrillButtons(reportsEl);
    }
  }

  // ==================== MISTAKE NOTEBOOKS VIEW ====================
  function renderNotebooksShelf() {
    document.getElementById("notebooks-shelf-view").hidden = false;
    document.getElementById("notebook-detail-view").hidden = true;

    const statsEl = document.getElementById("shelf-stats");
    const gridEl = document.getElementById("notebooks-grid");

    const totalBooks = state.notebooks.length;
    const totalMistakes = getTotalMistakesCount();
    const masteredCount = state.notebooks.reduce(
      (sum, nb) => sum + nb.mistakes.filter((m) => m.reviewStatus === "mastered").length,
      0
    );

    statsEl.innerHTML = `
      <span class="stat-chip">📚 累計分冊：${totalBooks} 本</span>
      <span class="stat-chip">📌 總錯題：${totalMistakes} 題</span>
      <span class="stat-chip" style="color:var(--emerald);">✅ 已掌握：${masteredCount} 題</span>
    `;

    if (state.notebooks.length === 0) {
      gridEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📒</div>
          <h3>書架暫時未有錯題簿</h3>
          <p>完成目前 Set 的 20 道 MC 題後，系統會自動將答錯的題目封裝成專屬的四宮格錯題簿分冊！</p>
          <button class="btn-primary" id="btn-empty-goto-quiz" style="margin-top:12px;">前往繼續刷題 →</button>
        </div>
      `;
      const goBtn = document.getElementById("btn-empty-goto-quiz");
      if (goBtn) goBtn.addEventListener("click", () => switchView("quiz"));
      return;
    }

    gridEl.innerHTML = state.notebooks
      .map((nb) => {
        const title =
          nb.mode === "drill"
            ? `弱項加練錯題簿（${nb.drillUnitName}）`
            : nb.mode === "custom"
            ? nb.isPerfect
              ? `專項特訓 Set #${nb.setNumber} 全對滿分勳章 🏆`
              : `專項特訓 Set #${nb.setNumber} 錯題簿`
            : nb.isPerfect
            ? `Set #${nb.setNumber} 全對滿分勳章 🏆`
            : `Set #${nb.setNumber} 錯題簿`;
        const subMetaLine =
          nb.mode === "custom" && Array.isArray(nb.customUnitIds)
            ? `${nb.date} ｜ 專項鎖定 ${nb.customUnitIds.length} 個課題`
            : `${nb.date} ｜ 第 ${nb.cycleNumber} 輪大循環`;
        const unmastered = nb.mistakes.filter((m) => m.reviewStatus === "unmastered").length;
        const partial = nb.mistakes.filter((m) => m.reviewStatus === "partial").length;
        const mastered = nb.mistakes.filter((m) => m.reviewStatus === "mastered").length;

        return `
          <article class="notebook-card ${nb.isPerfect ? "perfect-card" : ""}" data-nb-id="${nb.id}">
            <div class="nb-head">
              <div>
                <h3 class="nb-title">${escapeHtml(title)}</h3>
                <div class="nb-date">${escapeHtml(subMetaLine)}</div>
              </div>
              <span class="nb-pill ${nb.isPerfect ? "perfect" : "errors"}">
                ${nb.isPerfect ? `滿分 ${nb.correctCount}/${nb.totalCount}` : `錯 ${nb.mistakes.length} 題`}
              </span>
            </div>

            <div class="nb-meta">
              ${
                nb.isPerfect
                  ? `<span>🌟 20 題零失誤，達 5** 頂尖水準！</span>`
                  : `<span>🔴 未懂 ${unmastered}</span><span>🟡 半懂 ${partial}</span><span>🟢 已掌握 ${mastered}</span>`
              }
            </div>

            <div class="nb-footer">
              <span>${nb.isPerfect ? "滿分榮譽紀錄" : "打開 2×2 四宮格錯題簿"}</span>
              <span>${nb.isPerfect ? "🏆" : "→"}</span>
            </div>
          </article>
        `;
      })
      .join("");

    gridEl.querySelectorAll(".notebook-card").forEach((card) => {
      card.addEventListener("click", () => {
        const nb = state.notebooks.find((n) => n.id === card.dataset.nbId);
        if (!nb) return;
        if (nb.isPerfect) {
          spawnConfetti();
          showToast(`🏆 Set #${nb.setNumber} 全對滿分（${nb.correctCount}/${nb.totalCount}），無錯題紀錄！`);
          return;
        }
        activeNotebookId = nb.id;
        activeMistakeFilter = "all";
        renderNotebookDetail(nb.id);
      });
    });
  }

  function renderNotebookDetail(nbId) {
    const nb = state.notebooks.find((n) => n.id === nbId);
    if (!nb) {
      activeNotebookId = null;
      renderNotebooksShelf();
      return;
    }

    document.getElementById("notebooks-shelf-view").hidden = true;
    document.getElementById("notebook-detail-view").hidden = false;

    const titleText =
      nb.mode === "drill"
        ? `弱項加練錯題簿（${nb.drillUnitName}）`
        : nb.mode === "custom"
        ? `專項特訓 Set #${nb.setNumber} 錯題簿`
        : `Set #${nb.setNumber} 錯題簿`;
    document.getElementById("detail-notebook-title").textContent = titleText;
    document.getElementById("detail-notebook-meta").textContent = `${nb.date} ｜ 答對 ${nb.correctCount}/${nb.totalCount} ｜ 錯 ${nb.mistakes.length} 題`;

    // Update filter pills active state
    document.querySelectorAll("#mistake-filter-pills .filter-pill").forEach((pill) => {
      pill.classList.toggle("active", pill.dataset.filter === activeMistakeFilter);
    });

    const filteredMistakes = nb.mistakes.filter((m) => {
      if (activeMistakeFilter === "all") return true;
      return m.reviewStatus === activeMistakeFilter;
    });

    const listEl = document.getElementById("four-quadrant-list");
    if (filteredMistakes.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">✨</div>
          <h3>此篩選條件下沒有錯題</h3>
          <p>你可以切換上方篩選標籤檢視本冊所有錯題。</p>
        </div>
      `;
      return;
    }

    const setPillLabel =
      nb.mode === "drill"
        ? "弱項加練"
        : nb.mode === "custom"
        ? `專項特訓 Set #${nb.setNumber}`
        : `Set #${nb.setNumber}`;

    listEl.innerHTML = filteredMistakes
      .map((m, idx) => {
        const q = getQuestionById(m.questionId);
        if (!q) return "";
        const delayMs = Math.min(idx * 70, 420);

        const optionsListHtml = ["A", "B", "C", "D"]
          .map((letter) => {
            let cls = "q1-opt";
            let prefix = `${letter}.`;
            if (letter === q.correctAnswer) {
              cls += " opt-correct";
              prefix = `✓ ${letter}.`;
            } else if (letter === m.selectedOption) {
              cls += " opt-wrong";
              prefix = `✗ ${letter}.`;
            }
            return `<li class="${cls}"><span>${prefix}</span><span>${escapeHtml(q.options[letter])}</span></li>`;
          })
          .join("");

        const errorOptionsHtml = ERROR_REASONS.map(
          (r) => `<option value="${escapeHtml(r)}" ${m.errorReason === r ? "selected" : ""}>${escapeHtml(r)}</option>`
        ).join("");

        const blindSpot = q.distractorDiagnosis[m.selectedOption] || "請重溫題目關鍵條件與經濟學定義。";

        return `
          <article class="mistake-sheet" style="animation-delay: ${delayMs}ms" data-qid="${q.id}">
            <!-- Top Header Bar with Double Black Line -->
            <header class="sheet-header">
              <div class="sheet-title-block">
                <h3 class="sheet-main-title">【MC 題型專用錯題簿】</h3>
                <span class="sheet-set-pill">${escapeHtml(setPillLabel)} · #${idx + 1}</span>
              </div>

              <div class="sheet-meta-rows">
                <div class="sheet-meta-row">
                  <span class="meta-item"><strong>日期：</strong>${escapeHtml(nb.date)}</span>
                  <span class="meta-sep">｜</span>
                  <span class="meta-item"><strong>科目：</strong>HKDSE Economics</span>
                  <span class="meta-sep">｜</span>
                  <span class="meta-item"><strong>單元：</strong>${escapeHtml(q.unit)}</span>
                </div>
                <div class="sheet-meta-row">
                  <span class="meta-item"><strong>難度：</strong><span class="difficulty-stars">${renderStars(q.difficulty)}</span></span>
                  <span class="meta-sep">｜</span>
                  <span class="meta-item">
                    <strong>錯因：</strong>
                    <select class="error-reason-select" data-qid="${q.id}" aria-label="錯因分類">
                      ${errorOptionsHtml}
                    </select>
                  </span>
                </div>
              </div>
            </header>

            <!-- 2x2 Four-Quadrant Grid -->
            <div class="quadrant-grid">
              <!-- Top-Left: Q1 -->
              <section class="quadrant q-box-1">
                <h4 class="quadrant-title">
                  <span>1. 題目 &amp; 來源</span>
                  <span class="badge badge-source-${q.sourceType}">${escapeHtml(SOURCE_LABELS[q.sourceType])}</span>
                </h4>
                <div style="font-size:0.75rem; color:#475569; margin-bottom:6px; font-weight:600;">
                  題源：${escapeHtml(q.source)}
                </div>
                <p class="q1-stem">${escapeHtml(q.question)}</p>
                <ul class="q1-options">
                  ${optionsListHtml}
                </ul>
              </section>

              <!-- Top-Right: Q2 -->
              <section class="quadrant q-box-2">
                <h4 class="quadrant-title">
                  <span>2. 錯因分析（當時點諗？）</span>
                  <span style="font-size:0.76rem; color:var(--coral);">誤選 ${m.selectedOption} → 正解 ${q.correctAnswer}</span>
                </h4>
                <div class="q2-diagnosis">
                  <strong>盲點剖析：</strong>${escapeHtml(blindSpot)}
                </div>
                <div class="q2-note-label">✍️ 個人覆盤筆記（自動儲存）：</div>
                <textarea class="q2-note-input" data-qid="${q.id}" placeholder="記下當時為何中伏、下次審題要留意的字眼...">${escapeHtml(m.customNote || "")}</textarea>
              </section>

              <!-- Bottom-Left: Q3 -->
              <section class="quadrant q-box-3">
                <h4 class="quadrant-title">
                  <span>3. 正確步驟 &amp; 關鍵概念</span>
                </h4>
                <div class="keyword-chips">
                  ${q.examKeywords.map((kw) => `<span class="keyword-chip">${escapeHtml(kw)}</span>`).join("")}
                </div>
                <ol class="q3-steps">
                  ${q.stepByStepLogic.map((step) => `<li>${escapeHtml(step.replace(/^\d+\.\s*/, ""))}</li>`).join("")}
                </ol>
              </section>

              <!-- Bottom-Right: Q4 -->
              <section class="quadrant q-box-4">
                <div>
                  <h4 class="quadrant-title">
                    <span>4. 避坑指南 / 技巧</span>
                  </h4>
                  <div class="q4-tip">💡 ${escapeHtml(q.pitfallTip)}</div>
                </div>

                <div class="q4-review-bar" data-qid="${q.id}">
                  <span>複習標記（</span>
                  <button type="button" class="review-choice ${m.reviewStatus === "mastered" ? "active-mastered" : ""}" data-status="mastered">
                    ${m.reviewStatus === "mastered" ? "☑" : "☐"} 已掌握
                  </button>
                  <button type="button" class="review-choice ${m.reviewStatus === "partial" ? "active-partial" : ""}" data-status="partial">
                    ${m.reviewStatus === "partial" ? "☑" : "☐"} 半懂
                  </button>
                  <button type="button" class="review-choice ${m.reviewStatus === "unmastered" ? "active-unmastered" : ""}" data-status="unmastered">
                    ${m.reviewStatus === "unmastered" ? "☑" : "☐"} 未懂
                  </button>
                  <span>）</span>
                </div>
              </section>
            </div>
          </article>
        `;
      })
      .join("");

    // Bind interactive controls inside the 2x2 sheets
    listEl.querySelectorAll(".error-reason-select").forEach((sel) => {
      sel.addEventListener("change", () => {
        const m = nb.mistakes.find((item) => item.questionId === sel.dataset.qid);
        if (m) {
          m.errorReason = sel.value;
          saveState();
          showToast("已更新錯因分類");
        }
      });
    });

    listEl.querySelectorAll(".q2-note-input").forEach((ta) => {
      ta.addEventListener("input", () => {
        const m = nb.mistakes.find((item) => item.questionId === ta.dataset.qid);
        if (m) {
          m.customNote = ta.value;
          saveState();
        }
      });
    });

    listEl.querySelectorAll(".q4-review-bar").forEach((bar) => {
      const qid = bar.dataset.qid;
      bar.querySelectorAll(".review-choice").forEach((btn) => {
        btn.addEventListener("click", () => {
          const m = nb.mistakes.find((item) => item.questionId === qid);
          if (!m) return;
          m.reviewStatus = btn.dataset.status;
          saveState();
          renderNotebookDetail(nb.id);
        });
      });
    });
  }

  // ==================== SETTINGS & JSON SYNC ====================
  function renderSettingsView() {
    const tableWrap = document.getElementById("bank-stats-table");
    if (tableWrap) {
      let totalA = 0, totalB = 0, totalC = 0;
      const rows = UNITS.map((u) => {
        const qs = QUESTIONS.filter((q) => q.unitId === u.id);
        const a = qs.filter((q) => q.sourceType === "HKEAA").length;
        const b = qs.filter((q) => q.sourceType === "HKCEE").length;
        const c = qs.filter((q) => q.sourceType === "HKDSE").length;
        totalA += a;
        totalB += b;
        totalC += c;
        return `
          <tr>
            <td><strong>${escapeHtml(u.name)}</strong></td>
            <td>${a} 題</td>
            <td>${b} 題</td>
            <td>${c} 題</td>
            <td><strong>${qs.length} 題</strong></td>
          </tr>
        `;
      }).join("");

      tableWrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>HKDSE 經濟科必修單元（共 12 單元）</th>
              <th>A｜考評局樣本/練習卷</th>
              <th>B｜歷屆會考 CEE</th>
              <th>C｜歷屆 DSE PP</th>
              <th>動態運算模型</th>
              <th>小計</th>
            </tr>
          </thead>
          <tbody>
            ${UNITS.map((u) => {
              const qs = QUESTIONS.filter((q) => q.unitId === u.id);
              const a = qs.filter((q) => q.sourceType === "HKEAA").length;
              const b = qs.filter((q) => q.sourceType === "HKCEE").length;
              const c = qs.filter((q) => q.sourceType === "HKDSE").length;
              return `
                <tr>
                  <td><strong>${escapeHtml(u.name)}</strong></td>
                  <td>${a} 題</td>
                  <td>${b} 題</td>
                  <td>${c} 題</td>
                  <td style="color:#0f766e; font-weight:700;">2 組 (∞)</td>
                  <td><strong>${qs.length} 精選 + ∞</strong></td>
                </tr>
              `;
            }).join("")}
            <tr style="background:#f1f5f9; font-weight:800;">
              <td>雙引擎無限題庫總計</td>
              <td>${totalA} 題</td>
              <td>${totalB} 題</td>
              <td>${totalC} 題</td>
              <td style="color:#0f766e;">${window.DYNAMIC_TEMPLATE_COUNT || 24} 組 (∞ 無限)</td>
              <td>${QUESTIONS.length} 精選 + ∞ 動態 / AI</td>
            </tr>
          </tbody>
        </table>
      `;
    }

    const pwaBadge = document.getElementById("pwa-status-badge");
    if (pwaBadge) {
      if ("serviceWorker" in navigator) {
        pwaBadge.textContent = "✅ Service Worker 離線快取已就緒，支援 Safari 加入主畫面全螢幕離線使用";
      } else {
        pwaBadge.textContent = "ℹ️ 目前瀏覽器不支援 Service Worker，仍可正常本地使用與儲存進度";
      }
    }
  }

  function exportJsonBackup() {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: "HKDSE_ECON_5STAR_SPA",
      state: state
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `HKDSE_ECON_5star_backup_${formatDate().replace(/\//g, "-")}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("⬇️ 已匯出 JSON 跨裝置備份檔案");
  }

  function importJsonBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const incoming = parsed && parsed.state ? parsed.state : parsed;
        if (!incoming || !Array.isArray(incoming.cycleSets) || !Array.isArray(incoming.notebooks)) {
          throw new Error("Invalid backup format");
        }
        state = incoming;
        saveState();
        updateChrome();
        switchView("quiz");
        showToast("⬆️ 備份還原成功！已同步所有進度與錯題簿");
      } catch (e) {
        showToast("❌ 匯入失敗：檔案格式不正確");
      }
    };
    reader.readAsText(file);
  }

  // ==================== EVENT BINDINGS & INIT ====================
  function bindGlobalEvents() {
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.view === "notebooks") {
          activeNotebookId = null;
        }
        switchView(btn.dataset.view);
      });
    });

    const brandHome = document.getElementById("brand-home");
    if (brandHome) {
      brandHome.addEventListener("click", () => switchView("quiz"));
    }

    const exitDrillBtn = document.getElementById("btn-exit-drill");
    if (exitDrillBtn) {
      exitDrillBtn.addEventListener("click", () => {
        state.selectedUnitIds = UNITS.map((u) => u.id);
        startNextCycleSet();
        showToast("已返回 5-Set 全範圍大循環綜合卷");
      });
    }

    // Topic Filter Card events
    const filterToggle = document.getElementById("topic-filter-toggle");
    if (filterToggle) {
      filterToggle.addEventListener("click", () => {
        state.filterCollapsed = !state.filterCollapsed;
        saveState();
        renderTopicFilter();
      });
    }

    const btnTopicAll = document.getElementById("btn-topic-select-all");
    if (btnTopicAll) {
      btnTopicAll.addEventListener("click", () => {
        state.selectedUnitIds = UNITS.map((u) => u.id);
        saveState();
        renderTopicFilter();
      });
    }

    const btnTopicClear = document.getElementById("btn-topic-clear-all");
    if (btnTopicClear) {
      btnTopicClear.addEventListener("click", () => {
        state.selectedUnitIds = [];
        saveState();
        renderTopicFilter();
      });
    }

    const btnTopicWeak = document.getElementById("btn-topic-select-weak");
    if (btnTopicWeak) {
      btnTopicWeak.addEventListener("click", () => {
        const weakIds = UNITS.map((u) => u.id).filter((uid) => getUnitHistoricalBadge(uid).isWeak);
        if (weakIds.length === 0) {
          showToast("🎉 目前未有 🔴 弱項課題（<60% 或未懂錯題），你可以先刷題或手動勾選想練嘅課題！");
          return;
        }
        state.selectedUnitIds = weakIds;
        saveState();
        renderTopicFilter();
        showToast(`🔴 已自動勾選 ${weakIds.length} 個弱項課題，按「套用課題」即可開始專項特訓！`);
      });
    }

    const btnToggleMicro = document.getElementById("btn-toggle-micro");
    if (btnToggleMicro) {
      btnToggleMicro.addEventListener("click", () => {
        const cur = new Set(state.selectedUnitIds || []);
        const allMicroSelected = MICRO_UNIT_IDS.every((id) => cur.has(id));
        MICRO_UNIT_IDS.forEach((id) => (allMicroSelected ? cur.delete(id) : cur.add(id)));
        state.selectedUnitIds = Array.from(cur).sort((a, b) => a - b);
        saveState();
        renderTopicFilter();
      });
    }

    const btnToggleMacro = document.getElementById("btn-toggle-macro");
    if (btnToggleMacro) {
      btnToggleMacro.addEventListener("click", () => {
        const cur = new Set(state.selectedUnitIds || []);
        const allMacroSelected = MACRO_UNIT_IDS.every((id) => cur.has(id));
        MACRO_UNIT_IDS.forEach((id) => (allMacroSelected ? cur.delete(id) : cur.add(id)));
        state.selectedUnitIds = Array.from(cur).sort((a, b) => a - b);
        saveState();
        renderTopicFilter();
      });
    }

    const btnApplyFilter = document.getElementById("btn-apply-topic-filter");
    if (btnApplyFilter) {
      btnApplyFilter.addEventListener("click", () => {
        const sel = state.selectedUnitIds || [];
        if (sel.length === 0) {
          showToast("⚠️ 請至少勾選 1 個溫習課題");
          return;
        }
        state.filterCollapsed = true;
        saveState();
        if (sel.length === UNITS.length) {
          startNextCycleSet();
          showToast("✅ 已切換回全範圍 5-Set 大循環模式！");
        } else {
          startCustomTopicSet(sel);
        }
      });
    }

    const backShelfBtn = document.getElementById("btn-back-shelf");
    if (backShelfBtn) {
      backShelfBtn.addEventListener("click", () => {
        activeNotebookId = null;
        renderNotebooksShelf();
      });
    }

    document.querySelectorAll("#mistake-filter-pills .filter-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        activeMistakeFilter = pill.dataset.filter;
        if (activeNotebookId) renderNotebookDetail(activeNotebookId);
      });
    });

    const exportPdfBtn = document.getElementById("btn-export-pdf");
    if (exportPdfBtn) {
      exportPdfBtn.addEventListener("click", () => {
        window.print();
      });
    }

    const closeModalBtn = document.getElementById("btn-close-modal");
    if (closeModalBtn) {
      closeModalBtn.addEventListener("click", closeDiagnosticModal);
    }

    const modalBackdrop = document.getElementById("diagnostic-modal");
    if (modalBackdrop) {
      modalBackdrop.addEventListener("click", (e) => {
        if (e.target === modalBackdrop) closeDiagnosticModal();
      });
    }

    // Dual-Engine Settings Modal events
    const openEngineBtn = document.getElementById("btn-open-engine-modal");
    const engineModal = document.getElementById("engine-modal");
    const closeEngineBtn = document.getElementById("btn-close-engine-modal");
    const radioOffline = document.getElementById("radio-engine-offline");
    const radioAi = document.getElementById("radio-engine-ai");
    const cardOffline = document.getElementById("engine-card-offline");
    const cardAi = document.getElementById("engine-card-ai");
    const keyInput = document.getElementById("input-gemini-key");
    const modelSelect = document.getElementById("select-gemini-model");
    const toggleKeyBtn = document.getElementById("btn-toggle-key-vis");
    const statusLine = document.getElementById("engine-modal-status");
    const saveEngineBtn = document.getElementById("btn-save-engine");
    const saveAndNewSetBtn = document.getElementById("btn-save-and-new-set");

    function syncEngineModalUI() {
      const mode = radioAi && radioAi.checked ? "ai_gemini" : "offline_hybrid";
      if (cardOffline) cardOffline.classList.toggle("selected", mode === "offline_hybrid");
      if (cardAi) cardAi.classList.toggle("selected", mode === "ai_gemini");
      if (statusLine) {
        statusLine.textContent =
          mode === "ai_gemini"
            ? "目前選擇：AI 雲端無限原創引擎（離線或限額時自動降級至本地離線無限引擎）"
            : `目前選擇：離線無限混合引擎（108 題精選庫 ＋ ${window.DYNAMIC_TEMPLATE_COUNT || 24} 組動態運算模板，完全離線）`;
      }
    }

    function openEngineModal() {
      if (!engineModal) return;
      if (radioOffline) radioOffline.checked = engineConfig.mode !== "ai_gemini";
      if (radioAi) radioAi.checked = engineConfig.mode === "ai_gemini";
      if (keyInput) keyInput.value = engineConfig.geminiApiKey || "";
      if (modelSelect) modelSelect.value = engineConfig.geminiModel || "gemini-2.5-flash";
      syncEngineModalUI();
      engineModal.hidden = false;
    }

    function closeEngineModal() {
      if (engineModal) engineModal.hidden = true;
    }

    function applyEngineFromModal() {
      const selectedMode = radioAi && radioAi.checked ? "ai_gemini" : "offline_hybrid";
      const apiKey = keyInput ? keyInput.value.trim() : "";
      if (selectedMode === "ai_gemini" && !apiKey) {
        showToast("⚠️ 請先輸入 Gemini API Key，或切換回離線無限混合引擎");
        return false;
      }
      engineConfig = {
        mode: selectedMode,
        geminiApiKey: apiKey,
        geminiModel: modelSelect ? modelSelect.value : "gemini-2.5-flash"
      };
      saveEngineConfig();
      updateChrome();
      return true;
    }

    if (openEngineBtn) openEngineBtn.addEventListener("click", openEngineModal);
    if (closeEngineBtn) closeEngineBtn.addEventListener("click", closeEngineModal);
    if (engineModal) {
      engineModal.addEventListener("click", (e) => {
        if (e.target === engineModal) closeEngineModal();
      });
    }
    if (radioOffline) radioOffline.addEventListener("change", syncEngineModalUI);
    if (radioAi) radioAi.addEventListener("change", syncEngineModalUI);
    if (toggleKeyBtn && keyInput) {
      toggleKeyBtn.addEventListener("click", () => {
        const isPwd = keyInput.type === "password";
        keyInput.type = isPwd ? "text" : "password";
        toggleKeyBtn.textContent = isPwd ? "隱藏" : "顯示";
      });
    }
    if (saveEngineBtn) {
      saveEngineBtn.addEventListener("click", () => {
        if (!applyEngineFromModal()) return;
        closeEngineModal();
        showToast(
          engineConfig.mode === "ai_gemini"
            ? "✅ 已啟用 AI 雲端無限原創引擎（將於下次開新 Set 時生效）"
            : "✅ 已切換至離線無限混合引擎（108 題精選 ＋ 動態無限題庫）"
        );
      });
    }
    if (saveAndNewSetBtn) {
      saveAndNewSetBtn.addEventListener("click", () => {
        if (!applyEngineFromModal()) return;
        closeEngineModal();
        const sel = state.selectedUnitIds || UNITS.map((u) => u.id);
        if (sel.length > 0 && sel.length < UNITS.length) {
          startCustomTopicSet(sel);
        } else {
          startNextCycleSet();
        }
      });
    }

    const exportJsonBtn = document.getElementById("btn-export-json");
    if (exportJsonBtn) {
      exportJsonBtn.addEventListener("click", exportJsonBackup);
    }

    const importJsonInput = document.getElementById("input-import-json");
    if (importJsonInput) {
      importJsonInput.addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        importJsonBackup(file);
        importJsonInput.value = "";
      });
    }

    const resetBtn = document.getElementById("btn-reset-all");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        if (window.confirm("確定要清除全部刷題進度、四宮格錯題簿與診斷報告並重新開始嗎？")) {
          state = createFreshState();
          activeNotebookId = null;
          saveState();
          updateChrome();
          switchView("quiz");
          showToast("已重置學習紀錄，從第 1 輪 Set #1 重新出發！");
        }
      });
    }
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {
          // Ignore SW registration failure on file:// or unsupported origins
        });
      });
    }
  }

  // Expose minimal debug/test hook for verification without polluting globals
  window.__ECON_APP__ = {
    getState: () => state,
    generateCycleSets: generateCycleSets,
    startNextCycleSet: startNextCycleSet,
    switchView: switchView
  };

  // Boot
  bindGlobalEvents();
  registerServiceWorker();
  updateChrome();
  renderQuizView(true);
})();

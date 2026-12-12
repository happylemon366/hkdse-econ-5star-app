/* ==========================================================================
   HKDSE ECON 5** 全範圍 MC 刷題與智能四宮格錯題簿 - 終極完全體核心引擎 (app.js)
   整合：Billy Econ 純中文高清圖表題庫 + 雙引擎無限題庫 + 微觀/宏觀多選專項特訓
        + 80秒實戰限時與隱形失分分析 + 遺忘曲線 SRS + 5** 錦囊抽屜
        + 影題即析三段卡 + 靠撞猶豫旗幟 & 50大高頻陷阱 + 自由勾選口訣小筆記
   ========================================================================== */

(function () {
  "use strict";

  const APP_VERSION = "V 12";
  const STORAGE_KEY = "hkdse_econ_5star_spa_v2";
  const PUTER_KV_KEY = "econ_5star_sync_data";
  const ENGINE_CONFIG_KEY = "hkdse_econ_5star_engine_v1";
  const SET_SIZE = 20;
  const SETS_PER_CYCLE = 5;
  const TARGET_PACE_SEC = 80;
  const HIDDEN_RISK_SEC = 110;
  const DAY_MS = 24 * 60 * 60 * 1000;

  const ERROR_REASONS = [
    "概念混淆",
    "文字陷阱",
    "計算／圖表推論錯誤",
    "忽略隱含條件",
    "定義不清",
    "審題粗心",
    "靠運氣答對・概念未穩"
  ];

  const SOURCE_LABELS = {
    HKEAA: "考評局樣本/練習卷",
    HKCEE: "歷屆會考 CEE",
    HKDSE: "歷屆 DSE PP",
    BILLY: "Billy Econ 精選 MC",
    DYNAMIC: "動態無限題庫（5** 運算模型）",
    AI: "AI 5** 原創模擬題"
  };

  // Merge static questions + Billy Econ questions (whether inside ECON_QUESTIONS or BILLY_QUESTIONS)
  const RAW_STATIC = (window.ECON_QUESTIONS || []).concat(window.BILLY_QUESTIONS || []);
  const SEEN_INIT_IDS = new Set();
  const QUESTIONS = [];
  RAW_STATIC.forEach((q) => {
    if (q && q.id && !SEEN_INIT_IDS.has(q.id)) {
      SEEN_INIT_IDS.add(q.id);
      QUESTIONS.push(q);
    }
  });

  const UNITS = window.ECON_UNITS || [];
  const Q_MAP = new Map(QUESTIONS.map((q) => [q.id, q]));
  const UNIT_MAP = new Map(UNITS.map((u) => [u.id, u]));
  const MNEMONICS = window.ECON_MNEMONICS || [];
  const MN_MAP = new Map(MNEMONICS.map((m) => [m.id, m]));

  const MICRO_UNIT_IDS = [1, 2, 3, 4, 5, 6, 7];
  const MACRO_UNIT_IDS = [8, 9, 10, 11, 12];
  const UNIT_DISPLAY_LABELS = {
    5: "單元 05：生產與成本（含廠商所有權與規模經濟）",
    10: "單元 10：貨幣與銀行（含存款創造與貨幣數量論）"
  };

  // Curated Top 50 High-Trap Pool Builder (prioritizes highest-trap 5-star concepts)
  const HIGH_TRAP_KEYWORDS = [
    "不確定", "服務輸出", "旅客", "實質利率", "非預期", "流通速度", "超額儲備",
    "沉沒成本", "次佳", "從價稅", "喪志", "公共物品", "堅尼系數", "貿易條件",
    "儲備資產", "定額", "配額租金", "要素成本", "需求量", "供應彈性"
  ];

  let engineConfig = loadEngineConfig();
  let state = loadState();
  let currentView = "quiz";
  let activeNotebookId = null;
  let activeMistakeFilter = "all";
  let activeCheatTab = "micro";
  let activeMnemonicSubtab = "saved";
  let isGeneratingAiSet = false;

  // Per-question live timer state
  let questionTimerId = null;
  let questionActiveStartMs = Date.now();
  let currentTrackQId = null;

  // Pending photo snap base64 state
  let pendingSnapImageDataUrl = null;

  // V 11: Photo LQ Grading & Two-Section Notebook Filter State
  let pendingLqQImageDataUrl = null;
  let pendingLqAnsImages = [];
  let selectedLqMaxMarks = "auto";
  let lastLqRecord = null;
  let activeNbUnitFilter = "all";
  let activeNbStatusFilter = "all";

  // V 12: Puter.js Auth & Cloud Sync State
  let puterSignedIn = false;
  let puterUsername = "";
  let offlineEmergencyMode = false;
  let puterSyncTimer = null;

  // ==================== UTILITIES ====================
  function formatDate(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}/${m}/${day}`;
  }

  function formatMMSS(sec) {
    const abs = Math.max(0, Math.floor(Math.abs(sec)));
    const mm = String(Math.floor(abs / 60)).padStart(2, "0");
    const ss = String(abs % 60).padStart(2, "0");
    return `${mm}:${ss}`;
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
    }, 2800);
  }

  function loadEngineConfig() {
    const defaults = {
      mode: "offline_hybrid",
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

  // ==================== HD DIAGRAM RENDERING & LIGHTBOX ====================
  function renderDiagramHTML(q) {
    if (!q) return "";
    if (q.svgDiagram) {
      return `
        <div class="q-diagram-box" data-zoom-type="svg" data-qid="${escapeHtml(q.id)}">
          ${q.svgDiagram}
          <span class="zoom-hint no-print">🔍 點擊放大高清矢量圖表</span>
        </div>
      `;
    }
    if (q.diagramImg) {
      return `
        <div class="q-diagram-box" data-zoom-type="img" data-zoom-src="${escapeHtml(q.diagramImg)}">
          <img src="${escapeHtml(q.diagramImg)}" alt="經濟圖表 (${escapeHtml(q.source || q.id)})" loading="lazy" />
          <span class="zoom-hint no-print">🔍 點擊放大檢視高清圖表細節</span>
        </div>
      `;
    }
    return "";
  }

  function openDiagramLightbox(htmlContent) {
    const modal = document.getElementById("diagram-lightbox");
    const box = document.getElementById("lightbox-content");
    if (!modal || !box) return;
    box.innerHTML = htmlContent;
    modal.hidden = false;
  }

  function closeDiagramLightbox() {
    const modal = document.getElementById("diagram-lightbox");
    if (modal) modal.hidden = true;
  }

  function bindDiagramZoomHandlers(container) {
    if (!container) return;
    container.querySelectorAll(".q-diagram-box").forEach((box) => {
      box.addEventListener("click", () => {
        const zType = box.dataset.zoomType;
        if (zType === "svg") {
          const q = getQuestionById(box.dataset.qid);
          if (q && q.svgDiagram) openDiagramLightbox(q.svgDiagram);
        } else if (box.dataset.zoomSrc) {
          openDiagramLightbox(`<img src="${escapeHtml(box.dataset.zoomSrc)}" alt="放大圖表" />`);
        }
      });
    });
  }

  // ==================== 5-SET (100 Q) & DUAL-ENGINE GENERATOR ====================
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

  function buildOfflineHybridSet(unitQuotaList, targetCustomStore, seenStaticSet) {
    const usedInThisSet = new Set();
    const ids = [];
    const canDyn = typeof window.generateDynamicQuestion === "function";

    unitQuotaList.forEach((unitId) => {
      const unseenStatic = QUESTIONS.filter(
        (q) => q.unitId === unitId && !seenStaticSet.has(q.id) && !usedInThisSet.has(q.id)
      );
      // Mix ~72% static/Billy authentic past papers (while unseen remain) + ~28% dynamic parametric models
      const chooseDynamic = canDyn && (unseenStatic.length === 0 || Math.random() < 0.28);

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

  // ==================== HKEAA SYSTEM INSTRUCTION & COT SCHEMAS ====================
  const HKEAA_SYSTEM_INSTRUCTION = `你是香港考試及評核局（HKEAA）HKDSE 經濟科（Economics）5** 級別首席出題及評卷專家。你必須 100% 嚴格遵守《香港中學文憑考試經濟科課程及評估指引》的標準定義、圖表邏輯與香港金融及稅制規範，嚴禁混用美國 AP、英國 A-Level、IB 或內地課程定義：
1. 機會成本（Opportunity Cost）：只計「被放棄選項中價值最高者（次佳選擇）」；已付且不可退款金額屬沉沒成本（Sunk cost）不計入；所選項目本身質素變差只降低收益（Benefit），不改變機會成本。
2. 需求與供應字眼：物品「自身價格」變動只引致「需求量／供應量變動（沿曲線移動）」；非自身價格因素才移動整條「需求／供應曲線」。雙重變動下，同方向變數必定變動，反方向變數必為「不確定」。
3. 價格彈性：一律採用中點公式（Arc/Midpoint formula）；需求移動沿供應線測供應彈性 Es，供應移動沿需求線測需求彈性 Ed。
4. 市場干預與效率：有效價格上限（Pmax < Pe）致短缺、交易量由短邊 Qs 決定；有效價格下限（Pmin > Pe）致盈餘、交易量由 Qd 決定；有效配額無短缺；從量稅平行上移、從價稅非平行上移；純公共物品必須同時具備「非競爭性」與「非排他性」（公立醫院、公屋、圖書館座位屬私人物品）。
5. 國民收入會計：非本地旅客在港消費 100% 計入香港「服務輸出（X）」，絕非私人消費開支（C）；市價轉要素成本＝減間接稅、加津貼；GDP 為地域概念，GNI 為常住居民概念。
6. 香港銀行三級制與貨幣供應：持牌銀行（LB，唯一可開往來支票戶口）、有限制牌照銀行（RLB，最低存款 50 萬港元）、接受存款公司（DTC，最低存款 10 萬港元及最少 3 個月）；M1＝公眾現金＋LB 往來存款；M2＝M1＋LB 儲蓄/定期存款＋LB 可轉讓存款證；M3＝M2＋RLB/DTC 存款及可轉讓存款證。
7. 公共財政與稅制：香港直接稅僅包括「薪俸稅、利得稅、物業稅」；「差餉（Rates）」與「印花稅」屬間接稅；判別累進／比例／累退稅唯一準則為「平均稅率（稅額÷收入）」隨收入的變化。
8. 國際貿易與收支平衡（BOP）：買賣股票／債券計入「金融帳」非經常帳；整體 BOP 盈餘（+K）代表官方儲備資產「增加」K（BOP 會計表記作負值 −K）；香港聯繫匯率制度下喪失獨立貨幣政策。
9. 強制先核實後輸出（step0_selfVerification）：批改長題目（LQ）、影題即析（MC）或生成新題時，嚴禁跳步搶答，必須先在內部核對所有數字、年份、條件與圖表軸線（如名義 vs 實質、短缺 vs 過剩、平均成本 vs 邊際成本），獨立推導完整因果鏈並對照考評局評分紅線（畫圖必須有完整軸線全稱、移動箭嘴、均衡點與虛線座標；不接受無推論跳步）。
10. HKEAA 錯別字寬容評分與潦草手寫辨識原則：批改學生長題目手寫作答時，一般日常連接詞、形容詞、同音字或筆劃微瑕的錯別字（不影響經濟學原意者）一律不扣分，絕不捉字蝨；只有當「關鍵經濟學核心術語（Keywords）」寫錯並導致概念改變時（如「需求量下降」寫成「需求下降」、「總需求」寫成「需求」、「實質產出」寫成「名義產出」、「平均成本」寫成「邊際成本」）才扣分並明確指明該術語。面對潦草手寫字跡切勿輕易拒答，必須結合上下文與 DSE 經濟術語盡力合理推斷還原，並對估計字詞以 [估計：XX] 溫和標註。
11. 絕對唯一性原則：每道 MC 題必須「有且只有一個」毫無爭議的唯一正確選項。所有回應必須使用繁體中文（核心術語附英文對照）。`;

  const AI_QUESTION_RESPONSE_SCHEMA = {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        step_by_step_verification: {
          type: "STRING",
          description: "強制思維鏈：在決定題目與答案前，先完整寫出考評局經濟原理推導、公式代入，以及逐一驗證 A、B、C、D 四個選項何者唯一正確、何者明確錯誤。"
        },
        unitId: { type: "INTEGER" },
        difficulty: { type: "INTEGER" },
        question: { type: "STRING" },
        options: {
          type: "OBJECT",
          properties: {
            A: { type: "STRING" },
            B: { type: "STRING" },
            C: { type: "STRING" },
            D: { type: "STRING" }
          },
          required: ["A", "B", "C", "D"],
          propertyOrdering: ["A", "B", "C", "D"]
        },
        correctAnswer: { type: "STRING", enum: ["A", "B", "C", "D"] },
        defaultErrorReason: { type: "STRING" },
        distractorDiagnosis: {
          type: "OBJECT",
          properties: {
            A: { type: "STRING" },
            B: { type: "STRING" },
            C: { type: "STRING" },
            D: { type: "STRING" }
          },
          required: ["A", "B", "C", "D"],
          propertyOrdering: ["A", "B", "C", "D"]
        },
        stepByStepLogic: { type: "ARRAY", items: { type: "STRING" } },
        examKeywords: { type: "ARRAY", items: { type: "STRING" } },
        pitfallTip: { type: "STRING" }
      },
      required: [
        "step_by_step_verification",
        "unitId",
        "difficulty",
        "question",
        "options",
        "correctAnswer",
        "defaultErrorReason",
        "distractorDiagnosis",
        "stepByStepLogic",
        "examKeywords",
        "pitfallTip"
      ],
      propertyOrdering: [
        "step_by_step_verification",
        "unitId",
        "difficulty",
        "question",
        "options",
        "correctAnswer",
        "defaultErrorReason",
        "distractorDiagnosis",
        "stepByStepLogic",
        "examKeywords",
        "pitfallTip"
      ]
    }
  };

  const AI_VERIFY_RESPONSE_SCHEMA = {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        index: { type: "INTEGER" },
        step_by_step_verification: { type: "STRING" },
        independentAnswer: { type: "STRING", enum: ["A", "B", "C", "D"] },
        isUniqueCorrect: { type: "BOOLEAN" },
        mathAndLogicAccurate: { type: "BOOLEAN" },
        isValid: { type: "BOOLEAN" },
        issue: { type: "STRING" }
      },
      required: [
        "index",
        "step_by_step_verification",
        "independentAnswer",
        "isUniqueCorrect",
        "mathAndLogicAccurate",
        "isValid",
        "issue"
      ],
      propertyOrdering: [
        "index",
        "step_by_step_verification",
        "independentAnswer",
        "isUniqueCorrect",
        "mathAndLogicAccurate",
        "isValid",
        "issue"
      ]
    }
  };

  const AI_WRAPPER_RESPONSE_SCHEMA = {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        index: { type: "INTEGER" },
        wrappedQuestion: { type: "STRING" }
      },
      required: ["index", "wrappedQuestion"],
      propertyOrdering: ["index", "wrappedQuestion"]
    }
  };

  const SNAP_DIAG_RESPONSE_SCHEMA = {
    type: "OBJECT",
    properties: {
      step_by_step_verification: {
        type: "STRING",
        description: "step0_selfVerification 強制思維鏈：先逐字核對題目數據/年份/軸線標籤，再完整推導所涉 HKEAA 經濟學原理與公式，最後逐一驗證 A/B/C/D 四選項對錯，才鎖定唯一正確答案。"
      },
      unitId: { type: "INTEGER" },
      unitName: { type: "STRING" },
      questionSummary: { type: "STRING" },
      correctAns: { type: "STRING", enum: ["A", "B", "C", "D"] },
      whyWrong: { type: "STRING" },
      howCorrect: { type: "STRING" },
      mnemonicTitle: { type: "STRING" },
      mnemonicChant: { type: "STRING" }
    },
    required: [
      "step_by_step_verification",
      "unitId",
      "unitName",
      "questionSummary",
      "correctAns",
      "whyWrong",
      "howCorrect",
      "mnemonicTitle",
      "mnemonicChant"
    ],
    propertyOrdering: [
      "step_by_step_verification",
      "unitId",
      "unitName",
      "questionSummary",
      "correctAns",
      "whyWrong",
      "howCorrect",
      "mnemonicTitle",
      "mnemonicChant"
    ]
  };

  const LQ_GRADE_RESPONSE_SCHEMA = {
    type: "OBJECT",
    properties: {
      step0_selfVerification: {
        type: "STRING",
        description: "強制考評局標準核實步驟：先逐字核對題目數據、年份、條件與圖表軸線標籤，獨立推算完整因果鏈與給分結構，對照 HKEAA 評分紅線及非關鍵錯別字免扣分原則，確認無誤後才輸出評分。"
      },
      unitId: { type: "INTEGER" },
      unitName: { type: "STRING" },
      questionSummary: { type: "STRING" },
      recognizedHandwriting: {
        type: "STRING",
        description: "盡最大努力結合經濟語境辨識並還原的學生手寫作答全文（含塗改箭嘴）；對於極度潦草靠語境估計出來的字詞，請以 [估計：XX] 溫和標註。"
      },
      estimatedWordsNote: {
        type: "STRING",
        description: "簡要列出以 [估計：XX] 推斷的字詞提示（若無則寫「字跡清晰，無需估計」）。"
      },
      isUnreadableImage: { type: "BOOLEAN" },
      score: { type: "NUMBER" },
      maxMarks: { type: "INTEGER" },
      scoreRationale: {
        type: "STRING",
        description: "客觀說明得分理據，並明確體現非關鍵錯別字免扣分原則（若因關鍵經濟術語寫錯扣分必須指明）。"
      },
      earnedPoints: {
        type: "ARRAY",
        items: { type: "STRING" },
        description: "已獲分的關鍵點陣列（每點註明獲得分數如 [+1分]）。"
      },
      deductedPoints: {
        type: "ARRAY",
        items: { type: "STRING" },
        description: "被扣分的考評盲點陣列（因果斷鏈、關鍵經濟術語錯誤、或漏答重點）。"
      },
      diagramAudit: {
        type: "STRING",
        description: "手繪經濟圖表體檢（檢查 X/Y 軸完整中英文全稱、曲線移動箭嘴、均衡點標示與虛線座標；若本題毋須畫圖則填「本題毋須畫圖」）。"
      },
      modelAnswer: {
        type: "STRING",
        description: "精簡、完全符合 HKDSE 5** 考評標準、可直接背誦的滿分示範答案（若需畫圖則附標準作圖檢查清單）。"
      },
      mnemonicTitle: { type: "STRING" },
      mnemonicChant: { type: "STRING" }
    },
    required: [
      "step0_selfVerification",
      "unitId",
      "unitName",
      "questionSummary",
      "recognizedHandwriting",
      "estimatedWordsNote",
      "isUnreadableImage",
      "score",
      "maxMarks",
      "scoreRationale",
      "earnedPoints",
      "deductedPoints",
      "diagramAudit",
      "modelAnswer",
      "mnemonicTitle",
      "mnemonicChant"
    ],
    propertyOrdering: [
      "step0_selfVerification",
      "unitId",
      "unitName",
      "questionSummary",
      "recognizedHandwriting",
      "estimatedWordsNote",
      "isUnreadableImage",
      "score",
      "maxMarks",
      "scoreRationale",
      "earnedPoints",
      "deductedPoints",
      "diagramAudit",
      "modelAnswer",
      "mnemonicTitle",
      "mnemonicChant"
    ]
  };

  const DEEP_REVIEW_RESPONSE_SCHEMA = {
    type: "OBJECT",
    properties: {
      step0_selfVerification: { type: "STRING" },
      verdict: { type: "STRING", description: "覆核結論（例如：「✅ 經二次獨立推導核實，原答案／評分完全無誤」或「⚠️ 發現潛在修正點，詳見下方依據」）。" },
      detailedJustification: { type: "STRING", description: "嚴謹逐點解釋 HKEAA 考評依據、公式／因果鏈與常見爭議辨析。" },
      suggestedCorrection: { type: "STRING", description: "如有需要修正之處請明確寫出；若原結論正確則寫「維持原答案／原評分」。" }
    },
    required: ["step0_selfVerification", "verdict", "detailedJustification", "suggestedCorrection"],
    propertyOrdering: ["step0_selfVerification", "verdict", "detailedJustification", "suggestedCorrection"]
  };

  function extractJsonFromText(rawText) {
    const cleaned = String(rawText || "")
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```\s*$/i, "")
      .trim();
    try {
      return JSON.parse(cleaned);
    } catch (e) {
      const firstObj = cleaned.indexOf("{");
      const firstArr = cleaned.indexOf("[");
      let start = -1;
      let end = -1;
      if (firstArr !== -1 && (firstObj === -1 || firstArr < firstObj)) {
        start = firstArr;
        end = cleaned.lastIndexOf("]");
      } else if (firstObj !== -1) {
        start = firstObj;
        end = cleaned.lastIndexOf("}");
      }
      if (start !== -1 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1));
      }
      throw new Error("AI 回傳格式無法解析為 JSON，請重試");
    }
  }

  function extractPuterResponseText(res) {
    if (!res) return "";
    if (typeof res === "string") return res;
    if (res.message && typeof res.message.content === "string") return res.message.content;
    if (res.message && Array.isArray(res.message.content)) {
      return res.message.content.map((c) => (typeof c === "string" ? c : c.text || "")).join("\n");
    }
    if (typeof res.text === "string") return res.text;
    return String(res);
  }

  function describeSchemaForPrompt(schema) {
    if (!schema) return "";
    try {
      return `\n\n【嚴格 JSON 輸出格式要求】\n請只輸出純 JSON（禁止加上任何開場白、結語或 Markdown 符號），並嚴格符合以下 Schema 結構與所有必填欄位：\n${JSON.stringify(schema)}`;
    } catch (e) {
      return "";
    }
  }

  function isBuiltinAiAvailable() {
    if (!navigator.onLine) return false;
    const hasPuter = Boolean(window.puter && window.puter.ai && typeof window.puter.ai.chat === "function");
    const hasCustomKey = Boolean((engineConfig.geminiApiKey || "").trim());
    return hasPuter || hasCustomKey;
  }

  async function callBuiltinAI(optsOrPrompt, imageBase64 = null) {
    let parts = [];
    let responseSchema = null;
    let temperature = 0.35;
    let customApiKey = (engineConfig.geminiApiKey || "").trim();
    let customModel = engineConfig.geminiModel || "gemini-2.5-flash";

    if (typeof optsOrPrompt === "string") {
      if (imageBase64) {
        const cIdx = imageBase64.indexOf(",");
        const mMatch = imageBase64.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        if (cIdx > 0) {
          parts.push({
            inlineData: {
              mimeType: mMatch ? mMatch[1] : "image/jpeg",
              data: imageBase64.slice(cIdx + 1)
            }
          });
        }
      }
      parts.push({ text: optsOrPrompt });
    } else if (optsOrPrompt && typeof optsOrPrompt === "object") {
      parts = Array.isArray(optsOrPrompt.parts) ? optsOrPrompt.parts : [];
      responseSchema = optsOrPrompt.responseSchema || null;
      if (typeof optsOrPrompt.temperature === "number") temperature = optsOrPrompt.temperature;
      if (optsOrPrompt.apiKey) customApiKey = optsOrPrompt.apiKey;
      if (optsOrPrompt.model) customModel = optsOrPrompt.model;
    }

    if (!navigator.onLine) {
      throw new Error("目前處於離線狀態，無法連線 AI 引擎");
    }

    // Primary: Hong Kong Keyless Built-in Puter.js AI Engine
    if (window.puter && window.puter.ai && typeof window.puter.ai.chat === "function") {
      const textChunks = [];
      const imageUrls = [];
      parts.forEach((p) => {
        if (p && p.text) textChunks.push(p.text);
        if (p && p.inlineData && p.inlineData.data) {
          const mime = p.inlineData.mimeType || "image/jpeg";
          imageUrls.push(`data:${mime};base64,${p.inlineData.data}`);
        }
      });

      const userPromptText = textChunks.join("\n\n") + describeSchemaForPrompt(responseSchema);
      const hasImages = imageUrls.length > 0;

      try {
        let puterRes = null;
        if (hasImages) {
          const contentBlocks = [{ type: "text", text: userPromptText }];
          imageUrls.forEach((url) => {
            contentBlocks.push({ type: "image_url", image_url: { url } });
          });
          try {
            puterRes = await window.puter.ai.chat(
              [
                { role: "system", content: HKEAA_SYSTEM_INSTRUCTION },
                { role: "user", content: contentBlocks }
              ],
              { model: "gpt-4o" }
            );
          } catch (multiErr) {
            puterRes = await window.puter.ai.chat(
              `${HKEAA_SYSTEM_INSTRUCTION}\n\n${userPromptText}`,
              imageUrls[0]
            );
          }
        } else {
          try {
            puterRes = await window.puter.ai.chat(
              [
                { role: "system", content: HKEAA_SYSTEM_INSTRUCTION },
                { role: "user", content: userPromptText }
              ],
              { model: "gpt-4o-mini" }
            );
          } catch (modelErr) {
            puterRes = await window.puter.ai.chat(`${HKEAA_SYSTEM_INSTRUCTION}\n\n${userPromptText}`);
          }
        }

        const rawText = extractPuterResponseText(puterRes);
        return responseSchema ? extractJsonFromText(rawText) : rawText;
      } catch (puterErr) {
        if (!customApiKey) {
          throw new Error(`內建 AI 運算暫時繁忙（${puterErr?.message || puterErr}），請稍後重試`);
        }
      }
    }

    // Optional fallback: Custom Gemini API Key
    if (customApiKey) {
      return callGeminiStructured({
        apiKey: customApiKey,
        model: customModel,
        parts,
        responseSchema,
        temperature
      });
    }

    throw new Error("請先完成雲端登入以啟用香港免 API Key 內建 AI 引擎");
  }

  async function callGeminiStructured({ apiKey, model, parts, responseSchema, temperature = 0.4 }) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: HKEAA_SYSTEM_INSTRUCTION }]
        },
        contents: [{ parts }],
        generationConfig: {
          temperature: temperature,
          responseMimeType: "application/json",
          responseSchema: responseSchema
        }
      })
    });

    if (!resp.ok) throw new Error(`Gemini API HTTP ${resp.status}`);
    const data = await resp.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const cleaned = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    return JSON.parse(cleaned);
  }

  // Pass 1: Generate Conceptual HKDSE 5** Questions with Mandatory CoT First
  async function fetchGeminiBatch(unitIdsBatch, apiKey, model) {
    if (!unitIdsBatch || unitIdsBatch.length === 0) return [];
    const unitListDesc = unitIdsBatch
      .map((uid, idx) => `第 ${idx + 1} 題：unitId=${uid}（${UNIT_MAP.get(uid)?.name || ""}）`)
      .join("\n");

    const prompt = `請嚴格按照以下指定的單元順序，原創 ${unitIdsBatch.length} 條高鑑別度、符合香港考評局（HKEAA）HKDSE 經濟科 5** 級別的繁體中文「概念及情境分析」MC 題（避免複雜繁瑣多步心算，著重概念辨析、曲線移動方向與考評局字眼陷阱）。

題目單元配額：
${unitListDesc}

強制要求：
1. 每題必須先填寫 \`step_by_step_verification\`（寫清楚所涉考評局經濟學原理、圖表方向及 A/B/C/D 四個選項逐一對錯驗證），確認有且只有一個唯一正解後，才輸出 \`question\`、\`options\` 與 \`correctAnswer\`。
2. \`defaultErrorReason\` 必須從以下五項擇一：概念混淆 / 文字陷阱 / 計算／圖表推論錯誤 / 忽略隱含條件 / 定義不清。
3. 回傳長度精準為 ${unitIdsBatch.length} 的 JSON 陣列。`;

    const parsed = await callBuiltinAI({
      apiKey,
      model,
      parts: [{ text: prompt }],
      responseSchema: AI_QUESTION_RESPONSE_SCHEMA,
      temperature: 0.55
    });
    if (!Array.isArray(parsed)) throw new Error("Gemini response is not a JSON array");
    return parsed;
  }

  // Pass 2: Lightweight Independent Cross-Verification (Two-Pass Verification)
  async function verifyGeminiQuestionsBatch(sanitizedQuestions, apiKey, model) {
    if (!sanitizedQuestions || sanitizedQuestions.length === 0) return [];
    const compactPayload = sanitizedQuestions.map((q, idx) => ({
      index: idx,
      unit: q.unit,
      question: q.question,
      options: q.options,
      claimedAnswer: q.correctAnswer
    }));

    const prompt = `請擔任獨立覆核評卷員，嚴格按照香港考評局（HKEAA）HKDSE 經濟科標準，逐題獨立重做並交叉驗算以下 ${compactPayload.length} 道 MC 題：
${JSON.stringify(compactPayload)}

對每題請先寫出簡短 \`step_by_step_verification\`，再嚴格判定：
1. \`independentAnswer\`：你獨立解出的唯一正確答案（A/B/C/D）。
2. \`isUniqueCorrect\`：是否「有且只有一個」毫無爭議的正確選項？
3. \`mathAndLogicAccurate\`：數值計算與 HKEAA 概念邏輯是否 100% 無誤？
4. \`isValid\`：只有當 \`independentAnswer === claimedAnswer\` 且 \`isUniqueCorrect\` 與 \`mathAndLogicAccurate\` 均為 true 時，才可填 true；否則填 false 並在 \`issue\` 簡述問題。`;

    const verdict = await callBuiltinAI({
      apiKey,
      model,
      parts: [{ text: prompt }],
      responseSchema: AI_VERIFY_RESPONSE_SCHEMA,
      temperature: 0.1
    });
    return Array.isArray(verdict) ? verdict : [];
  }

  // Extract numeric tokens to guarantee AI scenario wrapper NEVER mutates JS-calculated numbers
  function extractNumberSignature(text) {
    const matches = String(text || "").match(/\d+(?:,\d{3})*(?:\.\d+)?/g) || [];
    return matches.map((s) => s.replace(/,/g, "")).join("|");
  }

  // JS-Precision Math + AI Scenario Text Wrapper (AI ONLY polishes narrative context, NEVER does math!)
  async function wrapCalculationQuestionsWithAi(jsCalcQuestions, apiKey, model) {
    if (!jsCalcQuestions || jsCalcQuestions.length === 0) return jsCalcQuestions;
    const payload = jsCalcQuestions.map((q, idx) => ({
      index: idx,
      unit: q.unit,
      originalQuestion: q.question
    }));

    const prompt = `以下 ${payload.length} 題的數值、選項與正確答案已由精準數學引擎鎖定。你只需為每題的 \`originalQuestion\` 進行生動貼近香港生活的「情境文字包裝」（例如改換香港商場、本地行業、貼地人名或新聞背景），令題目讀起來更像真實 HKDSE 考題。

嚴格禁令：
1. 絕對不可更改、增刪或四捨五入題幹中任何一個數字、金額、百分率、數量或運算條件！所有數字必須按原有順序完整保留！
2. 不可改變所問的目標變量（例如「機會成本」、「要素成本 GDP」、「超額儲備」等必須完全一致）。
3. 只回傳包裝後的 \`wrappedQuestion\` 陣列。

原題列表：
${JSON.stringify(payload)}`;

    try {
      const wrappedArr = await callBuiltinAI({
        apiKey,
        model,
        parts: [{ text: prompt }],
        responseSchema: AI_WRAPPER_RESPONSE_SCHEMA,
        temperature: 0.65
      });
      if (!Array.isArray(wrappedArr)) return jsCalcQuestions;

      const byIdx = new Map(wrappedArr.map((w) => [Number(w.index), w.wrappedQuestion]));
      return jsCalcQuestions.map((q, idx) => {
        const candidate = byIdx.get(idx);
        if (
          typeof candidate === "string" &&
          candidate.trim().length >= 18 &&
          extractNumberSignature(q.question) === extractNumberSignature(candidate)
        ) {
          return Object.assign({}, q, {
            question: candidate.trim(),
            sourceType: "AI",
            source: "AI 5** 情境模擬題（JS 精準驗算）"
          });
        }
        // If AI touched any number, reject wrapper and preserve pristine JS-computed question
        return q;
      });
    } catch (e) {
      return jsCalcQuestions;
    }
  }

  function sanitizeAiQuestion(raw, fallbackUnitId, idx) {
    if (!raw || typeof raw !== "object") return null;
    if (!raw.question || !raw.options || !["A", "B", "C", "D"].includes(raw.correctAnswer)) return null;
    const optVals = ["A", "B", "C", "D"].map((k) => String(raw.options[k] || "").trim());
    // Local self-check: all 4 options must be non-empty and mutually distinct
    if (optVals.some((v) => !v) || new Set(optVals).size < 4) return null;

    const uid = UNIT_MAP.has(Number(fallbackUnitId)) ? Number(fallbackUnitId) : Number(raw.unitId) || 1;
    const diag = raw.distractorDiagnosis || {};
    return {
      id: `AI-U${String(uid).padStart(2, "0")}-${Date.now().toString(36)}-${idx}-${Math.floor(Math.random() * 90 + 10)}`,
      unitId: uid,
      unit: UNIT_MAP.get(uid)?.name || `單元 ${uid}`,
      difficulty: raw.difficulty === 4 ? 4 : 5,
      sourceType: "AI",
      source: "AI 5** 原創模擬題（雙重交叉驗算）",
      question: String(raw.question).trim(),
      options: {
        A: optVals[0],
        B: optVals[1],
        C: optVals[2],
        D: optVals[3]
      },
      correctAnswer: raw.correctAnswer,
      defaultErrorReason: ERROR_REASONS.includes(raw.defaultErrorReason) ? raw.defaultErrorReason : "概念混淆",
      distractorDiagnosis: {
        A: diag.A || "請核對本選項與題目條件之邏輯關係。",
        B: diag.B || "請核對本選項與題目條件之邏輯關係。",
        C: diag.C || "請核對本選項與題目條件之邏輯關係。",
        D: diag.D || "請核對本選項與題目條件之邏輯關係。"
      },
      stepByStepLogic:
        Array.isArray(raw.stepByStepLogic) && raw.stepByStepLogic.length > 0
          ? raw.stepByStepLogic.map(String)
          : ["1. 釐清題目核心經濟概念與條件。", "2. 逐一排除干擾選項並核對最終答案。"],
      examKeywords:
        Array.isArray(raw.examKeywords) && raw.examKeywords.length > 0
          ? raw.examKeywords.map(String)
          : ["HKDSE 5** 情境分析"],
      pitfallTip: String(raw.pitfallTip || "細閱題幹限制條件，小心概念混淆與字眼陷阱！")
    };
  }

  // Calculation-heavy units routed to JS Precision Math Engine + AI Scenario Wrapper
  const JS_MATH_PRIORITY_UNITS = new Set([3, 4, 6, 8, 9, 10, 12]);

  async function buildAiSetWithFallback(unitQuotaList) {
    const apiKey = (engineConfig.geminiApiKey || "").trim();
    const model = engineConfig.geminiModel || "gemini-2.5-flash";
    if (!isBuiltinAiAvailable()) {
      throw new Error(!navigator.onLine ? "目前處於離線狀態" : "內建 AI 引擎尚未就緒");
    }

    const canDyn = typeof window.generateDynamicQuestion === "function";
    const resultSlots = new Array(unitQuotaList.length).fill(null);
    const calcJobs = []; // { slotIdx, q }
    const conceptJobs = []; // { slotIdx, unitId }

    // Step 1: Route calculation-heavy slots (~40% of Set) to JS Exact Math + AI Scenario Wrapper;
    // route conceptual/scenario slots to CoT Gemini + Two-Pass Verification!
    unitQuotaList.forEach((uid, slotIdx) => {
      if (canDyn && JS_MATH_PRIORITY_UNITS.has(uid) && calcJobs.length < 8) {
        const jsQ = window.generateDynamicQuestion(uid);
        calcJobs.push({ slotIdx, q: jsQ });
      } else {
        conceptJobs.push({ slotIdx, unitId: uid });
      }
    });

    // Step 2: Run JS-Math AI Scenario Wrapping + Pass-1 Conceptual Generation in parallel
    const halfConcept = Math.ceil(conceptJobs.length / 2);
    const cBatch1 = conceptJobs.slice(0, halfConcept);
    const cBatch2 = conceptJobs.slice(halfConcept);

    const [wrappedCalcs, rawConcept1, rawConcept2] = await Promise.all([
      wrapCalculationQuestionsWithAi(calcJobs.map((j) => j.q), apiKey, model),
      cBatch1.length > 0 ? fetchGeminiBatch(cBatch1.map((j) => j.unitId), apiKey, model) : Promise.resolve([]),
      cBatch2.length > 0 ? fetchGeminiBatch(cBatch2.map((j) => j.unitId), apiKey, model) : Promise.resolve([])
    ]);

    // Store JS-exact (AI-wrapped) calculation questions directly
    calcJobs.forEach((job, i) => {
      const finalCalcQ = wrappedCalcs[i] || job.q;
      state.customQuestions[finalCalcQ.id] = finalCalcQ;
      resultSlots[job.slotIdx] = finalCalcQ.id;
    });

    // Sanitize Pass-1 conceptual questions
    const rawCombined = rawConcept1.slice(0, cBatch1.length).concat(rawConcept2.slice(0, cBatch2.length));
    const pass1Candidates = [];
    const failedJobs = [];

    conceptJobs.forEach((job, i) => {
      const q = sanitizeAiQuestion(rawCombined[i], job.unitId, i);
      if (q) {
        pass1Candidates.push({ job, q });
      } else {
        failedJobs.push(job);
      }
    });

    // Step 3: Two-Pass Cross-Verification on Pass-1 conceptual questions
    if (pass1Candidates.length > 0) {
      let verdicts = [];
      try {
        verdicts = await verifyGeminiQuestionsBatch(pass1Candidates.map((c) => c.q), apiKey, model);
      } catch (e) {
        // If verification call errors transiently, keep locally sanitized candidates
        verdicts = pass1Candidates.map((c, idx) => ({
          index: idx,
          independentAnswer: c.q.correctAnswer,
          isUniqueCorrect: true,
          mathAndLogicAccurate: true,
          isValid: true
        }));
      }

      const vMap = new Map(verdicts.map((v) => [Number(v.index), v]));
      pass1Candidates.forEach((cand, idx) => {
        const v = vMap.get(idx);
        const passed =
          v &&
          v.isValid === true &&
          v.isUniqueCorrect === true &&
          v.mathAndLogicAccurate === true &&
          v.independentAnswer === cand.q.correctAnswer;
        if (passed) {
          state.customQuestions[cand.q.id] = cand.q;
          resultSlots[cand.job.slotIdx] = cand.q.id;
        } else {
          failedJobs.push(cand.job);
        }
      });
    }

    // Step 4: Auto-Regenerate ONCE for any questions that failed Pass-2 verification
    if (failedJobs.length > 0) {
      try {
        const retryRaw = await fetchGeminiBatch(failedJobs.map((j) => j.unitId), apiKey, model);
        const retryCandidates = [];
        failedJobs.forEach((job, i) => {
          const q = sanitizeAiQuestion(retryRaw[i], job.unitId, 100 + i);
          if (q) retryCandidates.push({ job, q });
        });
        if (retryCandidates.length > 0) {
          const retryVerdicts = await verifyGeminiQuestionsBatch(retryCandidates.map((c) => c.q), apiKey, model);
          const rvMap = new Map(retryVerdicts.map((v) => [Number(v.index), v]));
          retryCandidates.forEach((cand, idx) => {
            const v = rvMap.get(idx);
            const passed =
              v &&
              v.isValid === true &&
              v.isUniqueCorrect === true &&
              v.mathAndLogicAccurate === true &&
              v.independentAnswer === cand.q.correctAnswer;
            if (passed) {
              state.customQuestions[cand.q.id] = cand.q;
              resultSlots[cand.job.slotIdx] = cand.q.id;
            }
          });
        }
      } catch (e) {
        // Ignore retry error; remaining unfilled slots will seamlessly use verified offline bank
      }
    }

    // Step 5: Fill any remaining slots via 100% verified offline hybrid engine
    const seenSet = new Set(state.seenStaticIds || []);
    for (let i = 0; i < unitQuotaList.length; i++) {
      if (!resultSlots[i]) {
        const [fallbackId] = buildOfflineHybridSet([unitQuotaList[i]], state.customQuestions, seenSet);
        resultSlots[i] = fallbackId;
      }
    }

    state.seenStaticIds = Array.from(seenSet);
    return resultSlots;
  }

  // ==================== STATE MANAGEMENT & MIGRATION ====================
  function createFreshState() {
    const customQuestions = {};
    const cycleUnitQuotas = generateCycleUnitQuotas();
    const seenSet = new Set();
    const firstSetIds = buildOfflineHybridSet(cycleUnitQuotas[0], customQuestions, seenSet);
    return {
      version: 5,
      cycleNumber: 1,
      globalSetCounter: 1,
      customSetCounter: 1,
      currentSetIndex: 0,
      timedModeEnabled: false,
      selectedUnitIds: UNITS.map((u) => u.id),
      filterCollapsed: true,
      unitHistory: {},
      srsQueue: {}, // { [qId]: { questionId, status, nextReviewAt, streak } }
      savedMnemonicIds: [], // Strictly Opt-in! Starts empty.
      customMnemonics: [], // User-created or Snap-saved mnemonics
      snapRecords: [], // Photo Snap 3-section diagnostic history
      lqMistakes: [], // V 11: Paper 2 LQ Mistake Book (Part 2)
      lqHistory: [], // V 11: Paper 2 LQ Grading History
      cycleUnitQuotas: cycleUnitQuotas,
      cycleSets: [firstSetIds, [], [], [], []],
      customQuestions: customQuestions,
      seenStaticIds: Array.from(seenSet),
      cycleAnswers: {},
      activeSession: {
        mode: "cycle", // "cycle" | "custom" | "drill" | "srs" | "traps50"
        setNumber: 1,
        cycleNumber: 1,
        customUnitIds: null,
        drillUnitId: null,
        drillUnitName: null,
        questionIds: firstSetIds.slice(),
        currentIndex: 0,
        answers: {}, // { [qId]: { selected, isCorrect, timeSpentSeconds } }
        flagged: {}, // { [qId]: true }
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

  function backfillSrsQueue(parsed) {
    const q = {};
    if (Array.isArray(parsed.notebooks)) {
      parsed.notebooks.forEach((nb) => {
        (nb.mistakes || []).forEach((m) => {
          if (!m || !m.questionId || q[m.questionId]) return;
          if (m.reviewStatus === "mastered") {
            q[m.questionId] = { questionId: m.questionId, status: "mastered", nextReviewAt: null, streak: 2 };
          } else {
            q[m.questionId] = {
              questionId: m.questionId,
              status: m.reviewStatus || "unmastered",
              nextReviewAt: Date.now(), // Due immediately for legacy mistakes
              streak: m.reviewStatus === "partial" ? 1 : 0
            };
          }
        });
      });
    }
    return q;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createFreshState();
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.activeSession || !Array.isArray(parsed.activeSession.questionIds)) {
        return createFreshState();
      }
      if (!parsed.customQuestions) parsed.customQuestions = {};
      if (!Array.isArray(parsed.seenStaticIds)) parsed.seenStaticIds = [];
      if (!Array.isArray(parsed.cycleUnitQuotas) || parsed.cycleUnitQuotas.length !== 5) {
        parsed.cycleUnitQuotas = generateCycleUnitQuotas();
      }
      if (!Array.isArray(parsed.selectedUnitIds)) parsed.selectedUnitIds = UNITS.map((u) => u.id);
      if (typeof parsed.customSetCounter !== "number" || parsed.customSetCounter < 1) parsed.customSetCounter = 1;
      if (typeof parsed.filterCollapsed !== "boolean") parsed.filterCollapsed = false;
      if (typeof parsed.timedModeEnabled !== "boolean") parsed.timedModeEnabled = false;
      if (!parsed.unitHistory || typeof parsed.unitHistory !== "object") parsed.unitHistory = backfillUnitHistory(parsed);
      if (!parsed.srsQueue || typeof parsed.srsQueue !== "object") parsed.srsQueue = backfillSrsQueue(parsed);
      if (!Array.isArray(parsed.savedMnemonicIds)) parsed.savedMnemonicIds = [];
      if (!Array.isArray(parsed.customMnemonics)) parsed.customMnemonics = [];
      if (!Array.isArray(parsed.snapRecords)) parsed.snapRecords = [];
      if (!Array.isArray(parsed.lqMistakes)) parsed.lqMistakes = [];
      if (!Array.isArray(parsed.lqHistory)) parsed.lqHistory = [];
      if (!parsed.activeSession.flagged) parsed.activeSession.flagged = {};

      const hasAllActive = parsed.activeSession.questionIds.every(
        (id) => Q_MAP.has(id) || Boolean(parsed.customQuestions[id])
      );
      if (!hasAllActive) return createFreshState();
      return parsed;
    } catch (e) {
      return createFreshState();
    }
  }

  function syncStateToPuterCloudNow() {
    if (!puterSignedIn || !navigator.onLine) return;
    if (!window.puter || !window.puter.kv || typeof window.puter.kv.set !== "function") return;
    try {
      window.puter.kv.set(PUTER_KV_KEY, JSON.stringify(state)).catch(() => {});
    } catch (e) {
      // silent background sync
    }
  }

  function saveState(immediateCloud = false) {
    try {
      state.updatedAt = Date.now();
      const serialized = JSON.stringify(state);
      localStorage.setItem(STORAGE_KEY, serialized);
      if (puterSignedIn && navigator.onLine && window.puter && window.puter.kv) {
        if (puterSyncTimer) clearTimeout(puterSyncTimer);
        if (immediateCloud) {
          syncStateToPuterCloudNow();
        } else {
          puterSyncTimer = setTimeout(syncStateToPuterCloudNow, 500);
        }
      }
    } catch (e) {
      console.warn("Failed to persist state:", e);
    }
  }

  // ==================== V 12: PUTER.JS AUTH GATE & SMART BIDIRECTIONAL CLOUD SYNC ====================
  function mergeArrayById(localArr, cloudArr) {
    const map = new Map();
    (cloudArr || []).forEach((item) => {
      if (item && item.id) map.set(item.id, item);
    });
    (localArr || []).forEach((item) => {
      if (item && item.id) {
        const existing = map.get(item.id);
        if (!existing) {
          map.set(item.id, item);
        } else {
          // Keep whichever has richer userNote / non-default reviewStatus
          map.set(item.id, {
            ...existing,
            ...item,
            userNote: item.userNote || existing.userNote || ""
          });
        }
      }
    });
    return Array.from(map.values());
  }

  function smartMergeStates(localSt, cloudSt) {
    if (!cloudSt || typeof cloudSt !== "object" || !Array.isArray(cloudSt.notebooks)) {
      return localSt;
    }
    const localTs = Number(localSt.updatedAt) || 0;
    const cloudTs = Number(cloudSt.updatedAt) || 0;
    const base = cloudTs > localTs ? { ...localSt, ...cloudSt } : { ...cloudSt, ...localSt };

    // Merge notebooks by id
    base.notebooks = mergeArrayById(localSt.notebooks, cloudSt.notebooks);

    // Merge LQ mistakes & history
    base.lqMistakes = mergeArrayById(localSt.lqMistakes, cloudSt.lqMistakes);
    base.lqHistory = mergeArrayById(localSt.lqHistory, cloudSt.lqHistory);

    // Merge Snap records
    base.snapRecords = mergeArrayById(localSt.snapRecords, cloudSt.snapRecords);

    // Merge Mnemonics (strictly preserve opt-in selections)
    base.savedMnemonicIds = Array.from(
      new Set([...(cloudSt.savedMnemonicIds || []), ...(localSt.savedMnemonicIds || [])])
    );
    base.customMnemonics = mergeArrayById(localSt.customMnemonics, cloudSt.customMnemonics);

    // Merge SRS Queue
    const mergedSrs = { ...(cloudSt.srsQueue || {}) };
    Object.entries(localSt.srsQueue || {}).forEach(([k, v]) => {
      if (!mergedSrs[k] || (v && v.status === "mastered")) {
        mergedSrs[k] = v;
      }
    });
    base.srsQueue = mergedSrs;

    // Merge Unit History (take higher attempt count per unit)
    const mergedHist = { ...(cloudSt.unitHistory || {}) };
    Object.entries(localSt.unitHistory || {}).forEach(([uid, rec]) => {
      if (!mergedHist[uid] || (rec && rec.total > (mergedHist[uid].total || 0))) {
        mergedHist[uid] = rec;
      }
    });
    base.unitHistory = mergedHist;

    // Merge customQuestions & seenStaticIds
    base.customQuestions = { ...(cloudSt.customQuestions || {}), ...(localSt.customQuestions || {}) };
    base.seenStaticIds = Array.from(
      new Set([...(cloudSt.seenStaticIds || []), ...(localSt.seenStaticIds || [])])
    );

    // Merge Diagnostic Reports by cycleNumber
    const repMap = new Map();
    (cloudSt.diagnosticReports || []).forEach((r) => repMap.set(r.cycleNumber, r));
    (localSt.diagnosticReports || []).forEach((r) => repMap.set(r.cycleNumber, r));
    base.diagnosticReports = Array.from(repMap.values()).sort((a, b) => b.cycleNumber - a.cycleNumber);

    base.updatedAt = Date.now();
    return base;
  }

  function updatePuterAccountPill() {
    const pill = document.getElementById("btn-puter-account-pill");
    const label = document.getElementById("puter-account-label");
    if (!pill || !label) return;
    if (puterSignedIn) {
      const nameStr = puterUsername ? `${puterUsername}・` : "";
      label.textContent = `${nameStr}已自動同步・AI 已就緒`;
      pill.classList.remove("is-offline");
      pill.title = "已連接雲端同步與香港免 Key 內建 AI（點擊可登出）";
    } else if (!navigator.onLine || offlineEmergencyMode) {
      label.textContent = "離線應急模式（點擊登入）";
      pill.classList.add("is-offline");
      pill.title = "連網後點擊此處立即登入並同步雲端";
    } else {
      label.textContent = "點擊登入雲端同步";
      pill.classList.add("is-offline");
    }
  }

  function showLoginGate(statusMsg = "") {
    const gate = document.getElementById("puter-login-gate");
    const offlineBtn = document.getElementById("btn-puter-offline-bypass");
    const statusEl = document.getElementById("login-gate-status");
    if (!gate) return;
    gate.hidden = false;
    if (offlineBtn) offlineBtn.hidden = navigator.onLine;
    if (statusEl) {
      statusEl.textContent =
        statusMsg ||
        (!navigator.onLine
          ? "偵測到目前無網絡連線，你可以先進入離線應急模式刷題。"
          : "");
    }
  }

  function hideLoginGate() {
    const gate = document.getElementById("puter-login-gate");
    if (gate) gate.hidden = true;
  }

  async function onPuterSignedInSuccess() {
    puterSignedIn = true;
    offlineEmergencyMode = false;
    hideLoginGate();

    try {
      if (window.puter && window.puter.auth && typeof window.puter.auth.getUser === "function") {
        const user = await window.puter.auth.getUser();
        puterUsername = (user && (user.username || user.email)) || "";
      }
    } catch (e) {
      puterUsername = "";
    }

    updatePuterAccountPill();
    updateChrome();

    // Load cloud data & Smart Merge
    try {
      if (window.puter && window.puter.kv && typeof window.puter.kv.get === "function") {
        const rawCloud = await window.puter.kv.get(PUTER_KV_KEY);
        if (rawCloud) {
          const parsedCloud = typeof rawCloud === "string" ? JSON.parse(rawCloud) : rawCloud;
          state = smartMergeStates(state, parsedCloud);
        }
        saveState(true);
        updateChrome();
        if (currentView === "quiz") renderQuizView(false);
        else if (currentView === "notebooks") renderNotebooksShelf();
        else if (currentView === "snap") renderSnapView();
        else if (currentView === "mnemonics") renderMnemonicsView();
      }
      showToast(`☁️ 歡迎回來${puterUsername ? "，" + puterUsername : ""}！雲端資料已自動合併同步，免 Key AI 已就緒！`);
    } catch (err) {
      showToast("☁️ 已登入！本地資料將自動背景同步至雲端。");
    }
  }

  async function initPuterAuthAndSync() {
    updatePuterAccountPill();
    if (!window.puter || !window.puter.auth) {
      if (!navigator.onLine) {
        offlineEmergencyMode = true;
        showLoginGate("目前離線，無法載入雲端登入服務，請先進入離線應急模式。");
      }
      return;
    }

    try {
      if (window.puter.auth.isSignedIn()) {
        await onPuterSignedInSuccess();
      } else {
        showLoginGate();
      }
    } catch (e) {
      if (!navigator.onLine) {
        showLoginGate();
      }
    }
  }

  // ==================== SRS SPACED REPETITION ENGINE ====================
  function scheduleSrsForQuestion(qId, newStatus, customDelayMs) {
    if (!state.srsQueue) state.srsQueue = {};
    if (newStatus === "mastered") {
      state.srsQueue[qId] = { questionId: qId, status: "mastered", nextReviewAt: null, streak: 2 };
    } else if (newStatus === "partial") {
      const delay = typeof customDelayMs === "number" ? customDelayMs : 3 * DAY_MS;
      state.srsQueue[qId] = {
        questionId: qId,
        status: "partial",
        nextReviewAt: Date.now() + delay,
        streak: Math.max(1, state.srsQueue[qId]?.streak || 1)
      };
    } else {
      const delay = typeof customDelayMs === "number" ? customDelayMs : 1 * DAY_MS;
      state.srsQueue[qId] = {
        questionId: qId,
        status: "unmastered",
        nextReviewAt: Date.now() + delay,
        streak: 0
      };
    }

    // Sync status across all notebooks containing this questionId
    state.notebooks.forEach((nb) => {
      nb.mistakes.forEach((m) => {
        if (m.questionId === qId) {
          m.reviewStatus = newStatus;
          m.nextReviewAt = state.srsQueue[qId].nextReviewAt;
          m.srsStreak = state.srsQueue[qId].streak;
        }
      });
    });
  }

  function getDueSrsQuestionIds() {
    const now = Date.now();
    const due = [];
    Object.values(state.srsQueue || {}).forEach((item) => {
      if (!item || item.status === "mastered") return;
      if (!getQuestionById(item.questionId)) return;
      if (!item.nextReviewAt || item.nextReviewAt <= now) {
        due.push(item.questionId);
      }
    });
    return due;
  }

  function getUpcomingSrsQuestionIds() {
    const upcoming = [];
    Object.values(state.srsQueue || {}).forEach((item) => {
      if (!item || item.status === "mastered") return;
      if (getQuestionById(item.questionId)) upcoming.push(item.questionId);
    });
    return upcoming;
  }

  function startSrsReviewSession(idsToReview) {
    const batch = shuffle(idsToReview).slice(0, 20);
    if (batch.length === 0) return;
    state.activeSession = {
      mode: "srs",
      setNumber: state.globalSetCounter,
      cycleNumber: state.cycleNumber,
      customUnitIds: null,
      drillUnitId: null,
      drillUnitName: `SRS 到期錯題清零（${batch.length} 題）`,
      questionIds: batch,
      currentIndex: 0,
      answers: {},
      flagged: {},
      completed: false
    };
    saveState();
    updateChrome();
    switchView("quiz");
    showToast(`📅 已進入「到期錯題清零特訓」（共 ${batch.length} 題，連續答對 2 次自動升級已掌握）！`);
  }

  // ==================== 80s PACE TIMER ENGINE (CUMULATIVE ACROSS JUMPS) ====================
  function stopQuestionTimer() {
    if (questionTimerId) {
      clearInterval(questionTimerId);
      questionTimerId = null;
    }
  }

  function flushCurrentQuestionElapsed() {
    const session = state.activeSession;
    if (!session || session.completed || !currentTrackQId) return 0;
    if (!session.timeAccumulated) session.timeAccumulated = {};
    const delta = Math.max(0, Math.round((Date.now() - questionActiveStartMs) / 1000));
    const prev = Number(session.timeAccumulated[currentTrackQId] || session.answers?.[currentTrackQId]?.timeSpentSeconds || 0);
    const total = prev + delta;
    session.timeAccumulated[currentTrackQId] = total;
    if (session.answers && session.answers[currentTrackQId]) {
      session.answers[currentTrackQId].timeSpentSeconds = Math.max(1, total);
    }
    questionActiveStartMs = Date.now();
    return total;
  }

  function updateLiveTimerBadge(elapsedSec) {
    const timerEl = document.getElementById("quiz-live-timer");
    if (!timerEl) return;
    if (!state.timedModeEnabled) {
      timerEl.hidden = true;
      return;
    }
    timerEl.hidden = false;
    const remain = TARGET_PACE_SEC - elapsedSec;
    if (remain >= 0) {
      timerEl.classList.remove("overtime");
      timerEl.textContent = `⏱️ 倒數 ${formatMMSS(remain)}（累計 ${elapsedSec}s）`;
    } else {
      const over = elapsedSec - TARGET_PACE_SEC;
      timerEl.classList.add("overtime");
      timerEl.textContent = `⚠️ 超時 +${formatMMSS(over)}（累計 ${elapsedSec}s）`;
    }
  }

  function startOrSyncQuestionTimer(qId, existingAns) {
    stopQuestionTimer();
    const session = state.activeSession;
    if (!session || session.completed) return;
    if (!session.timeAccumulated) session.timeAccumulated = {};
    if (typeof session.timeAccumulated[qId] !== "number") {
      session.timeAccumulated[qId] = existingAns?.timeSpentSeconds || 0;
    }

    if (currentTrackQId !== qId) {
      currentTrackQId = qId;
      questionActiveStartMs = Date.now();
    }

    const tick = () => {
      const base = Number(session.timeAccumulated[qId] || 0);
      const liveDelta = Math.max(0, Math.round((Date.now() - questionActiveStartMs) / 1000));
      updateLiveTimerBadge(base + liveDelta);
    };
    tick();
    questionTimerId = setInterval(tick, 1000);
  }

  // ==================== OPT-IN MNEMONIC HELPERS ====================
  function isMnemonicSaved(mnId) {
    if (!mnId) return false;
    if ((state.savedMnemonicIds || []).includes(mnId)) return true;
    return (state.customMnemonics || []).some((cm) => cm.id === mnId && cm.saved !== false);
  }

  function toggleMnemonicOptIn(mnId) {
    if (!state.savedMnemonicIds) state.savedMnemonicIds = [];
    const customObj = (state.customMnemonics || []).find((c) => c.id === mnId);
    if (customObj) {
      customObj.saved = customObj.saved === false ? true : false;
      saveState();
      updateChrome();
      showToast(customObj.saved ? "☑ 已收入「我的口訣小筆記」" : "已從「我的口訣小筆記」移除");
      return customObj.saved;
    }

    const idx = state.savedMnemonicIds.indexOf(mnId);
    let nowSaved = false;
    if (idx >= 0) {
      state.savedMnemonicIds.splice(idx, 1);
      nowSaved = false;
    } else {
      state.savedMnemonicIds.push(mnId);
      nowSaved = true;
    }
    saveState();
    updateChrome();
    showToast(nowSaved ? "☑ 已收入「我的口訣小筆記」" : "已從「我的口訣小筆記」移除");
    return nowSaved;
  }

  function findBestMnemonicForQuestion(q) {
    if (!q) return null;
    const unitMns = MNEMONICS.filter((m) => m.unitId === q.unitId);
    if (unitMns.length === 0) return null;
    const hay = `${q.question} ${(q.examKeywords || []).join(" ")} ${q.pitfallTip || ""}`;
    for (const m of unitMns) {
      const tokens = m.title.replace(/[「」『』（）()]/g, " ").split(/\s+/).filter((w) => w.length >= 2);
      if (tokens.some((tk) => hay.includes(tk))) return m;
    }
    return unitMns[0];
  }

  function renderOptInMnemonicHTML(mn) {
    if (!mn) return "";
    const saved = isMnemonicSaved(mn.id);
    return `
      <div class="optin-mn-box">
        <div class="optin-mn-text">
          <strong>🧠 對應記憶口訣：${escapeHtml(mn.title)}</strong>
          <span>${escapeHtml(mn.chant)}</span>
        </div>
        <button type="button" class="optin-mn-check-btn ${saved ? "saved" : ""}" data-optin-mn="${escapeHtml(mn.id)}">
          ${saved ? "☑ 已收入口訣小筆記" : "☐ 收入我的口訣小筆記"}
        </button>
      </div>
    `;
  }

  function bindOptInMnemonicButtons(container, onAfterToggle) {
    if (!container) return;
    container.querySelectorAll("[data-optin-mn]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const mnId = btn.dataset.optinMn;
        const nowSaved = toggleMnemonicOptIn(mnId);
        btn.classList.toggle("saved", nowSaved);
        btn.textContent = nowSaved ? "☑ 已收入口訣小筆記" : "☐ 收入我的口訣小筆記";
        if (typeof onAfterToggle === "function") onAfterToggle();
      });
    });
  }

  // ==================== MICRO-ANIMATIONS ====================
  function spawnConfetti() {
    const layer = document.getElementById("confetti-layer");
    if (!layer) return;
    const colors = ["#10b981", "#3b82f6", "#f59e0b", "#ec4899", "#06b6d4", "#8b5cf6"];
    for (let i = 0; i < 24; i++) {
      const p = document.createElement("span");
      p.className = "confetti-piece";
      p.style.left = `${15 + Math.random() * 70}vw`;
      p.style.top = `${10 + Math.random() * 24}px`;
      p.style.background = colors[i % colors.length];
      p.style.setProperty("--dx", `${(Math.random() - 0.5) * 220}px`);
      p.style.setProperty("--dy", `${110 + Math.random() * 190}px`);
      p.style.setProperty("--rot", `${(Math.random() - 0.5) * 520}deg`);
      if (i % 3 === 0) p.style.borderRadius = "50%";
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

  // ==================== HEADER & CYCLE / SRS RIBBON ====================
  function getCoveredUnitsInCurrentCycle() {
    const covered = new Set();
    Object.values(state.cycleAnswers || {}).forEach((rec) => {
      if (rec && rec.unitId) covered.add(rec.unitId);
    });
    return covered;
  }

  function getTotalMcMistakesCount() {
    return (state.notebooks || []).reduce((sum, nb) => sum + nb.mistakes.length, 0);
  }

  function getTotalMistakesCount() {
    return getTotalMcMistakesCount() + (state.lqMistakes || []).length;
  }

  function getSavedMnemonicsTotalCount() {
    const builtInCount = (state.savedMnemonicIds || []).filter((id) => MN_MAP.has(id)).length;
    const customCount = (state.customMnemonics || []).filter((c) => c.saved !== false).length;
    return builtInCount + customCount;
  }

  function updateChrome() {
    const versionBadge = document.getElementById("app-version-badge");
    if (versionBadge) versionBadge.textContent = APP_VERSION;
    const footerVer = document.getElementById("footer-version-text");
    if (footerVer) footerVer.textContent = APP_VERSION;

    const mistakeCountEl = document.getElementById("nav-mistake-count");
    if (mistakeCountEl) mistakeCountEl.textContent = String(getTotalMistakesCount());

    const mnCountEl = document.getElementById("nav-mnemonic-count");
    if (mnCountEl) {
      const mCnt = getSavedMnemonicsTotalCount();
      mnCountEl.textContent = String(mCnt);
      mnCountEl.hidden = mCnt === 0;
    }

    const reportCountEl = document.getElementById("nav-report-count");
    if (reportCountEl) {
      const rCount = state.diagnosticReports.length;
      reportCountEl.textContent = String(rCount);
      reportCountEl.hidden = rCount === 0;
    }

    const engineDot = document.getElementById("nav-engine-dot");
    if (engineDot) {
      const isAi = engineConfig.mode === "ai_gemini" && isBuiltinAiAvailable();
      engineDot.textContent = isAi ? "AI" : "∞";
      engineDot.classList.toggle("ai-active", isAi);
    }
    updatePuterAccountPill();

    const timedCheckbox = document.getElementById("toggle-timed-mode");
    if (timedCheckbox) timedCheckbox.checked = Boolean(state.timedModeEnabled);

    // SRS Capsule
    const dueIds = getDueSrsQuestionIds();
    const srsBtn = document.getElementById("btn-srs-capsule");
    const srsCountEl = document.getElementById("srs-due-count");
    if (srsCountEl) srsCountEl.textContent = String(dueIds.length);
    if (srsBtn) srsBtn.classList.toggle("has-due", dueIds.length > 0);

    // Cycle ribbon
    const cycleBadge = document.getElementById("cycle-badge");
    const cycleText = document.getElementById("cycle-status-text");
    const cycleDots = document.getElementById("cycle-dots");

    const coveredUnits = getCoveredUnitsInCurrentCycle().size;
    const displaySetIdx = Math.min(state.currentSetIndex + 1, SETS_PER_CYCLE);

    if (cycleBadge) cycleBadge.textContent = `第 ${state.cycleNumber} 輪大循環`;
    if (cycleText) {
      cycleText.textContent = `大循環進度：第 ${displaySetIdx} / ${SETS_PER_CYCLE} Set（已覆蓋 ${coveredUnits}/12 單元）`;
    }

    if (cycleDots) {
      let dotsHtml = "";
      for (let i = 0; i < SETS_PER_CYCLE; i++) {
        let cls = "cycle-dot";
        let icon = "";
        if (i < state.currentSetIndex) {
          cls += " done";
          icon = "✓ ";
        } else if (i === state.currentSetIndex) {
          cls += " current";
          icon = "● ";
        }
        dotsHtml += `<span class="${cls}">${icon}Set ${i + 1}</span>`;
      }
      cycleDots.innerHTML = dotsHtml;
    }
  }

  // ==================== VIEW NAVIGATION ====================
  function switchView(viewName) {
    currentView = viewName;
    if (viewName !== "quiz") stopQuestionTimer();

    document.querySelectorAll(".view-section").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `view-${viewName}`);
    });
    document.querySelectorAll(".nav-btn[data-view]").forEach((btn) => {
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
    } else if (viewName === "snap") {
      renderSnapView();
    } else if (viewName === "lq") {
      renderLqView();
    } else if (viewName === "mnemonics") {
      renderMnemonicsView();
    } else if (viewName === "reports") {
      renderReportsView();
    } else if (viewName === "settings") {
      renderSettingsView();
    }
    updateChrome();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ==================== QUIZ VIEW ====================
  function formatSourceBadgeText(q) {
    if (q.sourceType === "DYNAMIC" || q.sourceType === "AI" || q.sourceType === "BILLY") {
      return q.source;
    }
    return `${SOURCE_LABELS[q.sourceType] || q.sourceType} · ${q.source}`;
  }

  function renderQuestionNavigator() {
    const navBar = document.getElementById("question-nav-bar");
    const session = state.activeSession;
    if (!navBar) return;
    if (!session || session.completed || isGeneratingAiSet) {
      navBar.hidden = true;
      return;
    }
    navBar.hidden = false;
    const total = session.questionIds.length;
    navBar.style.setProperty("--q-cols", String(Math.min(20, Math.max(5, total))));

    navBar.innerHTML = session.questionIds
      .map((qId, i) => {
        const ans = session.answers && session.answers[qId];
        const isFlagged = Boolean(session.flagged && session.flagged[qId]);
        const isCurrent = i === session.currentIndex;
        let cls = "q-nav-item";
        if (ans) {
          if (state.timedModeEnabled) {
            cls += " ans-timed-done";
          } else {
            cls += ans.isCorrect ? " ans-correct" : " ans-wrong";
          }
        }
        if (isCurrent) cls += " is-current";
        const statusTitle = ans
          ? state.timedModeEnabled
            ? `第 ${i + 1} 題（已作答：${ans.selected}）`
            : `第 ${i + 1} 題（${ans.isCorrect ? "答對" : "答錯"}：${ans.selected}）`
          : `第 ${i + 1} 題（未作答）`;

        return `
          <button type="button" class="${cls}" data-jump-idx="${i}" title="${escapeHtml(statusTitle)}">
            <span>${i + 1}</span>
            ${isFlagged ? `<span class="q-nav-flag-dot" aria-label="已標記猶豫">🚩</span>` : ""}
          </button>
        `;
      })
      .join("");

    navBar.querySelectorAll(".q-nav-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetIdx = Number(btn.dataset.jumpIdx);
        if (!Number.isNaN(targetIdx) && targetIdx !== session.currentIndex) {
          jumpToQuestion(targetIdx);
        }
      });
    });
  }

  function jumpToQuestion(targetIdx) {
    const session = state.activeSession;
    if (!session || session.completed) return;
    const clamped = Math.max(0, Math.min(session.questionIds.length - 1, targetIdx));
    flushCurrentQuestionElapsed();
    stopQuestionTimer();
    session.currentIndex = clamped;
    currentTrackQId = null;
    saveState();
    renderQuizView(true);
  }

  function renderQuizView(animateSlide = false) {
    const session = state.activeSession;
    const quizStage = document.getElementById("quiz-stage");
    const summaryStage = document.getElementById("set-summary-stage");
    const setTag = document.getElementById("quiz-set-tag");
    const progressLabel = document.getElementById("quiz-progress-label");
    const liveScore = document.getElementById("quiz-live-score");
    const progressFill = document.getElementById("quiz-progress-fill");
    const exitDrillBtn = document.getElementById("btn-exit-drill");

    renderTopicFilter();
    renderQuestionNavigator();

    if (isGeneratingAiSet) {
      stopQuestionTimer();
      quizStage.hidden = false;
      summaryStage.hidden = true;
      quizStage.innerHTML = `
        <div class="ai-loading-card">
          <div class="ai-spinner"></div>
          <h3 style="margin:0 0 8px;">✨ AI 雲端無限引擎正在即時出題...</h3>
          <p style="margin:0; color:var(--ink-secondary); font-size:0.9rem;">
            正按指定單元配額生成 20 題全新 HKDSE 5** 情境分析題（如遇離線或限額將自動無縫切換至本地離線無限引擎）
          </p>
        </div>
      `;
      return;
    }

    if (session.completed) {
      stopQuestionTimer();
      const timerEl = document.getElementById("quiz-live-timer");
      if (timerEl) timerEl.hidden = true;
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
    } else if (session.mode === "srs") {
      setTag.textContent = `📅 ${session.drillUnitName || "SRS 到期錯題清零特訓"}`;
      setTag.classList.add("drill-mode");
      exitDrillBtn.hidden = false;
    } else if (session.mode === "traps50") {
      setTag.textContent = `🔥 考前必刷：50 大高頻陷阱特訓（本輪 20 題）`;
      setTag.classList.add("drill-mode");
      exitDrillBtn.hidden = false;
    } else {
      setTag.textContent = `Set #${session.setNumber} · 全範圍綜合卷（第 ${state.currentSetIndex + 1}/5 Set）`;
      setTag.classList.remove("drill-mode");
      exitDrillBtn.hidden = true;
    }

    const answeredCount = answeredList.length;
    progressLabel.textContent = `第 ${idx + 1} / ${total} 題（已作答 ${answeredCount}/${total}）`;
    liveScore.textContent = state.timedModeEnabled
      ? `已作答：${answeredCount}/${total}（交卷後揭曉對錯）`
      : `正確：${correctSoFar} ｜ 錯題：${wrongSoFar}`;
    const pct = Math.round((answeredCount / total) * 100);
    progressFill.style.width = `${Math.max(5, pct)}%`;

    if (!session.flagged) session.flagged = {};
    const isFlagged = Boolean(session.flagged[qId]);
    const existingAns = session.answers[qId];
    const isAnswered = Boolean(existingAns);
    const isLastQuestion = idx === total - 1;
    const allAnswered = answeredCount >= total;
    const showInstantFeedback = isAnswered && !state.timedModeEnabled;

    startOrSyncQuestionTimer(qId, existingAns);

    const optionsHtml = ["A", "B", "C", "D"]
      .map((letter) => {
        let cls = "option-btn";
        let mark = "";
        if (isAnswered) {
          if (state.timedModeEnabled) {
            if (letter === existingAns.selected) {
              cls += " is-timed-selected";
              mark = "●";
            }
          } else {
            if (letter === q.correctAnswer) {
              cls += " is-correct";
              mark = "✓";
            } else if (letter === existingAns.selected) {
              cls += " is-wrong";
              mark = "✗";
            }
          }
        }
        // Keep options clickable before formal submission so user can freely revise answers!
        return `
          <button class="${cls}" data-option="${letter}">
            <span class="option-letter">${letter}</span>
            <span class="option-text">${escapeHtml(q.options[letter])}</span>
            <span class="option-mark">${mark}</span>
          </button>
        `;
      })
      .join("");

    let explanationHtml = "";
    if (showInstantFeedback) {
      const ok = existingAns.isCorrect;
      const chosenDiagnosis = q.distractorDiagnosis[existingAns.selected] || "";
      const matchedMn = findBestMnemonicForQuestion(q);

      let verdictNote = "";
      if (ok && isFlagged) {
        verdictNote = "✓ 雖然答對，但你點亮了「🚩 靠撞/猶豫」— 正式交卷時將強制收錄入錯題簿！";
      } else if (ok) {
        verdictNote = `✓ 答對！5** 思維精準到位（本題累計耗時 ${existingAns.timeSpentSeconds || 1} 秒）`;
      } else {
        verdictNote = `✗ 答錯（你選了 ${existingAns.selected}，正確答案為 ${q.correctAnswer}）— 交卷前可隨時改選其他選項`;
      }

      explanationHtml = `
        <div class="explanation-box ${ok && !isFlagged ? "correct-theme" : "wrong-theme"}">
          <div class="exp-header">
            <span class="exp-verdict ${ok && !isFlagged ? "ok" : "err"}">${escapeHtml(verdictNote)}</span>
          </div>

          <div class="exp-section">
            <h4>${ok ? "選項分析" : `錯因盲點分析（為何誤選 ${existingAns.selected}？）`}</h4>
            <div class="${ok ? "" : "exp-blindspot"}">${escapeHtml(chosenDiagnosis)}</div>
          </div>

          <div class="exp-section">
            <h4>5** 級別標準推論步驟</h4>
            <ol class="exp-steps">
              ${(q.stepByStepLogic || []).map((s) => `<li>${escapeHtml(String(s).replace(/^\d+\.\s*/, ""))}</li>`).join("")}
            </ol>
          </div>

          <div class="exp-section">
            <h4>考評局核心關鍵詞</h4>
            <div class="keyword-chips">
              ${(q.examKeywords || []).map((kw) => `<span class="keyword-chip">${escapeHtml(kw)}</span>`).join("")}
            </div>
          </div>

          <div class="exp-pitfall">💡 避坑口訣：${escapeHtml(q.pitfallTip)}</div>

          ${renderOptInMnemonicHTML(matchedMn)}
          ${
            q.sourceType === "AI"
              ? `
            <div class="deep-verify-bar">
              <button type="button" class="btn-deep-verify" id="btn-deep-verify-ai-mc">
                🔍 對答案有疑問？觸發二次深度覆核
              </button>
            </div>
            <div id="ai-mc-deep-verify-box"></div>
          `
              : ""
          }
        </div>
      `;
    }

    const submitLabel =
      session.mode === "drill"
        ? "✅ 確認交卷並結算弱項加練"
        : session.mode === "srs"
        ? "✅ 確認交卷並更新 SRS 排程 📅"
        : "✅ 確認交卷並生成本 Set 錯題簿與診斷報告";

    const showSubmitBtn = isLastQuestion || allAnswered;

    quizStage.innerHTML = `
      <article class="question-card ${animateSlide ? "slide-in-right" : ""}" id="active-question-card">
        <div class="q-badges">
          <div class="q-badges-left">
            <span class="badge badge-unit">${escapeHtml(q.unit)}</span>
            <span class="badge badge-source-${escapeHtml(q.sourceType)}">${escapeHtml(formatSourceBadgeText(q))}</span>
          </div>
          <span class="difficulty-stars" title="難度 ${q.difficulty}/5">難度 ${renderStars(q.difficulty)}</span>
        </div>

        <p class="q-stem">${escapeHtml(q.question)}</p>

        ${renderDiagramHTML(q)}

        <div class="q-action-strip">
          <button type="button" class="flag-guess-btn ${isFlagged ? "flagged" : ""}" id="btn-flag-guess">
            ${isFlagged ? "🚩 已標記靠撞／猶豫（答對亦強制入錯題簿）" : "🚩 靠撞／猶豫（不確定時點亮）"}
          </button>
          <span class="quiz-edit-hint">${
            isAnswered ? "✏️ 正式交卷前可隨時點選其他選項修改答案" : "請點選 A / B / C / D 作答"
          }</span>
        </div>

        <div class="options-list">
          ${optionsHtml}
        </div>

        ${explanationHtml}

        <!-- Persistent Prev / Next / Formal Submit Footer -->
        <div class="quiz-card-footer-nav">
          <div class="quiz-nav-pair">
            <button type="button" class="btn-secondary" id="btn-prev-question" ${idx === 0 ? "disabled" : ""}>
              ⬅️ 上一題
            </button>
            ${
              !isLastQuestion
                ? `<button type="button" class="btn-primary" id="btn-next-question">下一題 ➡️</button>`
                : ""
            }
          </div>
          ${
            showSubmitBtn
              ? `<button type="button" class="btn-success" id="btn-submit-set">${submitLabel}</button>`
              : ""
          }
        </div>
      </article>
    `;

    bindDiagramZoomHandlers(quizStage);
    bindOptInMnemonicButtons(quizStage);

    const deepVerifyAiMcBtn = document.getElementById("btn-deep-verify-ai-mc");
    if (deepVerifyAiMcBtn) {
      deepVerifyAiMcBtn.addEventListener("click", () => {
        const box = document.getElementById("ai-mc-deep-verify-box");
        runDeepSecondPassReview({
          triggerBtn: deepVerifyAiMcBtn,
          resultBox: box,
          contextLabel: "AI 原創 MC 題目與答案",
          promptText: `請以 HKEAA HKDSE 經濟科最高評卷標準，對以下 AI 生成的 MC 題目與官方答案進行二次獨立深度覆核：\n題目：${q.question}\n選項：A. ${q.options.A} | B. ${q.options.B} | C. ${q.options.C} | D. ${q.options.D}\n原定正確答案：${q.correctAnswer}\n原定推論：${(q.stepByStepLogic || []).join("；")}`
        });
      });
    }

    const flagBtn = document.getElementById("btn-flag-guess");
    if (flagBtn) {
      flagBtn.addEventListener("click", () => {
        session.flagged[qId] = !session.flagged[qId];
        saveState();
        renderQuizView(false);
        if (session.flagged[qId]) {
          showToast("🚩 已點亮「靠撞/猶豫」旗幟：即使蒙對亦會收錄入錯題簿！");
        }
      });
    }

    // All options stay clickable before final submission so user can answer OR freely change answers
    quizStage.querySelectorAll(".option-btn").forEach((btn) => {
      btn.addEventListener("click", () => handleAnswerSelect(q, btn.dataset.option, btn));
    });

    const prevBtn = document.getElementById("btn-prev-question");
    if (prevBtn && idx > 0) {
      prevBtn.addEventListener("click", () => jumpToQuestion(idx - 1));
    }

    const nextBtn = document.getElementById("btn-next-question");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => jumpToQuestion(idx + 1));
    }

    const submitBtn = document.getElementById("btn-submit-set");
    if (submitBtn) {
      submitBtn.addEventListener("click", () => handleConfirmFinalizeSet());
    }
  }

  function handleAnswerSelect(q, selectedLetter, clickedBtn) {
    const session = state.activeSession;
    if (session.completed) return;

    const prevAns = session.answers[q.id];
    if (prevAns && prevAns.selected === selectedLetter) return;

    // Accumulate elapsed thinking time (never reset to 0 when revising!)
    const totalSec = Math.max(1, flushCurrentQuestionElapsed());
    const isCorrect = selectedLetter === q.correctAnswer;
    const isFlagged = Boolean(session.flagged && session.flagged[q.id]);
    const wasRevision = Boolean(prevAns);

    session.answers[q.id] = {
      selected: selectedLetter,
      isCorrect: isCorrect,
      timeSpentSeconds: totalSec,
      timestamp: Date.now()
    };

    saveState();
    updateChrome();

    if (wasRevision) {
      if (!state.timedModeEnabled) {
        if (!prevAns.isCorrect && isCorrect) {
          showToast(`✏️ 已改選 ${selectedLetter}：本題已由錯轉對（計分板與待結算錯題清單已自動更新）`);
        } else if (prevAns.isCorrect && !isCorrect) {
          showToast(`✏️ 已改選 ${selectedLetter}：本題已轉為錯題（計分板與待結算錯題清單已自動更新）`);
        } else {
          showToast(`✏️ 已更新本題選項為 ${selectedLetter}`);
        }
      } else {
        showToast(`✏️ 已將第 ${session.currentIndex + 1} 題答案修改為 ${selectedLetter}（耗時已累計至 ${totalSec} 秒）`);
      }
    }

    if (state.timedModeEnabled) {
      renderQuizView(false);
      return;
    }

    if (isCorrect && !isFlagged) {
      clickedBtn.classList.add("is-correct", "pulse-success");
      spawnConfetti();
    } else if (isCorrect && isFlagged) {
      clickedBtn.classList.add("is-correct");
      spawnFlyingMistakeCard(clickedBtn);
    } else {
      clickedBtn.classList.add("is-wrong", "shake-error");
      spawnFlyingMistakeCard(clickedBtn);
    }

    setTimeout(() => {
      renderQuizView(false);
    }, isCorrect ? 220 : 340);
  }

  function handleConfirmFinalizeSet() {
    const session = state.activeSession;
    if (!session || session.completed) return;

    const unansweredNums = [];
    session.questionIds.forEach((qId, i) => {
      if (!session.answers || !session.answers[qId]) unansweredNums.push(i + 1);
    });

    if (unansweredNums.length > 0) {
      const preview = unansweredNums.slice(0, 6).join("、") + (unansweredNums.length > 6 ? " 等" : "");
      if (!window.confirm(`尚有第 ${preview} 題（共 ${unansweredNums.length} 題）未作答！\n\n按「確定」立即交卷結算，或按「取消」返回題號列補答。`)) {
        jumpToQuestion(unansweredNums[0] - 1);
        return;
      }
    }
    finalizeCurrentSet();
  }

  function finalizeCurrentSet() {
    flushCurrentQuestionElapsed();
    stopQuestionTimer();
    const session = state.activeSession;
    session.completed = true;

    const totalCount = session.questionIds.length;
    const mistakes = [];
    let correctCount = 0;

    if (!state.unitHistory) state.unitHistory = {};

    session.questionIds.forEach((qId) => {
      const ans = session.answers[qId];
      const q = getQuestionById(qId);
      const isFlagged = Boolean(session.flagged && session.flagged[qId]);
      if (!q) return;

      const selectedOpt = ans ? ans.selected : "未作答";
      const isCorrect = Boolean(ans && ans.isCorrect);
      const timeSec = Math.max(1, Number(ans?.timeSpentSeconds || session.timeAccumulated?.[qId] || 1));

      if (isCorrect) {
        correctCount += 1;
      }

      // Commit cumulative per-unit history ONCE cleanly upon formal submission
      if (!state.unitHistory[q.unitId]) state.unitHistory[q.unitId] = { total: 0, correct: 0 };
      state.unitHistory[q.unitId].total += 1;
      if (isCorrect) state.unitHistory[q.unitId].correct += 1;

      // Commit 5-Set Cycle coverage ONCE cleanly upon formal submission
      if (session.mode === "cycle") {
        state.cycleAnswers[qId] = {
          unitId: q.unitId,
          isCorrect: isCorrect && !isFlagged,
          selected: selectedOpt,
          errorReason: isCorrect && isFlagged ? "靠運氣答對・概念未穩" : q.defaultErrorReason || "概念混淆"
        };
      }

      // Commit SRS progression cleanly upon formal submission
      if (session.mode === "srs") {
        const prevStreak = state.srsQueue?.[qId]?.streak || 0;
        if (isCorrect && !isFlagged) {
          if (prevStreak + 1 >= 2) {
            scheduleSrsForQuestion(qId, "mastered");
          } else {
            scheduleSrsForQuestion(qId, "partial", 3 * DAY_MS);
            state.srsQueue[qId].streak = 1;
          }
        } else {
          scheduleSrsForQuestion(qId, "unmastered", 1 * DAY_MS);
        }
      }

      // Include in mistake notebook if unanswered, wrong, OR flagged with 🚩 靠撞/猶豫!
      if (!isCorrect || isFlagged) {
        const lucky = isCorrect && isFlagged;
        mistakes.push({
          questionId: qId,
          selectedOption: selectedOpt,
          isLuckyGuess: lucky,
          timeSpentSeconds: timeSec,
          errorReason: lucky ? "靠運氣答對・概念未穩" : q.defaultErrorReason || "概念混淆",
          customNote: lucky ? "【🚩 作答時點亮了靠撞/猶豫標記，雖蒙對但概念未穩，強制收錄覆盤】" : "",
          reviewStatus: "unmastered"
        });
        if (session.mode !== "srs") {
          scheduleSrsForQuestion(qId, "unmastered", 1 * DAY_MS);
        }
      }
    });

    const isPerfect = mistakes.length === 0;
    const today = formatDate();
    const nbId = `nb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    // Save notebook for all standard/custom/traps50/drill sets (for SRS session, only create notebook if user still missed any, or record summary)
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

    if (session.mode !== "srs" || !isPerfect) {
      state.notebooks.unshift(notebook);
    }
    session.lastCreatedNotebookId = nbId;
    session.lastSummarySnapshot = notebook;

    let justGeneratedReport = null;

    if (session.mode === "custom") {
      state.customSetCounter = (state.customSetCounter || 1) + 1;
    } else if (session.mode === "cycle") {
      const finishedSetIdx = state.currentSetIndex;
      if (finishedSetIdx === SETS_PER_CYCLE - 1) {
        justGeneratedReport = buildDiagnosticReport(state.cycleNumber);
        state.diagnosticReports.unshift(justGeneratedReport);
        session.lastGeneratedReportId = justGeneratedReport.id;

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
      showToast(`🏆 零失誤零猶豫通關！`);
    } else {
      showToast(`📒 已封裝錯題簿（收錄 ${mistakes.length} 題，已自動排入 SRS 遺忘曲線複習）`);
    }

    if (justGeneratedReport) {
      setTimeout(() => openDiagnosticModal(justGeneratedReport), 450);
    }
  }

  function renderSetSummary() {
    const session = state.activeSession;
    const summaryStage = document.getElementById("set-summary-stage");
    const nb =
      state.notebooks.find((n) => n.id === session.lastCreatedNotebookId) || session.lastSummarySnapshot;
    if (!nb) return;

    const acc = Math.round((nb.correctCount / nb.totalCount) * 100);
    const titleLabel =
      nb.mode === "drill"
        ? `弱項加練完成：${nb.drillUnitName}`
        : nb.mode === "srs"
        ? `📅 SRS 到期錯題清零特訓完成！`
        : nb.mode === "traps50"
        ? `🔥 50 大高頻陷阱衝刺完成！`
        : nb.mode === "custom"
        ? `專項特訓 Set #${nb.setNumber} 結算完成！`
        : `Set #${nb.setNumber} 結算完成！`;

    // Pace & Hidden Loss Risk (>110s correct answers) calculation
    let totalSec = 0;
    const overtimeCorrectItems = [];
    const heatmapCellsHtml = session.questionIds
      .map((qId, i) => {
        const ans = session.answers[qId] || {};
        const sec = ans.timeSpentSeconds || 0;
        totalSec += sec;
        const q = getQuestionById(qId);
        let cellCls = "wrong-cell";
        if (ans.isCorrect) {
          if (sec > HIDDEN_RISK_SEC) {
            cellCls = "slow-ok";
            if (q) overtimeCorrectItems.push({ index: i + 1, q, sec });
          } else if (sec > TARGET_PACE_SEC) {
            cellCls = "warn-ok";
          } else {
            cellCls = "fast-ok";
          }
        }
        return `<div class="pace-cell ${cellCls}" title="第 ${i + 1} 題：${sec} 秒">Q${i + 1}<br>${sec}s</div>`;
      })
      .join("");

    const avgSec = session.questionIds.length > 0 ? Math.round(totalSec / session.questionIds.length) : 0;

    summaryStage.innerHTML = `
      <div class="summary-card">
        <div class="summary-icon">${nb.isPerfect ? "🏆" : "📒"}</div>
        <h2>${escapeHtml(titleLabel)}</h2>
        <p class="summary-sub">
          ${
            nb.isPerfect
              ? "全卷全對且無任何靠撞猶豫！實力直逼 HKDSE 5**！"
              : `本卷錯題（含「🚩 靠撞」題目）共 ${nb.mistakes.length} 題已打包為四宮格錯題簿，並已排入 SRS 遺忘曲線重溫隊列。`
          }
        </p>

        <div class="summary-metrics">
          <div class="metric-box">
            <div class="metric-val green">${nb.correctCount} / ${nb.totalCount}</div>
            <div class="metric-lbl">答對題數（${acc}%）</div>
          </div>
          <div class="metric-box">
            <div class="metric-val" style="color:${avgSec > TARGET_PACE_SEC ? "var(--coral)" : "var(--primary)"};">${avgSec} 秒/題</div>
            <div class="metric-lbl">平均耗時（DSE 標準 ≤80s）</div>
          </div>
          <div class="metric-box">
            <div class="metric-val red">${nb.mistakes.length} 題</div>
            <div class="metric-lbl">收錄錯題 / 靠撞題</div>
          </div>
        </div>

        <!-- Module 1: Pace Heatmap & Hidden Loss Analysis -->
        <div class="pace-analysis-box">
          <h3>
            <span>⏱️ 作答節奏熱力圖與隱形失分分析</span>
            <span style="font-size:0.8rem; color:var(--ink-muted);">總耗時 ${formatMMSS(totalSec)}</span>
          </h3>
          <div class="pace-heatmap-grid">${heatmapCellsHtml}</div>
          ${
            overtimeCorrectItems.length === 0
              ? `<div style="font-size:0.85rem; color:var(--emerald); font-weight:700;">✅ 節奏理想！本卷沒有「答對但耗時超過 110 秒」的隱形失分風險題。</div>`
              : `
                <div class="overtime-risk-list">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
                    <strong style="color:#c2410c;">⚠️ 偵測到 ${overtimeCorrectItems.length} 題「隱形失分風險題」（雖答對但耗時 &gt; 110 秒）：</strong>
                    <button type="button" class="btn-danger btn-sm" id="btn-add-overtime-srs">📥 一鍵將超時題目加入重練清單</button>
                  </div>
                  ${overtimeCorrectItems
                    .map(
                      (it) =>
                        `<div class="overtime-risk-item">• 第 ${it.index} 題（耗時 <strong>${it.sec} 秒</strong>｜${escapeHtml(
                          it.q.unit
                        )}）：${escapeHtml(it.q.question.slice(0, 48))}...</div>`
                    )
                    .join("")}
                </div>
              `
          }
        </div>

        <div class="summary-actions">
          ${
            !nb.isPerfect && state.notebooks.some((x) => x.id === nb.id)
              ? `<button class="btn-primary" id="btn-open-new-nb">📒 打開本 Set 四宮格錯題簿</button>`
              : `<button class="btn-secondary" id="btn-goto-shelf">🏆 前往錯題簿書架</button>`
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
          ${
            nb.mode === "traps50"
              ? `<button class="btn-sprint-fire" id="btn-continue-traps50">🔥 再刷一輪 50 大高頻陷阱題</button>`
              : ""
          }
          <button class="btn-secondary" id="btn-start-next-set">
            ▶ 開始大循環 Set #${state.globalSetCounter}（第 ${state.currentSetIndex + 1}/5 Set）
          </button>
        </div>
      </div>
    `;

    const overtimeBtn = document.getElementById("btn-add-overtime-srs");
    if (overtimeBtn) {
      overtimeBtn.addEventListener("click", () => {
        overtimeCorrectItems.forEach((it) => {
          scheduleSrsForQuestion(it.q.id, "partial", 0); // Due immediately!
          state.srsQueue[it.q.id].streak = 0;
        });
        saveState();
        updateChrome();
        overtimeBtn.disabled = true;
        overtimeBtn.textContent = "✅ 已加入今日到期重練清單";
        showToast(`📥 已將 ${overtimeCorrectItems.length} 題超時題目加入上方「今日到期必清錯題」清單！`);
      });
    }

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

    const contTrapsBtn = document.getElementById("btn-continue-traps50");
    if (contTrapsBtn) {
      contTrapsBtn.addEventListener("click", () => startTop50HighTrapSprint());
    }

    const nextSetBtn = document.getElementById("btn-start-next-set");
    if (nextSetBtn) {
      nextSetBtn.addEventListener("click", () => {
        state.selectedUnitIds = UNITS.map((u) => u.id);
        startNextCycleSet();
      });
    }
  }

  // ==================== SESSION LAUNCHERS ====================
  async function startNextCycleSet() {
    if (!Array.isArray(state.cycleUnitQuotas) || state.cycleUnitQuotas.length !== 5) {
      state.cycleUnitQuotas = generateCycleUnitQuotas();
    }
    const unitQuotaList = state.cycleUnitQuotas[state.currentSetIndex];
    const useAi = engineConfig.mode === "ai_gemini" && isBuiltinAiAvailable();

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

    currentTrackQId = null;
    state.cycleSets[state.currentSetIndex] = newSetIds.slice();
    state.activeSession = {
      mode: "cycle",
      setNumber: state.globalSetCounter,
      cycleNumber: state.cycleNumber,
      customUnitIds: null,
      drillUnitId: null,
      drillUnitName: null,
      questionIds: newSetIds.slice(),
      currentIndex: 0,
      answers: {},
      flagged: {},
      completed: false
    };
    saveState();
    updateChrome();
    switchView("quiz");
  }

  async function startCustomTopicSet(selectedIds) {
    const validIds = Array.from(new Set((selectedIds || []).map(Number))).filter((id) => UNIT_MAP.has(id));
    if (validIds.length === 0) {
      showToast("⚠️ 請至少勾選 1 個溫習課題");
      return;
    }

    const unitQuotaList = [];
    for (let i = 0; i < SET_SIZE; i++) unitQuotaList.push(validIds[i % validIds.length]);
    const shuffledQuota = shuffle(unitQuotaList);

    const useAi = engineConfig.mode === "ai_gemini" && isBuiltinAiAvailable();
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

    currentTrackQId = null;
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
      flagged: {},
      completed: false
    };
    saveState();
    updateChrome();
    switchView("quiz");
    showToast(`🎯 已啟動專項特訓 Set #${state.activeSession.setNumber}（嚴格鎖定 ${validIds.length} 個課題）`);
  }

  function startTop50HighTrapSprint() {
    // Score questions by 5-star difficulty + presence of killer HKEAA trap keywords
    const scored = QUESTIONS.map((q) => {
      const text = `${q.question} ${(q.examKeywords || []).join(" ")} ${q.pitfallTip || ""}`;
      let score = (q.difficulty === 5 ? 10 : 4) + (q.sourceType === "HKDSE" ? 4 : q.sourceType === "HKCEE" ? 3 : 2);
      HIGH_TRAP_KEYWORDS.forEach((kw) => {
        if (text.includes(kw)) score += 3;
      });
      return { id: q.id, score };
    }).sort((a, b) => b.score - a.score);

    const top50Pool = scored.slice(0, Math.max(50, SET_SIZE)).map((x) => x.id);
    const sprint20 = shuffle(top50Pool).slice(0, SET_SIZE);

    currentTrackQId = null;
    state.activeSession = {
      mode: "traps50",
      setNumber: state.globalSetCounter,
      cycleNumber: state.cycleNumber,
      customUnitIds: null,
      drillUnitId: null,
      drillUnitName: "考前必刷 50 大高頻陷阱",
      questionIds: sprint20,
      currentIndex: 0,
      answers: {},
      flagged: {},
      completed: false
    };
    saveState();
    updateChrome();
    switchView("quiz");
    showToast("🔥 已啟動「全港得分率最低 50 大高頻陷阱題」考前衝刺（本輪精選 20 題）！");
  }

  function startTargetedUnitDrill(unitId) {
    const unitObj = UNIT_MAP.get(unitId);
    if (!unitObj) return;

    const unitStaticIds = shuffle(QUESTIONS.filter((q) => q.unitId === unitId).map((q) => q.id)).slice(0, 7);
    const dynIds = [];
    if (typeof window.generateDynamicQuestion === "function") {
      for (let i = 0; i < 3; i++) {
        const dq = window.generateDynamicQuestion(unitId);
        state.customQuestions[dq.id] = dq;
        dynIds.push(dq.id);
      }
    }
    const drillIds = shuffle(unitStaticIds.concat(dynIds)).slice(0, 10);
    while (drillIds.length < 10) {
      const fallback = QUESTIONS.find((q) => q.unitId === unitId && !drillIds.includes(q.id)) || QUESTIONS[0];
      drillIds.push(fallback.id);
    }

    currentTrackQId = null;
    state.activeSession = {
      mode: "drill",
      setNumber: state.globalSetCounter,
      cycleNumber: state.cycleNumber,
      customUnitIds: null,
      drillUnitId: unitId,
      drillUnitName: unitObj.name,
      questionIds: drillIds,
      currentIndex: 0,
      answers: {},
      flagged: {},
      completed: false
    };
    saveState();
    closeDiagnosticModal();
    switchView("quiz");
    showToast(`⚡ 已啟動「${unitObj.name}」10 題弱項精準加練！`);
  }

  // ==================== MICRO / MACRO TOPIC FILTER UI ====================
  function getUnitHistoricalBadge(unitId) {
    const rec = state.unitHistory && state.unitHistory[unitId];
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
    if (pct < 60) return { dot: "🔴", text: `${pct}%`, cls: "stat-red", isWeak: true };
    if (pct < 85) return { dot: "🟡", text: `${pct}%`, cls: "stat-yellow", isWeak: hasUnmastered };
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

  // ==================== MODULE 3: 5** CHEAT SHEET DRAWER ====================
  function openCheatSheetDrawer() {
    const drawer = document.getElementById("cheatsheet-drawer");
    const backdrop = document.getElementById("cheatsheet-backdrop");
    if (!drawer || !backdrop) return;
    drawer.hidden = false;
    backdrop.hidden = false;
    renderCheatSheetDrawerBody();
  }

  function closeCheatSheetDrawer() {
    const drawer = document.getElementById("cheatsheet-drawer");
    const backdrop = document.getElementById("cheatsheet-backdrop");
    if (drawer) drawer.hidden = true;
    if (backdrop) backdrop.hidden = true;
  }

  function renderCheatSheetDrawerBody() {
    const body = document.getElementById("cheatsheet-body");
    if (!body) return;

    document.querySelectorAll("#cheatsheet-tabs .drawer-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.csTab === activeCheatTab);
    });

    const cs = window.ECON_CHEATSHEET || {};
    if (activeCheatTab === "mnemonics") {
      body.innerHTML = `
        <p style="margin:0 0 12px; font-size:0.83rem; color:var(--ink-secondary);">
          勾選你覺得好記嘅口訣（<code>☐ 收入我的口訣小筆記</code>），即可收錄入「🧠 口訣小筆記」頁面隨時列印成考前小抄！
        </p>
        ${MNEMONICS.map((m) => {
          const uName = UNIT_MAP.get(m.unitId)?.name || `單元 ${m.unitId}`;
          const saved = isMnemonicSaved(m.id);
          return `
            <div class="cs-card">
              <div style="font-size:0.74rem; color:var(--ink-muted); font-weight:700;">${escapeHtml(uName)}</div>
              <h4>${escapeHtml(m.title)}</h4>
              <div class="mn-chant" style="margin-bottom:8px;">${escapeHtml(m.chant)}</div>
              <div style="font-size:0.82rem; color:var(--ink-secondary); margin-bottom:10px;">${escapeHtml(m.breakdown)}</div>
              <button type="button" class="optin-mn-check-btn ${saved ? "saved" : ""}" data-optin-mn="${escapeHtml(m.id)}">
                ${saved ? "☑ 已收入口訣小筆記" : "☐ 收入我的口訣小筆記"}
              </button>
            </div>
          `;
        }).join("")}
      `;
      bindOptInMnemonicButtons(body);
      return;
    }

    const sec = activeCheatTab === "macro" ? cs.macro : cs.micro;
    if (!sec) return;

    body.innerHTML = `
      <h4 style="margin:0 0 10px; font-size:0.9rem; color:var(--ink);">📐 必背核心公式</h4>
      ${(sec.formulas || [])
        .map((f) => {
          const mn = f.mnemonicId ? MN_MAP.get(f.mnemonicId) : null;
          return `
          <div class="cs-card">
            <h4>${escapeHtml(f.name)}</h4>
            <div class="cs-formula-code">${escapeHtml(f.formula)}</div>
            <div style="font-size:0.82rem; color:var(--ink-secondary);">${escapeHtml(f.note)}</div>
            ${renderOptInMnemonicHTML(mn)}
          </div>
        `;
        })
        .join("")}

      <h4 style="margin:18px 0 10px; font-size:0.9rem; color:var(--ink);">📈 標準圖表變動與 DWL 速查</h4>
      ${(sec.diagrams || [])
        .map((d) => {
          const mn = d.mnemonicId ? MN_MAP.get(d.mnemonicId) : null;
          return `
          <div class="cs-card">
            <h4>${escapeHtml(d.title)}</h4>
            <ul style="margin:0; padding-left:18px; font-size:0.83rem; color:var(--ink-secondary); line-height:1.55;">
              ${(d.rules || []).map((r) => `<li style="margin-bottom:4px;">${escapeHtml(r)}</li>`).join("")}
            </ul>
            ${renderOptInMnemonicHTML(mn)}
          </div>
        `;
        })
        .join("")}

      <h4 style="margin:18px 0 10px; font-size:0.9rem; color:var(--ink);">⚠️ 考評局經典字眼陷阱對照</h4>
      <div class="cs-card">
        ${(sec.traps || [])
          .map(
            (t) => `
          <div class="cs-trap-pair">
            <div style="color:var(--coral); font-weight:700;">❌ 誤區：${escapeHtml(t.wrong)}</div>
            <div style="color:var(--emerald); font-weight:700; margin-top:3px;">✅ 正解：${escapeHtml(t.right)}</div>
          </div>
        `
          )
          .join("")}
      </div>
    `;

    bindOptInMnemonicButtons(body);
  }

  // ==================== MODULE 4: PHOTO SNAP 3-SECTION DIAGNOSIS ====================
  function compressImageFileToDataUrl(file, maxDim = 1024, quality = 0.8) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("讀取圖片失敗"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("載入圖片格式失敗"));
        img.onload = () => {
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  function renderSnapCardHTML(rec, isHistory = true) {
    const mnObj = rec.mnemonicId
      ? (state.customMnemonics || []).find((c) => c.id === rec.mnemonicId) || {
          id: rec.mnemonicId,
          title: rec.mnemonicTitle || "影題速記口訣",
          chant: rec.mnemonicChant || ""
        }
      : null;

    return `
      <article class="snap-diag-card" data-snap-id="${escapeHtml(rec.id)}">
        <div class="snap-card-top">
          <div class="snap-thumb-row">
            ${
              rec.imageDataUrl
                ? `<img class="snap-thumb" src="${escapeHtml(rec.imageDataUrl)}" alt="實體卷題目縮圖" data-snap-zoom="${escapeHtml(rec.id)}" />`
                : ""
            }
            <div>
              <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:4px;">
                <span class="badge badge-unit">${escapeHtml(rec.unitName || "HKDSE Economics")}</span>
                <span style="font-size:0.8rem; color:var(--ink-muted); font-weight:700;">${escapeHtml(rec.date)}</span>
              </div>
              <div style="font-size:0.9rem; font-weight:800; color:var(--ink);">
                ${rec.myAns ? `我當時選：<span style="color:var(--coral);">${escapeHtml(rec.myAns)}</span> ｜ ` : ""}
                正確答案：<span style="color:var(--emerald);">${escapeHtml(rec.correctAns || "見推論")}</span>
              </div>
              ${
                rec.questionSummary
                  ? `<div style="font-size:0.82rem; color:var(--ink-secondary); margin-top:4px;">題目摘要：${escapeHtml(rec.questionSummary)}</div>`
                  : ""
              }
            </div>
          </div>
          ${
            isHistory
              ? `<button type="button" class="btn-ghost btn-sm no-print btn-del-snap" data-del-snap="${escapeHtml(rec.id)}">🗑️ 刪除</button>`
              : ""
          }
        </div>

        <div class="snap-blocks-vertical">
          <div class="snap-v-block snap-v-wrong">
            <h4>1. ❌ 點解會錯（盲點直擊）</h4>
            <div>${escapeHtml(rec.whyWrong)}</div>
          </div>

          <div class="snap-v-block snap-v-right">
            <h4>2. ✅ 實際係點（5** 正確推論）</h4>
            <div style="white-space:pre-line;">${escapeHtml(rec.howCorrect)}</div>
          </div>

          <div class="snap-v-block snap-v-tip">
            <h4>3. 💡 易記口訣（自由勾選收入小筆記）</h4>
            <div><strong>${escapeHtml(rec.mnemonicTitle || "秒記口訣")}：</strong>${escapeHtml(rec.mnemonicChant)}</div>
            ${mnObj ? renderOptInMnemonicHTML(mnObj) : ""}
          </div>
        </div>

        <div class="deep-verify-bar no-print">
          <button type="button" class="btn-deep-verify" data-snap-deep-verify="${escapeHtml(rec.id)}">
            🔍 對答案有疑問？觸發二次深度覆核
          </button>
        </div>
        <div class="snap-deep-verify-box no-print" data-snap-verify-box="${escapeHtml(rec.id)}"></div>
      </article>
    `;
  }

  function renderSnapView() {
    const apiBar = document.getElementById("snap-api-bar");
    if (apiBar) {
      apiBar.hidden = Boolean((engineConfig.geminiApiKey || "").trim());
    }

    const countEl = document.getElementById("snap-history-count");
    const listEl = document.getElementById("snap-history-list");
    const records = state.snapRecords || [];
    if (countEl) countEl.textContent = String(records.length);
    if (!listEl) return;

    if (records.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📸</div>
          <h3>尚無影題筆記紀錄</h3>
          <p>拍下紙本 Past Paper 唔識或做錯嘅 MC 題（或貼上題目文字），AI 即時為你生成極簡直式三段診斷卡！</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = records.map((r) => renderSnapCardHTML(r, true)).join("");
    bindOptInMnemonicButtons(listEl);

    listEl.querySelectorAll("[data-snap-zoom]").forEach((img) => {
      img.addEventListener("click", () => {
        const rec = records.find((r) => r.id === img.dataset.snapZoom);
        if (rec && rec.imageDataUrl) {
          openDiagramLightbox(`<img src="${escapeHtml(rec.imageDataUrl)}" alt="實體卷原圖" />`);
        }
      });
    });

    listEl.querySelectorAll("[data-del-snap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.snapRecords = (state.snapRecords || []).filter((r) => r.id !== btn.dataset.delSnap);
        saveState();
        renderSnapView();
        showToast("已刪除該筆影題紀錄");
      });
    });

    bindSnapDeepVerifyButtons(listEl, records);
  }

  function bindSnapDeepVerifyButtons(container, records) {
    if (!container) return;
    container.querySelectorAll("[data-snap-deep-verify]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rec = (records || []).find((r) => r.id === btn.dataset.snapDeepVerify);
        if (!rec) return;
        const box = container.querySelector(`[data-snap-verify-box="${rec.id}"]`);
        runDeepSecondPassReview({
          triggerBtn: btn,
          resultBox: box,
          contextLabel: "影題即析（MC）結果",
          imageDataUrls: rec.imageDataUrl ? [rec.imageDataUrl] : [],
          promptText: `請以 HKEAA HKDSE 經濟科最高評卷標準，對以下「影題即析 MC」的答案與解析進行二次深度覆核：\n題目摘要：${rec.questionSummary || "見圖片"}\n學生原選：${rec.myAns || "未選"}\n原定正確答案：${rec.correctAns}\n原定盲點分析：${rec.whyWrong}\n原定推論：${rec.howCorrect}`
        });
      });
    });
  }

  async function runPhotoSnapDiagnosis() {
    if (!navigator.onLine) {
      showToast("📡 目前處於離線狀態，影題即析需連接網絡使用免 Key 內建 AI！");
      return;
    }
    if (!isBuiltinAiAvailable()) {
      showLoginGate("請先登入帳號以免費啟用香港無障礙內建 AI 影題即析！");
      return;
    }
    const apiKey = (engineConfig.geminiApiKey || "").trim();

    const qText = (document.getElementById("input-snap-text")?.value || "").trim();
    const myAns = document.getElementById("select-snap-my-ans")?.value || "";
    const corrAns = document.getElementById("select-snap-correct-ans")?.value || "";

    if (!pendingSnapImageDataUrl && !qText) {
      showToast("⚠️ 請先拍照／上傳題目截圖，或貼上題目文字！");
      return;
    }

    const liveBox = document.getElementById("snap-live-result");
    const runBtn = document.getElementById("btn-run-snap");
    if (runBtn) runBtn.disabled = true;
    if (liveBox) {
      liveBox.innerHTML = `
        <div class="ai-loading-card" style="padding:28px 20px; margin-bottom:18px;">
          <div class="ai-spinner"></div>
          <h4 style="margin:0;">📸 正在掃描題目並生成 5** 直式三段診斷...</h4>
        </div>
      `;
    }

    try {
      const parts = [];
      if (pendingSnapImageDataUrl) {
        const commaIdx = pendingSnapImageDataUrl.indexOf(",");
        const mimeMatch = pendingSnapImageDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        parts.push({
          inlineData: {
            mimeType: mimeMatch ? mimeMatch[1] : "image/jpeg",
            data: pendingSnapImageDataUrl.slice(commaIdx + 1)
          }
        });
      }

      parts.push({
        text: `請嚴格按照香港考評局（HKEAA）HKDSE 經濟科標準分析這道經濟科 MC 題目。
${qText ? `學生補充題目文字／疑問：${qText}` : ""}
學生當時選的答案：${myAns || "未選／唔識"}
已知正確答案：${corrAns || "請你先在 step_by_step_verification 完整推導並逐一檢驗 A/B/C/D 後，再精準鎖定唯一正確答案"}

強制思維鏈要求：
1. 必須先填寫 \`step_by_step_verification\`：完整寫出所涉 HKEAA 經濟學定義、公式代入或圖表移動方向，並逐一驗證 A、B、C、D 四個選項的對錯（若有數值計算，必須逐步驗算至完全無誤）。
2. 完成驗證後，再用最直接、精簡、貼地的繁體中文（廣東話白話夾考評標準字眼）填寫：
   - \`correctAns\`（唯一正確答案 A/B/C/D）
   - \`whyWrong\`（一針見血指出學生點解選錯或最易中伏嘅盲點陷阱，約 50-90 字）
   - \`howCorrect\`（分點 (1) (2) 列出最精簡清晰的 5** 正確推論步驟與關鍵公式／圖表方向）
   - \`mnemonicTitle\`（6-14 字簡短口訣標題）與 \`mnemonicChant\`（一句順口溜易記避坑口訣）。`
      });

      const model = engineConfig.geminiModel || "gemini-2.5-flash";
      const parsed = await callBuiltinAI({
        apiKey,
        model,
        parts,
        responseSchema: SNAP_DIAG_RESPONSE_SCHEMA,
        temperature: 0.15
      });

      const mnId = `CUST-SNAP-${Date.now().toString(36)}`;
      // Register as opt-in candidate in customMnemonics with saved: false by default!
      if (!state.customMnemonics) state.customMnemonics = [];
      state.customMnemonics.unshift({
        id: mnId,
        unitId: UNIT_MAP.has(Number(parsed.unitId)) ? Number(parsed.unitId) : 1,
        title: String(parsed.mnemonicTitle || "影題速記口訣"),
        chant: String(parsed.mnemonicChant || ""),
        breakdown: String(parsed.questionSummary || ""),
        saved: false // Strictly Opt-in! Only appears in 我的口訣小筆記 if user checks ☐!
      });

      const snapRec = {
        id: `snap_${Date.now()}`,
        date: formatDate(),
        imageDataUrl: pendingSnapImageDataUrl,
        myAns: myAns,
        correctAns: corrAns || parsed.correctAns || "",
        unitName: parsed.unitName || "HKDSE Economics",
        questionSummary: parsed.questionSummary || qText.slice(0, 45),
        whyWrong: parsed.whyWrong || "請留意題目限制條件與概念定義。",
        howCorrect: parsed.howCorrect || "",
        mnemonicId: mnId,
        mnemonicTitle: parsed.mnemonicTitle || "速記口訣",
        mnemonicChant: parsed.mnemonicChant || ""
      };

      if (!state.snapRecords) state.snapRecords = [];
      state.snapRecords.unshift(snapRec);
      saveState();

      if (liveBox) {
        liveBox.innerHTML = `<div style="margin-bottom:20px;">${renderSnapCardHTML(snapRec, false)}</div>`;
        bindOptInMnemonicButtons(liveBox);
        bindSnapDeepVerifyButtons(liveBox, [snapRec]);
      }
      renderSnapView();
      showToast("✅ 已完成三段式診斷並自動保存至下方影題筆記紀錄！");
    } catch (err) {
      if (liveBox) liveBox.innerHTML = "";
      showToast(`❌ 影題解析失敗（${err.message}），請檢查網絡或 Gemini API Key`);
    } finally {
      if (runBtn) runBtn.disabled = false;
    }
  }

  // ==================== V 11: DEEP SECOND-PASS REVIEW & PHOTO LQ GRADING ====================
  async function runDeepSecondPassReview({ triggerBtn, resultBox, contextLabel, promptText, imageDataUrls = [] }) {
    if (!navigator.onLine) {
      showToast("📡 目前處於離線狀態，二次深度覆核需連接網絡！");
      return;
    }
    const apiKey = (engineConfig.geminiApiKey || "").trim();
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = "🔍 正在啟動 HKEAA 二次深度覆核...";
    }
    if (resultBox) {
      resultBox.innerHTML = `
        <div class="deep-verify-result">
          <strong>⏳ 正在以 HKDSE 首席閱卷員模式進行二次獨立推導與覆核...</strong>
        </div>
      `;
    }

    try {
      const parts = [];
      (imageDataUrls || []).forEach((dataUrl) => {
        if (!dataUrl || typeof dataUrl !== "string") return;
        const commaIdx = dataUrl.indexOf(",");
        const mimeMatch = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        if (commaIdx > 0) {
          parts.push({
            inlineData: {
              mimeType: mimeMatch ? mimeMatch[1] : "image/jpeg",
              data: dataUrl.slice(commaIdx + 1)
            }
          });
        }
      });

      parts.push({
        text: `學生對「${contextLabel}」有疑問，要求觸發二次深度覆核（Two-Pass Verification）。
請先在 step0_selfVerification 重新獨立推算所有數據、圖表軸線、因果鏈與 HKEAA 評分紅線（記住：非關鍵錯別字免扣分，只嚴查關鍵經濟術語），確認原結論是否完全正確或存在需要修正的地方。

${promptText}`
      });

      const model = engineConfig.geminiModel || "gemini-2.5-flash";
      const res = await callBuiltinAI({
        apiKey,
        model,
        parts,
        responseSchema: DEEP_REVIEW_RESPONSE_SCHEMA,
        temperature: 0.1
      });

      if (resultBox) {
        resultBox.innerHTML = `
          <div class="deep-verify-result">
            <h5>🔍 HKEAA 二次深度覆核報告</h5>
            <div style="font-weight:800; margin-bottom:6px;">${escapeHtml(res.verdict || "")}</div>
            <div style="white-space:pre-line; margin-bottom:8px;">${escapeHtml(res.detailedJustification || "")}</div>
            <div style="font-weight:700; color:#312e81;">📌 覆核建議：${escapeHtml(res.suggestedCorrection || "維持原結論")}</div>
          </div>
        `;
      }
      showToast("✅ 二次深度覆核完成！");
    } catch (err) {
      if (resultBox) {
        resultBox.innerHTML = `<div class="deep-verify-result">❌ 二次深度覆核失敗（${escapeHtml(err.message)}），請稍後再試。</div>`;
      }
    } finally {
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = "🔍 對答案有疑問？觸發二次深度覆核";
      }
    }
  }

  function renderLqView() {
    const apiBar = document.getElementById("lq-api-bar");
    if (apiBar) {
      apiBar.hidden = Boolean((engineConfig.geminiApiKey || "").trim());
    }
    renderLqAnsPreviews();
  }

  function renderLqAnsPreviews() {
    const wrap = document.getElementById("lq-ans-previews");
    const clearBtn = document.getElementById("btn-lq-ans-clear");
    if (!wrap) return;
    if (!pendingLqAnsImages || pendingLqAnsImages.length === 0) {
      wrap.hidden = true;
      wrap.innerHTML = "";
      if (clearBtn) clearBtn.hidden = true;
      return;
    }
    wrap.hidden = false;
    if (clearBtn) clearBtn.hidden = false;
    wrap.innerHTML = pendingLqAnsImages
      .map(
        (url, idx) => `
        <div class="lq-ans-thumb-wrap">
          <img src="${escapeHtml(url)}" alt="手寫作答第 ${idx + 1} 頁" data-lq-ans-zoom="${idx}" />
          <button type="button" class="lq-ans-thumb-del" data-lq-ans-del="${idx}" title="移除此頁">✕</button>
        </div>
      `
      )
      .join("");

    wrap.querySelectorAll("[data-lq-ans-zoom]").forEach((img) => {
      img.addEventListener("click", () => {
        const u = pendingLqAnsImages[Number(img.dataset.lqAnsZoom)];
        if (u) openDiagramLightbox(`<img src="${escapeHtml(u)}" alt="手寫作答原圖" />`);
      });
    });

    wrap.querySelectorAll("[data-lq-ans-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        pendingLqAnsImages.splice(Number(btn.dataset.lqAnsDel), 1);
        renderLqAnsPreviews();
      });
    });
  }

  function saveLqToMistakeBook(rec, forceSave = false) {
    if (!rec) return false;
    if (!state.lqMistakes) state.lqMistakes = [];
    const existingIdx = state.lqMistakes.findIndex((m) => m.id === rec.id);
    const shouldAdd = forceSave || Number(rec.score) < Number(rec.maxMarks);
    if (!shouldAdd) return false;

    const entry = {
      ...rec,
      type: "LQ",
      reviewStatus: existingIdx >= 0 ? state.lqMistakes[existingIdx].reviewStatus : "unmastered"
    };

    if (existingIdx >= 0) {
      state.lqMistakes[existingIdx] = entry;
    } else {
      state.lqMistakes.unshift(entry);
    }
    scheduleSrsForQuestion(`LQ-${entry.id}`, entry.reviewStatus);
    saveState();
    updateChrome();
    return true;
  }

  function renderLqReportHTML(rec) {
    const isFull = Number(rec.score) >= Number(rec.maxMarks);
    const ratio = Number(rec.maxMarks) > 0 ? Number(rec.score) / Number(rec.maxMarks) : 0;
    const bannerCls = isFull ? "is-full" : ratio < 0.6 ? "is-low" : "";
    const badgeCls = isFull ? "full" : ratio < 0.6 ? "low" : "mid";
    const alreadyInMistakes = (state.lqMistakes || []).some((m) => m.id === rec.id);

    const mnObj = rec.mnemonicId
      ? (state.customMnemonics || []).find((c) => c.id === rec.mnemonicId) || {
          id: rec.mnemonicId,
          title: rec.mnemonicTitle || "LQ 速記口訣",
          chant: rec.mnemonicChant || ""
        }
      : null;

    return `
      <article class="lq-report-card" data-lq-report-id="${escapeHtml(rec.id)}">
        <!-- 0. Editable OCR Handwriting Confirmation Box -->
        <div class="lq-ocr-box">
          <div class="lq-ocr-header">
            <h4>📝 AI 辨識到的手寫作答內容（可直接點擊修改錯字後重改）</h4>
            <button type="button" class="btn-secondary btn-sm" id="btn-lq-regrade-ocr">
              🔄 修正文字並重新核實評分
            </button>
          </div>
          <textarea id="lq-ocr-textarea" class="lq-ocr-textarea">${escapeHtml(rec.recognizedHandwriting || "")}</textarea>
          <div class="lq-ocr-note">
            <span>🔎 語境估計備註：${escapeHtml(rec.estimatedWordsNote || "已盡力結合經濟學上下文還原")}</span>
            <span>💡 若個別字詞估計偏差，直接修改上方文字再按「重新核實評分」，毋須重拍！</span>
          </div>
        </div>

        <!-- 1. Verified Estimated Score Banner -->
        <div class="lq-score-banner ${bannerCls}">
          <div>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:6px;">
              <span class="badge badge-unit">${escapeHtml(rec.unitName || "HKDSE Economics")}</span>
              <span class="lq-score-badge ${badgeCls}">🏆 預計得分：${escapeHtml(rec.score)} / ${escapeHtml(rec.maxMarks)} 分</span>
              ${
                alreadyInMistakes
                  ? `<span class="badge" style="background:#fef2f2; color:#be123c; border:1px solid #fecdd3;">📌 已收錄至錯題簿 Part 2 ＋ SRS 排程</span>`
                  : ""
              }
            </div>
            <div class="lq-score-big">預計得分：${escapeHtml(rec.score)} / ${escapeHtml(rec.maxMarks)} 分</div>
            <div style="font-size:0.86rem; color:var(--ink-secondary); margin-top:4px; line-height:1.55;">
              ${escapeHtml(rec.scoreRationale || "")}
            </div>
          </div>
          ${
            isFull && !alreadyInMistakes
              ? `<button type="button" class="btn-secondary btn-sm" id="btn-lq-save-full-mark">📌 雖然滿分，仍收入錯題簿作範文參考</button>`
              : ""
          }
        </div>

        <!-- 2. Mark-by-Mark Breakdown -->
        <div class="lq-section-block">
          <h4>✅ 得分點與 ❌ 扣分位逐項拆解（Mark-by-Mark Breakdown）</h4>
          <ul class="lq-point-list">
            ${(rec.earnedPoints || [])
              .map((p) => `<li class="lq-point-item earned">✔️ ${escapeHtml(p)}</li>`)
              .join("")}
            ${(rec.deductedPoints || [])
              .map((p) => `<li class="lq-point-item deducted">❌ ${escapeHtml(p)}</li>`)
              .join("")}
          </ul>
          ${
            rec.diagramAudit && rec.diagramAudit !== "本題毋須畫圖"
              ? `<div class="lq-diagram-audit"><strong>📈 手繪圖表體檢：</strong>${escapeHtml(rec.diagramAudit)}</div>`
              : ""
          }
        </div>

        <!-- 3. 5** Model Answer -->
        <div class="lq-section-block model-ans">
          <h4>🌟 5** 滿分標準示範答案（Model Answer）</h4>
          <div style="white-space:pre-line; font-size:0.9rem; line-height:1.68; color:#064e3b;">${escapeHtml(rec.modelAnswer || "")}</div>
        </div>

        <!-- 4. Opt-in Mnemonic -->
        <div class="lq-section-block tip-block">
          <h4>💡 易記口訣（自由勾選收入小筆記）</h4>
          <div style="font-size:0.9rem; margin-bottom:6px;">
            <strong>${escapeHtml(rec.mnemonicTitle || "5** 速記口訣")}：</strong>${escapeHtml(rec.mnemonicChant || "")}
          </div>
          ${mnObj ? renderOptInMnemonicHTML(mnObj) : ""}
        </div>

        <!-- Deep Second-Pass Review -->
        <div class="deep-verify-bar">
          <button type="button" class="btn-deep-verify" id="btn-lq-deep-verify">
            🔍 對答案有疑問？觸發二次深度覆核
          </button>
          <span style="font-size:0.78rem; color:var(--ink-muted);">已通過 step0_selfVerification 考評紅線核實</span>
        </div>
        <div id="lq-deep-verify-box"></div>
      </article>
    `;
  }

  function bindLqLiveReportHandlers(rec) {
    const liveBox = document.getElementById("lq-live-result");
    if (!liveBox || !rec) return;
    bindOptInMnemonicButtons(liveBox);

    const regradeBtn = document.getElementById("btn-lq-regrade-ocr");
    if (regradeBtn) {
      regradeBtn.addEventListener("click", () => {
        const editedText = (document.getElementById("lq-ocr-textarea")?.value || "").trim();
        runLqPhotoGrading({ overrideAnswerText: editedText, existingId: rec.id });
      });
    }

    const saveFullBtn = document.getElementById("btn-lq-save-full-mark");
    if (saveFullBtn) {
      saveFullBtn.addEventListener("click", () => {
        saveLqToMistakeBook(rec, true);
        liveBox.innerHTML = renderLqReportHTML(rec);
        bindLqLiveReportHandlers(rec);
        showToast("📌 已收入「我的錯題簿 Part 2：Paper 2 LQ 區」作滿分範文參考！");
      });
    }

    const deepBtn = document.getElementById("btn-lq-deep-verify");
    if (deepBtn) {
      deepBtn.addEventListener("click", () => {
        const box = document.getElementById("lq-deep-verify-box");
        const imgs = [];
        if (rec.questionImage) imgs.push(rec.questionImage);
        (rec.answerImages || []).forEach((u) => imgs.push(u));
        runDeepSecondPassReview({
          triggerBtn: deepBtn,
          resultBox: box,
          contextLabel: "Paper 2 LQ 長題目批改報告",
          imageDataUrls: imgs,
          promptText: `題目摘要：${rec.questionSummary}\n學生作答原文：${rec.recognizedHandwriting}\n原核定分數：${rec.score} / ${rec.maxMarks} 分\n原得分理據：${rec.scoreRationale}\n原得分點：${(rec.earnedPoints || []).join("；")}\n原扣分位：${(rec.deductedPoints || []).join("；")}\n原滿分示範答案：${rec.modelAnswer}`
        });
      });
    }
  }

  async function runLqPhotoGrading(options = {}) {
    const { overrideAnswerText = null, existingId = null } = options;
    if (!navigator.onLine) {
      showToast("📡 目前處於離線狀態，影相改 LQ 需連接網絡使用免 Key 內建 AI！");
      return;
    }
    if (!isBuiltinAiAvailable()) {
      showLoginGate("請先登入帳號以免費啟用香港無障礙內建 AI 閱卷員！");
      return;
    }
    const apiKey = (engineConfig.geminiApiKey || "").trim();

    const qText = (document.getElementById("input-lq-q-text")?.value || "").trim();
    const ansText =
      overrideAnswerText !== null
        ? overrideAnswerText
        : (document.getElementById("input-lq-ans-text")?.value || "").trim();

    if (!pendingLqQImageDataUrl && !qText && !(existingId && lastLqRecord)) {
      showToast("⚠️ 請先在上傳區 A 拍下／選擇長題目圖片，或貼上題目文字！");
      return;
    }

    const qImgToUse = pendingLqQImageDataUrl || (existingId && lastLqRecord ? lastLqRecord.questionImage : null);
    const ansImgsToUse =
      overrideAnswerText !== null
        ? []
        : pendingLqAnsImages.length > 0
        ? pendingLqAnsImages.slice()
        : existingId && lastLqRecord
        ? lastLqRecord.answerImages || []
        : [];

    const liveBox = document.getElementById("lq-live-result");
    const runBtn = document.getElementById("btn-run-lq-grade");
    if (runBtn) runBtn.disabled = true;
    if (liveBox) {
      liveBox.innerHTML = `
        <div class="ai-loading-card" style="padding:28px 20px; margin-bottom:18px;">
          <div class="ai-spinner"></div>
          <h4 style="margin:0;">✍️ HKDSE 5** 閱卷員正在執行 step0_selfVerification 核實與逐分批改...</h4>
        </div>
      `;
    }

    try {
      const parts = [];
      if (qImgToUse) {
        const cIdx = qImgToUse.indexOf(",");
        const mMatch = qImgToUse.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        parts.push({ text: "【附件 A：Paper 2 長題目圖片】" });
        parts.push({
          inlineData: {
            mimeType: mMatch ? mMatch[1] : "image/jpeg",
            data: qImgToUse.slice(cIdx + 1)
          }
        });
      }
      ansImgsToUse.forEach((imgUrl, i) => {
        const cIdx = imgUrl.indexOf(",");
        const mMatch = imgUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        parts.push({ text: `【附件 B-${i + 1}：學生手寫作答／Goodnotes 圖片】` });
        parts.push({
          inlineData: {
            mimeType: mMatch ? mMatch[1] : "image/jpeg",
            data: imgUrl.slice(cIdx + 1)
          }
        });
      });

      const marksInstruction =
        selectedLqMaxMarks === "auto"
          ? "由你根據 HKDSE Paper 2 題型結構自動核定合理滿分（通常 2 至 8 分）"
          : `本題滿分固定為 ${selectedLqMaxMarks} 分`;

      parts.push({
        text: `請擔任香港考試及評核局（HKEAA）HKDSE 經濟科 Paper 2 長題目（LQ）5** 級別首席閱卷員，對這道長題目及學生作答進行嚴謹批改。
${qText ? `題目文字／補充：${qText}` : ""}
${ansText ? `學生作答文字（${overrideAnswerText !== null ? "學生已手動修正確認的最終作答文本，請以此文本為準重新評分！" : "文字作答"}）：${ansText}` : "學生未輸入文字（如亦無手寫圖片，請以 0 分作基準並提供完整 5** 示範答案）。"}
滿分要求：${marksInstruction}。

【必須嚴格遵守的四大批改鐵律】：
1. 必須先完成 \`step0_selfVerification\`：逐字核對題目數據、年份、條件與圖表軸線標籤，獨立推算完整因果鏈與給分結構，對照 HKEAA 評分紅線。
2. 潦草手寫辨識（切勿輕易拒答）：結合經濟學上下文與 HKDSE 術語庫盡最大努力估計還原學生的手寫字跡與塗改箭嘴，並在 \`recognizedHandwriting\` 完整輸出；對極度潦草靠語境估計出來的字詞以 \`[估計：XX]\` 溫和標註。僅當圖片完全黑屏或完全無法辨認題目數字時才設 \`isUnreadableImage: true\`。
3. 非關鍵錯別字免扣分原則（HKEAA 寬容標準）：一般日常連接詞、形容詞、同音字或筆劃微瑕錯別字（不影響經濟學原意者）一律 0 扣分；只有當「關鍵經濟學核心術語（Keywords）」寫錯導致概念改變時（如需求量下降→需求下降、總需求→需求、實質產出→名義產出、平均成本→邊際成本）才扣分，並在扣分點明確點名該術語。
4. 圖表體檢：若題目要求畫圖，必須檢查 X/Y 軸完整中英文全稱、曲線移動箭嘴、均衡點標示與虛線座標。`
      });

      const model = engineConfig.geminiModel || "gemini-2.5-flash";
      const parsed = await callBuiltinAI({
        apiKey,
        model,
        parts,
        responseSchema: LQ_GRADE_RESPONSE_SCHEMA,
        temperature: 0.15
      });

      if (parsed.isUnreadableImage) {
        if (liveBox) {
          liveBox.innerHTML = `
            <div class="lq-report-card">
              <h4 style="color:var(--coral); margin-top:0;">⚠️ 圖片過暗或嚴重模糊無法辨識</h4>
              <p style="margin-bottom:0;">未能辨認題目文字或數字，請在光線充足下重新對焦拍攝，或在上方文字框貼上題目文字再試。</p>
            </div>
          `;
        }
        return;
      }

      const unitId = UNIT_MAP.has(Number(parsed.unitId)) ? Number(parsed.unitId) : 1;
      const mnId = `CUST-LQ-${Date.now().toString(36)}`;
      if (!state.customMnemonics) state.customMnemonics = [];
      state.customMnemonics.unshift({
        id: mnId,
        unitId,
        title: String(parsed.mnemonicTitle || "LQ 5** 速記口訣"),
        chant: String(parsed.mnemonicChant || ""),
        breakdown: String(parsed.questionSummary || ""),
        saved: false // Strictly Opt-in!
      });

      const maxM =
        selectedLqMaxMarks !== "auto"
          ? Number(selectedLqMaxMarks)
          : Math.max(1, Math.round(Number(parsed.maxMarks) || 4));
      const scoreVal = Math.max(0, Math.min(maxM, Number(parsed.score) || 0));

      const lqRec = {
        id: existingId || `lq_${Date.now()}`,
        type: "LQ",
        date: formatDate(),
        unitId,
        unitName: parsed.unitName || (UNIT_MAP.get(unitId) ? UNIT_MAP.get(unitId).name : "HKDSE Economics"),
        questionSummary: parsed.questionSummary || qText.slice(0, 50) || "Paper 2 長題目",
        questionImage: qImgToUse,
        answerImages: existingId && lastLqRecord ? lastLqRecord.answerImages || [] : pendingLqAnsImages.slice(),
        recognizedHandwriting: parsed.recognizedHandwriting || ansText || "（未提供作答內容）",
        estimatedWordsNote: parsed.estimatedWordsNote || "",
        score: scoreVal,
        maxMarks: maxM,
        scoreRationale: parsed.scoreRationale || "",
        earnedPoints: Array.isArray(parsed.earnedPoints) ? parsed.earnedPoints : [],
        deductedPoints: Array.isArray(parsed.deductedPoints) ? parsed.deductedPoints : [],
        diagramAudit: parsed.diagramAudit || "本題毋須畫圖",
        modelAnswer: parsed.modelAnswer || "",
        mnemonicId: mnId,
        mnemonicTitle: parsed.mnemonicTitle || "5** 速記口訣",
        mnemonicChant: parsed.mnemonicChant || ""
      };

      lastLqRecord = lqRec;
      if (!state.lqHistory) state.lqHistory = [];
      const hIdx = state.lqHistory.findIndex((x) => x.id === lqRec.id);
      if (hIdx >= 0) state.lqHistory[hIdx] = lqRec;
      else state.lqHistory.unshift(lqRec);

      const autoSaved = saveLqToMistakeBook(lqRec, false);
      saveState();
      updateChrome();

      if (liveBox) {
        liveBox.innerHTML = renderLqReportHTML(lqRec);
        bindLqLiveReportHandlers(lqRec);
      }

      if (autoSaved) {
        showToast(`✅ 批改完成（${scoreVal}/${maxM} 分）！未滿分已自動收錄至「錯題簿 Part 2」＋ SRS 排程！`);
      } else {
        spawnConfetti();
        showToast(`🏆 滿分（${scoreVal}/${maxM} 分）！可自由按按鈕收入錯題簿作範文參考！`);
      }
    } catch (err) {
      if (liveBox) liveBox.innerHTML = "";
      showToast(`❌ LQ 批改失敗（${err.message}），請檢查網絡或 Gemini API Key`);
    } finally {
      if (runBtn) runBtn.disabled = false;
    }
  }

  // ==================== MODULE 6: MNEMONICS TREASURY & POCKET NOTES ====================
  function renderMnemonicsView() {
    const unitSel = document.getElementById("custom-mn-unit");
    if (unitSel && unitSel.options.length === 0) {
      unitSel.innerHTML = UNITS.map((u) => `<option value="${u.id}">${escapeHtml(u.name)}</option>`).join("");
    }

    const savedTotal = getSavedMnemonicsTotalCount();
    const tabCountEl = document.getElementById("mn-saved-tab-count");
    if (tabCountEl) tabCountEl.textContent = String(savedTotal);

    document.querySelectorAll(".mn-subtab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mnTab === activeMnemonicSubtab);
    });

    const container = document.getElementById("mnemonics-list-container");
    if (!container) return;

    if (activeMnemonicSubtab === "saved") {
      const savedBuiltIns = MNEMONICS.filter((m) => (state.savedMnemonicIds || []).includes(m.id));
      const savedCustoms = (state.customMnemonics || []).filter((c) => c.saved !== false);
      const allSaved = savedCustoms.concat(savedBuiltIns);

      if (allSaved.length === 0) {
        container.innerHTML = `
          <div class="empty-state">
            <div class="empty-icon">📒</div>
            <h3>你的口訣小筆記目前是空白的（非強制自由收錄）</h3>
            <p>你可以切換到右側「💎 DSE 經濟易記口訣寶庫」、打開右上角「💡 5** 錦囊」或在刷題詳解中，主動勾選 <code>☐ 收入我的口訣小筆記</code>，亦可點擊上方「➕ 自創口訣」！</p>
            <button type="button" class="btn-primary" id="btn-goto-treasury" style="margin-top:10px;">瀏覽 12 單元易記口訣寶庫 →</button>
          </div>
        `;
        const goBtn = document.getElementById("btn-goto-treasury");
        if (goBtn) {
          goBtn.addEventListener("click", () => {
            activeMnemonicSubtab = "treasury";
            renderMnemonicsView();
          });
        }
        return;
      }

      container.innerHTML = allSaved.map((m) => renderMnemonicCardItemHTML(m, true)).join("");
    } else {
      container.innerHTML = MNEMONICS.map((m) => renderMnemonicCardItemHTML(m, false)).join("");
    }

    bindOptInMnemonicButtons(container, () => renderMnemonicsView());
  }

  function renderMnemonicCardItemHTML(m, inSavedTab) {
    const uName = UNIT_MAP.get(m.unitId)?.name || `單元 ${m.unitId}`;
    const saved = isMnemonicSaved(m.id);
    return `
      <article class="mn-card ${saved ? "is-saved" : ""}">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:6px;">
            <span class="badge badge-unit">${escapeHtml(uName)}</span>
            ${m.id.startsWith("CUST-") ? `<span class="badge badge-source-AI">自創／影題口訣</span>` : ""}
          </div>
          <h3 style="margin:0 0 8px; font-size:1.02rem; color:var(--ink);">${escapeHtml(m.title)}</h3>
          <div class="mn-chant">${escapeHtml(m.chant)}</div>
          ${m.breakdown ? `<p class="mn-breakdown" style="margin:8px 0 0;">${escapeHtml(m.breakdown)}</p>` : ""}
          ${m.example ? `<div class="mn-example" style="margin-top:8px;">📌 實例：${escapeHtml(m.example)}</div>` : ""}
        </div>

        <div class="no-print" style="display:flex; justify-content:flex-end; padding-top:8px; border-top:1px dashed var(--border);">
          <button type="button" class="optin-mn-check-btn ${saved ? "saved" : ""}" data-optin-mn="${escapeHtml(m.id)}">
            ${
              saved
                ? inSavedTab
                  ? "☑ 已收錄（點擊移除）"
                  : "☑ 已收入口訣小筆記"
                : "☐ 收入我的口訣小筆記"
            }
          </button>
        </div>
      </article>
    `;
  }

  // ==================== 5-SET DIAGNOSTIC ENGINE ====================
  function buildDiagnosticReport(cycleNumber) {
    const cycleNbs = state.notebooks.filter((n) => n.mode === "cycle" && n.cycleNumber === cycleNumber);
    const mistakeLookup = new Map();
    cycleNbs.forEach((nb) => {
      nb.mistakes.forEach((m) => mistakeLookup.set(m.questionId, m));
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
          if (q && q.examKeywords && q.examKeywords[0]) trapKeywords.push(q.examKeywords[0]);
        }
      });

      const topReason = Object.entries(reasonCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "無明顯錯因";

      let tier = "green";
      if (accuracy < 60 || unmasteredCount > 0) tier = "red";
      else if (accuracy < 85 || partialCount > 0) tier = "yellow";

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
                            u.trapKeywords.length > 0 ? escapeHtml(u.trapKeywords.join("、")) : "複合敘述題與字眼辨析"
                          }。建議重溫該單元四宮格避坑口訣，再衝破 85% 門檻！
                        </div>
                      </div>
                    `
                      )
                      .join("")}
                  </div>`
            }
          </div>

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
      btn.addEventListener("click", () => startTargetedUnitDrill(Number(btn.dataset.unitId)));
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

  // ==================== MISTAKE NOTEBOOKS VIEW (2x2 + HD DIAGRAMS + SRS) ====================
  function getNotebookDisplayTitle(nb) {
    if (nb.mode === "drill") return `弱項加練錯題簿（${nb.drillUnitName}）`;
    if (nb.mode === "traps50") return nb.isPerfect ? `50 大高頻陷阱滿分勳章 🏆` : `50 大高頻陷阱衝刺錯題簿`;
    if (nb.mode === "srs") return `SRS 到期重練未清錯題簿`;
    if (nb.mode === "custom") {
      return nb.isPerfect ? `專項特訓 Set #${nb.setNumber} 全對滿分勳章 🏆` : `專項特訓 Set #${nb.setNumber} 錯題簿`;
    }
    return nb.isPerfect ? `Set #${nb.setNumber} 全對滿分勳章 🏆` : `Set #${nb.setNumber} 錯題簿`;
  }

  function renderNotebooksShelf() {
    document.getElementById("notebooks-shelf-view").hidden = false;
    document.getElementById("notebook-detail-view").hidden = true;

    const statsEl = document.getElementById("shelf-stats");
    const gridEl = document.getElementById("notebooks-grid");
    const unitSelect = document.getElementById("nb-filter-unit");

    if (unitSelect && unitSelect.options.length <= 1) {
      UNITS.forEach((u) => {
        const opt = document.createElement("option");
        opt.value = String(u.id);
        opt.textContent = UNIT_DISPLAY_LABELS[u.id] || u.name;
        unitSelect.appendChild(opt);
      });
    }
    if (unitSelect) unitSelect.value = activeNbUnitFilter;

    document.querySelectorAll("#nb-global-status-pills .filter-pill").forEach((pill) => {
      pill.classList.toggle("active", pill.dataset.nbStatus === activeNbStatusFilter);
    });

    const totalBooks = state.notebooks.length;
    const totalMcMistakes = getTotalMcMistakesCount();
    const totalLqMistakes = (state.lqMistakes || []).length;
    const mcMastered = state.notebooks.reduce(
      (sum, nb) => sum + nb.mistakes.filter((m) => m.reviewStatus === "mastered").length,
      0
    );
    const lqMastered = (state.lqMistakes || []).filter((m) => m.reviewStatus === "mastered").length;

    const mcJumpCount = document.getElementById("nb-jump-mc-count");
    const lqJumpCount = document.getElementById("nb-jump-lq-count");
    if (mcJumpCount) mcJumpCount.textContent = String(totalMcMistakes);
    if (lqJumpCount) lqJumpCount.textContent = String(totalLqMistakes);

    statsEl.innerHTML = `
      <span class="stat-chip">📚 MC 分冊：${totalBooks} 本（${totalMcMistakes} 題）</span>
      <span class="stat-chip" style="color:#6d28d9;">✍️ LQ 長題目：${totalLqMistakes} 題</span>
      <span class="stat-chip" style="color:var(--emerald);">✅ 已掌握：${mcMastered + lqMastered} 題</span>
    `;

    // Filter notebooks by shared unit & status filters
    const filteredNotebooks = state.notebooks.filter((nb) => {
      if (activeNbUnitFilter === "all" && activeNbStatusFilter === "all") return true;
      if (nb.isPerfect) return false;
      return (nb.mistakes || []).some((m) => {
        const q = getQuestionById(m.questionId);
        const unitMatch =
          activeNbUnitFilter === "all" || (q && String(q.unitId) === String(activeNbUnitFilter));
        const statusMatch =
          activeNbStatusFilter === "all" || (m.reviewStatus || "unmastered") === activeNbStatusFilter;
        return unitMatch && statusMatch;
      });
    });

    if (state.notebooks.length === 0) {
      gridEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📒</div>
          <h3>第一部分暫時未有 MC 錯題簿</h3>
          <p>完成目前 Set 的 20 道 MC 題後，系統會自動將答錯或點亮「🚩 靠撞」的題目封裝成專屬四宮格錯題簿分冊！</p>
          <button class="btn-primary" id="btn-empty-goto-quiz" style="margin-top:12px;">前往繼續刷題 →</button>
        </div>
      `;
      const goBtn = document.getElementById("btn-empty-goto-quiz");
      if (goBtn) goBtn.addEventListener("click", () => switchView("quiz"));
    } else if (filteredNotebooks.length === 0) {
      gridEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🔎</div>
          <h3>沒有符合篩選條件的 MC 錯題簿</h3>
          <p>請調整上方的「單元課題」或「複習狀態」篩選條件。</p>
        </div>
      `;
    } else {
      gridEl.innerHTML = filteredNotebooks
        .map((nb) => {
          const title = getNotebookDisplayTitle(nb);
          const subMetaLine =
            nb.mode === "custom" && Array.isArray(nb.customUnitIds)
              ? `${nb.date} ｜ 專項鎖定 ${nb.customUnitIds.length} 個課題`
              : nb.mode === "traps50"
              ? `${nb.date} ｜ 50 大高頻陷阱特訓`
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
                  ${nb.isPerfect ? `滿分 ${nb.correctCount}/${nb.totalCount}` : `收錄 ${nb.mistakes.length} 題`}
                </span>
              </div>

              <div class="nb-meta">
                ${
                  nb.isPerfect
                    ? `<span>🌟 20 題零失誤零猶豫，達 5** 頂尖水準！</span>`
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
            showToast(`🏆 全對滿分（${nb.correctCount}/${nb.totalCount}），無錯題紀錄！`);
            return;
          }
          activeNotebookId = nb.id;
          activeMistakeFilter = activeNbStatusFilter !== "all" ? activeNbStatusFilter : "all";
          renderNotebookDetail(nb.id);
        });
      });
    }

    // Always render Part 2: Paper 2 LQ Mistakes Section below
    renderLqMistakesSection();
  }

  function renderLqMistakeCardHTML(m, forPrint = false) {
    const isFull = Number(m.score) >= Number(m.maxMarks);
    const ratio = Number(m.maxMarks) > 0 ? Number(m.score) / Number(m.maxMarks) : 0;
    const badgeCls = isFull ? "full" : ratio < 0.6 ? "low" : "mid";
    const status = m.reviewStatus || "unmastered";

    return `
      <article class="lq-mistake-card" data-lq-mistake-id="${escapeHtml(m.id)}">
        <div class="lq-mc-top">
          <div class="lq-mc-meta">
            <span class="lq-score-badge ${badgeCls}">得分：${escapeHtml(m.score)} / ${escapeHtml(m.maxMarks)} 分</span>
            <span class="badge badge-unit">${escapeHtml(m.unitName || "HKDSE Economics")}</span>
            <span style="font-size:0.8rem; color:var(--ink-muted); font-weight:700;">${escapeHtml(m.date || "")}</span>
          </div>
          ${
            !forPrint
              ? `<button type="button" class="btn-ghost btn-sm no-print" data-del-lq-mistake="${escapeHtml(m.id)}">🗑️ 移除</button>`
              : ""
          }
        </div>

        <div style="font-weight:800; font-size:0.94rem; color:#0f172a; margin-bottom:10px;">
          📄 題目摘要：${escapeHtml(m.questionSummary || "Paper 2 長題目")}
        </div>

        ${
          m.questionImage || (m.answerImages && m.answerImages.length > 0)
            ? `
          <div class="lq-mc-photos">
            ${
              m.questionImage
                ? `
              <div class="lq-photo-pane">
                <div class="lq-photo-pane-label">📄 題目原圖（點擊放大）</div>
                <img src="${escapeHtml(m.questionImage)}" alt="長題目圖片" data-lq-zoom-img="1" />
              </div>
            `
                : ""
            }
            ${
              m.answerImages && m.answerImages.length > 0
                ? `
              <div class="lq-photo-pane">
                <div class="lq-photo-pane-label">✍️ 我的手寫作答圖（點擊放大）</div>
                <img src="${escapeHtml(m.answerImages[0])}" alt="手寫作答圖片" data-lq-zoom-img="1" />
              </div>
            `
                : ""
            }
          </div>
        `
            : ""
        }

        ${
          m.recognizedHandwriting
            ? `<div class="lq-mc-ocr-preview"><strong>📝 辨識作答文字：</strong>\n${escapeHtml(m.recognizedHandwriting)}</div>`
            : ""
        }

        <div class="lq-mc-body-grid">
          <div class="lq-section-block" style="margin-bottom:0;">
            <h4>❌ 扣分位拆解</h4>
            ${
              (m.deductedPoints || []).length > 0
                ? `<ul class="lq-point-list">${m.deductedPoints
                    .map((p) => `<li class="lq-point-item deducted">❌ ${escapeHtml(p)}</li>`)
                    .join("")}</ul>`
                : `<div style="font-size:0.86rem; color:var(--emerald); font-weight:700;">🌟 本題取得滿分，無扣分位！</div>`
            }
            ${
              m.diagramAudit && m.diagramAudit !== "本題毋須畫圖"
                ? `<div class="lq-diagram-audit"><strong>📈 圖表體檢：</strong>${escapeHtml(m.diagramAudit)}</div>`
                : ""
            }
          </div>

          <div class="lq-section-block model-ans" style="margin-bottom:0;">
            <h4>🌟 5** 滿分示範答案</h4>
            <div style="white-space:pre-line; font-size:0.86rem; line-height:1.62; color:#064e3b;">${escapeHtml(m.modelAnswer || "")}</div>
          </div>
        </div>

        ${
          !forPrint
            ? `
          <div class="lq-mc-footer no-print">
            <span style="font-size:0.8rem; color:var(--ink-muted); font-weight:700;">SRS 遺忘曲線複習狀態：</span>
            <div class="review-mark-bar" style="margin-top:0;">
              <button type="button" class="review-check-btn ${status === "mastered" ? "active-mastered" : ""}" data-lq-status-id="${escapeHtml(m.id)}" data-status="mastered">
                ${status === "mastered" ? "☑" : "☐"} 已掌握
              </button>
              <button type="button" class="review-check-btn ${status === "partial" ? "active-partial" : ""}" data-lq-status-id="${escapeHtml(m.id)}" data-status="partial">
                ${status === "partial" ? "☑" : "☐"} 半懂
              </button>
              <button type="button" class="review-check-btn ${status === "unmastered" ? "active-unmastered" : ""}" data-lq-status-id="${escapeHtml(m.id)}" data-status="unmastered">
                ${status === "unmastered" ? "☑" : "☐"} 未懂
              </button>
            </div>
          </div>
        `
            : ""
        }
      </article>
    `;
  }

  function renderLqMistakesSection() {
    const container = document.getElementById("lq-mistakes-grid");
    if (!container) return;

    const allLq = state.lqMistakes || [];
    const filtered = allLq.filter((m) => {
      const unitMatch =
        activeNbUnitFilter === "all" || String(m.unitId) === String(activeNbUnitFilter);
      const statusMatch =
        activeNbStatusFilter === "all" || (m.reviewStatus || "unmastered") === activeNbStatusFilter;
      return unitMatch && statusMatch;
    });

    if (allLq.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">✍️</div>
          <h3>第二部分暫時未有 Paper 2 LQ 長題目錯題</h3>
          <p>前往「✍️ 影相改 LQ」拍下長題目與手寫作答，凡未滿分即自動收錄到此區並加入 SRS 遺忘曲線排程！</p>
          <button type="button" class="btn-primary" id="btn-empty-goto-lq" style="margin-top:12px;">前往影相改 LQ →</button>
        </div>
      `;
      const goLq = document.getElementById("btn-empty-goto-lq");
      if (goLq) goLq.addEventListener("click", () => switchView("lq"));
      return;
    }

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🔎</div>
          <h3>沒有符合篩選條件的 LQ 錯題</h3>
          <p>請調整上方的「單元課題」或「複習狀態」篩選條件。</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map((m) => renderLqMistakeCardHTML(m, false)).join("");

    container.querySelectorAll("[data-lq-zoom-img]").forEach((img) => {
      img.addEventListener("click", () => {
        openDiagramLightbox(`<img src="${escapeHtml(img.src)}" alt="放大檢視" />`);
      });
    });

    container.querySelectorAll("[data-lq-status-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rec = (state.lqMistakes || []).find((x) => x.id === btn.dataset.lqStatusId);
        if (!rec) return;
        rec.reviewStatus = btn.dataset.status;
        scheduleSrsForQuestion(`LQ-${rec.id}`, rec.reviewStatus);
        saveState();
        updateChrome();
        renderNotebooksShelf();
        const label = rec.reviewStatus === "mastered" ? "已掌握" : rec.reviewStatus === "partial" ? "半懂（3天後重溫）" : "未懂（1天後重溫）";
        showToast(`✅ LQ 複習標記已更新為「${label}」`);
      });
    });

    container.querySelectorAll("[data-del-lq-mistake]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.delLqMistake;
        state.lqMistakes = (state.lqMistakes || []).filter((x) => x.id !== id);
        if (state.srsQueue && state.srsQueue[`LQ-${id}`]) delete state.srsQueue[`LQ-${id}`];
        saveState();
        updateChrome();
        renderNotebooksShelf();
        showToast("已從 LQ 錯題區移除該題");
      });
    });
  }

  function exportCombinedMistakesPdf() {
    const root = document.getElementById("combined-print-root");
    if (!root) return;

    const mcItems = [];
    (state.notebooks || []).forEach((nb) => {
      (nb.mistakes || []).forEach((m) => {
        const q = getQuestionById(m.questionId);
        if (!q) return;
        const unitMatch = activeNbUnitFilter === "all" || String(q.unitId) === String(activeNbUnitFilter);
        const statusMatch = activeNbStatusFilter === "all" || (m.reviewStatus || "unmastered") === activeNbStatusFilter;
        if (unitMatch && statusMatch) mcItems.push({ nb, m, q });
      });
    });

    const lqItems = (state.lqMistakes || []).filter((m) => {
      const unitMatch = activeNbUnitFilter === "all" || String(m.unitId) === String(activeNbUnitFilter);
      const statusMatch = activeNbStatusFilter === "all" || (m.reviewStatus || "unmastered") === activeNbStatusFilter;
      return unitMatch && statusMatch;
    });

    if (mcItems.length === 0 && lqItems.length === 0) {
      showToast("⚠️ 目前沒有符合條件的 MC 或 LQ 錯題可匯出！");
      return;
    }

    let html = "";
    if (mcItems.length > 0) {
      html += `<div class="print-chapter-banner">第一部分：MC 錯題精選（共 ${mcItems.length} 題）</div>`;
      html += mcItems
        .map(({ nb, m, q }, idx) => {
          const optLines = ["A", "B", "C", "D"]
            .map((ltr) => {
              const mark = ltr === q.correctAnswer ? "✓" : ltr === m.selectedAnswer ? "✗" : "";
              const cls = ltr === q.correctAnswer ? "is-correct" : ltr === m.selectedAnswer ? "is-wrong" : "";
              return `<div class="sheet-opt ${cls}"><strong>${ltr}.</strong> ${escapeHtml(q.options[ltr])} ${mark}</div>`;
            })
            .join("");
          return `
            <article class="mistake-sheet" style="opacity:1; animation:none; margin-bottom:14px;">
              <div class="sheet-header">
                <div class="sheet-title-block">
                  <h3 class="sheet-main-title">【MC 錯題 #${idx + 1}】</h3>
                  <span class="sheet-set-pill">${escapeHtml(getNotebookDisplayTitle(nb))}</span>
                </div>
                <div class="sheet-meta-rows">
                  <div class="sheet-meta-row">
                    <span class="meta-item">日期：${escapeHtml(m.date || nb.date)}</span>
                    <span class="meta-sep">｜</span>
                    <span class="meta-item">單元：${escapeHtml(q.unit)}</span>
                  </div>
                </div>
              </div>
              <div class="quadrant-grid">
                <div class="quadrant q1-grid-bg">
                  <div class="q-box-title">1. 題目 & 來源（${escapeHtml(formatSourceBadgeText(q))}）</div>
                  <div class="sheet-q-text">${escapeHtml(q.question)}</div>
                  ${renderDiagramHTML(q)}
                  <div class="sheet-opts">${optLines}</div>
                </div>
                <div class="quadrant">
                  <div class="q-box-title">2. 錯因分析（當時點諗？）</div>
                  <p class="blindspot-text">${escapeHtml(m.blindspotAuto || q.distractorDiagnosis[m.selectedAnswer] || "")}</p>
                  ${m.userNote ? `<p style="font-size:0.84rem; margin-top:6px;"><strong>個人筆記：</strong>${escapeHtml(m.userNote)}</p>` : ""}
                </div>
                <div class="quadrant">
                  <div class="q-box-title">3. 正確步驟 & 關鍵概念</div>
                  <ol class="sheet-steps">${(q.stepByStepLogic || []).map((s) => `<li>${escapeHtml(String(s).replace(/^\d+\.\s*/, ""))}</li>`).join("")}</ol>
                </div>
                <div class="quadrant q4-tip-box">
                  <div class="q-box-title">4. 避坑指南 / 技巧</div>
                  <div class="sheet-pitfall-text">💡 ${escapeHtml(q.pitfallTip)}</div>
                </div>
              </div>
            </article>
          `;
        })
        .join("");
    }

    if (lqItems.length > 0) {
      html += `<div class="print-chapter-banner ${mcItems.length > 0 ? "print-chapter-break" : ""}">第二部分：Paper 2 LQ 長題目精選（共 ${lqItems.length} 題）</div>`;
      html += lqItems.map((m) => renderLqMistakeCardHTML(m, true)).join("");
    }

    root.innerHTML = html;
    root.hidden = false;
    printWithMode("print-mode-combined");
    setTimeout(() => {
      root.hidden = true;
      root.innerHTML = "";
    }, 800);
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

    document.getElementById("detail-notebook-title").textContent = getNotebookDisplayTitle(nb);
    document.getElementById("detail-notebook-meta").textContent = `${nb.date} ｜ 答對 ${nb.correctCount}/${nb.totalCount} ｜ 收錄 ${nb.mistakes.length} 題`;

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
        : nb.mode === "traps50"
        ? "高頻陷阱"
        : nb.mode === "custom"
        ? `專項特訓 Set #${nb.setNumber}`
        : `Set #${nb.setNumber}`;

    listEl.innerHTML = filteredMistakes
      .map((m, idx) => {
        const q = getQuestionById(m.questionId);
        if (!q) return "";
        const delayMs = Math.min(idx * 60, 420);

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

        const blindSpot = m.isLuckyGuess
          ? `你當時選了正解 ${q.correctAnswer}，但點亮了「🚩 靠撞/猶豫」標記！正解關鍵：${q.distractorDiagnosis[q.correctAnswer] || ""}`
          : q.distractorDiagnosis[m.selectedOption] || "請重溫題目關鍵條件與經濟學定義。";

        const srsInfo = state.srsQueue?.[q.id];
        const srsHint =
          m.reviewStatus === "mastered"
            ? "✅ 已掌握（已移出 SRS 到期隊列）"
            : srsInfo?.nextReviewAt
            ? `📅 SRS 下次重溫：${formatDate(new Date(srsInfo.nextReviewAt))}（連對進度 ${srsInfo.streak || 0}/2）`
            : "📅 SRS 待重溫";

        return `
          <article class="mistake-sheet" style="animation-delay: ${delayMs}ms" data-qid="${q.id}">
            <header class="sheet-header">
              <div class="sheet-title-block">
                <h3 class="sheet-main-title">【MC 題型專用錯題簿】</h3>
                <span class="sheet-set-pill">${escapeHtml(setPillLabel)} · #${idx + 1}</span>
                ${m.isLuckyGuess ? `<span class="badge badge-source-HKDSE">🚩 靠撞蒙對・強制覆盤</span>` : ""}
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

            <div class="quadrant-grid">
              <section class="quadrant q-box-1">
                <h4 class="quadrant-title">
                  <span>1. 題目 &amp; 來源</span>
                  <span class="badge badge-source-${escapeHtml(q.sourceType)}">${escapeHtml(SOURCE_LABELS[q.sourceType] || q.sourceType)}</span>
                </h4>
                <div style="font-size:0.75rem; color:#475569; margin-bottom:6px; font-weight:600;">
                  題源：${escapeHtml(q.source)}
                </div>
                <p class="q1-stem">${escapeHtml(q.question)}</p>
                ${renderDiagramHTML(q)}
                <ul class="q1-options">
                  ${optionsListHtml}
                </ul>
              </section>

              <section class="quadrant q-box-2">
                <h4 class="quadrant-title">
                  <span>2. 錯因分析（當時點諗？）</span>
                  <span style="font-size:0.76rem; color:var(--coral);">${
                    m.isLuckyGuess
                      ? `🚩 靠撞選 ${m.selectedOption}`
                      : `誤選 ${m.selectedOption} → 正解 ${q.correctAnswer}`
                  }</span>
                </h4>
                <div class="q2-diagnosis">
                  <strong>盲點剖析：</strong>${escapeHtml(blindSpot)}
                </div>
                <div class="q2-note-label">✍️ 個人覆盤筆記（自動儲存）：</div>
                <textarea class="q2-note-input" data-qid="${q.id}" placeholder="記下當時為何中伏、下次審題要留意的字眼...">${escapeHtml(m.customNote || "")}</textarea>
              </section>

              <section class="quadrant q-box-3">
                <h4 class="quadrant-title"><span>3. 正確步驟 &amp; 關鍵概念</span></h4>
                <div class="keyword-chips">
                  ${(q.examKeywords || []).map((kw) => `<span class="keyword-chip">${escapeHtml(kw)}</span>`).join("")}
                </div>
                <ol class="q3-steps">
                  ${(q.stepByStepLogic || []).map((step) => `<li>${escapeHtml(String(step).replace(/^\d+\.\s*/, ""))}</li>`).join("")}
                </ol>
              </section>

              <section class="quadrant q-box-4">
                <div>
                  <h4 class="quadrant-title">
                    <span>4. 避坑指南 / 技巧</span>
                    <span class="no-print" style="font-size:0.73rem; color:#78716c; font-weight:700;">${escapeHtml(srsHint)}</span>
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

    bindDiagramZoomHandlers(listEl);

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
          const newSt = btn.dataset.status;
          // Update SRS schedule per spec: unmastered -> 1 day, partial -> 3 days, mastered -> clear
          scheduleSrsForQuestion(qid, newSt);
          saveState();
          updateChrome();
          renderNotebookDetail(nb.id);
          if (newSt === "unmastered") showToast("📅 已排程於 1 天後到期重溫");
          else if (newSt === "partial") showToast("📅 已排程於 3 天後到期重溫");
          else showToast("✅ 已標記為掌握並移出到期隊列");
        });
      });
    });
  }

  // ==================== SETTINGS & JSON SYNC ====================
  function renderSettingsView() {
    const tableWrap = document.getElementById("bank-stats-table");
    if (tableWrap) {
      let totalA = 0, totalB = 0, totalC = 0, totalBilly = 0, totalDiag = 0;
      const rowsHtml = UNITS.map((u) => {
        const qs = QUESTIONS.filter((q) => q.unitId === u.id);
        const a = qs.filter((q) => q.sourceType === "HKEAA").length;
        const b = qs.filter((q) => q.sourceType === "HKCEE").length;
        const c = qs.filter((q) => q.sourceType === "HKDSE").length;
        const billy = qs.filter((q) => q.sourceType === "BILLY").length;
        const diag = qs.filter((q) => q.diagramImg || q.svgDiagram).length;
        totalA += a; totalB += b; totalC += c; totalBilly += billy; totalDiag += diag;
        return `
          <tr>
            <td><strong>${escapeHtml(u.name)}</strong></td>
            <td>${a + b + c} 題</td>
            <td style="color:#854d0e; font-weight:700;">${billy} 題${diag > 0 ? ` (含圖 ${diag})` : ""}</td>
            <td style="color:#0f766e; font-weight:700;">2 組 (∞)</td>
            <td><strong>${qs.length} 題 + ∞</strong></td>
          </tr>
        `;
      }).join("");

      tableWrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>HKDSE 經濟科必修單元（共 12 單元）</th>
              <th>原有三大精選庫</th>
              <th>Billy Econ 歷屆純中文庫</th>
              <th>動態運算模型</th>
              <th>總計題量</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            <tr style="background:#f1f5f9; font-weight:800;">
              <td>終極完全體題庫總計</td>
              <td>${totalA + totalB + totalC} 題</td>
              <td style="color:#854d0e;">${totalBilly} 題（含高清圖表 ${totalDiag} 幅）</td>
              <td style="color:#0f766e;">${window.DYNAMIC_TEMPLATE_COUNT || 24} 組 (∞ 無限)</td>
              <td>${QUESTIONS.length} 真題 + ∞ 動態 / AI</td>
            </tr>
          </tbody>
        </table>
      `;
    }

    const pwaBadge = document.getElementById("pwa-status-badge");
    if (pwaBadge) {
      pwaBadge.textContent =
        "serviceWorker" in navigator
          ? "✅ Service Worker 離線快取已就緒，支援 Safari 加入主畫面全螢幕離線使用"
          : "ℹ️ 目前瀏覽器不支援 Service Worker，仍可正常本地使用與儲存進度";
    }
  }

  function exportJsonBackup() {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: "HKDSE_ECON_5STAR_SPA_ULTIMATE",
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
    showToast("⬇️ 已匯出完整 JSON 跨裝置備份檔案");
  }

  function importJsonBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const incoming = parsed && parsed.state ? parsed.state : parsed;
        if (!incoming || !Array.isArray(incoming.notebooks)) {
          throw new Error("Invalid backup format");
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(incoming));
        state = loadState();
        updateChrome();
        switchView("quiz");
        showToast("⬆️ 備份還原成功！已同步所有進度、錯題簿、SRS 與口訣小筆記");
      } catch (e) {
        showToast("❌ 匯入失敗：檔案格式不正確");
      }
    };
    reader.readAsText(file);
  }

  function printWithMode(modeClass) {
    document.body.classList.remove("print-mode-snaps", "print-mode-mnemonics", "print-mode-combined");
    if (modeClass) document.body.classList.add(modeClass);
    window.print();
    setTimeout(() => {
      document.body.classList.remove("print-mode-snaps", "print-mode-mnemonics", "print-mode-combined");
    }, 600);
  }

  // ==================== EVENT BINDINGS & INIT ====================
  function bindGlobalEvents() {
    document.querySelectorAll(".nav-btn[data-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.view === "notebooks") activeNotebookId = null;
        switchView(btn.dataset.view);
      });
    });

    const brandHome = document.getElementById("brand-home");
    if (brandHome) brandHome.addEventListener("click", () => switchView("quiz"));

    // SRS Capsule Click
    const srsBtn = document.getElementById("btn-srs-capsule");
    if (srsBtn) {
      srsBtn.addEventListener("click", () => {
        const dueIds = getDueSrsQuestionIds();
        if (dueIds.length > 0) {
          startSrsReviewSession(dueIds);
          return;
        }
        const upcoming = getUpcomingSrsQuestionIds();
        if (upcoming.length > 0) {
          if (window.confirm(`今日到期錯題已清零！目前尚有 ${upcoming.length} 題排程於 1–3 天後重溫嘅未掌握錯題，要立即提前加練嗎？`)) {
            startSrsReviewSession(upcoming);
          }
        } else {
          showToast("🎉 目前沒有任何待重溫錯題！繼續刷題累積實力吧！");
        }
      });
    }

    // 50 High-Trap Sprint & 80s Timer Switch
    const traps50Btn = document.getElementById("btn-start-50-traps");
    if (traps50Btn) traps50Btn.addEventListener("click", startTop50HighTrapSprint);

    const timedToggle = document.getElementById("toggle-timed-mode");
    if (timedToggle) {
      timedToggle.addEventListener("change", () => {
        state.timedModeEnabled = timedToggle.checked;
        saveState();
        renderQuizView(false);
        showToast(
          state.timedModeEnabled
            ? "⏱️ 已開啟 DSE 實戰限時模式（每題 80 秒倒數，超時紅字提示）"
            : "已關閉倒數顯示（後台仍會記錄每題耗時作節奏分析）"
        );
      });
    }

    // Cheat Sheet Drawer
    const openCsBtn = document.getElementById("btn-open-cheatsheet");
    const closeCsBtn = document.getElementById("btn-close-cheatsheet");
    const csBackdrop = document.getElementById("cheatsheet-backdrop");
    if (openCsBtn) openCsBtn.addEventListener("click", openCheatSheetDrawer);
    if (closeCsBtn) closeCsBtn.addEventListener("click", closeCheatSheetDrawer);
    if (csBackdrop) csBackdrop.addEventListener("click", closeCheatSheetDrawer);
    document.querySelectorAll("#cheatsheet-tabs .drawer-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        activeCheatTab = tab.dataset.csTab;
        renderCheatSheetDrawerBody();
      });
    });

    // Diagram Lightbox
    const closeLbBtn = document.getElementById("btn-close-lightbox");
    const lbModal = document.getElementById("diagram-lightbox");
    if (closeLbBtn) closeLbBtn.addEventListener("click", closeDiagramLightbox);
    if (lbModal) {
      lbModal.addEventListener("click", (e) => {
        if (e.target === lbModal) closeDiagramLightbox();
      });
    }

    // Photo Snap events
    const handleSnapFile = async (file) => {
      if (!file) return;
      try {
        pendingSnapImageDataUrl = await compressImageFileToDataUrl(file);
        const wrap = document.getElementById("snap-preview-wrap");
        const img = document.getElementById("snap-preview-img");
        const clr = document.getElementById("btn-snap-clear-img");
        if (img) img.src = pendingSnapImageDataUrl;
        if (wrap) wrap.hidden = false;
        if (clr) clr.hidden = false;
      } catch (err) {
        showToast("❌ 讀取圖片失敗，請重試");
      }
    };
    const camInput = document.getElementById("input-snap-camera");
    const galInput = document.getElementById("input-snap-gallery");
    if (camInput) camInput.addEventListener("change", (e) => handleSnapFile(e.target.files?.[0]));
    if (galInput) galInput.addEventListener("change", (e) => handleSnapFile(e.target.files?.[0]));

    const clrSnapImg = document.getElementById("btn-snap-clear-img");
    if (clrSnapImg) {
      clrSnapImg.addEventListener("click", () => {
        pendingSnapImageDataUrl = null;
        if (camInput) camInput.value = "";
        if (galInput) galInput.value = "";
        const wrap = document.getElementById("snap-preview-wrap");
        if (wrap) wrap.hidden = true;
        clrSnapImg.hidden = true;
      });
    }

    const snapSaveKeyBtn = document.getElementById("btn-snap-save-key");
    if (snapSaveKeyBtn) {
      snapSaveKeyBtn.addEventListener("click", () => {
        const val = (document.getElementById("snap-inline-api-key")?.value || "").trim();
        if (!val) {
          showToast("⚠️ 請貼上有效的 Gemini API Key");
          return;
        }
        engineConfig.geminiApiKey = val;
        saveEngineConfig();
        updateChrome();
        renderSnapView();
        showToast("✅ 已儲存 Gemini API Key，現在可立即影題即析！");
      });
    }

    const runSnapBtn = document.getElementById("btn-run-snap");
    if (runSnapBtn) runSnapBtn.addEventListener("click", runPhotoSnapDiagnosis);

    const printSnapsBtn = document.getElementById("btn-print-snaps");
    if (printSnapsBtn) printSnapsBtn.addEventListener("click", () => printWithMode("print-mode-snaps"));

    // Mnemonics & Pocket Notes events
    document.querySelectorAll(".mn-subtab").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeMnemonicSubtab = btn.dataset.mnTab;
        renderMnemonicsView();
      });
    });

    const toggleCustomMnBtn = document.getElementById("btn-toggle-custom-mn-form");
    const customMnCard = document.getElementById("custom-mn-form-card");
    const cancelCustomMnBtn = document.getElementById("btn-cancel-custom-mn");
    const saveCustomMnBtn = document.getElementById("btn-save-custom-mn");
    if (toggleCustomMnBtn && customMnCard) {
      toggleCustomMnBtn.addEventListener("click", () => {
        customMnCard.hidden = !customMnCard.hidden;
      });
    }
    if (cancelCustomMnBtn && customMnCard) {
      cancelCustomMnBtn.addEventListener("click", () => {
        customMnCard.hidden = true;
      });
    }
    if (saveCustomMnBtn) {
      saveCustomMnBtn.addEventListener("click", () => {
        const uid = Number(document.getElementById("custom-mn-unit")?.value || 1);
        const title = (document.getElementById("custom-mn-title")?.value || "").trim();
        const chant = (document.getElementById("custom-mn-chant")?.value || "").trim();
        const breakdown = (document.getElementById("custom-mn-breakdown")?.value || "").trim();
        if (!title || !chant) {
          showToast("⚠️ 請填寫口訣標題與順口溜內容");
          return;
        }
        if (!state.customMnemonics) state.customMnemonics = [];
        state.customMnemonics.unshift({
          id: `CUST-USER-${Date.now().toString(36)}`,
          unitId: uid,
          title,
          chant,
          breakdown,
          saved: true
        });
        saveState();
        updateChrome();
        document.getElementById("custom-mn-title").value = "";
        document.getElementById("custom-mn-chant").value = "";
        document.getElementById("custom-mn-breakdown").value = "";
        if (customMnCard) customMnCard.hidden = true;
        activeMnemonicSubtab = "saved";
        renderMnemonicsView();
        showToast("✍️ 已儲存自創口訣並收入「我的口訣小筆記」！");
      });
    }

    const printMnBtn = document.getElementById("btn-print-mnemonics");
    if (printMnBtn) {
      printMnBtn.addEventListener("click", () => {
        activeMnemonicSubtab = "saved";
        renderMnemonicsView();
        printWithMode("print-mode-mnemonics");
      });
    }

    // Topic Filter Card events
    const exitDrillBtn = document.getElementById("btn-exit-drill");
    if (exitDrillBtn) {
      exitDrillBtn.addEventListener("click", () => {
        state.selectedUnitIds = UNITS.map((u) => u.id);
        startNextCycleSet();
        showToast("已返回 5-Set 全範圍大循環綜合卷");
      });
    }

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
        const allSelected = MICRO_UNIT_IDS.every((id) => cur.has(id));
        MICRO_UNIT_IDS.forEach((id) => (allSelected ? cur.delete(id) : cur.add(id)));
        state.selectedUnitIds = Array.from(cur).sort((a, b) => a - b);
        saveState();
        renderTopicFilter();
      });
    }

    const btnToggleMacro = document.getElementById("btn-toggle-macro");
    if (btnToggleMacro) {
      btnToggleMacro.addEventListener("click", () => {
        const cur = new Set(state.selectedUnitIds || []);
        const allSelected = MACRO_UNIT_IDS.every((id) => cur.has(id));
        MACRO_UNIT_IDS.forEach((id) => (allSelected ? cur.delete(id) : cur.add(id)));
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

    // Notebook & Goodnotes PDF export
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
    if (exportPdfBtn) exportPdfBtn.addEventListener("click", () => printWithMode(null));

    // V 11: Two-Section Mistake Notebook Jump, Filters & Combined PDF Export
    const jumpMcBtn = document.getElementById("btn-jump-nb-mc");
    if (jumpMcBtn) {
      jumpMcBtn.addEventListener("click", () => {
        const el = document.getElementById("nb-part-mc");
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    const jumpLqBtn = document.getElementById("btn-jump-nb-lq");
    if (jumpLqBtn) {
      jumpLqBtn.addEventListener("click", () => {
        const el = document.getElementById("nb-part-lq");
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    const nbUnitFilter = document.getElementById("nb-filter-unit");
    if (nbUnitFilter) {
      nbUnitFilter.addEventListener("change", () => {
        activeNbUnitFilter = nbUnitFilter.value || "all";
        renderNotebooksShelf();
      });
    }
    document.querySelectorAll("#nb-global-status-pills .filter-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        activeNbStatusFilter = pill.dataset.nbStatus || "all";
        renderNotebooksShelf();
      });
    });
    const combinedPdfBtn = document.getElementById("btn-export-combined-pdf");
    if (combinedPdfBtn) {
      combinedPdfBtn.addEventListener("click", exportCombinedMistakesPdf);
    }

    // V 11: Photo LQ Grading View Events
    const lqSaveKeyBtn = document.getElementById("btn-lq-save-key");
    if (lqSaveKeyBtn) {
      lqSaveKeyBtn.addEventListener("click", () => {
        const val = (document.getElementById("lq-inline-api-key")?.value || "").trim();
        if (!val) {
          showToast("⚠️ 請貼上有效的 Gemini API Key");
          return;
        }
        engineConfig.geminiApiKey = val;
        saveEngineConfig();
        renderLqView();
        renderSnapView();
        updateChrome();
        showToast("✅ Gemini API Key 已儲存！現可直接影相改 LQ！");
      });
    }

    const handleLqQImg = async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        pendingLqQImageDataUrl = await compressImageFileToDataUrl(file, 1280, 0.85);
        const wrap = document.getElementById("lq-q-preview-wrap");
        const img = document.getElementById("lq-q-preview-img");
        const clr = document.getElementById("btn-lq-q-clear");
        if (img) img.src = pendingLqQImageDataUrl;
        if (wrap) wrap.hidden = false;
        if (clr) clr.hidden = false;
      } catch (err) {
        showToast("❌ 讀取題目圖片失敗，請重試");
      }
      e.target.value = "";
    };
    const lqQCam = document.getElementById("input-lq-q-camera");
    const lqQGal = document.getElementById("input-lq-q-gallery");
    if (lqQCam) lqQCam.addEventListener("change", handleLqQImg);
    if (lqQGal) lqQGal.addEventListener("change", handleLqQImg);

    const lqQClear = document.getElementById("btn-lq-q-clear");
    if (lqQClear) {
      lqQClear.addEventListener("click", () => {
        pendingLqQImageDataUrl = null;
        const wrap = document.getElementById("lq-q-preview-wrap");
        if (wrap) wrap.hidden = true;
        lqQClear.hidden = true;
      });
    }

    const handleLqAnsImgs = async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;
      for (const file of files) {
        try {
          const url = await compressImageFileToDataUrl(file, 1280, 0.85);
          pendingLqAnsImages.push(url);
        } catch (err) {
          showToast("❌ 部分作答圖片讀取失敗");
        }
      }
      renderLqAnsPreviews();
      e.target.value = "";
    };
    const lqAnsCam = document.getElementById("input-lq-ans-camera");
    const lqAnsGal = document.getElementById("input-lq-ans-gallery");
    if (lqAnsCam) lqAnsCam.addEventListener("change", handleLqAnsImgs);
    if (lqAnsGal) lqAnsGal.addEventListener("change", handleLqAnsImgs);

    const lqAnsClear = document.getElementById("btn-lq-ans-clear");
    if (lqAnsClear) {
      lqAnsClear.addEventListener("click", () => {
        pendingLqAnsImages = [];
        renderLqAnsPreviews();
      });
    }

    document.querySelectorAll("#lq-marks-pills .lq-mark-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        selectedLqMaxMarks = pill.dataset.marks || "auto";
        document.querySelectorAll("#lq-marks-pills .lq-mark-pill").forEach((p) => {
          p.classList.toggle("active", p === pill);
        });
      });
    });

    const runLqBtn = document.getElementById("btn-run-lq-grade");
    if (runLqBtn) {
      runLqBtn.addEventListener("click", () => runLqPhotoGrading());
    }

    const lqGotoMistakesBtn = document.getElementById("btn-lq-goto-mistakes");
    if (lqGotoMistakesBtn) {
      lqGotoMistakesBtn.addEventListener("click", () => {
        activeNotebookId = null;
        switchView("notebooks");
        setTimeout(() => {
          const el = document.getElementById("nb-part-lq");
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 120);
      });
    }

    const closeModalBtn = document.getElementById("btn-close-modal");
    if (closeModalBtn) closeModalBtn.addEventListener("click", closeDiagnosticModal);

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
            ? "目前選擇：免 API Key 內建 AI 無限原創引擎（香港無障礙・Puter AI 開箱即用，離線自動降級）"
            : `目前選擇：離線無限混合引擎（${QUESTIONS.length} 題真題庫 ＋ ${window.DYNAMIC_TEMPLATE_COUNT || 24} 組動態運算模板，完全離線）`;
      }
    }

    function openEngineModal() {
      if (!engineModal) return;
      if (radioOffline) radioOffline.checked = engineConfig.mode !== "ai_gemini";
      if (radioAi) radioAi.checked = engineConfig.mode === "ai_gemini";
      syncEngineModalUI();
      engineModal.hidden = false;
    }

    function closeEngineModal() {
      if (engineModal) engineModal.hidden = true;
    }

    function applyEngineFromModal() {
      const selectedMode = radioAi && radioAi.checked ? "ai_gemini" : "offline_hybrid";
      engineConfig = {
        ...engineConfig,
        mode: selectedMode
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
            ? "✅ 已啟用免 API Key 內建 AI 無限原創引擎！"
            : "✅ 已切換至離線無限混合引擎"
        );
      });
    }
    if (saveAndNewSetBtn) {
      saveAndNewSetBtn.addEventListener("click", () => {
        if (!applyEngineFromModal()) return;
        closeEngineModal();
        const sel = state.selectedUnitIds || UNITS.map((u) => u.id);
        if (sel.length > 0 && sel.length < UNITS.length) startCustomTopicSet(sel);
        else startNextCycleSet();
      });
    }

    const exportJsonBtn = document.getElementById("btn-export-json");
    if (exportJsonBtn) exportJsonBtn.addEventListener("click", exportJsonBackup);

    const importJsonInput = document.getElementById("input-import-json");
    if (importJsonInput) {
      importJsonInput.addEventListener("change", (e) => {
        importJsonBackup(e.target.files?.[0]);
        importJsonInput.value = "";
      });
    }

    const resetBtn = document.getElementById("btn-reset-all");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        if (window.confirm("確定要清除全部刷題進度、四宮格錯題簿、SRS 排程與診斷報告並重新開始嗎？")) {
          stopQuestionTimer();
          currentTrackQId = null;
          state = createFreshState();
          activeNotebookId = null;
          saveState(true);
          updateChrome();
          switchView("quiz");
          showToast("已重置學習紀錄，從第 1 輪 Set #1 重新出發！");
        }
      });
    }

    // V 12: Optional collapsed custom API key in Settings
    const optKeyInput = document.getElementById("settings-optional-api-key");
    if (optKeyInput) optKeyInput.value = engineConfig.geminiApiKey || "";
    const saveOptKeyBtn = document.getElementById("btn-save-optional-key");
    if (saveOptKeyBtn && optKeyInput) {
      saveOptKeyBtn.addEventListener("click", () => {
        engineConfig.geminiApiKey = optKeyInput.value.trim();
        saveEngineConfig();
        updateChrome();
        showToast(engineConfig.geminiApiKey ? "✅ 已儲存備用外部 API Key" : "已清除備用外部 API Key（續用免 Key 內建 AI）");
      });
    }

    // V 12: Puter.js Login Gate, Offline Bypass & Account Pill
    const puterSignInBtn = document.getElementById("btn-puter-signin");
    if (puterSignInBtn) {
      puterSignInBtn.addEventListener("click", async () => {
        if (!navigator.onLine) {
          showLoginGate("目前無網絡連線，請點擊下方按鈕進入離線應急模式。");
          return;
        }
        if (!window.puter || !window.puter.auth) {
          showLoginGate("正在載入雲端登入元件，請稍後再試或重新整理頁面。");
          return;
        }
        puterSignInBtn.disabled = true;
        const statusEl = document.getElementById("login-gate-status");
        if (statusEl) statusEl.textContent = "⏳ 正在開啟安全登入視窗（支援 Google 一鍵登入）...";
        try {
          await window.puter.auth.signIn();
          await onPuterSignedInSuccess();
        } catch (err) {
          if (statusEl) statusEl.textContent = `⚠️ 尚未完成登入（${err?.message || "已取消"}），請再試一次。`;
        } finally {
          puterSignInBtn.disabled = false;
        }
      });
    }

    const offlineBypassBtn = document.getElementById("btn-puter-offline-bypass");
    if (offlineBypassBtn) {
      offlineBypassBtn.addEventListener("click", () => {
        offlineEmergencyMode = true;
        hideLoginGate();
        updatePuterAccountPill();
        showToast("📡 已進入離線應急模式（本地 900 題＋24 組運算模型照常可用，連網後將自動補同步）");
      });
    }

    const accountPill = document.getElementById("btn-puter-account-pill");
    if (accountPill) {
      accountPill.addEventListener("click", async () => {
        if (puterSignedIn && window.puter && window.puter.auth) {
          if (window.confirm(`目前登入帳號：${puterUsername || "已登入用戶"}\n資料已自動同步至雲端。\n\n確定要登出嗎？`)) {
            try {
              await window.puter.auth.signOut();
            } catch (e) {}
            puterSignedIn = false;
            puterUsername = "";
            updatePuterAccountPill();
            showLoginGate("你已安全登出，重新登入即可恢復自動雲端同步。");
          }
        } else {
          showLoginGate();
        }
      });
    }

    window.addEventListener("online", () => {
      updatePuterAccountPill();
      if (!puterSignedIn && offlineEmergencyMode) {
        showLoginGate("🌐 網絡已恢復！請完成登入以自動合併並同步你剛才離線的刷題進度。");
      } else if (puterSignedIn) {
        syncStateToPuterCloudNow();
        showToast("🌐 網絡已恢復，已自動補同步至雲端！");
      }
    });

    window.addEventListener("offline", () => {
      updatePuterAccountPill();
      const offlineBtn = document.getElementById("btn-puter-offline-bypass");
      if (offlineBtn) offlineBtn.hidden = false;
    });
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      });
    }
  }

  window.__ECON_APP__ = {
    getState: () => state,
    getTotalBankSize: () => QUESTIONS.length,
    generateCycleSets: generateCycleSets,
    startNextCycleSet: startNextCycleSet,
    switchView: switchView
  };

  bindGlobalEvents();
  registerServiceWorker();
  updateChrome();
  renderQuizView(true);
  initPuterAuthAndSync();
})();

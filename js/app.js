/**
 * 國中 2000 單字漫畫館｜主應用程式控制器
 * - 載入 data/junior_2000.json（會考 1,316 + 108 課綱基礎 1,200 / 進階 800）
 * - 12 大生活與學科主題總覽牆（含每主題掌握進度）
 * - 單卡精讀 / 6 卡列表切換、課綱分級、年級與全文搜尋
 * - 本機學習進度持久化 + JSON 匯出／匯入備份
 */
(function () {
  const STORAGE_FAVS = "jhVocab2000_favs_v1";
  const STORAGE_MASTERED = "jhVocab2000_mastered_v1";
  const STORAGE_PRACTICE = "jhVocab2000_practice_v1";

  const TIERS = [
    { id: "ALL", label: "全部" },
    { id: "MOE2000", label: "108 課綱 2000" },
    { id: "基礎 1200", label: "基礎 1200" },
    { id: "進階 800", label: "進階 800" },
    { id: "會考補充", label: "會考補充" },
  ];

  const GRADES = ["全部年級", "國一", "國二", "國三"];

  let allWords = [];
  let topics = [];
  let topicMap = new Map();
  let wordById = new Map();

  const state = {
    mode: "topics", // "topics" | "study" | "quiz"
    hubTier: "ALL",
    tier: "ALL",
    topic: "ALL",
    grade: "全部年級",
    search: "",
    onlyFav: false,
    onlyPractice: false,
    onlyUnmastered: true,
    layoutMode: "single", // "single" | "grid"
    currentIndex: 0,
    favs: new Set(safeLoadJSON(STORAGE_FAVS, [])),
    mastered: new Set(safeLoadJSON(STORAGE_MASTERED, [])),
    practice: new Set(safeLoadJSON(STORAGE_PRACTICE, [])),
  };

  function safeLoadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function safeSaveJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(() => el.classList.add("hidden"), 2300);
  }

  function matchesTier(word, tierKey) {
    if (tierKey === "ALL") return true;
    if (tierKey === "MOE2000") return word.tier === "基礎 1200" || word.tier === "進階 800";
    return word.tier === tierKey;
  }

  function getFilteredWords() {
    const q = state.search.trim().toLowerCase();
    return allWords.filter((item) => {
      if (!matchesTier(item, state.tier)) return false;
      if (state.topic !== "ALL" && item.topic !== state.topic) return false;
      if (state.grade !== "全部年級" && item.grade !== state.grade) return false;
      if (state.onlyFav && !state.favs.has(item.id)) return false;
      if (state.onlyPractice && !state.practice.has(item.id)) return false;
      if (
        state.onlyUnmastered &&
        (state.mastered.has(item.id) || state.practice.has(item.id) || state.favs.has(item.id))
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.word.toLowerCase().includes(q) ||
        item.meaning.toLowerCase().includes(q) ||
        (item.secondary || "").toLowerCase().includes(q) ||
        (item.commonQEn || "").toLowerCase().includes(q) ||
        (item.commonQZh || "").toLowerCase().includes(q) ||
        (item.commonAEn || "").toLowerCase().includes(q)
      );
    });
  }

  function updateStats() {
    const total = allWords.length;
    const favCount = allWords.filter((w) => state.favs.has(w.id)).length;
    const practiceCount = allWords.filter((w) => state.practice.has(w.id)).length;
    const masteredCount = allWords.filter((w) => state.mastered.has(w.id)).length;
    const pct = total > 0 ? Math.round((masteredCount / total) * 100) : 0;

    document.getElementById("statTotal").textContent = total.toLocaleString();
    document.getElementById("statFav").textContent = favCount.toLocaleString();
    document.getElementById("statPractice").textContent = practiceCount.toLocaleString();
    document.getElementById("statMastered").textContent = masteredCount.toLocaleString();
    document.getElementById("progressBar").style.width = `${pct}%`;
    document.getElementById("progressPct").textContent = `${pct}%`;
  }

  function renderTopicsHub() {
    const grid = document.getElementById("topicsGrid");
    const scoped = allWords.filter((w) => matchesTier(w, state.hubTier));

    grid.innerHTML = topics
      .map((t) => {
        const list = scoped.filter((w) => w.topic === t.id);
        const mastered = list.filter((w) => state.mastered.has(w.id)).length;
        const pct = list.length ? Math.round((mastered / list.length) * 100) : 0;
        return `
          <article class="topic-card">
            <div>
              <div class="topic-card-top">
                <div class="topic-title-wrap">
                  <span class="topic-icon" aria-hidden="true">${escapeHtml(t.icon)}</span>
                  <h3 class="topic-name">${escapeHtml(t.name)}</h3>
                </div>
                <span class="topic-count-badge">${list.length} 字</span>
              </div>
              <p class="topic-desc" style="margin-top:8px">${escapeHtml(t.desc)}</p>
            </div>
            <div>
              <div class="topic-progress-row">
                <span>已學會 ${mastered}/${list.length}</span>
                <div class="topic-bar"><div class="topic-bar-fill" style="width:${pct}%"></div></div>
                <span>${pct}%</span>
              </div>
              <div class="topic-actions" style="margin-top:10px">
                <button type="button" class="comic-btn btn-primary" data-open-topic="${escapeHtml(t.id)}">📖 開始背誦</button>
                <button type="button" class="comic-btn btn-mint" data-quiz-topic="${escapeHtml(t.id)}">🎯 測驗主題</button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderStudyFilters() {
    // Tier pills
    const tierTabs = document.getElementById("tierTabs");
    tierTabs.innerHTML = TIERS.map((t) => {
      const count = allWords.filter((w) => matchesTier(w, t.id)).length;
      const active = state.tier === t.id ? "active" : "";
      return `<button type="button" class="tier-chip ${active}" data-study-tier="${escapeHtml(t.id)}">${escapeHtml(t.label)} (${count.toLocaleString()})</button>`;
    }).join("");

    // Topic select
    const topicSel = document.getElementById("topicSelect");
    const tierScoped = allWords.filter((w) => matchesTier(w, state.tier));
    topicSel.innerHTML =
      `<option value="ALL">全部主題 (${tierScoped.length.toLocaleString()})</option>` +
      topics
        .map((t) => {
          const c = tierScoped.filter((w) => w.topic === t.id).length;
          return `<option value="${escapeHtml(t.id)}">${escapeHtml(t.icon)} ${escapeHtml(t.name)} (${c})</option>`;
        })
        .join("");
    topicSel.value = state.topic;

    // Grade select
    const gradeSel = document.getElementById("gradeSelect");
    gradeSel.innerHTML = GRADES.map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join("");
    gradeSel.value = state.grade;

    syncToggleButtonsUI();
  }

  function syncToggleButtonsUI() {
    document.getElementById("btnFilterUnmastered").classList.toggle("active", state.onlyUnmastered);
    document.getElementById("btnFilterPractice").classList.toggle("active-coral", state.onlyPractice);
    document.getElementById("btnFilterFav").classList.toggle("active", state.onlyFav);
  }

  function tierBadgeClass(tier) {
    if (tier === "基礎 1200") return "badge-tier-bas";
    if (tier === "進階 800") return "badge-tier-adv";
    return "badge-tier-ext";
  }

  function renderCards() {
    const list = getFilteredWords();
    const grid = document.getElementById("cardsGrid");
    const empty = document.getElementById("emptyState");
    const pagerBar = document.getElementById("pagerBar");
    const summary = document.getElementById("resultSummary");
    const jumpInput = document.getElementById("jumpInput");
    const btnPrev = document.getElementById("btnPrev");
    const btnNext = document.getElementById("btnNext");

    if (list.length === 0) {
      grid.innerHTML = "";
      empty.classList.remove("hidden");
      pagerBar.classList.add("hidden");
      return;
    }

    empty.classList.add("hidden");
    pagerBar.classList.remove("hidden");

    const perPage = state.layoutMode === "single" ? 1 : 6;
    const totalPages = Math.max(1, Math.ceil(list.length / perPage));
    if (state.currentIndex < 0) state.currentIndex = 0;
    if (state.currentIndex >= totalPages) state.currentIndex = totalPages - 1;

    const startIdx = state.currentIndex * perPage;
    const visibleList = list.slice(startIdx, startIdx + perPage);

    if (state.layoutMode === "single") {
      grid.className = "cards-single";
      summary.textContent = `第 ${(state.currentIndex + 1).toLocaleString()} / ${list.length.toLocaleString()} 字`;
      btnPrev.textContent = "← 上一個";
      btnNext.textContent = "下一個 →";
    } else {
      grid.className = "cards-grid";
      summary.textContent = `第 ${state.currentIndex + 1} / ${totalPages.toLocaleString()} 頁（共 ${list.length.toLocaleString()} 字）`;
      btnPrev.textContent = "← 上一頁";
      btnNext.textContent = "下一頁 →";
    }

    jumpInput.max = String(totalPages);
    jumpInput.value = String(state.currentIndex + 1);

    grid.innerHTML = visibleList
      .map((item) => {
        const isFav = state.favs.has(item.id);
        const isPractice = state.practice.has(item.id);
        const isMastered = state.mastered.has(item.id);
        const tMeta = topicMap.get(item.topic) || { icon: "📌", name: "其他" };
        const hasSec = Boolean(item.secondary && item.secondary !== "無偏義");
        const hasSecDlg = Boolean(item.qEn && item.aEn);
        const hasCommonDlg = Boolean(item.commonQEn && item.commonAEn);

        return `
          <article class="word-card">
            <div class="card-head">
              <div class="card-meta-row">
                <div class="badge-group">
                  <span class="badge-pill ${tierBadgeClass(item.tier)}">${escapeHtml(item.tier)}</span>
                  <span class="badge-pill badge-topic">${escapeHtml(tMeta.icon)} ${escapeHtml(tMeta.name)}</span>
                  <span class="badge-pill badge-grade">${escapeHtml(item.grade)}</span>
                </div>
                <div class="card-mark-btns">
                  <button type="button" class="mark-btn mark-btn-icon ${isFav ? "is-fav" : ""}" data-action="fav" data-id="${escapeHtml(item.id)}" title="收藏單字">${isFav ? "★" : "☆"}</button>
                  <button type="button" class="mark-btn ${isPractice ? "is-practice" : ""}" data-action="practice" data-id="${escapeHtml(item.id)}">${isPractice ? "📌 需練習" : "📌 練習"}</button>
                  <button type="button" class="mark-btn ${isMastered ? "is-mastered" : ""}" data-action="master" data-id="${escapeHtml(item.id)}">${isMastered ? "✓ 已學會" : "學會"}</button>
                </div>
              </div>

              <div class="word-title-row">
                <div class="word-left">
                  <h2 class="word-text">${escapeHtml(item.word)}</h2>
                  <span class="pos-tag">${escapeHtml(item.pos)}</span>
                  ${item.ipa ? `<span class="ipa-text">${escapeHtml(item.ipa)}</span>` : ""}
                </div>
                <div class="audio-btns">
                  <button type="button" class="comic-btn btn-primary-sm" data-action="speak-word" data-id="${escapeHtml(item.id)}">🔊 聽發音</button>
                  <button type="button" class="comic-btn btn-white-sm" data-action="speak-slow" data-id="${escapeHtml(item.id)}">🐢 慢速</button>
                </div>
              </div>

              <div class="meanings-grid ${hasSec ? "" : "single-col"}">
                <div class="meaning-box meaning-common">
                  <span class="meaning-tag tag-common">核心意思</span>${escapeHtml(item.meaning)}
                </div>
                ${
                  hasSec
                    ? `<div class="meaning-box meaning-secondary"><span class="meaning-tag tag-secondary">延伸／偏義</span>${escapeHtml(item.secondary)}</div>`
                    : ""
                }
              </div>
            </div>

            <!-- Dialogue 1: Common Usage -->
            <div class="dialogue-panel halftone-mint">
              <div class="dialogue-head">
                <span class="dialogue-badge dbadge-common">① 常用情境漫畫對話</span>
                ${
                  hasCommonDlg
                    ? `<button type="button" class="comic-btn btn-white-sm" data-action="speak-common-dialogue" data-id="${escapeHtml(item.id)}">🎭 播放對話</button>`
                    : ""
                }
              </div>
              <div class="dialogue-turns">
                <div class="turn-row">
                  <img src="assets/student-avatar.webp" alt="同學" class="avatar-img" width="40" height="40" />
                  <div class="speech-bubble owner">
                    <div class="bubble-head">
                      <span class="speaker-name speaker-owner">同學 · Q</span>
                      ${item.commonQEn ? `<button type="button" class="line-play-btn" data-action="speak-cq" data-id="${escapeHtml(item.id)}">▶ 讀這句</button>` : ""}
                    </div>
                    <p class="bubble-en">${escapeHtml(item.commonQEn || "（尚無對話）")}</p>
                    ${item.commonQZh ? `<p class="bubble-zh">${escapeHtml(item.commonQZh)}</p>` : ""}
                  </div>
                </div>
                <div class="turn-row is-chick">
                  <div class="speech-bubble chick">
                    <div class="bubble-head">
                      <span class="speaker-name speaker-chick">黃色小雞 · A</span>
                      ${item.commonAEn ? `<button type="button" class="line-play-btn" data-action="speak-ca" data-id="${escapeHtml(item.id)}">▶ 讀這句</button>` : ""}
                    </div>
                    <p class="bubble-en">${escapeHtml(item.commonAEn || "（可點上方聽發音）")}</p>
                    ${item.commonAZh ? `<p class="bubble-zh">${escapeHtml(item.commonAZh)}</p>` : ""}
                  </div>
                  <img src="assets/chick-avatar.webp" alt="黃色小雞" class="avatar-img" width="40" height="40" />
                </div>
              </div>
            </div>

            ${
              hasSecDlg
                ? `
            <!-- Dialogue 2: Secondary Usage -->
            <div class="dialogue-panel halftone-yellow">
              <div class="dialogue-head">
                <span class="dialogue-badge dbadge-secondary">② 延伸／熟詞生義對話</span>
                <button type="button" class="comic-btn btn-white-sm" data-action="speak-sec-dialogue" data-id="${escapeHtml(item.id)}">🎭 播放延伸對話</button>
              </div>
              <div class="dialogue-turns">
                <div class="turn-row">
                  <img src="assets/student-avatar.webp" alt="同學" class="avatar-img" width="40" height="40" />
                  <div class="speech-bubble owner">
                    <div class="bubble-head">
                      <span class="speaker-name speaker-owner">同學 · Q</span>
                      <button type="button" class="line-play-btn" data-action="speak-q" data-id="${escapeHtml(item.id)}">▶ 讀這句</button>
                    </div>
                    <p class="bubble-en">${escapeHtml(item.qEn)}</p>
                    <p class="bubble-zh">${escapeHtml(item.qZh)}</p>
                  </div>
                </div>
                <div class="turn-row is-chick">
                  <div class="speech-bubble chick">
                    <div class="bubble-head">
                      <span class="speaker-name speaker-chick">黃色小雞 · A</span>
                      <button type="button" class="line-play-btn" data-action="speak-a" data-id="${escapeHtml(item.id)}">▶ 讀這句</button>
                    </div>
                    <p class="bubble-en">${escapeHtml(item.aEn)}</p>
                    <p class="bubble-zh">${escapeHtml(item.aZh)}</p>
                  </div>
                  <img src="assets/chick-avatar.webp" alt="黃色小雞" class="avatar-img" width="40" height="40" />
                </div>
              </div>
            </div>`
                : ""
            }
          </article>
        `;
      })
      .join("");
  }

  function switchMode(mode) {
    state.mode = mode;
    window.AudioEngine.stopSpeech();

    document.getElementById("topicsView").classList.toggle("hidden", mode !== "topics");
    document.getElementById("studyView").classList.toggle("hidden", mode !== "study");
    document.getElementById("quizView").classList.toggle("hidden", mode !== "quiz");

    document.getElementById("btnModeTopics").classList.toggle("active", mode === "topics");
    document.getElementById("btnModeStudy").classList.toggle("active", mode === "study");
    document.getElementById("btnModeQuiz").classList.toggle("active", mode === "quiz");

    if (mode === "topics") {
      renderTopicsHub();
    } else if (mode === "study") {
      renderStudyFilters();
      renderCards();
    } else if (mode === "quiz") {
      window.QuizEngine.updatePoolInfo();
    }
  }

  function markPractice(id) {
    state.practice.add(id);
    state.mastered.delete(id);
    safeSaveJSON(STORAGE_PRACTICE, Array.from(state.practice));
    safeSaveJSON(STORAGE_MASTERED, Array.from(state.mastered));
    updateStats();
  }

  function bindEvents() {
    // Top navigation
    document.getElementById("btnModeTopics").addEventListener("click", () => switchMode("topics"));
    document.getElementById("btnModeStudy").addEventListener("click", () => switchMode("study"));
    document.getElementById("btnModeQuiz").addEventListener("click", () => {
      switchMode("quiz");
      window.QuizEngine.showSetupScreen();
    });

    // Topic Hub tier filter
    document.getElementById("topicHubTierBar").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-hub-tier]");
      if (!btn) return;
      state.hubTier = btn.getAttribute("data-hub-tier");
      document.querySelectorAll("#topicHubTierBar .tier-chip").forEach((b) => b.classList.toggle("active", b === btn));
      renderTopicsHub();
    });

    // Topic Hub card actions (Event Delegation)
    document.getElementById("topicsGrid").addEventListener("click", (e) => {
      const openBtn = e.target.closest("button[data-open-topic]");
      if (openBtn) {
        state.tier = state.hubTier;
        state.topic = openBtn.getAttribute("data-open-topic");
        state.grade = "全部年級";
        state.search = "";
        state.onlyFav = false;
        state.onlyPractice = false;
        state.onlyUnmastered = false; // 點進主題時看完整該主題單字
        state.currentIndex = 0;
        document.getElementById("searchInput").value = "";
        switchMode("study");
        return;
      }
      const quizBtn = e.target.closest("button[data-quiz-topic]");
      if (quizBtn) {
        const tid = quizBtn.getAttribute("data-quiz-topic");
        switchMode("quiz");
        window.QuizEngine.configureAndOpen({ scopeTier: state.hubTier, scopeTopic: tid });
      }
    });

    // Study filter events
    document.getElementById("searchInput").addEventListener("input", (e) => {
      state.search = e.target.value;
      state.currentIndex = 0;
      renderCards();
    });

    document.getElementById("tierTabs").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-study-tier]");
      if (!btn) return;
      state.tier = btn.getAttribute("data-study-tier");
      state.currentIndex = 0;
      renderStudyFilters();
      renderCards();
    });

    document.getElementById("topicSelect").addEventListener("change", (e) => {
      state.topic = e.target.value;
      state.currentIndex = 0;
      renderCards();
    });

    document.getElementById("gradeSelect").addEventListener("change", (e) => {
      state.grade = e.target.value;
      state.currentIndex = 0;
      renderCards();
    });

    document.getElementById("btnFilterUnmastered").addEventListener("click", () => {
      state.onlyUnmastered = !state.onlyUnmastered;
      if (state.onlyUnmastered) {
        state.onlyFav = false;
        state.onlyPractice = false;
      }
      state.currentIndex = 0;
      syncToggleButtonsUI();
      renderCards();
    });

    document.getElementById("btnFilterPractice").addEventListener("click", () => {
      state.onlyPractice = !state.onlyPractice;
      if (state.onlyPractice) {
        state.onlyUnmastered = false;
        state.onlyFav = false;
      }
      state.currentIndex = 0;
      syncToggleButtonsUI();
      renderCards();
    });

    document.getElementById("btnFilterFav").addEventListener("click", () => {
      state.onlyFav = !state.onlyFav;
      if (state.onlyFav) {
        state.onlyUnmastered = false;
        state.onlyPractice = false;
      }
      state.currentIndex = 0;
      syncToggleButtonsUI();
      renderCards();
    });

    document.getElementById("btnToggleLayout").addEventListener("click", (e) => {
      state.layoutMode = state.layoutMode === "single" ? "grid" : "single";
      state.currentIndex = 0;
      e.currentTarget.textContent = state.layoutMode === "single" ? "📋 改看列表" : "🃏 改單張精讀";
      renderCards();
    });

    document.getElementById("btnQuizCurrentFilter").addEventListener("click", () => {
      switchMode("quiz");
      window.QuizEngine.configureAndOpen({ scopeTier: "FILTER", scopeTopic: "ALL" });
    });

    document.getElementById("btnResetFilters").addEventListener("click", () => {
      state.tier = "ALL";
      state.topic = "ALL";
      state.grade = "全部年級";
      state.search = "";
      state.onlyFav = false;
      state.onlyPractice = false;
      state.onlyUnmastered = false;
      state.currentIndex = 0;
      document.getElementById("searchInput").value = "";
      renderStudyFilters();
      renderCards();
    });

    // Event Delegation on cardsGrid
    document.getElementById("cardsGrid").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-action]");
      if (!btn) return;
      const action = btn.getAttribute("data-action");
      const id = btn.getAttribute("data-id");
      const wordObj = wordById.get(id);
      if (!wordObj) return;

      if (action === "fav") {
        if (state.favs.has(id)) {
          state.favs.delete(id);
          showToast(`已取消收藏「${wordObj.word}」`);
        } else {
          state.favs.add(id);
          showToast(`已收藏「${wordObj.word}」⭐`);
        }
        safeSaveJSON(STORAGE_FAVS, Array.from(state.favs));
        updateStats();
        renderCards();
      } else if (action === "practice") {
        if (state.practice.has(id)) {
          state.practice.delete(id);
          showToast(`已取消「${wordObj.word}」需練習標記`);
        } else {
          state.practice.add(id);
          state.mastered.delete(id);
          safeSaveJSON(STORAGE_MASTERED, Array.from(state.mastered));
          showToast(`已將「${wordObj.word}」加入需練習 📌`);
        }
        safeSaveJSON(STORAGE_PRACTICE, Array.from(state.practice));
        updateStats();
        renderCards();
      } else if (action === "master") {
        if (state.mastered.has(id)) {
          state.mastered.delete(id);
          showToast(`已取消「${wordObj.word}」已學會標記`);
        } else {
          state.mastered.add(id);
          state.practice.delete(id);
          safeSaveJSON(STORAGE_PRACTICE, Array.from(state.practice));
          showToast(`太棒了！「${wordObj.word}」已標記為已學會 🎉`);
        }
        safeSaveJSON(STORAGE_MASTERED, Array.from(state.mastered));
        updateStats();
        renderCards();
      } else if (action === "speak-word") {
        window.AudioEngine.speakText(wordObj.word, { isWord: true, role: "owner", btn });
      } else if (action === "speak-slow") {
        window.AudioEngine.speakText(wordObj.word, { isWord: true, role: "owner", rate: 0.58, btn });
      } else if (action === "speak-cq") {
        window.AudioEngine.speakText(wordObj.commonQEn, { role: "owner", btn });
      } else if (action === "speak-ca") {
        window.AudioEngine.speakText(wordObj.commonAEn, { role: "chick", btn });
      } else if (action === "speak-common-dialogue") {
        window.AudioEngine.speakDialogue(wordObj.commonQEn, wordObj.commonAEn, btn);
      } else if (action === "speak-q") {
        window.AudioEngine.speakText(wordObj.qEn, { role: "owner", btn });
      } else if (action === "speak-a") {
        window.AudioEngine.speakText(wordObj.aEn, { role: "chick", btn });
      } else if (action === "speak-sec-dialogue") {
        window.AudioEngine.speakDialogue(wordObj.qEn, wordObj.aEn, btn);
      }
    });

    // Pager & keyboard navigation
    document.getElementById("btnPrev").addEventListener("click", () => {
      if (state.currentIndex > 0) {
        state.currentIndex -= 1;
        window.AudioEngine.stopSpeech();
        renderCards();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
    document.getElementById("btnNext").addEventListener("click", () => {
      const list = getFilteredWords();
      const perPage = state.layoutMode === "single" ? 1 : 6;
      const totalPages = Math.max(1, Math.ceil(list.length / perPage));
      if (state.currentIndex < totalPages - 1) {
        state.currentIndex += 1;
        window.AudioEngine.stopSpeech();
        renderCards();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
    document.getElementById("btnRandom").addEventListener("click", () => {
      const list = getFilteredWords();
      const perPage = state.layoutMode === "single" ? 1 : 6;
      const totalPages = Math.max(1, Math.ceil(list.length / perPage));
      if (totalPages > 1) {
        state.currentIndex = Math.floor(Math.random() * totalPages);
        window.AudioEngine.stopSpeech();
        renderCards();
      }
    });
    document.getElementById("jumpInput").addEventListener("change", (e) => {
      const list = getFilteredWords();
      const perPage = state.layoutMode === "single" ? 1 : 6;
      const totalPages = Math.max(1, Math.ceil(list.length / perPage));
      let v = parseInt(e.target.value, 10) || 1;
      v = Math.max(1, Math.min(totalPages, v));
      state.currentIndex = v - 1;
      renderCards();
    });
    document.addEventListener("keydown", (e) => {
      if (state.mode !== "study") return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
      if (e.key === "ArrowLeft") document.getElementById("btnPrev").click();
      if (e.key === "ArrowRight") document.getElementById("btnNext").click();
    });

    // Backup / Restore Modal
    const backupModal = document.getElementById("backupModal");
    document.getElementById("btnOpenBackup").addEventListener("click", () => backupModal.classList.remove("hidden"));
    document.getElementById("btnCloseBackup").addEventListener("click", () => backupModal.classList.add("hidden"));
    backupModal.addEventListener("click", (e) => {
      if (e.target === backupModal) backupModal.classList.add("hidden");
    });

    document.getElementById("btnExportProgress").addEventListener("click", () => {
      const payload = {
        app: "junior-vocab-2000",
        exportedAt: new Date().toISOString(),
        favs: Array.from(state.favs),
        practice: Array.from(state.practice),
        mastered: Array.from(state.mastered),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `junior-vocab-2000-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("已下載學習紀錄備份檔！");
    });

    document.getElementById("importProgressInput").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result || "{}"));
          if (Array.isArray(data.favs)) data.favs.forEach((id) => state.favs.add(id));
          if (Array.isArray(data.practice)) data.practice.forEach((id) => state.practice.add(id));
          if (Array.isArray(data.mastered)) data.mastered.forEach((id) => state.mastered.add(id));
          safeSaveJSON(STORAGE_FAVS, Array.from(state.favs));
          safeSaveJSON(STORAGE_PRACTICE, Array.from(state.practice));
          safeSaveJSON(STORAGE_MASTERED, Array.from(state.mastered));
          updateStats();
          renderTopicsHub();
          if (state.mode === "study") renderCards();
          backupModal.classList.add("hidden");
          showToast("已成功合併匯入學習紀錄！");
        } catch {
          showToast("匯入失敗：檔案格式不是有效的 JSON 備份檔");
        }
      };
      reader.readAsText(file, "utf-8");
      e.target.value = "";
    });

    document.getElementById("btnClearProgress").addEventListener("click", () => {
      if (!confirm("確定要清空所有「收藏、需練習、已學會」進度嗎？")) return;
      state.favs.clear();
      state.practice.clear();
      state.mastered.clear();
      safeSaveJSON(STORAGE_FAVS, []);
      safeSaveJSON(STORAGE_PRACTICE, []);
      safeSaveJSON(STORAGE_MASTERED, []);
      updateStats();
      renderTopicsHub();
      if (state.mode === "study") renderCards();
      backupModal.classList.add("hidden");
      showToast("已清空本機學習紀錄");
    });
  }

  async function bootstrap() {
    try {
      const res = await fetch("data/junior_2000.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      topics = payload.topics || [];
      topicMap = new Map(topics.map((t) => [t.id, t]));
      allWords = payload.words || [];
      wordById = new Map(allWords.map((w) => [w.id, w]));

      const moeCount = allWords.filter((w) => w.tier === "基礎 1200" || w.tier === "進階 800").length;
      document.getElementById("headerCountBadge").textContent = `108 課綱 ${moeCount.toLocaleString()} 字＋補充共 ${allWords.length.toLocaleString()} 字`;

      window.AudioEngine.initAudioUI(showToast);
      window.QuizEngine.initQuizEngine({
        state,
        getAllWords: () => allWords,
        getFilteredWords,
        getTopics: () => topics,
        getTopicMeta: (id) => topicMap.get(id) || { icon: "📌", name: "其他" },
        markPractice,
        switchMode,
        showToast,
      });

      bindEvents();
      updateStats();
      renderTopicsHub();
      renderStudyFilters();
    } catch (err) {
      document.getElementById("headerCountBadge").textContent = "載入失敗";
      document.getElementById("topicsGrid").innerHTML = `
        <div class="empty-card" style="grid-column:1/-1">
          <p class="empty-title">無法讀取字庫檔案 data/junior_2000.json</p>
          <p class="empty-desc">請透過本機靜態伺服器（例如 <code>python3 -m http.server</code>）或 GitHub Pages 開啟本網頁。（${escapeHtml(err.message)}）</p>
        </div>
      `;
    }
  }

  bootstrap();
})();

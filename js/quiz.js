/**
 * 國中 2000 單字漫畫館｜多題型非拼字測驗引擎
 * 支援 5 種單一題型＋綜合混考（全部為選擇題，不考拼字）：
 *  - en2zh:     英翻中辨義
 *  - zh2en:     中翻英選字
 *  - listening: 聽力辨字訓練（播音藏字，答後揭曉）
 *  - cloze:     情境克漏字（會考單題模擬，含變化形挖空）
 *  - secondary: 熟詞生義／延伸用法進階挑戰
 *  - mixed:     隨機混合英翻中、中翻英、聽力、克漏字
 */
(function () {
  const TYPE_LABELS = {
    mixed: "🎲 綜合混考",
    en2zh: "📝 英翻中辨義",
    zh2en: "🔤 中翻英選字",
    listening: "🎧 聽力辨字",
    cloze: "📖 情境克漏字",
    secondary: "💡 熟詞生義進階",
  };

  let ctx = null; // injected from app.js

  const quizCfg = {
    type: "mixed",
    scopeTier: "MOE2000",
    scopeTopic: "ALL",
    count: 10,
  };

  let runState = {
    questions: [],
    index: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    answered: false,
    finished: false,
    showClozeHint: false,
    wrongItems: [],
  };

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  /**
   * 嘗試從單字的英文例句中挖空目標單字（含常見複數／過去式／進行式變化）
   */
  function buildClozeSentence(item) {
    const candidates = [
      { en: item.commonQEn, zh: item.commonQZh },
      { en: item.commonAEn, zh: item.commonAZh },
      { en: item.qEn, zh: item.qZh },
    ].filter((c) => c.en && c.en.length > 12);

    const w = item.word.trim();
    const stem = w.length > 4 ? w.replace(/(e|y)$/, "") : w;
    const patterns = [
      new RegExp(`\\b${escapeRegex(w)}\\b`, "i"),
      new RegExp(`\\b${escapeRegex(w)}(?:s|es|ed|d|ing|er|est|ly)?\\b`, "i"),
    ];
    if (stem.length >= 4 && !w.includes(" ")) {
      patterns.push(new RegExp(`\\b${escapeRegex(stem)}(?:s|es|ies|ied|ed|ing|er|est)\\b`, "i"));
    }

    for (const c of candidates) {
      for (const re of patterns) {
        if (re.test(c.en)) {
          const blanked = c.en.replace(re, "___BLANK___");
          return { en: c.en, blanked, zh: c.zh || "" };
        }
      }
    }
    return null;
  }

  function hasValidSecondary(item) {
    return Boolean(item.secondary && item.secondary !== "無偏義" && item.secondary.length >= 2);
  }

  function getScopePool() {
    const all = ctx.getAllWords();
    let pool = all;

    if (quizCfg.scopeTier === "MOE2000") {
      pool = all.filter((w) => w.tier === "基礎 1200" || w.tier === "進階 800");
    } else if (quizCfg.scopeTier === "基礎 1200" || quizCfg.scopeTier === "進階 800" || quizCfg.scopeTier === "會考補充") {
      pool = all.filter((w) => w.tier === quizCfg.scopeTier);
    } else if (quizCfg.scopeTier === "PRACTICE") {
      pool = all.filter((w) => ctx.state.practice.has(w.id));
    } else if (quizCfg.scopeTier === "FAV") {
      pool = all.filter((w) => ctx.state.favs.has(w.id));
    } else if (quizCfg.scopeTier === "FILTER") {
      pool = ctx.getFilteredWords();
    }

    if (quizCfg.scopeTopic && quizCfg.scopeTopic !== "ALL") {
      pool = pool.filter((w) => w.topic === quizCfg.scopeTopic);
    }

    if (quizCfg.type === "secondary") {
      pool = pool.filter(hasValidSecondary);
    } else if (quizCfg.type === "cloze") {
      pool = pool.filter((w) => buildClozeSentence(w) !== null);
    }

    return pool;
  }

  function pickDistractors(target, pool, mode) {
    const all = ctx.getAllWords();
    const isValid = (w) => {
      if (w.id === target.id) return false;
      if (w.word.toLowerCase() === target.word.toLowerCase()) return false;
      if (mode === "secondary") return hasValidSecondary(w) && w.secondary !== target.secondary;
      if (mode === "en2zh" || mode === "listening") return w.meaning && w.meaning !== target.meaning;
      return true;
    };

    // 優先從同主題挑誘答選項，讓選項更有鑑別度
    const sameTopic = shuffle(pool.filter((w) => isValid(w) && w.topic === target.topic));
    const fromPool = shuffle(pool.filter((w) => isValid(w) && w.topic !== target.topic));
    const fallback = shuffle(all.filter(isValid));

    const chosen = [];
    const seenText = new Set([
      mode === "secondary" ? target.secondary : mode === "zh2en" || mode === "cloze" ? target.word.toLowerCase() : target.meaning,
    ]);

    for (const candidate of [...sameTopic, ...fromPool, ...fallback]) {
      const optText =
        mode === "secondary"
          ? candidate.secondary
          : mode === "zh2en" || mode === "cloze"
          ? candidate.word.toLowerCase()
          : candidate.meaning;
      if (seenText.has(optText)) continue;
      seenText.add(optText);
      chosen.push(candidate);
      if (chosen.length === 3) break;
    }
    return chosen;
  }

  function buildQuestion(target, pool, requestedType) {
    let qtype = requestedType;
    if (requestedType === "mixed") {
      const eligible = ["en2zh", "zh2en", "listening"];
      if (buildClozeSentence(target)) eligible.push("cloze");
      qtype = eligible[Math.floor(Math.random() * eligible.length)];
    }

    let clozeData = null;
    if (qtype === "cloze") {
      clozeData = buildClozeSentence(target);
      if (!clozeData) qtype = "en2zh";
    }
    if (qtype === "secondary" && !hasValidSecondary(target)) {
      qtype = "en2zh";
    }

    const distractors = pickDistractors(target, pool, qtype);
    const options = shuffle([target, ...distractors]).map((w) => {
      if (qtype === "zh2en" || qtype === "cloze") {
        return { id: w.id, text: w.word, sub: qtype === "zh2en" ? w.pos : "" };
      }
      if (qtype === "secondary") {
        return { id: w.id, text: w.secondary, sub: "" };
      }
      return { id: w.id, text: w.meaning, sub: "" };
    });

    return {
      target,
      qtype,
      clozeData,
      options,
      selectedId: null,
    };
  }

  function updatePoolInfo() {
    const infoEl = document.getElementById("quizPoolInfo");
    const btnStart = document.getElementById("btnStartQuiz");
    if (!infoEl || !btnStart) return;
    const pool = getScopePool();
    if (pool.length < 4) {
      infoEl.textContent = `目前範圍僅有 ${pool.length} 字（至少需 4 字才能出選擇題）`;
      btnStart.disabled = true;
    } else {
      const actual = Math.min(quizCfg.count, pool.length);
      infoEl.textContent = `符合題庫：${pool.length.toLocaleString()} 字（將抽出 ${actual} 題）`;
      btnStart.disabled = false;
    }
  }

  function startQuiz(customTargets = null) {
    const pool = customTargets || getScopePool();
    if (pool.length < 4 && !customTargets) {
      ctx.showToast("此範圍字數不足 4 字，請放寬分級或主題範圍！");
      return;
    }

    const targetList = customTargets
      ? shuffle(customTargets)
      : shuffle(pool).slice(0, Math.min(quizCfg.count, pool.length));

    const distractorPool = customTargets ? ctx.getAllWords() : pool;
    const questions = targetList.map((t) => buildQuestion(t, distractorPool, quizCfg.type));

    runState = {
      questions,
      index: 0,
      score: 0,
      combo: 0,
      maxCombo: 0,
      answered: false,
      finished: false,
      showClozeHint: false,
      wrongItems: [],
    };

    document.getElementById("quizSetupCard").classList.add("hidden");
    document.getElementById("quizRunnerCard").classList.remove("hidden");
    document.getElementById("quizModeBadge").textContent = TYPE_LABELS[quizCfg.type] || "測驗中";
    renderActiveQuestion();
  }

  function showSetupScreen() {
    window.AudioEngine.stopSpeech();
    document.getElementById("quizRunnerCard").classList.add("hidden");
    document.getElementById("quizSetupCard").classList.remove("hidden");
    updatePoolInfo();
  }

  function renderActiveQuestion() {
    const body = document.getElementById("quizBody");
    const scoreEl = document.getElementById("quizScore");
    const progEl = document.getElementById("quizProgress");
    const barEl = document.getElementById("quizProgressBar");
    const comboEl = document.getElementById("quizComboBadge");
    const { questions, index, score, combo, answered, finished } = runState;

    scoreEl.textContent = String(score);
    progEl.textContent = finished ? `${questions.length} / ${questions.length}` : `${index + 1} / ${questions.length}`;
    const pct = finished ? 100 : Math.round(((index + (answered ? 1 : 0)) / questions.length) * 100);
    barEl.style.width = `${pct}%`;

    if (combo >= 2 && !finished) {
      comboEl.textContent = `🔥 連對 ${combo} 題`;
      comboEl.classList.remove("hidden");
    } else {
      comboEl.classList.add("hidden");
    }

    if (finished) {
      renderSummary(body);
      return;
    }

    const q = questions[index];
    const t = q.target;
    const topicMeta = ctx.getTopicMeta(t.topic);
    const isTwoCol = q.qtype === "zh2en" || q.qtype === "cloze";

    let promptHtml = "";
    if (q.qtype === "en2zh") {
      promptHtml = `
        <span class="quiz-qtype-tag">📝 英翻中辨義 · ${escapeHtml(topicMeta.icon)} ${escapeHtml(topicMeta.name)}</span>
        <div class="quiz-word-hero">
          <h3 class="quiz-big-word">${escapeHtml(t.word)}</h3>
          <button id="btnQuizSpeak" type="button" class="comic-btn btn-primary-sm">🔊 聽發音</button>
        </div>
        <p class="quiz-sub-prompt">${escapeHtml(t.pos)} ${t.ipa ? `· ${escapeHtml(t.ipa)}` : ""}</p>
        <p class="quiz-sub-prompt">請問這個單字的中文意思是？</p>
      `;
    } else if (q.qtype === "zh2en") {
      promptHtml = `
        <span class="quiz-qtype-tag">🔤 中翻英選字 · ${escapeHtml(topicMeta.icon)} ${escapeHtml(topicMeta.name)}</span>
        <div class="quiz-word-hero">
          <h3 class="quiz-big-word" style="font-size:1.55rem">${escapeHtml(t.meaning)}</h3>
        </div>
        <p class="quiz-sub-prompt">詞性提示：<strong>${escapeHtml(t.pos)}</strong> · 請選出對應的英文單字</p>
      `;
    } else if (q.qtype === "listening") {
      promptHtml = `
        <span class="quiz-qtype-tag">🎧 會考聽力辨字 · ${escapeHtml(topicMeta.icon)} ${escapeHtml(topicMeta.name)}</span>
        <div class="listening-stage">
          <p class="quiz-sub-prompt" style="margin:0">請仔細聆聽發音，選出聽到的單字意思！</p>
          <div class="listening-btn-row">
            <button id="btnQuizSpeak" type="button" class="comic-btn btn-primary">🔊 再聽一次</button>
            <button id="btnQuizSpeakSlow" type="button" class="comic-btn btn-white-sm">🐢 慢速重聽</button>
          </div>
          ${answered ? `<p style="margin:4px 0 0;font-weight:900;font-size:1.15rem">揭曉：${escapeHtml(t.word)} <span class="ipa-text">${escapeHtml(t.ipa)}</span></p>` : ""}
        </div>
      `;
    } else if (q.qtype === "cloze") {
      const sentenceHtml = escapeHtml(q.clozeData.blanked).replace(
        "___BLANK___",
        answered
          ? `<span class="cloze-blank" style="color:var(--green);border-color:var(--green)">${escapeHtml(t.word)}</span>`
          : `<span class="cloze-blank">________</span>`
      );
      promptHtml = `
        <span class="quiz-qtype-tag">📖 情境克漏字（會考單題模擬）· ${escapeHtml(topicMeta.icon)} ${escapeHtml(topicMeta.name)}</span>
        <div class="cloze-sentence-box">
          <p class="cloze-en">${sentenceHtml}</p>
          ${runState.showClozeHint || answered ? `<p class="cloze-zh">💡 中文句意：${escapeHtml(q.clozeData.zh)}</p>` : ""}
        </div>
        ${!answered && !runState.showClozeHint && q.clozeData.zh ? `<button id="btnShowClozeHint" type="button" class="comic-btn btn-white-sm">💡 看中文提示</button>` : ""}
      `;
    } else if (q.qtype === "secondary") {
      promptHtml = `
        <span class="quiz-qtype-tag">💡 熟詞生義／進階用法 · ${escapeHtml(t.tier)}</span>
        <div class="quiz-word-hero">
          <h3 class="quiz-big-word">${escapeHtml(t.word)}</h3>
          <button id="btnQuizSpeak" type="button" class="comic-btn btn-primary-sm">🔊 聽發音</button>
        </div>
        <p class="quiz-sub-prompt">常見義：${escapeHtml(t.meaning)}</p>
        <p class="quiz-sub-prompt">請問這個單字的「進階用法／熟詞生義」是？</p>
      `;
    }

    const optionsHtml = q.options
      .map((opt, idx) => {
        let cls = "";
        if (answered) {
          if (opt.id === t.id) cls = "opt-correct";
          else if (opt.id === q.selectedId) cls = "opt-wrong";
          else cls = "opt-dim";
        }
        return `
          <button type="button" class="opt-btn ${cls}" data-opt-id="${escapeHtml(opt.id)}" ${answered ? "disabled" : ""}>
            <span class="opt-letter">${String.fromCharCode(65 + idx)}</span>
            <span>${escapeHtml(opt.text)}${opt.sub ? ` <small style="color:var(--muted);font-weight:700">(${escapeHtml(opt.sub)})</small>` : ""}</span>
          </button>
        `;
      })
      .join("");

    const feedbackHtml = answered
      ? `
        <div class="quiz-feedback">
          <img src="assets/chick-avatar.webp" alt="黃色小雞" class="avatar-img" width="44" height="44" />
          <div class="feedback-content">
            <p class="feedback-title">${
              q.selectedId === t.id
                ? "🎉 答對了！小雞給你一個讚！"
                : "😅 答錯囉！已自動收入「📌 需練習」錯題本："
            }</p>
            <p class="feedback-word-line">
              ${escapeHtml(t.word)} <span class="pos-tag">${escapeHtml(t.pos)}</span> ${escapeHtml(t.ipa)} — ${escapeHtml(t.meaning)}
            </p>
            ${t.commonQEn ? `<p class="feedback-dlg">🧑‍🎓 ${escapeHtml(t.commonQEn)}（${escapeHtml(t.commonQZh)}）</p>` : ""}
            ${t.commonAEn ? `<p class="feedback-dlg" style="color:var(--chick-deep);font-weight:700">🐥 ${escapeHtml(t.commonAEn)}（${escapeHtml(t.commonAZh)}）</p>` : ""}
          </div>
        </div>
        <div class="quiz-next-row">
          <button id="btnQuizNext" type="button" class="comic-btn btn-primary">
            ${index + 1 === questions.length ? "查看測驗總結 →" : "下一題 →"}
          </button>
        </div>
      `
      : "";

    body.innerHTML = `
      <div class="quiz-stage">
        <div class="quiz-prompt-box">${promptHtml}</div>
        <div class="options-list ${isTwoCol ? "two-col" : ""}">${optionsHtml}</div>
        ${feedbackHtml}
      </div>
    `;

    // Bind speak buttons
    const btnSpeak = document.getElementById("btnQuizSpeak");
    if (btnSpeak) {
      btnSpeak.addEventListener("click", (e) => {
        window.AudioEngine.speakText(t.word, { isWord: true, role: "owner", btn: e.currentTarget });
      });
    }
    const btnSlow = document.getElementById("btnQuizSpeakSlow");
    if (btnSlow) {
      btnSlow.addEventListener("click", (e) => {
        window.AudioEngine.speakText(t.word, { isWord: true, role: "owner", rate: 0.58, btn: e.currentTarget });
      });
    }
    const btnHint = document.getElementById("btnShowClozeHint");
    if (btnHint) {
      btnHint.addEventListener("click", () => {
        runState.showClozeHint = true;
        renderActiveQuestion();
      });
    }

    // Auto-play audio on listening question
    if (!answered && q.qtype === "listening") {
      setTimeout(() => {
        window.AudioEngine.speakText(t.word, { isWord: true, role: "owner" });
      }, 120);
    }

    if (!answered) {
      body.querySelectorAll("button[data-opt-id]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const chosen = btn.getAttribute("data-opt-id");
          q.selectedId = chosen;
          runState.answered = true;
          if (chosen === t.id) {
            runState.score += 1;
            runState.combo += 1;
            if (runState.combo > runState.maxCombo) runState.maxCombo = runState.combo;
            window.AudioEngine.speakText(t.word, { isWord: true, role: "owner" });
          } else {
            runState.combo = 0;
            runState.wrongItems.push(t);
            ctx.markPractice(t.id);
          }
          renderActiveQuestion();
        });
      });
    } else {
      document.getElementById("btnQuizNext").addEventListener("click", () => {
        if (runState.index + 1 >= questions.length) {
          runState.finished = true;
        } else {
          runState.index += 1;
          runState.answered = false;
          runState.showClozeHint = false;
        }
        renderActiveQuestion();
      });
    }
  }

  function renderSummary(body) {
    const { score, questions, maxCombo, wrongItems } = runState;
    const rate = Math.round((score / Math.max(1, questions.length)) * 100);
    const comment =
      rate >= 90
        ? "太神啦！這實力直接上會考英文 A++ 沒問題！"
        : rate >= 70
        ? "很穩喔！把下方答錯的幾個字再瞄兩眼就滿分了。"
        : "別灰心，小雞陪你把錯題重新刷一遍，保證記超牢！";

    const wrongHtml = wrongItems.length
      ? `
        <div class="wrong-review-box">
          <h4 class="wrong-review-title">📌 本輪答錯單字（${wrongItems.length} 字，已自動加入需練習清單）</h4>
          <div class="wrong-list">
            ${wrongItems
              .map(
                (w) => `
              <div class="wrong-item">
                <div>
                  <strong>${escapeHtml(w.word)}</strong>
                  <span class="pos-tag">${escapeHtml(w.pos)}</span>
                  <span class="ipa-text">${escapeHtml(w.ipa)}</span>
                  <div style="color:var(--ink-soft);margin-top:2px">${escapeHtml(w.meaning)}</div>
                </div>
                <button type="button" class="comic-btn btn-white-sm" data-review-speak="${escapeHtml(w.word)}">🔊 發音</button>
              </div>
            `
              )
              .join("")}
          </div>
        </div>
      `
      : "";

    body.innerHTML = `
      <div class="quiz-stage summary-box">
        <img src="assets/chick-avatar.webp" alt="黃色小雞" class="summary-avatar" width="88" height="88" />
        <h3 class="summary-score">測驗完成！得分 ${score} / ${questions.length}（${rate}%）</h3>
        <p class="summary-comment">最高連對 ${maxCombo} 題 · 🐥 小雞：「${comment}」</p>
        <div class="summary-actions">
          <button id="btnQuizAgain" type="button" class="comic-btn btn-primary">🔄 再測一次</button>
          ${wrongItems.length ? `<button id="btnQuizWrongOnly" type="button" class="comic-btn btn-accent-sm">📌 只重測這 ${wrongItems.length} 個錯題</button>` : ""}
          <button id="btnQuizSettings" type="button" class="comic-btn btn-white-sm">⚙️ 換題型／範圍</button>
          <button id="btnQuizToStudy" type="button" class="comic-btn btn-mint">📖 回字卡複習</button>
        </div>
        ${wrongHtml}
      </div>
    `;

    document.getElementById("btnQuizAgain").addEventListener("click", () => startQuiz());
    document.getElementById("btnQuizSettings").addEventListener("click", showSetupScreen);
    document.getElementById("btnQuizToStudy").addEventListener("click", () => ctx.switchMode("study"));
    const btnWrong = document.getElementById("btnQuizWrongOnly");
    if (btnWrong) {
      btnWrong.addEventListener("click", () => startQuiz(wrongItems.slice()));
    }
    body.querySelectorAll("button[data-review-speak]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AudioEngine.speakText(btn.getAttribute("data-review-speak"), { isWord: true, role: "owner", btn });
      });
    });
  }

  function populateTopicSelect() {
    const sel = document.getElementById("quizScopeTopic");
    if (!sel) return;
    const topics = ctx.getTopics();
    sel.innerHTML =
      `<option value="ALL">全部 12 大主題</option>` +
      topics.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.icon)} ${escapeHtml(t.name)}</option>`).join("");
    sel.value = quizCfg.scopeTopic;
  }

  function configureAndOpen(opts = {}) {
    if (opts.scopeTier) quizCfg.scopeTier = opts.scopeTier;
    if (opts.scopeTopic) quizCfg.scopeTopic = opts.scopeTopic;
    if (opts.type) quizCfg.type = opts.type;

    const tierSel = document.getElementById("quizScopeTier");
    const topicSel = document.getElementById("quizScopeTopic");
    if (tierSel) tierSel.value = quizCfg.scopeTier;
    if (topicSel) topicSel.value = quizCfg.scopeTopic;

    document.querySelectorAll(".quiz-type-card").forEach((c) => {
      c.classList.toggle("active", c.getAttribute("data-qtype") === quizCfg.type);
    });
    showSetupScreen();
  }

  function initQuizEngine(appContext) {
    ctx = appContext;
    populateTopicSelect();

    document.querySelectorAll(".quiz-type-card").forEach((card) => {
      card.addEventListener("click", () => {
        quizCfg.type = card.getAttribute("data-qtype");
        document.querySelectorAll(".quiz-type-card").forEach((c) => c.classList.toggle("active", c === card));
        updatePoolInfo();
      });
    });

    document.getElementById("quizScopeTier").addEventListener("change", (e) => {
      quizCfg.scopeTier = e.target.value;
      updatePoolInfo();
    });

    document.getElementById("quizScopeTopic").addEventListener("change", (e) => {
      quizCfg.scopeTopic = e.target.value;
      updatePoolInfo();
    });

    document.querySelectorAll(".count-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        quizCfg.count = parseInt(btn.getAttribute("data-qcount"), 10) || 10;
        document.querySelectorAll(".count-btn").forEach((b) => b.classList.toggle("active", b === btn));
        updatePoolInfo();
      });
    });

    document.getElementById("btnStartQuiz").addEventListener("click", () => startQuiz());
    document.getElementById("btnQuitQuiz").addEventListener("click", showSetupScreen);
    updatePoolInfo();
  }

  window.QuizEngine = {
    initQuizEngine,
    configureAndOpen,
    showSetupScreen,
    updatePoolInfo,
  };
})();

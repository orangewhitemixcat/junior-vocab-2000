/**
 * 國中 2000 單字漫畫館｜清亮語音模型引擎
 * - 預設（bright-tts）：統一採用瀏覽器最清亮高清晰女聲／自然人聲（Ana / Jenny / Aria / Emma / Google US / Samantha / Zoe）
 *   並微調清亮音高（預設 1.12，小雞 1.20）與慢速 0.75x，避免低沉或慢速 MP3 含糊感。
 * - 選用（dict-mp3）：單字優先播放 dictionaryapi.dev 真人美式發音 MP3，對話使用清亮語音模型。
 */
(function () {
  const STORAGE_VOICE_PREF = "jhVocab2000_voicePref_v3";
  const DEFAULT_RATE = 0.75;
  const DEFAULT_PITCH = 1.12;
  const DEFAULT_ENGINE = "bright-tts";

  const PRESETS = {
    bright: { pitch: 1.12, label: "☀️ 清亮活潑" },
    crisp: { pitch: 1.22, label: "✨ 超清亮高音" },
    standard: { pitch: 1.0, label: "🎙️ 標準原音" },
  };

  let speechQueueActive = false;
  let activeAudioEl = null;
  const dictAudioCache = new Map();
  let availableEnVoices = [];
  let voicePrefs = loadVoicePrefs();
  let toastFn = () => {};

  function defaultPrefs() {
    return {
      ownerURI: "",
      chickURI: "",
      rate: DEFAULT_RATE,
      pitch: DEFAULT_PITCH,
      engine: DEFAULT_ENGINE,
      preset: "bright",
    };
  }

  function loadVoicePrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_VOICE_PREF);
      return raw ? { ...defaultPrefs(), ...JSON.parse(raw) } : defaultPrefs();
    } catch {
      return defaultPrefs();
    }
  }

  function saveVoicePrefs() {
    try {
      localStorage.setItem(STORAGE_VOICE_PREF, JSON.stringify(voicePrefs));
    } catch {}
  }

  function stopSpeech() {
    try {
      if (activeAudioEl) {
        activeAudioEl.pause();
        activeAudioEl.currentTime = 0;
        activeAudioEl = null;
      }
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    } catch {}
    speechQueueActive = false;
  }

  async function fetchRealWordAudioUrl(word) {
    const clean = String(word || "").trim().toLowerCase();
    if (!clean || clean.includes(" ") || /[^a-z\-']/.test(clean)) return null;
    if (dictAudioCache.has(clean)) return dictAudioCache.get(clean);
    try {
      const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`);
      if (!res.ok) {
        dictAudioCache.set(clean, null);
        return null;
      }
      const data = await res.json();
      let bestUrl = null;
      if (Array.isArray(data)) {
        for (const entry of data) {
          for (const ph of entry.phonetics || []) {
            if (ph && ph.audio && ph.audio.startsWith("https://")) {
              if (ph.audio.includes("-us")) {
                bestUrl = ph.audio;
                break;
              }
              if (!bestUrl) bestUrl = ph.audio;
            }
          }
          if (bestUrl && bestUrl.includes("-us")) break;
        }
      }
      dictAudioCache.set(clean, bestUrl);
      return bestUrl;
    } catch {
      dictAudioCache.set(clean, null);
      return null;
    }
  }

  /**
   * 專為「清亮、清晰、不低沉」設計的語音模型評分
   */
  function scoreBrightVoice(v) {
    const name = (v.name || "").toLowerCase();
    const lang = (v.lang || "").toLowerCase();
    let score = 0;

    if (lang === "en-us") score += 45;
    else if (lang === "en-gb" || lang === "en-au" || lang === "en-ca") score += 30;
    else if (lang.startsWith("en-")) score += 20;

    // 高品質神經／自然引擎加權
    if (name.includes("natural")) score += 110;
    if (name.includes("neural") || name.includes("online")) score += 85;
    if (name.includes("premium") || name.includes("enhanced") || name.includes("siri")) score += 75;

    // 最清亮女聲／青春聲線（Edge / Chrome / Apple / Android）
    if (["ana", "jenny", "aria", "emma", "ava", "michelle"].some((k) => name.includes(k))) score += 65;
    if (name.includes("google us english")) score += 90;
    if (name.includes("google uk english female")) score += 80;
    if (["samantha", "zoe", "nicky", "allison", "karen", "tessa", "serena", "victoria", "zira"].some((k) => name.includes(k))) score += 55;
    if (["en-us-x-sfg", "en-us-x-tpf", "en-us-x-iob"].some((k) => name.includes(k))) score += 60;
    if (name.includes("female")) score += 35;

    // 低沉男聲或機械／搞怪聲線降權（仍保留於選單，但不會預設自動選中）
    if (["male", "david", "mark", "guy", "andrew", "daniel", "alex", "aaron", "brian", "george", "en-us-x-iol", "en-us-x-iom"].some((k) => name.includes(k))) {
      score -= 45;
    }
    if (["espeak", "compact", "fred", "albert", "ralph", "bruce", "junior", "whisper", "zarvox", "trinoids", "boing", "bells", "bubbles", "cellos", "bad news", "good news", "bahh", "deranged", "hysterical", "pipe organ"].some((k) => name.includes(k))) {
      score -= 120;
    }
    if (!v.localService) score += 12;
    return score;
  }

  function pickDefaultVoices(voices) {
    if (!voices.length) return { owner: null, chick: null };
    // 主聲線：最清亮標準美式女聲（如 Jenny / Aria / Google US English / Samantha / Zoe）
    const owner = voices[0];
    // 小雞聲線：優先挑更活潑年輕的清亮聲線（如 Ana / Emma / Ava / Google UK Female / Zoe）
    const livelyHints = ["ana", "emma", "ava", "zoe", "michelle", "aria", "nicky", "karen", "uk english female", "zira"];
    const chick =
      voices.find((v) => v.voiceURI !== owner.voiceURI && livelyHints.some((h) => v.name.toLowerCase().includes(h))) ||
      voices.find((v) => v.voiceURI !== owner.voiceURI && scoreBrightVoice(v) >= 40) ||
      owner;
    return { owner, chick };
  }

  function getRoleVoice(role) {
    if (!availableEnVoices.length) return null;
    const targetURI = role === "chick" ? voicePrefs.chickURI : voicePrefs.ownerURI;
    if (targetURI) {
      const found = availableEnVoices.find((v) => v.voiceURI === targetURI);
      if (found) return found;
    }
    const defaults = pickDefaultVoices(availableEnVoices);
    return role === "chick" ? defaults.chick : defaults.owner;
  }

  function getRolePitch(role, ownerVoice, chickVoice) {
    const base = Number(voicePrefs.pitch || DEFAULT_PITCH);
    if (role === "chick") {
      const bump = ownerVoice && chickVoice && ownerVoice.voiceURI === chickVoice.voiceURI ? 0.1 : 0.06;
      return Math.min(1.36, Number((base + bump).toFixed(2)));
    }
    return Math.max(0.85, Math.min(1.32, base));
  }

  function speakTextTTS(text, opts = {}) {
    if (!("speechSynthesis" in window)) {
      toastFn("目前瀏覽器不支援語音朗讀，建議使用 Chrome / Edge / Safari");
      return;
    }
    const role = opts.role || "owner";
    const ownerVoice = getRoleVoice("owner");
    const chickVoice = getRoleVoice("chick");
    const chosen = role === "chick" ? chickVoice : ownerVoice;

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = (chosen && chosen.lang) || opts.lang || "en-US";
    if (chosen) utter.voice = chosen;
    utter.rate = opts.rate || voicePrefs.rate || DEFAULT_RATE;
    utter.pitch = getRolePitch(role, ownerVoice, chickVoice);
    if (opts.btn) {
      opts.btn.classList.add("pulse-ring");
      utter.onend = () => opts.btn.classList.remove("pulse-ring");
      utter.onerror = () => opts.btn.classList.remove("pulse-ring");
    }
    window.speechSynthesis.speak(utter);
  }

  async function speakText(text, opts = {}) {
    if (!text || String(text).startsWith("（")) {
      toastFn("此句尚無英文內容可朗讀");
      return;
    }
    stopSpeech();
    const targetRate = opts.rate || voicePrefs.rate || DEFAULT_RATE;
    const isSingleWord = opts.isWord || (!String(text).includes(" ") && String(text).length < 28);

    // 只有當使用者主動切換至「字典真人錄音優先」時，單字才走外部 MP3；
    // 預設 bright-tts 直接使用最清亮的語音模型，單字與對話音色一致且清脆！
    if (isSingleWord && voicePrefs.engine === "dict-mp3") {
      if (opts.btn) opts.btn.classList.add("pulse-ring");
      const realUrl = await fetchRealWordAudioUrl(text);
      if (realUrl) {
        try {
          const audio = new Audio(realUrl);
          if ("preservesPitch" in audio) audio.preservesPitch = true;
          audio.playbackRate = Math.max(0.55, Math.min(1.2, targetRate));
          activeAudioEl = audio;
          audio.onended = () => {
            activeAudioEl = null;
            if (opts.btn) opts.btn.classList.remove("pulse-ring");
          };
          audio.onerror = () => {
            activeAudioEl = null;
            speakTextTTS(text, opts);
          };
          await audio.play();
          return;
        } catch {
          activeAudioEl = null;
        }
      }
      if (opts.btn) opts.btn.classList.remove("pulse-ring");
    }
    speakTextTTS(text, opts);
  }

  function speakDialogue(qText, aText, btn) {
    if (!qText && !aText) {
      toastFn("此字尚未補上漫畫對話");
      return;
    }
    if (!("speechSynthesis" in window)) {
      toastFn("目前瀏覽器不支援語音朗讀");
      return;
    }
    stopSpeech();
    speechQueueActive = true;
    if (btn) btn.classList.add("pulse-ring");

    const ownerVoice = getRoleVoice("owner");
    const chickVoice = getRoleVoice("chick");
    const rate = voicePrefs.rate || DEFAULT_RATE;
    const u1 = qText ? new SpeechSynthesisUtterance(qText) : null;
    const u2 = aText ? new SpeechSynthesisUtterance(aText) : null;

    if (u1) {
      u1.lang = (ownerVoice && ownerVoice.lang) || "en-US";
      if (ownerVoice) u1.voice = ownerVoice;
      u1.rate = rate;
      u1.pitch = getRolePitch("owner", ownerVoice, chickVoice);
    }
    if (u2) {
      u2.lang = (chickVoice && chickVoice.lang) || "en-US";
      if (chickVoice) u2.voice = chickVoice;
      u2.rate = rate;
      u2.pitch = getRolePitch("chick", ownerVoice, chickVoice);
    }

    const finish = () => {
      speechQueueActive = false;
      if (btn) btn.classList.remove("pulse-ring");
    };

    if (u1 && u2) {
      u1.onend = () => {
        if (!speechQueueActive) return;
        setTimeout(() => {
          if (speechQueueActive) window.speechSynthesis.speak(u2);
        }, 380);
      };
      u2.onend = finish;
      u2.onerror = finish;
      window.speechSynthesis.speak(u1);
    } else if (u1) {
      u1.onend = finish;
      u1.onerror = finish;
      window.speechSynthesis.speak(u1);
    } else if (u2) {
      u2.onend = finish;
      u2.onerror = finish;
      window.speechSynthesis.speak(u2);
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function syncVoiceControlsUI() {
    document.querySelectorAll("#voiceEngineRow [data-vengine]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-vengine") === voicePrefs.engine);
    });
    document.querySelectorAll("#voicePresetRow [data-vpreset]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-vpreset") === voicePrefs.preset);
    });
    const pitchInput = document.getElementById("voicePitchRange");
    const pitchLabel = document.getElementById("voicePitchLabel");
    if (pitchInput && pitchLabel) {
      const p = Number(voicePrefs.pitch || DEFAULT_PITCH);
      pitchInput.value = String(p);
      pitchLabel.textContent = p.toFixed(2);
    }
    const rateInput = document.getElementById("voiceRateRange");
    const rateLabel = document.getElementById("voiceRateLabel");
    if (rateInput && rateLabel) {
      const r = Number(voicePrefs.rate || DEFAULT_RATE);
      rateInput.value = String(r);
      rateLabel.textContent = `${r.toFixed(2)}x`;
    }
  }

  function refreshVoiceList() {
    if (!("speechSynthesis" in window)) return;
    const raw = window.speechSynthesis.getVoices() || [];
    availableEnVoices = raw
      .filter((v) => (v.lang || "").toLowerCase().startsWith("en"))
      .sort((a, b) => scoreBrightVoice(b) - scoreBrightVoice(a));

    const note = document.getElementById("voiceCountNote");
    const ownerSel = document.getElementById("voiceOwnerSelect");
    const chickSel = document.getElementById("voiceChickSelect");
    if (!ownerSel || !chickSel) return;

    syncVoiceControlsUI();

    if (!availableEnVoices.length) {
      if (note) note.textContent = "目前未偵測到英文語音，將使用系統預設發音。";
      ownerSel.innerHTML = '<option value="">系統預設英文語音</option>';
      chickSel.innerHTML = '<option value="">系統預設英文語音</option>';
      return;
    }

    const defaults = pickDefaultVoices(availableEnVoices);
    if (!voicePrefs.ownerURI && defaults.owner) voicePrefs.ownerURI = defaults.owner.voiceURI;
    if (!voicePrefs.chickURI && defaults.chick) voicePrefs.chickURI = defaults.chick.voiceURI;

    const optionsHtml = availableEnVoices
      .map((v) => {
        const s = scoreBrightVoice(v);
        const tag = s >= 140 ? " ★清亮推薦" : s >= 90 ? " ·清晰" : "";
        return `<option value="${escapeHtml(v.voiceURI)}">${escapeHtml(v.name)} (${escapeHtml(v.lang)})${tag}</option>`;
      })
      .join("");

    ownerSel.innerHTML = optionsHtml;
    chickSel.innerHTML = optionsHtml;
    ownerSel.value = voicePrefs.ownerURI || (defaults.owner ? defaults.owner.voiceURI : "");
    chickSel.value = voicePrefs.chickURI || (defaults.chick ? defaults.chick.voiceURI : "");

    if (note) note.textContent = `已偵測 ${availableEnVoices.length} 個英文聲線（已優先排入清亮聲線）`;
  }

  function initAudioUI(onToast) {
    toastFn = onToast || (() => {});
    if ("speechSynthesis" in window) {
      refreshVoiceList();
      if ("onvoiceschanged" in window.speechSynthesis) {
        window.speechSynthesis.onvoiceschanged = refreshVoiceList;
      }
    }
    syncVoiceControlsUI();

    const modal = document.getElementById("voiceModal");
    document.getElementById("btnOpenVoice").addEventListener("click", () => {
      refreshVoiceList();
      modal.classList.remove("hidden");
    });
    document.getElementById("btnCloseVoice").addEventListener("click", () => modal.classList.add("hidden"));
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.classList.add("hidden");
    });

    document.getElementById("voiceEngineRow").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-vengine]");
      if (!btn) return;
      voicePrefs.engine = btn.getAttribute("data-vengine");
      saveVoicePrefs();
      syncVoiceControlsUI();
      toastFn(voicePrefs.engine === "bright-tts" ? "已切換為清亮語音模型 ✨" : "已切換為字典真人錄音優先 📖");
    });

    document.getElementById("voicePresetRow").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-vpreset]");
      if (!btn) return;
      const key = btn.getAttribute("data-vpreset");
      const preset = PRESETS[key];
      if (!preset) return;
      voicePrefs.preset = key;
      voicePrefs.pitch = preset.pitch;
      saveVoicePrefs();
      syncVoiceControlsUI();
      speakText("Good morning! Let's practice clear English together!", { role: "owner" });
    });

    document.getElementById("voiceOwnerSelect").addEventListener("change", (e) => {
      voicePrefs.ownerURI = e.target.value;
      saveVoicePrefs();
    });
    document.getElementById("voiceChickSelect").addEventListener("change", (e) => {
      voicePrefs.chickURI = e.target.value;
      saveVoicePrefs();
    });
    document.getElementById("voicePitchRange").addEventListener("input", (e) => {
      voicePrefs.pitch = parseFloat(e.target.value) || DEFAULT_PITCH;
      voicePrefs.preset = "";
      saveVoicePrefs();
      syncVoiceControlsUI();
    });
    document.getElementById("voiceRateRange").addEventListener("input", (e) => {
      voicePrefs.rate = parseFloat(e.target.value) || DEFAULT_RATE;
      saveVoicePrefs();
      syncVoiceControlsUI();
    });
    document.getElementById("btnTestOwnerVoice").addEventListener("click", (e) => {
      speakText("Apple. Are you ready to review junior high English vocabulary?", { role: "owner", btn: e.currentTarget });
    });
    document.getElementById("btnTestChickVoice").addEventListener("click", (e) => {
      speakText("Yes! Bright, clear, and easy to follow!", { role: "chick", btn: e.currentTarget });
    });
    document.getElementById("btnResetVoice").addEventListener("click", () => {
      voicePrefs = defaultPrefs();
      saveVoicePrefs();
      refreshVoiceList();
      toastFn("已重設為最清亮女聲模型（清亮度 1.12 · 語速 0.75x）！");
    });
  }

  window.AudioEngine = {
    initAudioUI,
    speakText,
    speakDialogue,
    stopSpeech,
  };
})();

/**
 * 國中 2000 單字漫畫館｜雙層擬真語音引擎
 * - 單字：優先呼叫 dictionaryapi.dev 取得真人美式發音 MP3（自動快取）
 * - 例句／對話與備援：使用 Web Speech API 並依 Natural / Neural 權重挑選雙角色聲線
 */
(function () {
  const STORAGE_VOICE_PREF = "jhVocab2000_voicePref_v2";
  const DEFAULT_RATE = 0.75;

  let speechQueueActive = false;
  let activeAudioEl = null;
  const dictAudioCache = new Map();
  let availableEnVoices = [];
  let voicePrefs = loadVoicePrefs();
  let toastFn = () => {};

  function loadVoicePrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_VOICE_PREF);
      return raw ? JSON.parse(raw) : { ownerURI: "", chickURI: "", rate: DEFAULT_RATE };
    } catch {
      return { ownerURI: "", chickURI: "", rate: DEFAULT_RATE };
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

  function scoreVoice(v) {
    const name = (v.name || "").toLowerCase();
    const lang = (v.lang || "").toLowerCase();
    let score = 0;
    if (lang === "en-us") score += 40;
    else if (lang.startsWith("en-")) score += 25;
    if (name.includes("natural")) score += 100;
    if (name.includes("neural") || name.includes("online")) score += 80;
    if (name.includes("enhanced") || name.includes("premium") || name.includes("siri")) score += 70;
    if (name.includes("google us english")) score += 60;
    if (name.includes("google uk english")) score += 50;
    if (["aria", "jenny", "guy", "andrew", "ava"].some((k) => name.includes(k))) score += 35;
    if (["samantha", "zoe", "evan", "daniel", "karen"].some((k) => name.includes(k))) score += 30;
    if (name.includes("espeak") || name.includes("compact")) score -= 40;
    if (!v.localService) score += 10;
    return score;
  }

  function pickDefaultVoices(voices) {
    if (!voices.length) return { owner: null, chick: null };
    const maleHints = ["guy", "andrew", "brian", "male", "daniel", "evan", "aaron", "alex", "david", "mark"];
    const femaleHints = ["aria", "jenny", "ava", "emma", "female", "samantha", "zoe", "karen", "victoria", "zira"];
    const owner = voices.find((v) => maleHints.some((h) => v.name.toLowerCase().includes(h))) || voices[0];
    const chick =
      voices.find((v) => v.voiceURI !== owner.voiceURI && femaleHints.some((h) => v.name.toLowerCase().includes(h))) ||
      voices.find((v) => v.voiceURI !== owner.voiceURI) ||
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

  function speakTextFallbackTTS(text, opts = {}) {
    if (!("speechSynthesis" in window)) {
      toastFn("目前瀏覽器不支援語音朗讀，建議使用 Chrome / Edge / Safari");
      return;
    }
    const role = opts.role || "owner";
    const chosen = getRoleVoice(role);
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = (chosen && chosen.lang) || opts.lang || "en-US";
    if (chosen) utter.voice = chosen;
    utter.rate = opts.rate || voicePrefs.rate || DEFAULT_RATE;
    utter.pitch = 1.0;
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
    if (isSingleWord) {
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
            speakTextFallbackTTS(text, opts);
          };
          await audio.play();
          return;
        } catch {
          activeAudioEl = null;
        }
      }
      if (opts.btn) opts.btn.classList.remove("pulse-ring");
    }
    speakTextFallbackTTS(text, opts);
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
      u1.pitch = 1.0;
    }
    if (u2) {
      u2.lang = (chickVoice && chickVoice.lang) || "en-US";
      if (chickVoice) u2.voice = chickVoice;
      u2.rate = rate;
      u2.pitch = ownerVoice && chickVoice && ownerVoice.voiceURI === chickVoice.voiceURI ? 1.06 : 1.0;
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

  function refreshVoiceList() {
    if (!("speechSynthesis" in window)) return;
    const raw = window.speechSynthesis.getVoices() || [];
    availableEnVoices = raw
      .filter((v) => (v.lang || "").toLowerCase().startsWith("en"))
      .sort((a, b) => scoreVoice(b) - scoreVoice(a));

    const note = document.getElementById("voiceCountNote");
    const ownerSel = document.getElementById("voiceOwnerSelect");
    const chickSel = document.getElementById("voiceChickSelect");
    if (!ownerSel || !chickSel) return;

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
        const tag = scoreVoice(v) >= 100 ? " ★自然人聲" : scoreVoice(v) >= 70 ? " ·高品質" : "";
        return `<option value="${escapeHtml(v.voiceURI)}">${escapeHtml(v.name)} (${escapeHtml(v.lang)})${tag}</option>`;
      })
      .join("");

    ownerSel.innerHTML = optionsHtml;
    chickSel.innerHTML = optionsHtml;
    ownerSel.value = voicePrefs.ownerURI || (defaults.owner ? defaults.owner.voiceURI : "");
    chickSel.value = voicePrefs.chickURI || (defaults.chick ? defaults.chick.voiceURI : "");

    const rateInput = document.getElementById("voiceRateRange");
    const rateLabel = document.getElementById("voiceRateLabel");
    if (rateInput && rateLabel) {
      const r = Number(voicePrefs.rate || DEFAULT_RATE);
      rateInput.value = String(r);
      rateLabel.textContent = `${r.toFixed(2)}x`;
    }
    if (note) note.textContent = `已偵測 ${availableEnVoices.length} 個英文語音`;
  }

  function initAudioUI(onToast) {
    toastFn = onToast || (() => {});
    if ("speechSynthesis" in window) {
      refreshVoiceList();
      if ("onvoiceschanged" in window.speechSynthesis) {
        window.speechSynthesis.onvoiceschanged = refreshVoiceList;
      }
    }

    const modal = document.getElementById("voiceModal");
    document.getElementById("btnOpenVoice").addEventListener("click", () => {
      refreshVoiceList();
      modal.classList.remove("hidden");
    });
    document.getElementById("btnCloseVoice").addEventListener("click", () => modal.classList.add("hidden"));
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.classList.add("hidden");
    });

    document.getElementById("voiceOwnerSelect").addEventListener("change", (e) => {
      voicePrefs.ownerURI = e.target.value;
      saveVoicePrefs();
    });
    document.getElementById("voiceChickSelect").addEventListener("change", (e) => {
      voicePrefs.chickURI = e.target.value;
      saveVoicePrefs();
    });
    document.getElementById("voiceRateRange").addEventListener("input", (e) => {
      voicePrefs.rate = parseFloat(e.target.value) || DEFAULT_RATE;
      document.getElementById("voiceRateLabel").textContent = `${voicePrefs.rate.toFixed(2)}x`;
      saveVoicePrefs();
    });
    document.getElementById("btnTestOwnerVoice").addEventListener("click", (e) => {
      speakText("Are you ready to review junior high English vocabulary?", { role: "owner", btn: e.currentTarget });
    });
    document.getElementById("btnTestChickVoice").addEventListener("click", (e) => {
      speakText("Only if there are snacks waiting after this quiz!", { role: "chick", btn: e.currentTarget });
    });
    document.getElementById("btnResetVoice").addEventListener("click", () => {
      voicePrefs = { ownerURI: "", chickURI: "", rate: DEFAULT_RATE };
      saveVoicePrefs();
      refreshVoiceList();
      toastFn("已重設為 0.75x 慢速清晰自然英文聲線！");
    });
  }

  window.AudioEngine = {
    initAudioUI,
    speakText,
    speakDialogue,
    stopSpeech,
  };
})();

// 일본어 발음 듣기(Web Speech API) 및 포인팅 카드 확대 도우미
document.addEventListener("DOMContentLoaded", () => {
  const hasSpeech = "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
  let speechRate = 0.95;
  let activeBtn = null;

  // <ruby>의 <rt>/<rp>를 제외한 순수 일본어 텍스트 추출
  function extractSpeakableText(el) {
    const clone = el.cloneNode(true);
    clone.querySelectorAll("rt, rp, button, .jp-tts-btn").forEach((node) => node.remove());
    return (clone.textContent || "").replace(/\s+/g, " ").trim();
  }

  function hasJapanese(text) {
    return /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/.test(text);
  }

  function pickJapaneseVoice() {
    if (!hasSpeech) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    return (
      voices.find((v) => v.lang && v.lang.toLowerCase() === "ja-jp") ||
      voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("ja")) ||
      null
    );
  }

  function speakJapanese(text, btn) {
    if (!hasSpeech || !text) return;
    window.speechSynthesis.cancel();
    if (activeBtn) {
      activeBtn.classList.remove("is-speaking");
      activeBtn = null;
    }

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "ja-JP";
    utter.rate = speechRate;
    const voice = pickJapaneseVoice();
    if (voice) utter.voice = voice;

    if (btn) {
      activeBtn = btn;
      btn.classList.add("is-speaking");
      utter.onend = () => {
        btn.classList.remove("is-speaking");
        if (activeBtn === btn) activeBtn = null;
      };
      utter.onerror = () => {
        btn.classList.remove("is-speaking");
        if (activeBtn === btn) activeBtn = null;
      };
    }

    window.speechSynthesis.speak(utter);
  }

  function createTtsButton(targetEl, label) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "jp-tts-btn";
    btn.title = "일본어 발음 듣기";
    btn.setAttribute("aria-label", "일본어 발음 듣기");
    btn.textContent = label || "🔊";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = extractSpeakableText(targetEl);
      speakJapanese(text, btn);
    });
    return btn;
  }

  // 모바일 가로 스크롤용 래퍼 적용
  document.querySelectorAll("main table").forEach((table) => {
    if (table.parentElement && !table.parentElement.classList.contains("jp-table-wrap")) {
      const wrap = document.createElement("div");
      wrap.className = "jp-table-wrap";
      table.parentNode.insertBefore(wrap, table);
      wrap.appendChild(table);
    }
  });

  // 발음 버튼을 붙일 대상 자동 탐색
  let ttsTargetCount = 0;

  if (hasSpeech) {
    // 1) 명시적 .jp-text 요소
    document.querySelectorAll("main .jp-text").forEach((el) => {
      const text = extractSpeakableText(el);
      if (!hasJapanese(text)) return;
      el.insertAdjacentElement("afterend", createTtsButton(el));
      ttsTargetCount += 1;
    });

    // 2) 회화 표의 일본어 열 (헤더에 '일본어' 또는 '표현'이 포함된 열)
    document.querySelectorAll("main table").forEach((table) => {
      const headers = Array.from(table.querySelectorAll("thead th")).map((th) =>
        (th.textContent || "").trim()
      );
      const jpColIndices = [];
      headers.forEach((h, idx) => {
        if (h.includes("일본어") || h.includes("표현") || h.includes("예상 답변") || h.includes("표지판")) {
          jpColIndices.push(idx);
        }
      });
      if (jpColIndices.length === 0) return;

      table.querySelectorAll("tbody tr").forEach((tr) => {
        const cells = tr.querySelectorAll("td");
        jpColIndices.forEach((colIdx) => {
          const td = cells[colIdx];
          if (!td || td.querySelector(".jp-tts-btn")) return;
          const text = extractSpeakableText(td);
          if (!hasJapanese(text)) return;
          td.appendChild(createTtsButton(td));
          ttsTargetCount += 1;
        });
      });
    });
  }

  // 3) 포인팅 카드: 듣기 버튼 + 크게 보기 모달 버튼
  document.querySelectorAll("main .pointing-card").forEach((card) => {
    const jpBig = card.querySelector(".jp-big");
    if (!jpBig) return;

    const actions = document.createElement("div");
    actions.className = "card-actions";

    if (hasSpeech) {
      const listenBtn = document.createElement("button");
      listenBtn.type = "button";
      listenBtn.className = "card-btn";
      listenBtn.textContent = "🔊 일본어 듣기";
      listenBtn.addEventListener("click", () => {
        speakJapanese(extractSpeakableText(jpBig), listenBtn);
      });
      actions.appendChild(listenBtn);
      ttsTargetCount += 1;
    }

    const zoomBtn = document.createElement("button");
    zoomBtn.type = "button";
    zoomBtn.className = "card-btn";
    zoomBtn.textContent = "🔍 화면 크게 보기 (보여주기용)";
    zoomBtn.addEventListener("click", () => {
      openPointingModal(card);
    });
    actions.appendChild(zoomBtn);

    card.appendChild(actions);
  });

  function openPointingModal(card) {
    const existing = document.querySelector(".pointing-modal-backdrop");
    if (existing) existing.remove();

    const backdrop = document.createElement("div");
    backdrop.className = "pointing-modal-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");

    const modal = document.createElement("div");
    modal.className = "pointing-modal";

    const label = card.querySelector(".card-label");
    if (label) {
      const tag = document.createElement("div");
      tag.style.fontSize = "0.9rem";
      tag.style.fontWeight = "700";
      tag.style.color = "#9a3412";
      tag.textContent = label.textContent;
      modal.appendChild(tag);
    }

    const jpBig = card.querySelector(".jp-big");
    if (jpBig) {
      const jpClone = jpBig.cloneNode(true);
      modal.appendChild(jpClone);
    }

    card.querySelectorAll(".kr-sub").forEach((sub) => {
      modal.appendChild(sub.cloneNode(true));
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "pointing-modal-close";
    closeBtn.textContent = "닫기 (閉じる)";
    closeBtn.addEventListener("click", () => backdrop.remove());
    modal.appendChild(closeBtn);

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.remove();
    });
    document.addEventListener(
      "keydown",
      function onEsc(e) {
        if (e.key === "Escape") {
          backdrop.remove();
          document.removeEventListener("keydown", onEsc);
        }
      }
    );

    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
  }

  // 페이지에 일본어 듣기 대상이 있을 때 상단에 속도 조절 툴바 추가
  if (hasSpeech && ttsTargetCount > 0) {
    const mainH1 = document.querySelector("main h1");
    if (mainH1) {
      const bar = document.createElement("div");
      bar.className = "jp-tts-toolbar";
      bar.innerHTML =
        '<span>🔊 일본어 발음 속도:</span>' +
        '<button type="button" data-rate="0.75">천천히 (0.75x)</button>' +
        '<button type="button" data-rate="0.95" class="is-active">보통 (0.95x)</button>' +
        '<button type="button" data-rate="1.1">빠르게 (1.1x)</button>' +
        '<button type="button" data-stop="1">⏹ 정지</button>';

      bar.addEventListener("click", (e) => {
        const btn = e.target.closest("button");
        if (!btn) return;
        if (btn.dataset.stop) {
          window.speechSynthesis.cancel();
          if (activeBtn) {
            activeBtn.classList.remove("is-speaking");
            activeBtn = null;
          }
          return;
        }
        const rate = parseFloat(btn.dataset.rate);
        if (!Number.isNaN(rate)) {
          speechRate = rate;
          bar.querySelectorAll("button[data-rate]").forEach((b) => {
            b.classList.toggle("is-active", b === btn);
          });
        }
      });

      mainH1.insertAdjacentElement("afterend", bar);
    }
  }
});

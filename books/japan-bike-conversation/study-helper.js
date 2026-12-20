// 일본어 회화 학습 도우미
// - 후리가나: 원고의 `漢字《かんじ》`(또는 `｜기준《읽기》`)를 <ruby>로 바꾸고 ON/OFF 한다.
// - 학습 블록: <div class="dlg">(화자 | 일본어 | 한국어), <div class="ex">·<div class="ex drill">(일본어 | 한국어)
// - 가리기: 일본어 가리기 / 한국어 가리기, 가려진 문장은 눌러서 하나씩 확인한다.
// - 듣기: Web Speech API(ja-JP), 속도 0.75x / 0.95x / 1.15x, 대화 전체 재생과 섀도잉(문장마다 멈춤)
// - 퀴즈: <div class="quiz">(Q/L/O/O*/E 줄), <div class="quiz order">(Q/A/E 줄, A는 " / "로 조각을 나눈다)
(function () {
  "use strict";

  var STORE_KEY = "jbc-study-settings";
  var DEFAULTS = { furigana: true, mask: "none", rate: 0.95 };
  var RATES = [0.75, 0.95, 1.15];
  var settings = loadSettings();

  var KANJI = "[\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF\\u3005\\u3006\\u30F5\\u30F6]";
  var RUBY_SRC = "(?:\\uFF5C([^\\uFF5C\\u300A\\u300B]+)|(" + KANJI + "+))\\u300A([^\\u300A\\u300B]+)\\u300B";

  var HANGUL = /[\uAC00-\uD7A3]/;

  function rubyRe() {
    return new RegExp(RUBY_SRC, "g");
  }

  function loadSettings() {
    var s = {};
    try {
      s = JSON.parse(window.localStorage.getItem(STORE_KEY) || "{}") || {};
    } catch (e) {
      s = {};
    }
    var out = {};
    Object.keys(DEFAULTS).forEach(function (k) {
      out[k] = Object.prototype.hasOwnProperty.call(s, k) ? s[k] : DEFAULTS[k];
    });
    if (["none", "jp", "ko"].indexOf(out.mask) < 0) out.mask = "none";
    if (RATES.indexOf(out.rate) < 0) out.rate = DEFAULTS.rate;
    out.furigana = out.furigana !== false;
    return out;
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(settings));
    } catch (e) {
      /* 저장소를 못 쓰는 환경이면 이번 페이지에만 적용한다 */
    }
  }

  // ---------- 후리가나 ----------
  // 읽기용 텍스트: 루비는 읽기(가나)로 바꾸고, 한글이 든 괄호 설명과 남은 한글은 뺀다.
  function speechText(src) {
    return src.replace(rubyRe(), function (m, explicitBase, kanjiBase, reading) {
      return reading;
    }).replace(/[(（][^()（）]*[\uAC00-\uD7A3][^()（）]*[)）]/g, " ")
      .replace(/[\uAC00-\uD7A3]+/g, " ")
      .replace(/\s+/g, " ").trim();
  }

  function plainText(src) {
    return src.replace(rubyRe(), function (m, explicitBase, kanjiBase) {
      return explicitBase || kanjiBase;
    });
  }

  function rubyFragment(src) {
    var frag = document.createDocumentFragment();
    var re = rubyRe();
    var last = 0;
    var m;
    while ((m = re.exec(src)) !== null) {
      if (m.index > last) frag.appendChild(document.createTextNode(src.slice(last, m.index)));
      var ruby = document.createElement("ruby");
      ruby.appendChild(document.createTextNode(m[1] || m[2]));
      var rp1 = document.createElement("rp");
      rp1.textContent = "(";
      var rt = document.createElement("rt");
      rt.textContent = m[3];
      var rp2 = document.createElement("rp");
      rp2.textContent = ")";
      ruby.appendChild(rp1);
      ruby.appendChild(rt);
      ruby.appendChild(rp2);
      frag.appendChild(ruby);
      last = re.lastIndex;
    }
    if (last < src.length) frag.appendChild(document.createTextNode(src.slice(last)));
    return frag;
  }

  function convertRubyIn(root) {
    var skip = "PRE,CODE,SCRIPT,STYLE,TEXTAREA,RUBY,RT".split(",");
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (node.nodeValue.indexOf("\u300A") < 0) return NodeFilter.FILTER_REJECT;
        for (var p = node.parentNode; p && p !== root; p = p.parentNode) {
          if (skip.indexOf(p.nodeName) >= 0) return NodeFilter.FILTER_REJECT;
          if (p.classList && p.classList.contains("mermaid")) return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      if (!rubyRe().test(node.nodeValue)) return;
      node.parentNode.replaceChild(rubyFragment(node.nodeValue), node);
    });
  }

  // ---------- 음성 ----------
  var hasSpeech = "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance !== "undefined";
  var playToken = 0;
  var speakingEls = [];

  function jaVoice() {
    if (!hasSpeech) return null;
    var voices = window.speechSynthesis.getVoices() || [];
    for (var i = 0; i < voices.length; i++) {
      if (voices[i].lang && voices[i].lang.toLowerCase().replace("_", "-") === "ja-jp") return voices[i];
    }
    for (var j = 0; j < voices.length; j++) {
      if (voices[j].lang && voices[j].lang.toLowerCase().indexOf("ja") === 0) return voices[j];
    }
    return null;
  }

  function clearSpeaking() {
    speakingEls.forEach(function (el) {
      el.classList.remove("is-speaking");
    });
    speakingEls = [];
  }

  function stopAll() {
    playToken += 1;
    if (hasSpeech) window.speechSynthesis.cancel();
    clearSpeaking();
  }

  // text를 읽고 끝나면 done(true), 중간에 멈추면 done(false)
  function speak(text, els, done) {
    if (!hasSpeech || !text) {
      if (done) done(false);
      return;
    }
    var token = playToken;
    var u = new window.SpeechSynthesisUtterance(text);
    u.lang = "ja-JP";
    u.rate = settings.rate;
    var v = jaVoice();
    if (v) u.voice = v;
    (els || []).forEach(function (el) {
      el.classList.add("is-speaking");
      speakingEls.push(el);
    });
    var finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      (els || []).forEach(function (el) {
        el.classList.remove("is-speaking");
      });
      if (done) done(token === playToken);
    }
    u.onend = finish;
    u.onerror = finish;
    window.speechSynthesis.speak(u);
  }

  function speakOne(text, els) {
    stopAll();
    speak(text, els, null);
  }

  // 여러 문장을 차례로 읽는다. shadow면 문장마다 따라 말할 시간만큼 멈춘다.
  function playSequence(units, shadow, onFinish) {
    stopAll();
    var token = playToken;
    var i = 0;
    function next() {
      if (token !== playToken) return;
      if (i >= units.length) {
        if (onFinish) onFinish();
        return;
      }
      var unit = units[i];
      i += 1;
      var text = unit.getAttribute("data-speech");
      unit.scrollIntoView({ block: "nearest", behavior: "smooth" });
      speak(text, [unit], function (ok) {
        if (!ok || token !== playToken) return;
        var gap = shadow ? Math.max(1500, Math.round((text.length * 190) / settings.rate) + 600) : 450;
        if (shadow) {
          unit.classList.add("is-shadowing");
          speakingEls.push(unit);
        }
        window.setTimeout(function () {
          unit.classList.remove("is-shadowing");
          next();
        }, gap);
      });
    }
    next();
  }

  function ttsButton(getText, getEls, label) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "st-tts";
    btn.textContent = label || "\uD83D\uDD0A";
    btn.title = "일본어 듣기";
    btn.setAttribute("aria-label", "일본어 듣기");
    if (!hasSpeech) {
      btn.disabled = true;
      btn.title = "이 브라우저는 음성 합성을 지원하지 않습니다";
    }
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      speakOne(getText(), getEls ? getEls() : [btn]);
    });
    return btn;
  }

  // ---------- 학습 단위(문장) ----------
  function makeUnit(who, jpSrc, koSrc) {
    var unit = document.createElement("div");
    unit.className = "st-unit";
    unit.setAttribute("data-speech", speechText(jpSrc));
    if (who) {
      var w = document.createElement("div");
      w.className = "st-who";
      w.textContent = who;
      unit.appendChild(w);
      if (/^(나|나\(|私)/.test(who)) unit.classList.add("is-me");
    }
    var body = document.createElement("div");
    body.className = "st-body";
    var jp = document.createElement("div");
    jp.className = "jp st-mask";
    jp.lang = "ja";
    jp.appendChild(rubyFragment(jpSrc));
    body.appendChild(jp);
    if (koSrc) {
      var ko = document.createElement("div");
      ko.className = "ko st-mask";
      ko.textContent = koSrc;
      body.appendChild(ko);
    }
    unit.appendChild(body);
    unit.appendChild(ttsButton(function () {
      return unit.getAttribute("data-speech");
    }, function () {
      return [unit];
    }));
    return unit;
  }

  function blockLines(el) {
    return (el.textContent || "")
      .split(/\r?\n/)
      .map(function (l) {
        return l.trim();
      })
      .filter(function (l) {
        return l.length > 0;
      });
  }

  function buildStudyBlock(el) {
    var isDialog = el.classList.contains("dlg");
    var isDrill = el.classList.contains("drill");
    var lines = blockLines(el);
    var title = el.getAttribute("data-title");
    el.textContent = "";
    el.classList.add("st-block");
    var units = [];

    var head = document.createElement("div");
    head.className = "st-block-head";
    var label = document.createElement("span");
    label.className = "st-block-label";
    label.textContent = title || (isDialog ? "롤플레이" : isDrill ? "치환 드릴" : "예문");
    head.appendChild(label);
    el.appendChild(head);

    lines.forEach(function (line) {
      var parts = line.split("|").map(function (p) {
        return p.trim();
      });
      var unit;
      // 일본어와 한국어 칸 순서가 바뀌어 있으면(한국어가 앞) 바로잡는다.
      var j = isDialog ? 1 : 0;
      if (parts.length >= j + 2 && HANGUL.test(parts[j]) && !HANGUL.test(parts[j + 1])) {
        var tmp = parts[j];
        parts[j] = parts[j + 1];
        parts[j + 1] = tmp;
      }
      if (isDialog && parts.length >= 3) {
        unit = makeUnit(parts[0], parts[1], parts.slice(2).join(" | "));
      } else if (parts.length >= 2) {
        unit = makeUnit(null, parts[0], parts.slice(1).join(" | "));
      } else {
        var note = document.createElement("div");
        note.className = "st-note";
        note.appendChild(rubyFragment(line));
        el.appendChild(note);
        return;
      }
      if (isDrill) unit.querySelector(".jp").classList.add("drill-hidden");
      units.push(unit);
      el.appendChild(unit);
    });

    if (units.length > 1 && hasSpeech) {
      var playAll = document.createElement("button");
      playAll.type = "button";
      playAll.className = "st-btn";
      playAll.textContent = "\u25B6 전체 듣기";
      playAll.addEventListener("click", function () {
        playSequence(units, false);
      });
      var shadow = document.createElement("button");
      shadow.type = "button";
      shadow.className = "st-btn";
      shadow.textContent = "\uD83D\uDDE3 섀도잉";
      shadow.title = "문장마다 멈춘다. 멈춘 동안 따라 말한다.";
      shadow.addEventListener("click", function () {
        playSequence(units, true);
      });
      var stop = document.createElement("button");
      stop.type = "button";
      stop.className = "st-btn";
      stop.textContent = "\u23F9";
      stop.title = "정지";
      stop.addEventListener("click", stopAll);
      head.appendChild(playAll);
      head.appendChild(shadow);
      head.appendChild(stop);
    }
    if (isDrill) {
      var reveal = document.createElement("button");
      reveal.type = "button";
      reveal.className = "st-btn";
      reveal.textContent = "정답 모두 보기";
      reveal.addEventListener("click", function () {
        var hidden = el.querySelectorAll(".jp.drill-hidden");
        var showAll = hidden.length > 0;
        el.querySelectorAll(".st-unit .jp").forEach(function (jp) {
          jp.classList.toggle("drill-hidden", !showAll);
          jp.classList.toggle("is-revealed", showAll);
        });
        reveal.textContent = showAll ? "다시 가리기" : "정답 모두 보기";
      });
      head.appendChild(reveal);
    }
  }

  // 표: 머리글에 '일본어'가 들어간 열은 일본어 단위, '뜻'·'한국어'가 들어간 열은 한국어 단위로 다룬다.
  function enhanceTables(main) {
    main.querySelectorAll("table").forEach(function (table) {
      if (!table.parentElement.classList.contains("st-table-wrap")) {
        var wrap = document.createElement("div");
        wrap.className = "st-table-wrap";
        table.parentNode.insertBefore(wrap, table);
        wrap.appendChild(table);
      }
      var heads = Array.prototype.map.call(table.querySelectorAll("thead th"), function (th) {
        return (th.textContent || "").trim();
      });
      var jpCols = [];
      var koCols = [];
      heads.forEach(function (h, i) {
        if (h.indexOf("일본어") >= 0) jpCols.push(i);
        else if (h.indexOf("뜻") >= 0 || h.indexOf("한국어") >= 0) koCols.push(i);
      });
      if (!jpCols.length) return;
      table.querySelectorAll("tbody tr").forEach(function (tr) {
        var cells = tr.children;
        jpCols.forEach(function (ci) {
          var td = cells[ci];
          if (!td) return;
          var src = td.textContent || "";
          if (!/[\u3040-\u30FF\u4E00-\u9FFF]/.test(src)) return;
          var span = document.createElement("span");
          span.className = "jp st-mask";
          span.lang = "ja";
          while (td.firstChild) span.appendChild(td.firstChild);
          td.appendChild(span);
          td.setAttribute("data-speech", speechText(src));
          td.appendChild(ttsButton(function () {
            return td.getAttribute("data-speech");
          }, function () {
            return [td];
          }));
        });
        koCols.forEach(function (ci) {
          var td = cells[ci];
          if (!td || !td.textContent.trim()) return;
          var span = document.createElement("span");
          span.className = "ko st-mask";
          while (td.firstChild) span.appendChild(td.firstChild);
          td.appendChild(span);
        });
      });
    });
  }

  // 본문 속 <span class="say">: 가리지 않고 듣기 버튼만 붙인다.
  function enhanceInlineSay(main) {
    main.querySelectorAll("span.say").forEach(function (span) {
      var src = span.textContent || "";
      var text = speechText(src);
      span.lang = "ja";
      span.parentNode.insertBefore(ttsButton(function () {
        return text;
      }, function () {
        return [span];
      }), span.nextSibling);
    });
  }

  // ---------- 퀴즈 ----------
  var quizStats = { total: 0, answered: 0, correct: 0 };
  var scoreEls = [];

  function updateScore() {
    scoreEls.forEach(function (el) {
      el.textContent = "퀴즈 " + quizStats.correct + "/" + quizStats.total;
      el.title = "처음 시도에 맞힌 수 / 전체 문제 수 (푼 문제 " + quizStats.answered + ")";
    });
  }

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  function parseQuiz(lines) {
    var q = { question: "", listen: "", options: [], answer: "", explain: "" };
    lines.forEach(function (line) {
      var m = line.match(/^(Q|L|O\*|O|A|E):\s*(.*)$/);
      if (!m) {
        if (q.explain) q.explain += " " + line;
        else q.question += (q.question ? " " : "") + line;
        return;
      }
      var tag = m[1];
      var val = m[2];
      if (tag === "Q") q.question = val;
      else if (tag === "L") q.listen = val;
      else if (tag === "O") q.options.push({ text: val, correct: false });
      else if (tag === "O*") q.options.push({ text: val, correct: true });
      else if (tag === "A") q.answer = val;
      else if (tag === "E") q.explain = val;
    });
    return q;
  }

  function quizHeader(el, index, q) {
    var head = document.createElement("div");
    head.className = "quiz-q";
    var num = document.createElement("span");
    num.className = "quiz-num";
    num.textContent = "Q" + index;
    head.appendChild(num);
    var qt = document.createElement("span");
    qt.appendChild(rubyFragment(q.question));
    head.appendChild(qt);
    el.appendChild(head);
  }

  function quizExplain(el, q, extraJp) {
    var box = document.createElement("div");
    box.className = "quiz-explain";
    box.hidden = true;
    if (extraJp) {
      var jp = document.createElement("div");
      jp.className = "quiz-answer-jp";
      jp.lang = "ja";
      jp.appendChild(rubyFragment(extraJp));
      jp.appendChild(ttsButton(function () {
        return speechText(extraJp);
      }, function () {
        return [jp];
      }));
      box.appendChild(jp);
    }
    if (q.explain) {
      var ex = document.createElement("div");
      ex.appendChild(rubyFragment(q.explain));
      box.appendChild(ex);
    }
    el.appendChild(box);
    return box;
  }

  function buildChoiceQuiz(el, q, index) {
    quizHeader(el, index, q);
    var listenText = null;
    if (q.listen) {
      var lrow = document.createElement("div");
      lrow.className = "quiz-listen";
      var lbtn = document.createElement("button");
      lbtn.type = "button";
      lbtn.className = "st-btn";
      lbtn.textContent = "\uD83D\uDD0A 상대방 말 듣기";
      lbtn.disabled = !hasSpeech;
      lbtn.addEventListener("click", function () {
        speakOne(speechText(q.listen), [lrow]);
      });
      lrow.appendChild(lbtn);
      listenText = document.createElement("span");
      listenText.className = "quiz-listen-text";
      listenText.lang = "ja";
      listenText.appendChild(rubyFragment(q.listen));
      listenText.hidden = hasSpeech;
      lrow.appendChild(listenText);
      if (hasSpeech) {
        var peek = document.createElement("button");
        peek.type = "button";
        peek.className = "st-btn st-btn-quiet";
        peek.textContent = "문장 보기";
        peek.addEventListener("click", function () {
          listenText.hidden = !listenText.hidden;
          peek.textContent = listenText.hidden ? "문장 보기" : "문장 숨기기";
        });
        lrow.appendChild(peek);
      }
      el.appendChild(lrow);
    }
    var opts = document.createElement("div");
    opts.className = "quiz-options";
    el.appendChild(opts);
    var box = quizExplain(el, q, null);
    var result = document.createElement("div");
    result.className = "quiz-result";
    el.insertBefore(result, box);
    var attempted = false;
    var buttons = q.options.map(function (o) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "quiz-opt";
      b.appendChild(rubyFragment(o.text));
      b.addEventListener("click", function () {
        if (el.classList.contains("is-done")) return;
        if (!attempted) {
          attempted = true;
          quizStats.answered += 1;
          if (o.correct) quizStats.correct += 1;
          updateScore();
        }
        el.classList.add("is-done");
        buttons.forEach(function (bb, i) {
          bb.disabled = true;
          if (q.options[i].correct) bb.classList.add("is-correct");
        });
        if (!o.correct) b.classList.add("is-wrong");
        result.textContent = o.correct ? "정답입니다." : "아쉽습니다. 초록색이 정답입니다.";
        result.className = "quiz-result " + (o.correct ? "ok" : "ng");
        box.hidden = false;
        if (listenText) listenText.hidden = false;
        retry.hidden = false;
      });
      opts.appendChild(b);
      return b;
    });
    var retry = document.createElement("button");
    retry.type = "button";
    retry.className = "st-btn st-btn-quiet";
    retry.textContent = "다시 풀기";
    retry.hidden = true;
    retry.addEventListener("click", function () {
      el.classList.remove("is-done");
      buttons.forEach(function (bb) {
        bb.disabled = false;
        bb.classList.remove("is-correct", "is-wrong");
      });
      result.textContent = "";
      result.className = "quiz-result";
      box.hidden = true;
      if (listenText && hasSpeech) listenText.hidden = true;
      retry.hidden = true;
    });
    el.appendChild(retry);
  }

  function buildOrderQuiz(el, q, index) {
    quizHeader(el, index, q);
    var pieces = q.answer.split(" / ").map(function (p) {
      return p.trim();
    }).filter(Boolean);
    var answerKey = pieces.map(plainText).join("");
    var tray = document.createElement("div");
    tray.className = "quiz-tray";
    var built = document.createElement("div");
    built.className = "quiz-built";
    built.setAttribute("data-empty", "조각을 눌러 문장을 만드세요");
    el.appendChild(built);
    el.appendChild(tray);
    var result = document.createElement("div");
    result.className = "quiz-result";
    el.appendChild(result);
    var actions = document.createElement("div");
    actions.className = "quiz-actions";
    el.appendChild(actions);
    var box = quizExplain(el, q, pieces.join(""));
    var attempted = false;

    var order = shuffle(pieces);
    if (pieces.length > 1) {
      var guard = 0;
      while (order.join("\u0000") === pieces.join("\u0000") && guard < 10) {
        order = shuffle(pieces);
        guard += 1;
      }
    }
    order.forEach(function (p) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "quiz-chip";
      chip.lang = "ja";
      chip.setAttribute("data-plain", plainText(p));
      chip.appendChild(rubyFragment(p));
      chip.addEventListener("click", function () {
        if (el.classList.contains("is-done")) return;
        if (chip.parentNode === tray) built.appendChild(chip);
        else tray.appendChild(chip);
      });
      tray.appendChild(chip);
    });

    var check = document.createElement("button");
    check.type = "button";
    check.className = "st-btn";
    check.textContent = "확인";
    check.addEventListener("click", function () {
      var got = Array.prototype.map.call(built.children, function (c) {
        return c.getAttribute("data-plain");
      }).join("");
      if (built.children.length !== pieces.length) {
        result.textContent = "조각을 모두 써야 합니다.";
        result.className = "quiz-result ng";
        return;
      }
      var ok = got === answerKey;
      if (!attempted) {
        attempted = true;
        quizStats.answered += 1;
        if (ok) quizStats.correct += 1;
        updateScore();
      }
      result.textContent = ok ? "정답입니다." : "순서가 다릅니다. 아래 정답 문장을 확인하세요.";
      result.className = "quiz-result " + (ok ? "ok" : "ng");
      el.classList.add("is-done");
      box.hidden = false;
    });
    var reset = document.createElement("button");
    reset.type = "button";
    reset.className = "st-btn st-btn-quiet";
    reset.textContent = "다시 풀기";
    reset.addEventListener("click", function () {
      el.classList.remove("is-done");
      Array.prototype.slice.call(built.children).forEach(function (c) {
        tray.appendChild(c);
      });
      result.textContent = "";
      result.className = "quiz-result";
      box.hidden = true;
    });
    actions.appendChild(check);
    actions.appendChild(reset);
  }

  function buildQuizzes(main) {
    var quizzes = main.querySelectorAll("div.quiz");
    quizStats.total = quizzes.length;
    Array.prototype.forEach.call(quizzes, function (el, i) {
      var q = parseQuiz(blockLines(el));
      el.textContent = "";
      el.classList.add("st-quiz");
      if (el.classList.contains("order")) buildOrderQuiz(el, q, i + 1);
      else buildChoiceQuiz(el, q, i + 1);
    });
    if (quizzes.length) {
      var last = quizzes[quizzes.length - 1];
      var score = document.createElement("div");
      score.className = "quiz-score-line";
      last.parentNode.insertBefore(score, last.nextSibling);
      scoreEls.push(score);
    }
  }

  // ---------- 가리기·후리가나 적용 ----------
  function applySettings() {
    var root = document.documentElement;
    root.classList.toggle("st-furi-off", !settings.furigana);
    root.classList.toggle("st-mask-jp", settings.mask === "jp");
    root.classList.toggle("st-mask-ko", settings.mask === "ko");
    document.querySelectorAll(".st-mask.is-revealed").forEach(function (el) {
      el.classList.remove("is-revealed");
    });
    document.querySelectorAll("[data-st-setting]").forEach(function (b) {
      var key = b.getAttribute("data-st-setting");
      var val = b.getAttribute("data-value");
      var cur = String(settings[key]);
      b.classList.toggle("is-active", cur === val);
      b.setAttribute("aria-pressed", cur === val ? "true" : "false");
    });
  }

  function setupRevealClicks(main) {
    main.addEventListener("click", function (e) {
      if (!e.target.closest) return;
      var root = document.documentElement;
      var drill = e.target.closest(".jp.drill-hidden");
      if (drill) {
        drill.classList.remove("drill-hidden");
        drill.classList.add("is-revealed");
        return;
      }
      var t = e.target.closest(".st-mask");
      if (t) {
        var masked = (t.classList.contains("jp") && root.classList.contains("st-mask-jp")) ||
          (t.classList.contains("ko") && root.classList.contains("st-mask-ko"));
        if (masked) {
          t.classList.toggle("is-revealed");
          return;
        }
      }
      var ruby = e.target.closest("ruby");
      if (ruby && root.classList.contains("st-furi-off")) ruby.classList.toggle("is-peek");
    });
  }

  function buildDock() {
    var dock = document.createElement("div");
    dock.className = "st-dock";
    dock.setAttribute("role", "region");
    dock.setAttribute("aria-label", "학습 도구");
    var collapsed = window.matchMedia && window.matchMedia("(max-width: 760px)").matches;
    if (collapsed) dock.classList.add("is-collapsed");

    var toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "st-dock-toggle";
    toggle.textContent = "학습 도구";
    toggle.addEventListener("click", function () {
      dock.classList.toggle("is-collapsed");
    });
    dock.appendChild(toggle);

    var panel = document.createElement("div");
    panel.className = "st-dock-panel";
    function row(label, key, items) {
      var r = document.createElement("div");
      r.className = "st-dock-row";
      var l = document.createElement("span");
      l.className = "st-dock-label";
      l.textContent = label;
      r.appendChild(l);
      items.forEach(function (it) {
        var b = document.createElement("button");
        b.type = "button";
        b.textContent = it[0];
        b.setAttribute("data-st-setting", key);
        b.setAttribute("data-value", String(it[1]));
        b.addEventListener("click", function () {
          settings[key] = it[1];
          saveSettings();
          applySettings();
        });
        r.appendChild(b);
      });
      panel.appendChild(r);
    }
    row("후리가나", "furigana", [["켜기", true], ["끄기", false]]);
    row("가리기", "mask", [["없음", "none"], ["일본어", "jp"], ["한국어", "ko"]]);
    row("속도", "rate", [["0.75x", 0.75], ["0.95x", 0.95], ["1.15x", 1.15]]);
    var last = document.createElement("div");
    last.className = "st-dock-row";
    var stop = document.createElement("button");
    stop.type = "button";
    stop.textContent = "\u23F9 소리 정지";
    stop.addEventListener("click", stopAll);
    last.appendChild(stop);
    if (quizStats.total) {
      var score = document.createElement("span");
      score.className = "st-dock-score";
      last.appendChild(score);
      scoreEls.push(score);
    }
    panel.appendChild(last);
    if (!hasSpeech) {
      var warn = document.createElement("div");
      warn.className = "st-dock-warn";
      warn.textContent = "이 브라우저는 일본어 음성 합성을 지원하지 않습니다.";
      panel.appendChild(warn);
    }
    dock.appendChild(panel);
    document.body.appendChild(dock);
  }

  function init() {
    var main = document.querySelector("main");
    if (!main) return;
    main.querySelectorAll("div.dlg, div.ex").forEach(buildStudyBlock);
    buildQuizzes(main);
    enhanceTables(main);
    enhanceInlineSay(main);
    convertRubyIn(main);
    var hasStudy = main.querySelector(".st-unit, .st-quiz, .st-mask, span.say, ruby");
    if (hasStudy) {
      buildDock();
      setupRevealClicks(main);
    }
    applySettings();
    updateScore();
    if (hasSpeech) {
      window.speechSynthesis.getVoices();
      window.addEventListener("pagehide", stopAll);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

(function () {
  const egg = document.getElementById("egg");
  const shell = document.querySelector(".shell");
  if (!egg || !shell) return;

  const pc = () => matchMedia("(min-width: 900px) and (hover: hover) and (pointer: fine)").matches;
  const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const keys = new Set();
  const urls = ["sfx/pop-a.ogg", "sfx/pop-b.ogg", "sfx/pop-c.ogg", "sfx/pop-d.ogg", "sfx/pop-e.ogg"];
  const musicUrl = "music/juego.ogg";
  let active = false, playing = false;
  let soul, hud, fx, ctx, ready, words = [], bits = [], runway = null, folded = [];
  let x = 0, y = 0, last = 0, raf = 0, score = 0, best = 0, phase = "hold";
  let dropFrom = 0, dropTo = 0, dropT = 0, cueTimer = 0, cam = 0;
  let primed = false, bank = [], music = null, lastPop = 0, steal = 0;
  let muteBtn = null, muted = localStorage.getItem("egg-mute") === "1";
  let board = null, finishTimer = 0, saving = false;
  const speed = 640;
  const drift = 74;
  const dropDur = 0.9;

  function skip(node) {
    const el = node.parentElement;
    return !el || el.closest("script,style,button,.soul,.hud,.ready,.mute,.board,nav");
  }

  function wrapWords(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if (skip(node) || !node.textContent.trim()) continue;
      const frag = document.createDocumentFragment();
      for (const part of node.textContent.split(/(\s+)/)) {
        if (!part) continue;
        if (/^\s+$/.test(part)) frag.appendChild(document.createTextNode(part));
        else {
          const span = document.createElement("span");
          span.className = "gw";
          span.textContent = part;
          frag.appendChild(span);
        }
      }
      node.parentNode.replaceChild(frag, node);
    }
  }

  function unwrapWords(root) {
    root.querySelectorAll(".gw").forEach((span) => {
      span.replaceWith(document.createTextNode(span.textContent));
    });
    root.normalize();
  }

  function visible(el) {
    if (el.closest("[hidden]")) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function expandLists() {
    folded = [];
    document.querySelectorAll(".more").forEach((btn) => {
      const open = btn.getAttribute("aria-expanded") === "true";
      folded.push({ btn, open });
      if (!open) btn.click();
    });
  }

  function restoreLists() {
    folded.forEach(({ btn, open }) => {
      const now = btn.getAttribute("aria-expanded") === "true";
      if (now !== open) btn.click();
    });
    folded = [];
  }

  function setHud() {
    hud.textContent = score + " · récord " + best + " · Esc para salir";
  }

  function burst(el) {
    if (reduce() || !ctx) return;
    const r = el.getBoundingClientRect();
    const color = getComputedStyle(el).color;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const n = 8 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 70 + Math.random() * 160;
      bits.push({
        x: cx, y: cy,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 30,
        life: 1,
        color,
        size: 1.6 + Math.random() * 2.2
      });
    }
  }

  function drawBits(dt) {
    if (!ctx) return;
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    bits = bits.filter((p) => p.life > 0);
    for (const p of bits) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 240 * dt;
      p.life -= dt * 2.4;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  function collect() {
    if (!playing) return;
    const box = { l: x - 8, r: x + 8, t: y - 8, b: y + 8 };
    let gained = 0;
    for (const word of words) {
      if (word.hit) continue;
      const r = word.el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) continue;
      if (r.right < box.l || r.left > box.r || r.bottom < box.t || r.top > box.b) continue;
      word.hit = true;
      burst(word.el);
      word.el.classList.add("hit");
      gained += 1;
    }
    if (!gained) return;
    score += gained;
    if (words.length && words.every((word) => word.hit)) finishRun();
    if (score > best) {
      best = score;
      localStorage.setItem("egg-best", String(best));
    }
    pop();
    setHud();
  }

  function pageY() {
    return window.scrollY ?? document.documentElement.scrollTop ?? 0;
  }

  function maxScroll() {
    const h = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
    return Math.max(0, h - innerHeight);
  }

  let pinning = false;

  function applyCam() {
    cam = Math.max(0, Math.min(maxScroll(), cam));
    if (Math.abs(pageY() - cam) < 1) return;
    pinning = true;
    document.documentElement.scrollTop = cam;
    document.body.scrollTop = cam;
    pinning = false;
  }

  function setCam(y) {
    cam = y;
    applyCam();
  }

  function stayBlank() {
    setCam(maxScroll());
  }

  function blockScroll(e) {
    if (active) e.preventDefault();
  }

  function holdCam() {
    if (active && !pinning) applyCam();
  }

  function bindScrollLock(on) {
    const opt = { passive: false };
    if (on) {
      addEventListener("wheel", blockScroll, opt);
      addEventListener("touchmove", blockScroll, opt);
      addEventListener("scroll", holdCam, { passive: true });
    } else {
      removeEventListener("wheel", blockScroll, opt);
      removeEventListener("touchmove", blockScroll, opt);
      removeEventListener("scroll", holdCam);
    }
  }

  function prepareField() {
    expandLists();
    document.querySelectorAll("[data-in]").forEach((n) => n.classList.add("in"));
    wrapWords(shell);
    words = [...shell.querySelectorAll(".gw")].filter(visible).map((el) => ({ el, hit: false }));
    stayBlank();
  }

  function showCue(text, mode) {
    if (!ready) return;
    ready.className = "ready" + (mode ? " " + mode : "");
    ready.querySelector("span").textContent = text;
  }

  function beginPlay() {
    if (!active) return;
    playing = true;
    if (ready) ready.remove();
    ready = null;
    soul.hidden = false;
    hud.hidden = false;
    setHud();
    startMusic();
    phase = "up";
  }

  function startCue() {
    phase = "ready";
    stayBlank();
    showCue("READY", "is-ready");
    prepareField();
    cueTimer = setTimeout(() => {
      if (!active) return;
      showCue("GO", "is-go");
      stayBlank();
      cueTimer = setTimeout(beginPlay, reduce() ? 360 : 560);
    }, reduce() ? 520 : 1280);
  }

  function movePage(dt) {
    if (phase === "drop") {
      dropT += dt;
      dropTo = maxScroll();
      const t = Math.min(1, dropT / dropDur);
      const e = 1 - (1 - t) * (1 - t);
      setCam(dropFrom + (dropTo - dropFrom) * e);
      if (t >= 1) startCue();
      return;
    }
    if (phase === "ready") {
      stayBlank();
      return;
    }
    if (phase !== "up") {
      applyCam();
      return;
    }
    setCam(cam - drift * dt);
    if (cam <= 0) {
      phase = "hold";
      if (!finishTimer) finishTimer = setTimeout(finishRun, reduce() ? 400 : 1400);
    }
  }

  function firebaseReady() {
    const cfg = window.EggFirebase || {};
    return Boolean(cfg.apiKey && cfg.projectId);
  }

  function scoresRoot() {
    const cfg = window.EggFirebase;
    return "https://firestore.googleapis.com/v1/projects/" + cfg.projectId + "/databases/(default)/documents";
  }

  function cleanName(value) {
    return String(value || "").replace(/\s+/g, " ").trim().slice(0, 16);
  }

  function boardUrl() {
    const cfg = window.EggFirebase;
    return scoresRoot() + "/leaderboard/top?key=" + encodeURIComponent(cfg.apiKey);
  }

  function readEntries(doc) {
    const values = doc && doc.fields && doc.fields.entries && doc.fields.entries.arrayValue
      ? doc.fields.entries.arrayValue.values || []
      : [];
    return values.map((item) => {
      const fields = item.mapValue && item.mapValue.fields ? item.mapValue.fields : {};
      return {
        name: fields.name && fields.name.stringValue ? fields.name.stringValue : "",
        score: Number(fields.score && fields.score.integerValue)
      };
    }).filter((row) => row.name);
  }

  function entriesField(rows) {
    return {
      arrayValue: {
        values: rows.map((row) => ({
          mapValue: {
            fields: {
              name: { stringValue: row.name },
              score: { integerValue: String(row.score) }
            }
          }
        }))
      }
    };
  }

  function rankScores(rows) {
    return rows.slice().sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 10);
  }

  async function firestoreFetch(url, options) {
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await fetch(url, options);
        if (res.status === 404) return res;
        if (!res.ok) throw new Error("firestore");
        return res;
      } catch (err) {
        lastError = err;
        if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    throw lastError;
  }

  async function loadScores() {
    if (!firebaseReady()) return [];
    const res = await firestoreFetch(boardUrl());
    if (res.status === 404) return [];
    return rankScores(readEntries(await res.json()));
  }

  async function writeBoard(rows) {
    const cfg = window.EggFirebase;
    const body = JSON.stringify({ fields: { entries: entriesField(rows) } });
    const current = await firestoreFetch(boardUrl());
    if (current.status === 404) {
      const created = await fetch(scoresRoot() + "/leaderboard?documentId=top&key=" + encodeURIComponent(cfg.apiKey), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body
      });
      if (created.ok || created.status === 409) {
        if (created.ok) return;
      } else {
        throw new Error("save");
      }
    }
    const patched = await fetch(boardUrl() + "&updateMask.fieldPaths=entries", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body
    });
    if (!patched.ok) throw new Error("save");
  }

  async function saveScore(name, value) {
    const cfg = window.EggFirebase;
    const res = await fetch(scoresRoot() + "/scores?key=" + encodeURIComponent(cfg.apiKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fields: {
          name: { stringValue: name },
          score: { integerValue: String(value) },
          created: { timestampValue: new Date().toISOString() }
        }
      })
    });
    if (!res.ok) throw new Error("save");
    const rows = rankScores((await loadScores()).concat([{ name, score: value }]));
    await writeBoard(rows);
  }

  function renderScores(rows) {
    const list = board && board.querySelector(".board-list");
    const note = board && board.querySelector(".board-note");
    if (!list || !note) return;
    list.replaceChildren();
    if (!firebaseReady()) {
      note.textContent = "El marcador compartido todavía no está conectado.";
      return;
    }
    if (!rows.length) {
      note.textContent = "Todavía no hay puntajes.";
      return;
    }
    note.textContent = "";
    rows.forEach((row, i) => {
      const item = document.createElement("li");
      item.textContent = (i + 1) + "  " + row.name;
      const pts = document.createElement("span");
      pts.textContent = String(row.score);
      item.append(pts);
      list.append(item);
    });
  }

  async function refreshScores() {
    if (!board) return false;
    try {
      renderScores(await loadScores());
      return true;
    } catch (err) {
      const note = board.querySelector(".board-note");
      if (note) note.textContent = "No se pudo leer el marcador.";
      return false;
    }
  }

  function finishRun() {
    if (!active || board) return;
    playing = false;
    phase = "hold";
    stopMusic();
    if (soul) soul.hidden = true;
    if (hud) hud.hidden = true;
    board = document.createElement("div");
    board.className = "board";
    board.innerHTML = '<div class="board-card"><p class="board-kicker">fin</p><p class="board-score"></p><form><label for="egg-name">nombre</label><input id="egg-name" name="name" maxlength="16" autocomplete="nickname" required><button type="submit">guardar</button></form><ol class="board-list"></ol><p class="board-note" aria-live="polite"></p><button type="button" class="board-close">salir</button></div>';
    board.querySelector(".board-score").textContent = String(score);
    board.querySelector("form").addEventListener("submit", onSaveScore);
    board.querySelector(".board-close").addEventListener("click", stop);
    document.body.append(board);
    const input = board.querySelector("input");
    input.focus();
    refreshScores();
  }

  async function onSaveScore(e) {
    e.preventDefault();
    if (!board || saving) return;
    const input = board.querySelector("input");
    const note = board.querySelector(".board-note");
    const name = cleanName(input.value);
    if (!name) {
      note.textContent = "Escribe un nombre.";
      input.focus();
      return;
    }
    if (!firebaseReady()) {
      note.textContent = "El marcador compartido todavía no está conectado.";
      return;
    }
    saving = true;
    note.textContent = "Guardando…";
    try {
      await saveScore(name, score);
      input.disabled = true;
      board.querySelector("form button").disabled = true;
      if (!await refreshScores()) note.textContent = "Puntaje guardado.";
    } catch (err) {
      note.textContent = "No se pudo guardar el puntaje.";
    }
    saving = false;
  }

  function applyMute() {
    if (music) music.muted = muted;
    bank.forEach((pair) => pair.forEach((a) => { a.muted = muted; }));
    if (!muteBtn) return;
    muteBtn.classList.toggle("is-muted", muted);
    muteBtn.setAttribute("aria-pressed", muted ? "true" : "false");
    muteBtn.querySelector(".mute-label").textContent = muted ? 'press "M" to unmute' : 'press "M" to mute';
  }

  function setMute(on) {
    muted = on;
    localStorage.setItem("egg-mute", muted ? "1" : "0");
    applyMute();
  }

  function primeSounds() {
    if (primed) {
      applyMute();
      return;
    }
    primed = true;
    bank = urls.map((url) => [0, 1].map(() => {
      const a = new Audio(url);
      a.preload = "auto";
      a.muted = muted;
      return a;
    }));
    music = new Audio(musicUrl);
    music.preload = "auto";
    music.loop = true;
    music.volume = 0.42;
    music.muted = muted;
  }

  function startMusic() {
    if (!music) return;
    music.currentTime = 0;
    music.muted = muted;
    music.play().catch(() => {});
  }

  function stopMusic() {
    if (!music) return;
    music.pause();
    music.currentTime = 0;
  }

  function pop() {
    const now = performance.now();
    if (now - lastPop < 38) return;
    lastPop = now;
    const pair = bank[Math.floor(Math.random() * bank.length)] || [];
    let a = pair.find((v) => v.paused || v.ended);
    if (!a && pair.length) {
      a = pair[steal % pair.length];
      steal += 1;
      a.pause();
    }
    if (!a) a = new Audio(urls[Math.floor(Math.random() * urls.length)]);
    try { a.currentTime = 0; } catch (err) {}
    a.playbackRate = 0.97 + Math.random() * 0.06;
    const busy = bank.reduce((n, pairVoices) => n + pairVoices.filter((v) => !v.paused && v !== a).length, 0);
    a.volume = Math.max(0.12, (0.24 + Math.random() * 0.04) / Math.sqrt(1 + busy));
    a.muted = muted;
    if (!muted) a.play().catch(() => {});
  }

  function sizeFx() {
    if (!fx) return;
    fx.width = innerWidth * devicePixelRatio;
    fx.height = innerHeight * devicePixelRatio;
    fx.style.width = innerWidth + "px";
    fx.style.height = innerHeight + "px";
  }

  function tick(now) {
    if (!active) return;
    const dt = Math.min(0.032, (now - last) / 1000 || 0.016);
    last = now;
    if (playing) {
      let dx = 0, dy = 0;
      if (keys.has("ArrowLeft") || keys.has("a") || keys.has("A")) dx -= 1;
      if (keys.has("ArrowRight") || keys.has("d") || keys.has("D")) dx += 1;
      if (keys.has("ArrowUp") || keys.has("w") || keys.has("W")) dy -= 1;
      if (keys.has("ArrowDown") || keys.has("s") || keys.has("S")) dy += 1;
      if (dx || dy) {
        const n = Math.hypot(dx, dy);
        x = Math.min(innerWidth - 10, Math.max(10, x + (dx / n) * speed * dt));
        y = Math.min(innerHeight - 10, Math.max(10, y + (dy / n) * speed * dt));
      }
      soul.style.left = x + "px";
      soul.style.top = y + "px";
    }
    movePage(dt);
    collect();
    drawBits(dt);
    raf = requestAnimationFrame(tick);
  }

  function onKey(e, down) {
    if (!active) return;
    if (board && e.target && e.target.closest("input,textarea")) {
      if (e.key === "Escape" && down) stop();
      return;
    }
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " ", "a", "A", "d", "D", "w", "W", "s", "S", "PageUp", "PageDown", "Home", "End"].includes(e.key)) {
      e.preventDefault();
    }
    if (e.key === "Escape" && down) {
      stop();
      return;
    }
    if ((e.key === "m" || e.key === "M") && down) {
      e.preventDefault();
      setMute(!muted);
      return;
    }
    if (down) keys.add(e.key);
    else keys.delete(e.key);
  }

  function start() {
    if (active || !pc()) return;
    active = true;
    playing = false;
    document.documentElement.classList.add("game");
    cam = pageY();
    bindScrollLock(true);
    score = 0;
    best = Number(localStorage.getItem("egg-best") || 0);
    bits = [];
    words = [];
    runway = document.createElement("div");
    runway.id = "egg-runway";
    runway.setAttribute("aria-hidden", "true");
    document.body.append(runway);
    dropFrom = cam;
    dropTo = maxScroll();
    dropT = 0;
    primeSounds();
    soul = document.createElement("div");
    soul.className = "soul";
    soul.hidden = true;
    soul.setAttribute("aria-hidden", "true");
    hud = document.createElement("div");
    hud.className = "hud";
    hud.hidden = true;
    hud.setAttribute("aria-live", "polite");
    fx = document.createElement("canvas");
    fx.className = "fx";
    fx.setAttribute("aria-hidden", "true");
    ready = document.createElement("div");
    ready.className = "ready";
    ready.setAttribute("aria-live", "polite");
    ready.append(document.createElement("span"));
    muteBtn = document.createElement("button");
    muteBtn.type = "button";
    muteBtn.className = "mute";
    muteBtn.innerHTML = '<svg class="mute-on" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h3l4 3V7L7 10H4z"/><path d="M16 9.5a4 4 0 0 1 0 5"/><path d="M18.2 7.2a7 7 0 0 1 0 9.6"/></svg><svg class="mute-off" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h3l4 3V7L7 10H4z"/><path d="M16 10l5 5M21 10l-5 5"/></svg><span class="mute-label"></span>';
    muteBtn.addEventListener("click", () => setMute(!muted));
    ctx = fx.getContext("2d");
    document.body.append(fx, soul, hud, ready, muteBtn);
    applyMute();
    sizeFx();
    x = innerWidth * 0.5;
    y = innerHeight * 0.62;
    if (reduce()) {
      stayBlank();
      startCue();
    } else {
      phase = "drop";
    }
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function stop() {
    if (!active) return;
    active = false;
    playing = false;
    stopMusic();
    cancelAnimationFrame(raf);
    clearTimeout(cueTimer);
    cueTimer = 0;
    clearTimeout(finishTimer);
    finishTimer = 0;
    saving = false;
    keys.clear();
    bits = [];
    unwrapWords(shell);
    if (soul) soul.remove();
    if (hud) hud.remove();
    if (fx) fx.remove();
    if (ready) ready.remove();
    if (muteBtn) muteBtn.remove();
    if (board) board.remove();
    if (runway) runway.remove();
    soul = hud = fx = ctx = runway = ready = muteBtn = board = null;
    restoreLists();
    bindScrollLock(false);
    document.documentElement.classList.remove("game");
    document.querySelector("footer").scrollIntoView({ block: "end" });
    egg.focus();
  }

  addEventListener("keydown", (e) => onKey(e, true));
  addEventListener("keyup", (e) => onKey(e, false));
  addEventListener("blur", () => keys.clear());
  addEventListener("resize", () => {
    if (!active) return;
    sizeFx();
    applyCam();
  });

  window.EggGame = { start, stop, finish: finishRun };
})();

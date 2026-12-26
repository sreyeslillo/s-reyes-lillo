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
  let audioCtx = null, master = null, noiseBuf = null, lastShotSfx = 0, lastRedSfx = 0;
  let muteBtn = null, muted = localStorage.getItem("egg-mute") === "1";
  let board = null, finishTimer = 0, saving = false, fadeRaf = 0, lead = null;
  let playFrom = 0, playStarted = 0, playDur = 115.862;
  let foes = [], shots = [], pulses = [];
  let spawnWait = 1.7, spaceHeld = false;
  let dashCool = 0, dashLeft = 0, dashX = 0, dashY = -1, dashing = false;
  let faceX = 0, faceY = -1, freezeLeft = 0, graceLeft = 0;
  const speed = 380;
  const dropDur = 0.9;
  const musicVol = 0.42;
  const dashCoolMax = 3;
  const dashDur = 0.13;
  const dashSpeed = 1480;
  const foeColors = { red: "#d4534a", blue: "#3b8fd4", green: "#3ea35c" };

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

  function wordValue(el) {
    const text = el.textContent || "";
    const letters = text.match(/\p{L}/gu);
    return letters ? letters.length : text.length;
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
    hud.textContent = score + " · récord " + best + " · flechas o WASD · espacio dash · Esc para salir";
  }

  function syncSoul() {
    if (!soul) return;
    const readyDash = dashCool <= 0 && dashLeft <= 0;
    soul.classList.toggle("is-ready", readyDash);
    soul.classList.toggle("is-cool", !readyDash);
    soul.classList.toggle("is-frozen", freezeLeft > 0);
  }

  function addScore(gained) {
    if (!gained) return;
    score += gained;
    if (words.length && words.every((word) => word.hit)) finishRun(true);
    if (score > best) {
      best = score;
      localStorage.setItem("egg-best", String(best));
    }
    pop();
    setHud();
  }

  function hitWord(word) {
    if (word.hit) return 0;
    word.hit = true;
    burst(word.el);
    word.el.classList.add("hit");
    return word.value;
  }

  function levelT() {
    return playProgress();
  }

  function foeCap() {
    const t = levelT();
    if (t < 0.28) return 7;
    if (t < 0.55) return 11;
    if (t < 0.8) return 16;
    return 22;
  }

  function spawnGap() {
    return Math.max(0.42, 2.55 - levelT() * 2.05);
  }

  function sideSpawn(side) {
    const y = 70 + Math.random() * Math.max(40, innerHeight - 140);
    if (side === "left") return { x: -24, y, side };
    return { x: innerWidth + 24, y, side };
  }

  function makeFoe(kind, x, y, extra) {
    return Object.assign({
      kind,
      x,
      y,
      vx: 0,
      vy: 0,
      angle: 0,
      phase: "enter",
      t: 0,
      wait: 0,
      shot: 0.4,
      life: 8,
      tx: x,
      ty: y,
      armLen: 0,
      armMax: 150,
      arms: 3,
      armAlive: [true, true, true],
      spin: 0,
      spinSpeed: 0.62,
      scrollVy: 74
    }, extra || {});
  }

  function greenNeed(a, b) {
    return a + b + 36;
  }

  function greenClear(tx, ty, armMax) {
    return foes.every((foe) => {
      if (foe.kind !== "green") return true;
      const need = greenNeed(armMax, foe.armMax);
      return Math.hypot(tx - foe.x, ty - foe.y) >= need && Math.hypot(tx - foe.tx, ty - foe.ty) >= need;
    });
  }

  function pickGreenSpot(armMax) {
    for (let i = 0; i < 28; i++) {
      const tx = innerWidth * (0.16 + Math.random() * 0.68);
      const ty = 88 + Math.random() * Math.max(80, innerHeight * 0.5);
      if (greenClear(tx, ty, armMax)) return { tx, ty };
    }
    return null;
  }

  function separateGreens() {
    const greens = foes.filter((foe) => foe.kind === "green");
    for (let n = 0; n < 3; n++) {
      for (let i = 0; i < greens.length; i++) {
        for (let j = i + 1; j < greens.length; j++) {
          const a = greens[i], b = greens[j];
          const need = greenNeed(a.armMax, b.armMax);
          let dx = b.x - a.x, dy = b.y - a.y;
          let dist = Math.hypot(dx, dy);
          if (dist >= need) continue;
          if (dist < 0.001) {
            dx = 1;
            dy = 0;
            dist = 1;
          }
          const push = (need - dist) / 2;
          const nx = dx / dist, ny = dy / dist;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
          a.tx = a.x;
          a.ty = a.y;
          b.tx = b.x;
          b.ty = b.y;
          if (a.phase !== "enter") a.x = Math.min(innerWidth - 36, Math.max(36, a.x));
          if (b.phase !== "enter") b.x = Math.min(innerWidth - 36, Math.max(36, b.x));
        }
      }
    }
  }

  function spawnOne() {
    const roll = Math.random();
    if (roll < 0.38) {
      const armMax = 142 + Math.random() * 36;
      const spot = pickGreenSpot(armMax);
      if (spot) {
        const fromLeft = Math.random() < 0.5;
        foes.push(makeFoe("green", fromLeft ? -30 : innerWidth + 30, 48 + Math.random() * 90, {
          tx: spot.tx,
          ty: spot.ty,
          armMax,
          arms: 3,
          spin: Math.random() * Math.PI * 2,
          spinSpeed: 0.52 + Math.random() * 0.22,
          scrollVy: 70 + levelT() * 26
        }));
        return;
      }
    }
    if (roll < 0.74) {
      const spot = sideSpawn(Math.random() < 0.5 ? "left" : "right");
      foes.push(makeFoe("red", spot.x, spot.y, { side: spot.side }));
      return;
    }
    const spot = sideSpawn(Math.random() < 0.5 ? "left" : "right");
    foes.push(makeFoe("blue", spot.x, spot.y, { side: spot.side, life: 5.2 + Math.random() }));
  }

  function spawnWave() {
    if (foes.length >= foeCap()) return;
    spawnOne();
    if (foes.length < foeCap() && (levelT() > 0.18 || Math.random() < 0.55)) spawnOne();
    if (levelT() > 0.5 && foes.length < foeCap() && Math.random() < 0.7) spawnOne();
    if (levelT() > 0.78 && foes.length < foeCap() && Math.random() < 0.55) spawnOne();
  }

  function aimAt(foe, tx, ty, pace) {
    const dx = tx - foe.x, dy = ty - foe.y;
    const n = Math.hypot(dx, dy) || 1;
    foe.vx = (dx / n) * pace;
    foe.vy = (dy / n) * pace;
    foe.angle = Math.atan2(foe.vy, foe.vx);
  }

  function steer(foe, dvx, dvy, dt) {
    const damp = 3.2;
    foe.vx += (dvx - foe.vx) * Math.min(1, dt * damp);
    foe.vy += (dvy - foe.vy) * Math.min(1, dt * damp);
  }

  function fireShot(foe) {
    const dx = x - foe.x, dy = y - foe.y;
    const n = Math.hypot(dx, dy) || 1;
    shots.push({
      x: foe.x,
      y: foe.y,
      vx: (dx / n) * 370,
      vy: (dy / n) * 370
    });
    playBlueShot();
  }

  function offscreen(px, py, pad) {
    return px < -pad || px > innerWidth + pad || py < -pad || py > innerHeight + pad;
  }

  function hitPlayer(px, py, radius) {
    return Math.hypot(px - x, py - y) < radius + 8;
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len)) : 0;
    return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
  }

  function armAlive(foe, i) {
    return !foe.armAlive || foe.armAlive[i] !== false;
  }

  function greenArmEnd(foe, i) {
    const a = foe.spin + (i * Math.PI * 2) / foe.arms;
    return {
      x: foe.x + Math.cos(a) * foe.armLen,
      y: foe.y + Math.sin(a) * foe.armLen
    };
  }

  function hitGreenArm(foe, i) {
    if (foe.armLen < 10 || !armAlive(foe, i)) return false;
    const end = greenArmEnd(foe, i);
    return distToSegment(x, y, foe.x, foe.y, end.x, end.y) < 15;
  }

  function hitGreenArms(foe) {
    if (foe.armLen < 10) return false;
    for (let i = 0; i < foe.arms; i++) {
      if (hitGreenArm(foe, i)) return true;
    }
    return false;
  }

  function burstArm(foe, i) {
    if (reduce() || !ctx) return;
    const end = greenArmEnd(foe, i);
    const n = 7 + Math.floor(Math.random() * 4);
    for (let k = 0; k < n; k++) {
      const t = Math.random();
      const a = Math.random() * Math.PI * 2;
      const s = 60 + Math.random() * 140;
      bits.push({
        x: foe.x + (end.x - foe.x) * t,
        y: foe.y + (end.y - foe.y) * t,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 20,
        life: 1,
        color: foeColors.green,
        size: 1.6 + Math.random() * 2.2
      });
    }
  }

  function cutGreenArms(foe) {
    if (foe.armLen < 10) return;
    if (!foe.armAlive) foe.armAlive = Array.from({ length: foe.arms }, () => true);
    for (let i = 0; i < foe.arms; i++) {
      if (!hitGreenArm(foe, i)) continue;
      foe.armAlive[i] = false;
      burstArm(foe, i);
    }
  }

  function freeze(seconds) {
    if (graceLeft > 0 || freezeLeft > 0) return;
    freezeLeft = seconds;
    dashLeft = 0;
    syncSoul();
  }

  function tryDash() {
    if (!playing || freezeLeft > 0 || dashCool > 0 || dashLeft > 0) return;
    const n = Math.hypot(faceX, faceY) || 1;
    dashX = faceX / n;
    dashY = faceY / n;
    dashLeft = dashDur;
    dashCool = dashCoolMax;
    pulses = [];
    playWhoosh();
    syncSoul();
  }

  function updateFoes(dt) {
    if (!playing) return;
    spawnWait -= dt;
    if (spawnWait <= 0) {
      spawnWave();
      spawnWait = spawnGap() + Math.random() * 0.8;
    }
    foes = foes.filter((foe) => {
      if (foe.wait > 0) {
        foe.wait -= dt;
        return true;
      }
      foe.t += dt;
      if (foe.kind === "red") {
        if (foe.phase === "enter") {
          aimAt(foe, x, y, 255);
          if (foe.t > 0.7) {
            foe.phase = "hold";
            foe.t = 0;
            foe.vx = 0;
            foe.vy = 0;
          }
        } else if (foe.phase === "hold") {
          foe.vx = 0;
          foe.vy = 0;
          foe.angle = Math.atan2(y - foe.y, x - foe.x);
          if (foe.t > 0.5) {
            foe.phase = "dash";
            foe.t = 0;
            aimAt(foe, x, y, 1120);
            playRedLaunch();
          }
        } else {
          foe.x += foe.vx * dt;
          foe.y += foe.vy * dt;
          return !offscreen(foe.x, foe.y, 40);
        }
        foe.x += foe.vx * dt;
        foe.y += foe.vy * dt;
        return true;
      }
      if (foe.kind === "blue") {
        foe.life -= dt;
        if (foe.phase !== "leave" && foe.life <= 0) foe.phase = "leave";
        if (foe.phase === "leave") {
          const edge = foe.x < innerWidth / 2 ? -40 : innerWidth + 40;
          const ldx = edge - foe.x, ldy = 0;
          const ln = Math.hypot(ldx, ldy) || 1;
          steer(foe, (ldx / ln) * 240, (ldy / ln) * 240, dt);
          foe.angle = Math.atan2(foe.vy, foe.vx);
          foe.x += foe.vx * dt;
          foe.y += foe.vy * dt;
          return !offscreen(foe.x, foe.y, 50);
        }
        const dx = x - foe.x, dy = y - foe.y;
        const dist = Math.hypot(dx, dy) || 1;
        const want = 340;
        let dvx = 0, dvy = 0;
        if (foe.phase === "enter" || dist > want + 28) {
          dvx = (dx / dist) * 165;
          dvy = (dy / dist) * 165;
        } else if (dist < want - 28) {
          dvx = (-dx / dist) * 155;
          dvy = (-dy / dist) * 155;
        } else {
          dvx = (-dy / dist) * 78;
          dvy = (dx / dist) * 78;
        }
        steer(foe, dvx, dvy, dt);
        foe.angle = Math.atan2(dy, dx);
        if (foe.phase === "enter" && dist < want + 36) foe.phase = "hold";
        foe.x += foe.vx * dt;
        foe.y += foe.vy * dt;
        foe.shot -= dt;
        if (foe.phase === "hold" && foe.shot <= 0) {
          fireShot(foe);
          foe.shot = Math.max(0.42, 0.78 - levelT() * 0.22);
        }
        return true;
      }
      foe.spin += foe.spinSpeed * dt;
      if (foe.phase === "enter") {
        aimAt(foe, foe.tx, foe.ty, 168);
        foe.x += foe.vx * dt;
        foe.y += foe.vy * dt;
        if (Math.hypot(foe.tx - foe.x, foe.ty - foe.y) < 16) {
          foe.phase = "hold";
          foe.vx = 0;
          foe.vy = foe.scrollVy;
        }
        return true;
      }
      foe.armLen = Math.min(foe.armMax, foe.armLen + dt * 190);
      foe.y += foe.scrollVy * dt;
      foe.angle = foe.spin;
      return foe.y < innerHeight + foe.armMax + 24;
    });
    separateGreens();
    shots = shots.filter((shot) => {
      shot.x += shot.vx * dt;
      shot.y += shot.vy * dt;
      if (offscreen(shot.x, shot.y, 20)) return false;
      if (hitPlayer(shot.x, shot.y, 5)) {
        freeze(0.5);
        return false;
      }
      return true;
    });
    for (const foe of foes) {
      if (foe.kind === "green") {
        if (dashing) {
          cutGreenArms(foe);
          continue;
        }
        if (hitPlayer(foe.x, foe.y, 13) || hitGreenArms(foe)) freeze(2);
        continue;
      }
      if (hitPlayer(foe.x, foe.y, 13)) freeze(2);
    }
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

  function shipPath() {
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(-9, 8);
    ctx.lineTo(-4.5, 0);
    ctx.lineTo(-9, -8);
    ctx.closePath();
  }

  function strokeRim(color, width) {
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(8, 10, 14, 0.88)";
    ctx.lineWidth = width + 2.2;
    ctx.stroke();
    ctx.strokeStyle = "rgba(244, 240, 232, 0.95)";
    ctx.lineWidth = width + 1.1;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function drawShip(px, py, angle, color, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.translate(px, py);
    ctx.rotate(angle);
    shipPath();
    strokeRim(color, 1.7);
    ctx.restore();
  }

  function drawGreenArms(foe, alpha) {
    if (foe.armLen < 2) return;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    for (let i = 0; i < foe.arms; i++) {
      if (!armAlive(foe, i)) continue;
      const end = greenArmEnd(foe, i);
      ctx.beginPath();
      ctx.moveTo(foe.x, foe.y);
      ctx.lineTo(end.x, end.y);
      strokeRim(foeColors.green, 2);
    }
    ctx.restore();
  }

  function redHoldAlpha(foe) {
    if (foe.kind !== "red" || foe.phase !== "hold" || reduce()) return 1;
    const slice = Math.min(5, Math.floor(foe.t / (0.5 / 6)));
    return slice % 2 === 0 ? 1 : 0.16;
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
    for (const foe of foes) {
      const alpha = redHoldAlpha(foe);
      if (foe.kind === "green") drawGreenArms(foe, alpha);
      drawShip(foe.x, foe.y, foe.angle, foeColors[foe.kind], alpha);
      if (foe.kind === "red" && foe.phase === "hold" && reduce()) {
        ctx.beginPath();
        ctx.arc(foe.x, foe.y, 16, 0, Math.PI * 2);
        strokeRim(foeColors.red, 1.6);
      }
    }
    for (const shot of shots) {
      ctx.beginPath();
      ctx.arc(shot.x, shot.y, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = "#9fd0f0";
      ctx.fill();
      strokeRim("#9fd0f0", 1.2);
    }
    pulses = pulses.filter((pulse) => pulse.life > 0);
    for (const pulse of pulses) {
      pulse.r += dt * 46;
      pulse.life -= dt * 3.2;
      ctx.globalAlpha = Math.max(0, pulse.life);
      ctx.strokeStyle = "#d7b24a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, pulse.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function collect() {
    if (!playing || freezeLeft > 0) return;
    const box = { l: x - 8, r: x + 8, t: y - 8, b: y + 8 };
    let gained = 0;
    for (const word of words) {
      if (word.hit) continue;
      const r = word.el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) continue;
      if (r.right < box.l || r.left > box.r || r.bottom < box.t || r.top > box.b) continue;
      gained += hitWord(word);
    }
    addScore(gained);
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
    words = [...shell.querySelectorAll(".gw")].filter(visible).map((el) => ({
      el,
      hit: false,
      value: wordValue(el)
    }));
    stayBlank();
  }

  function showCue(text, mode) {
    if (!ready) return;
    ready.className = "ready" + (mode ? " " + mode : "");
    ready.querySelector("span").textContent = text;
  }

  function beginPlay() {
    if (!active) return;
    let startedPlay = false;
    const go = () => {
      if (!active || startedPlay) return;
      startedPlay = true;
      playing = true;
      if (ready) ready.remove();
      ready = null;
      soul.hidden = false;
      hud.hidden = false;
      syncSoul();
      setHud();
      startMusic();
      playFrom = cam;
      playStarted = performance.now();
      playDur = musicDuration();
      phase = "up";
    };
    if (!music || (Number.isFinite(music.duration) && music.duration > 1)) {
      go();
      return;
    }
    const readyMeta = () => {
      music.removeEventListener("loadedmetadata", readyMeta);
      go();
    };
    music.addEventListener("loadedmetadata", readyMeta);
    setTimeout(readyMeta, 800);
  }

  function musicDuration() {
    if (music && Number.isFinite(music.duration) && music.duration > 1) return music.duration;
    return 115.862;
  }

  function playProgress() {
    if (music && Number.isFinite(music.duration) && music.duration > 1 && music.currentTime > 0) {
      return Math.min(1, music.currentTime / music.duration);
    }
    return Math.min(1, (performance.now() - playStarted) / (playDur * 1000));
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
    const t = playProgress();
    setCam(playFrom * (1 - t));
    if (t >= 1) {
      phase = "hold";
      setCam(0);
      if (!finishTimer) finishTimer = setTimeout(() => finishRun(false), reduce() ? 240 : 500);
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

  function readScoreFields(fields) {
    const data = fields || {};
    return {
      name: data.name && data.name.stringValue ? data.name.stringValue : "",
      score: Number(data.score && data.score.integerValue)
    };
  }

  function readEntries(doc) {
    const values = doc && doc.fields && doc.fields.entries && doc.fields.entries.arrayValue
      ? doc.fields.entries.arrayValue.values || []
      : [];
    return values.map((item) => readScoreFields(item.mapValue && item.mapValue.fields)).filter((row) => row.name);
  }

  function readScoreDoc(doc) {
    return readScoreFields(doc && doc.fields);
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
    const cfg = window.EggFirebase;
    const rows = [];
    let token = "";
    for (let page = 0; page < 8; page++) {
      const url = scoresRoot() + "/scores?key=" + encodeURIComponent(cfg.apiKey)
        + "&pageSize=100" + (token ? "&pageToken=" + encodeURIComponent(token) : "");
      const res = await firestoreFetch(url);
      if (res.status === 404) break;
      const data = await res.json();
      for (const doc of data.documents || []) {
        const row = readScoreDoc(doc);
        if (row.name && Number.isFinite(row.score)) rows.push(row);
      }
      token = data.nextPageToken || "";
      if (!token) break;
    }
    if (rows.length) return rankScores(rows);
    const board = await firestoreFetch(boardUrl());
    if (board.status === 404) return [];
    return rankScores(readEntries(await board.json()));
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
    try {
      await writeBoard(await loadScores());
    } catch (err) {}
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
      if (i === 0) item.className = "is-first";
      const rank = document.createElement("span");
      rank.className = "board-rank";
      rank.textContent = String(i + 1);
      const who = document.createElement("span");
      who.className = "board-name";
      who.textContent = row.name;
      const pts = document.createElement("span");
      pts.className = "board-pts";
      pts.textContent = String(row.score);
      item.append(rank, who, pts);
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

  function finishRun(fade) {
    if (!active || board) return;
    playing = false;
    phase = "hold";
    stopMusic(Boolean(fade));
    foes = [];
    shots = [];
    pulses = [];
    freezeLeft = 0;
    dashLeft = 0;
    if (soul) soul.hidden = true;
    if (hud) hud.hidden = true;
    board = document.createElement("div");
    board.className = "board";
    board.innerHTML = '<div class="board-card"><p class="board-kicker">highscore</p><p class="board-score"></p><form><label for="egg-name">nombre</label><input id="egg-name" name="name" maxlength="16" autocomplete="nickname" required><button type="submit">guardar</button></form><p class="board-rank-label">ranking</p><ol class="board-list"></ol><p class="board-note" aria-live="polite"></p><button type="button" class="board-close">salir</button></div>';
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
    if (master) master.gain.value = muted ? 0 : 1;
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
    music.loop = false;
    music.volume = musicVol;
    music.muted = muted;
    music.addEventListener("ended", onMusicEnded);
    ensureAudio();
  }

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
      master = audioCtx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(audioCtx.destination);
      const len = Math.floor(audioCtx.sampleRate * 0.35);
      noiseBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    if (master) master.gain.value = muted ? 0 : 1;
    return audioCtx;
  }

  function envGain(ac, peak, attack, dur) {
    const g = ac.createGain();
    const t = ac.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(master);
    return g;
  }

  function playWhoosh() {
    const ac = ensureAudio();
    if (!ac) return;
    const t = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = "square";
    osc.frequency.setValueAtTime(680, t);
    osc.frequency.exponentialRampToValueAtTime(190, t + 0.14);
    osc.connect(envGain(ac, 0.036, 0.004, 0.14));
    osc.start(t);
    osc.stop(t + 0.16);
    if (!noiseBuf) return;
    const src = ac.createBufferSource();
    const filter = ac.createBiquadFilter();
    src.buffer = noiseBuf;
    filter.type = "bandpass";
    filter.Q.value = 0.7;
    filter.frequency.setValueAtTime(1800, t);
    filter.frequency.exponentialRampToValueAtTime(520, t + 0.16);
    src.connect(filter);
    filter.connect(envGain(ac, 0.09, 0.006, 0.16));
    src.start(t);
    src.stop(t + 0.18);
  }

  function playBlueShot() {
    const ac = ensureAudio();
    if (!ac) return;
    const now = performance.now();
    if (now - lastShotSfx < 55) return;
    lastShotSfx = now;
    const t = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = "square";
    osc.frequency.setValueAtTime(920, t);
    osc.frequency.exponentialRampToValueAtTime(180, t + 0.09);
    osc.connect(envGain(ac, 0.038, 0.004, 0.09));
    osc.start(t);
    osc.stop(t + 0.1);
  }

  function playRedLaunch() {
    const ac = ensureAudio();
    if (!ac) return;
    const now = performance.now();
    if (now - lastRedSfx < 70) return;
    lastRedSfx = now;
    const t = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = "square";
    osc.frequency.setValueAtTime(280, t);
    osc.frequency.exponentialRampToValueAtTime(860, t + 0.12);
    osc.connect(envGain(ac, 0.042, 0.004, 0.14));
    osc.start(t);
    osc.stop(t + 0.16);
  }

  function onMusicEnded() {
    if (!active || board || (phase !== "up" && phase !== "hold")) return;
    phase = "hold";
    setCam(0);
    if (!finishTimer) finishTimer = setTimeout(() => finishRun(false), reduce() ? 240 : 500);
  }

  function startMusic() {
    if (!music) return;
    cancelAnimationFrame(fadeRaf);
    fadeRaf = 0;
    music.loop = false;
    music.volume = musicVol;
    music.currentTime = 0;
    music.muted = muted;
    music.play().catch(() => {});
  }

  function stopMusic(fade) {
    if (!music) return;
    cancelAnimationFrame(fadeRaf);
    fadeRaf = 0;
    if (!fade || muted || music.paused || music.ended) {
      music.pause();
      music.currentTime = 0;
      music.volume = musicVol;
      return;
    }
    const start = music.volume;
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 700);
      music.volume = start * (1 - t);
      if (t < 1) fadeRaf = requestAnimationFrame(step);
      else {
        music.pause();
        music.currentTime = 0;
        music.volume = musicVol;
        fadeRaf = 0;
      }
    };
    fadeRaf = requestAnimationFrame(step);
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
      if (freezeLeft <= 0 && graceLeft > 0) {
        graceLeft = Math.max(0, graceLeft - dt);
      }
      if (dashCool > 0) {
        const before = dashCool;
        dashCool = Math.max(0, dashCool - dt);
        if (!reduce() && before > 0.5 && dashCool <= 0.5) pulses.push({ r: 12, life: 1 });
        if (!reduce() && before > 0.32 && dashCool <= 0.32) pulses.push({ r: 12, life: 1 });
        if (!reduce() && before > 0.14 && dashCool <= 0.14) pulses.push({ r: 12, life: 1 });
        if (dashCool === 0) syncSoul();
      }
      const edge = 10;
      dashing = false;
      if (freezeLeft > 0) {
        dashLeft = 0;
      } else if (dashLeft > 0) {
        dashing = true;
        dashLeft = Math.max(0, dashLeft - dt);
        x = Math.min(innerWidth - edge, Math.max(edge, x + dashX * dashSpeed * dt));
        y = Math.min(innerHeight - edge, Math.max(edge, y + dashY * dashSpeed * dt));
        if (dashLeft === 0) syncSoul();
      } else {
        let dx = 0, dy = 0;
        if (keys.has("ArrowLeft") || keys.has("KeyA") || keys.has("a") || keys.has("A")) dx -= 1;
        if (keys.has("ArrowRight") || keys.has("KeyD") || keys.has("d") || keys.has("D")) dx += 1;
        if (keys.has("ArrowUp") || keys.has("KeyW") || keys.has("w") || keys.has("W")) dy -= 1;
        if (keys.has("ArrowDown") || keys.has("KeyS") || keys.has("s") || keys.has("S")) dy += 1;
        if (dx || dy) {
          const n = Math.hypot(dx, dy);
          faceX = dx / n;
          faceY = dy / n;
          x = Math.min(innerWidth - edge, Math.max(edge, x + faceX * speed * dt));
          y = Math.min(innerHeight - edge, Math.max(edge, y + faceY * speed * dt));
        }
      }
      soul.style.left = x + "px";
      soul.style.top = y + "px";
    }
    movePage(dt);
    updateFoes(dt);
    collect();
    if (playing && freezeLeft > 0) {
      freezeLeft = Math.max(0, freezeLeft - dt);
      if (freezeLeft === 0) {
        graceLeft = 0.7;
        syncSoul();
      }
    }
    drawBits(dt);
    raf = requestAnimationFrame(tick);
  }

  function onKey(e, down) {
    if (!active) return;
    if (board && e.target && e.target.closest("input,textarea")) {
      if (e.key === "Escape" && down) stop();
      return;
    }
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " ", "a", "A", "d", "D", "w", "W", "s", "S", "PageUp", "PageDown", "Home", "End"].includes(e.key) || ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "KeyA", "KeyD", "KeyW", "KeyS"].includes(e.code)) {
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
    if ((e.key === " " || e.code === "Space") && down) {
      e.preventDefault();
      if (!e.repeat && !spaceHeld) {
        spaceHeld = true;
        tryDash();
      }
      return;
    }
    if ((e.key === " " || e.code === "Space") && !down) {
      spaceHeld = false;
      return;
    }
    if (down) {
      keys.add(e.key);
      if (e.code) keys.add(e.code);
    } else {
      keys.delete(e.key);
      if (e.code) keys.delete(e.code);
    }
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
    foes = [];
    shots = [];
    pulses = [];
    spawnWait = 1.7;
    spaceHeld = false;
    dashCool = 0;
    dashLeft = 0;
    dashX = 0;
    dashY = -1;
    dashing = false;
    faceX = 0;
    faceY = -1;
    freezeLeft = 0;
    graceLeft = 0;
    lead = document.createElement("div");
    lead.id = "egg-lead";
    lead.setAttribute("aria-hidden", "true");
    document.body.insertBefore(lead, document.body.firstChild);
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
    syncSoul();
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
    stopMusic(false);
    cancelAnimationFrame(raf);
    cancelAnimationFrame(fadeRaf);
    fadeRaf = 0;
    clearTimeout(cueTimer);
    cueTimer = 0;
    clearTimeout(finishTimer);
    finishTimer = 0;
    saving = false;
    keys.clear();
    bits = [];
    foes = [];
    shots = [];
    pulses = [];
    freezeLeft = 0;
    graceLeft = 0;
    dashLeft = 0;
    dashCool = 0;
    dashing = false;
    spaceHeld = false;
    unwrapWords(shell);
    if (soul) soul.remove();
    if (hud) hud.remove();
    if (fx) fx.remove();
    if (ready) ready.remove();
    if (muteBtn) muteBtn.remove();
    if (board) board.remove();
    if (runway) runway.remove();
    if (lead) lead.remove();
    soul = hud = fx = ctx = runway = lead = ready = muteBtn = board = null;
    restoreLists();
    bindScrollLock(false);
    document.documentElement.classList.remove("game");
    document.querySelector("footer").scrollIntoView({ block: "end" });
    egg.focus();
  }

  addEventListener("keydown", (e) => onKey(e, true));
  addEventListener("keyup", (e) => onKey(e, false));
  addEventListener("blur", () => {
    keys.clear();
    spaceHeld = false;
  });
  addEventListener("resize", () => {
    if (!active) return;
    sizeFx();
    applyCam();
  });

  window.EggGame = { start, stop, finish: () => finishRun(true) };
})();

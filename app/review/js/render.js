/**
 * render.js — drawing for Stratify set review.
 *   drawFrame     skeleton overlay, angle labels, midfoot line, hand path
 *   drawChart     movement trace with rep stamps and a playhead
 *   resultCard    1080×1350 PNG card for sharing one set
 *   compareCard   1080×1350 PNG card, before and after side by side
 */
(function (root) {
  'use strict';

  const COLOR = {
    base: '#4BA3FF', ok: '#22D4A0', near: '#F6A63C', fault: '#EF4444',
    text: '#EEF2F8', muted: '#A3AEC2', dim: '#5D6880', bg: '#0A0D13', card: '#111723', panel: '#161D2B',
  };
  const FONT = '"Schibsted Grotesk", system-ui, sans-serif';

  // Which bones light up when a check misses.
  const METRIC_BONES = {
    heelRise: ['ank-heel', 'heel-toe'],
    hipsRiseFirst: ['sh-hip'], shoulderAheadBottom: ['sh-hip'], torsoShrink: ['sh-hip'],
    leanBackTop: ['sh-hip'], leanBackPress: ['sh-hip'], torsoSwing: ['sh-hip'], dipTorsoTilt: ['sh-hip'],
    hipAboveKnee: ['hip-knee'],
    kneeBendIncrease: ['hip-knee', 'knee-ank'], kneeDipBeforePress: ['hip-knee', 'knee-ank'],
    wristAheadBelowKnee: ['sh-el', 'el-wr'], wristAheadTop: ['sh-el', 'el-wr'],
    wristAboveMidThigh: ['el-wr'], wristAboveChinBottom: ['el-wr'], wristAboveChinFar: ['el-wr'],
    elbowTop: ['sh-el', 'el-wr'], elbowStart: ['sh-el', 'el-wr'],
  };
  const BONES = [['ear', 'sh'], ['sh', 'el'], ['el', 'wr'], ['sh', 'hip'], ['hip', 'knee'], ['knee', 'ank'], ['ank', 'heel'], ['heel', 'toe'], ['ank', 'toe']];
  const RANK = { ok: 0, na: 0, near: 1, fault: 2 };

  function boneStatus(ctx, result, rules, i) {
    const k = ctx.repOf[i];
    const out = {};
    if (k < 0 || !result || !result.reps[k]) return out;
    const rep = result.reps[k];
    for (const ch of rep.checks) {
      const rule = rules[ch.id];
      const bones = rule && METRIC_BONES[rule.metric];
      if (!bones) continue;
      for (const b of bones) if ((RANK[ch.status] || 0) > (RANK[out[b]] || 0)) out[b] = ch.status;
    }
    return out;
  }

  function label(g, text, x, y, size, color, bg) {
    g.font = `600 ${size}px ${FONT}`;
    const w = g.measureText(text).width, pad = size * 0.35;
    if (bg) { g.fillStyle = bg; roundRect(g, x - pad, y - size - pad * 0.4, w + pad * 2, size + pad * 1.4, size * 0.3); g.fill(); }
    g.fillStyle = color; g.fillText(text, x, y);
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  /**
   * Draw the overlay for frame i onto g (a 2D context sized w×h, matching
   * the video's displayed box). ctx is the analysis context.
   */
  function drawFrame(g, w, h, ctx, result, rules, i, opts) {
    opts = opts || {};
    if (!ctx || i < 0 || i >= ctx.N) return;
    const sx = w / ctx.W, sy = h / ctx.H, s = Math.min(sx, sy);
    const pts = ctx.pDraw || ctx.p;
    const P = (nm, k) => { const pt = pts[nm][k == null ? i : k]; return { x: pt.x * sx, y: pt.y * sy }; };
    // Hide a point the tracker can barely see, such as a foot out of frame.
    const seen = (nm) => !ctx.vis || !ctx.vis[nm] || ctx.vis[nm][i] >= 0.5;
    const lw = Math.max(2, 5 * s * (ctx.H / 1000));
    const fs = Math.max(11, Math.round(h / 38));
    const st = boneStatus(ctx, result, rules, i);
    const shaky = ctx.shaky[i];
    g.save();
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (shaky) g.globalAlpha = 0.45;

    // Midfoot line (where a loaded bar wants to stay).
    if (ctx.liftId !== 'pulldown') {
      const mx = ctx.c.midfootX[i] * sx;
      g.setLineDash([6, 8]); g.strokeStyle = 'rgba(238,242,248,0.35)'; g.lineWidth = Math.max(1, lw * 0.4);
      g.beginPath(); g.moveTo(mx, 0); g.lineTo(mx, h); g.stroke(); g.setLineDash([]);
    }

    // Hand path over the last 1.5 s.
    const back = Math.round(ctx.fps * 1.5);
    for (let k = Math.max(0, i - back); k < i; k += 2) {
      const pt = P('wr', k); const a = (k - (i - back)) / back;
      g.fillStyle = `rgba(75,163,255,${0.15 + 0.5 * a})`;
      g.beginPath(); g.arc(pt.x, pt.y, lw * 0.45, 0, Math.PI * 2); g.fill();
    }

    // Bones.
    for (const [a, b] of BONES) {
      // From the front the ear-to-shoulder line reads as a stray line by the face (Chris, Dec 28).
      if (ctx.frontClip && a === 'ear') continue;
      const key = a + '-' + b;
      const status = st[key];
      g.strokeStyle = status === 'fault' ? COLOR.fault : status === 'near' ? COLOR.near : (ctx.repOf[i] >= 0 ? COLOR.ok : COLOR.base);
      g.lineWidth = status === 'fault' ? lw * 1.4 : lw;
      if (!seen(a) || !seen(b)) continue;
      const pa = P(a), pb = P(b);
      g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(pb.x, pb.y); g.stroke();
    }
    // From the front or back, draw the far side as well, joined across the
    // shoulders and hips (Chris, Dec 28: front view showed one side only).
    if (ctx.frontClip && ctx.pDraw2) {
      const Q = (nm) => { const pt = ctx.pDraw2[nm][i]; return { x: pt.x * sx, y: pt.y * sy }; };
      const seen2 = (nm) => !ctx.vis2 || ctx.vis2[nm][i] >= 0.5;
      g.strokeStyle = ctx.repOf[i] >= 0 ? COLOR.ok : COLOR.base; g.lineWidth = lw;
      const segs = BONES.filter(([a, b]) => a !== 'ear' && seen2(a) && seen2(b)).map(([a, b]) => [Q(a), Q(b)]);
      for (const nm of ['sh', 'hip']) if (seen(nm) && seen2(nm)) segs.push([P(nm), Q(nm)]);
      for (const [pa, pb] of segs) { g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(pb.x, pb.y); g.stroke(); }
      for (const nm of ['sh', 'el', 'wr', 'hip', 'knee', 'ank', 'heel', 'toe']) {
        if (!seen2(nm)) continue;
        const pt = Q(nm); g.fillStyle = COLOR.text; g.beginPath(); g.arc(pt.x, pt.y, lw * 0.75, 0, Math.PI * 2); g.fill();
      }
    }
    // Joints.
    for (const nm of ['sh', 'el', 'wr', 'hip', 'knee', 'ank', 'heel', 'toe']) {
      if (!seen(nm)) continue;
      const pt = P(nm);
      g.fillStyle = COLOR.text; g.beginPath(); g.arc(pt.x, pt.y, lw * 0.75, 0, Math.PI * 2); g.fill();
    }

    // Angle labels at the joints that matter for this lift.
    if (opts.angles !== false) {
      const side = ctx.facing > 0 ? -1 : 1; // put labels behind the lifter
      const tag = (nm, v) => { const pt = P(nm); label(g, Math.round(v) + '°', pt.x + side * fs * (side < 0 ? 3.2 : 0.9), pt.y + fs * 0.35, fs, COLOR.text, 'rgba(10,13,19,0.72)'); };
      if (ctx.liftId === 'squat' || ctx.liftId === 'rdl') { tag('knee', ctx.c.knee[i]); tag('hip', ctx.c.hipAng[i]); }
      if (ctx.liftId === 'ohp' || ctx.liftId === 'pulldown') tag('el', ctx.c.elbow[i]);
    }
    g.restore();

    // Top-left status.
    if (opts.hud !== false) {
      const rep = ctx.repOf[i];
      const txt = (rep >= 0 ? `Rep ${rep + 1} · ` : '') + ctx.phase[i];
      label(g, txt, fs * 0.8, fs * 1.7, fs, COLOR.text, 'rgba(10,13,19,0.72)');
      if (shaky) label(g, 'Tracking unsure here', fs * 0.8, fs * 3.4, Math.round(fs * 0.85), COLOR.near, 'rgba(10,13,19,0.72)');
    }
  }

  /** Movement trace across the set, rep stamps, playhead at frame i. */
  function drawChart(canvas, ctx, result, i, opts) {
    opts = opts || {};
    const dpr = root.devicePixelRatio || 1;
    const cw = canvas.clientWidth || canvas.width, ch = canvas.clientHeight || canvas.height;
    if (canvas.width !== Math.round(cw * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    if (!ctx) return;
    const padL = 8, padR = 8, padT = 22, padB = 18;
    const X = (k) => padL + (k / Math.max(1, ctx.N - 1)) * (cw - padL - padR);
    const lo = Math.min(...ctx.e.filter(Number.isFinite)), hi = Math.max(...ctx.e.filter(Number.isFinite));
    const Y = (v) => padT + (1 - (v - lo) / Math.max(1e-6, hi - lo)) * (ch - padT - padB);
    // Rep bands and stamps.
    (result ? result.reps : []).forEach((r) => {
      g.fillStyle = 'rgba(30,143,225,0.08)';
      g.fillRect(X(r.start), padT, X(r.end) - X(r.start), ch - padT - padB);
      const col = r.score == null ? COLOR.dim : r.score >= 90 ? COLOR.ok : r.score >= 75 ? COLOR.near : COLOR.fault;
      g.font = `600 11px ${FONT}`; g.fillStyle = col; g.textAlign = 'center';
      g.fillText(`R${r.n}` + (r.score != null ? ` · ${r.score}` : ''), X(r.peak), 13);
      g.fillStyle = COLOR.muted; g.font = `500 10px ${FONT}`;
      g.fillText(`${r.ecc.toFixed(1)}s / ${r.conc.toFixed(1)}s`, X(r.peak), ch - 4);
    });
    g.textAlign = 'left';
    // Shaky frames.
    g.fillStyle = 'rgba(246,166,60,0.25)';
    for (let k = 0; k < ctx.N; k++) if (ctx.shaky[k]) g.fillRect(X(k), ch - padB, Math.max(1, X(1) - X(0)), 3);
    // Trace.
    g.strokeStyle = COLOR.base; g.lineWidth = 2; g.beginPath();
    ctx.e.forEach((v, k) => { if (!Number.isFinite(v)) return; const x = X(k), y = Y(v); if (k === 0) g.moveTo(x, y); else g.lineTo(x, y); });
    g.stroke();
    // Playhead.
    if (i != null && i >= 0) {
      g.strokeStyle = COLOR.text; g.lineWidth = 1; g.beginPath(); g.moveTo(X(i), padT - 4); g.lineTo(X(i), ch - padB); g.stroke();
    }
  }

  /* ── Share cards ── */
  function wrap(g, text, x, y, maxW, lineH) {
    const words = String(text || '').split(/\s+/); let line = '', yy = y;
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (g.measureText(t).width > maxW && line) { g.fillText(line, x, yy); line = w; yy += lineH; } else line = t;
    }
    if (line) g.fillText(line, x, yy);
    return yy + lineH;
  }

  /** Draw a frame image (video or blank) with overlay into a box. */
  function frameInto(g, box, src, ctx, result, rules, i) {
    const { x, y, w, h } = box;
    g.save(); roundRect(g, x, y, w, h, 24); g.clip();
    g.fillStyle = COLOR.panel; g.fillRect(x, y, w, h);
    const ar = ctx.W / ctx.H; let dw = w, dh = w / ar; if (dh > h) { dh = h; dw = h * ar; }
    const dx = x + (w - dw) / 2, dy = y + (h - dh) / 2;
    if (src) { try { g.drawImage(src, dx, dy, dw, dh); } catch (e) { /* blank */ } }
    g.translate(dx, dy);
    drawFrame(g, dw, dh, ctx, result, rules, i, { hud: false });
    g.restore();
  }

  function header(g, W, sub) {
    g.fillStyle = COLOR.bg; g.fillRect(0, 0, W, 1350);
    g.fillStyle = COLOR.text; g.font = `700 40px ${FONT}`; g.fillText('Stratify Performance Lab', 60, 92);
    g.fillStyle = COLOR.muted; g.font = `500 28px ${FONT}`; g.fillText(sub, 60, 136);
  }
  function footer(g) {
    g.fillStyle = COLOR.dim; g.font = `500 21px ${FONT}`;
    g.fillText('Measured from one side-view phone video. Distances are shares of body length.', 60, 1300);
  }

  function resultCard(o) {
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
    const g = c.getContext('2d');
    header(g, 1080, o.title);
    frameInto(g, { x: 60, y: 170, w: 420, h: 640 }, o.frameSource, o.ctx, o.result, o.rules, o.frame);
    // Cue block.
    const r = o.result; let y = 200;
    g.fillStyle = COLOR.muted; g.font = `600 24px ${FONT}`; g.fillText(o.cueLabel || 'Cue', 520, y); y += 46;
    g.fillStyle = COLOR.text; g.font = `700 38px ${FONT}`; y = wrap(g, o.cue, 520, y, 500, 46) + 10;
    if (o.why) { g.fillStyle = COLOR.muted; g.font = `600 24px ${FONT}`; g.fillText('Why', 520, y); y += 36; g.fillStyle = COLOR.text; g.font = `500 27px ${FONT}`; y = wrap(g, o.why, 520, y, 500, 36) + 10; }
    if (o.next) { g.fillStyle = COLOR.muted; g.font = `600 24px ${FONT}`; g.fillText('Next set', 520, y); y += 36; g.fillStyle = COLOR.text; g.font = `500 27px ${FONT}`; y = wrap(g, o.next, 520, y, 500, 36); }
    // Score.
    if (r.setScore != null) {
      g.fillStyle = COLOR.muted; g.font = `600 24px ${FONT}`; g.fillText('Set score', 520, 760);
      g.fillStyle = COLOR.text; g.font = `700 64px ${FONT}`; g.fillText(String(r.setScore), 520, 820);
      g.fillStyle = COLOR.dim; g.font = `500 20px ${FONT}`; g.fillText('100 minus points for each check missed', 640, 812);
    }
    // Rep table.
    const cols = ['Rep', 'Down', 'Up', r.keyCol.label, 'Score'];
    const cx = [60, 200, 360, 520, 860];
    let ty = 880;
    g.font = `600 24px ${FONT}`; g.fillStyle = COLOR.muted; cols.forEach((t, k) => g.fillText(t, cx[k], ty));
    ty += 14; g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(60, ty, 960, 2); ty += 44;
    g.font = `500 28px ${FONT}`;
    const downUp = (rep) => o.ctx.lift.farIs === 'eccentric' ? [rep.ecc, rep.conc] : [rep.conc, rep.ecc];
    for (const rep of r.reps.slice(0, 8)) {
      const [d, u] = downUp(rep);
      const sc = rep.score == null ? '—' : String(rep.score);
      g.fillStyle = COLOR.text;
      [String(rep.n), d.toFixed(1) + ' s', u.toFixed(1) + ' s', rep.keyText].forEach((t, k) => g.fillText(t, cx[k], ty));
      g.fillStyle = rep.score == null ? COLOR.dim : rep.score >= 90 ? COLOR.ok : rep.score >= 75 ? COLOR.near : COLOR.fault;
      g.fillText(sc, cx[4], ty);
      ty += 44;
    }
    footer(g);
    return c;
  }

  function compareCard(o) {
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
    const g = c.getContext('2d');
    header(g, 1080, o.title);
    const sides = [o.a, o.b];
    sides.forEach((s, k) => {
      const x = 60 + k * 500;
      g.fillStyle = COLOR.muted; g.font = `600 26px ${FONT}`; g.fillText(s.label, x, 200);
      frameInto(g, { x, y: 220, w: 460, h: 700 }, s.frameSource, s.ctx, s.result, o.rules, s.frame);
      let y = 970;
      g.fillStyle = COLOR.text; g.font = `700 52px ${FONT}`; g.fillText(s.result.setScore != null ? String(s.result.setScore) : '—', x, y);
      g.fillStyle = COLOR.dim; g.font = `500 20px ${FONT}`; g.fillText('set score', x + 110, y - 8);
      y += 50;
      g.fillStyle = COLOR.muted; g.font = `500 24px ${FONT}`;
      for (const line of s.lines) { g.fillText(line, x, y); y += 34; }
      g.fillStyle = COLOR.text; g.font = `600 26px ${FONT}`; wrap(g, s.cue, x, y + 10, 440, 34);
    });
    footer(g);
    return c;
  }

  const api = { drawFrame, drawChart, resultCard, compareCard, COLOR, METRIC_BONES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StratifyRender = api;
})(typeof window !== 'undefined' ? window : globalThis);

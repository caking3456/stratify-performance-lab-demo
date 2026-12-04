/**
 * compare.js — Stick-figure compare and report button
 * Stratify Performance Lab
 *
 *  - renderCompare(): side-view stick figure of the user's rep next to a
 *    good rep, with the one joint that matters highlighted
 *      squat:   knee (depth; plus a front view of the knees if they caved)
 *      push-up: elbow (depth, which is what the score measures)
 *  - Full Movement Report button used in the app and the take-home sheet
 */

'use strict';

/* ══════════════════════════════════════════
   FULL MOVEMENT REPORT LINK
   PLACEHOLDER: set this to the page where people get the paid report
   (payment link, booking page or contact page). While it starts with '#',
   the button shows a short "not set up yet" message instead of leaving.
   ══════════════════════════════════════════ */
const FULL_REPORT_URL = '#full-report-link-needed';

function fullReportLinkIsSet() {
  return !!FULL_REPORT_URL && !FULL_REPORT_URL.startsWith('#');
}

function fullReportButtonHtml(extraClass) {
  const external = fullReportLinkIsSet() ? ' target="_blank" rel="noopener"' : '';
  return `<a class="btn btn-report ${extraClass || ''}" href="${FULL_REPORT_URL}"${external}
            onclick="return onFullReportClick(event)">Get your full Movement Report</a>`;
}

function onFullReportClick(e) {
  if (fullReportLinkIsSet()) return true;
  e.preventDefault();
  if (typeof showToast === 'function') showToast('The full report link is not set up yet.');
  return false;
}

/* ══════════════════════════════════════════
   STICK FIGURE GEOMETRY
   Every figure is drawn in a 130 × 170 box, ground at y = 160.
   depth: 0 = standing / arms straight, 1 = a good bottom position.
   ══════════════════════════════════════════ */
const FIG_W = 130, FIG_H = 170, GROUND = 160;

function polar(p, len, deg) {
  // deg measured from straight up, clockwise (positive = toward +x)
  const r = deg * Math.PI / 180;
  return { x: p.x + len * Math.sin(r), y: p.y - len * Math.cos(r) };
}

function squatSidePose(depth) {
  const d = Math.max(0, Math.min(1, depth));
  const ankle    = { x: 62, y: GROUND - 4 };
  const toe      = { x: 80, y: GROUND - 2 };
  const knee     = polar(ankle, 44, 6 + 30 * d);            // shin leans forward
  const hip      = polar(knee, 44, -(4 + 96 * d));          // thigh folds back to just below level
  const shoulder = polar(hip, 50, 4 + 38 * d);              // trunk leans forward
  const head     = polar(shoulder, 13, 4 + 30 * d);
  const hand     = polar(shoulder, 38, 90 + 10 * (1 - d));  // arms forward for balance
  return {
    bones: [[toe, ankle], [ankle, knee], [knee, hip], [hip, shoulder], [shoulder, hand]],
    joints: { ankle, knee, hip, shoulder },
    head,
  };
}

function pushupSidePose(depth) {
  const d = Math.max(0, Math.min(1, depth));
  // Top: arms straight, shoulder over the hand. Bottom: forearm near vertical,
  // upper arm level, elbow bent to about 90 degrees and pointing back.
  const hand     = { x: 88, y: GROUND - 2 };
  const ankle    = { x: 6,  y: GROUND - 4 };
  const elbow    = { x: lerp(88, 82, d),  y: lerp(GROUND - 28, GROUND - 36, d) };
  const shoulder = { x: lerp(88, 106, d), y: lerp(GROUND - 54, GROUND - 28, d) };
  const hip  = { x: lerp(ankle.x, shoulder.x, 0.48), y: lerp(ankle.y, shoulder.y, 0.48) };
  const bx = shoulder.x - ankle.x, by = shoulder.y - ankle.y;
  const bl = Math.hypot(bx, by);
  const head = { x: shoulder.x + (bx / bl) * 13, y: shoulder.y + (by / bl) * 13 - 3 };
  return {
    bones: [[ankle, hip], [hip, shoulder], [shoulder, elbow], [elbow, hand]],
    joints: { ankle, hip, shoulder, elbow, hand },
    head,
  };
}

function squatFrontLegs(cave) {
  // Front view of hips, knees and feet. cave: false = knees over toes, true = knees drift in.
  const hipL = { x: 46, y: 60 },  hipR = { x: 84, y: 60 };
  const ftL  = { x: 40, y: GROUND - 4 }, ftR = { x: 90, y: GROUND - 4 };
  const kneeL = cave ? { x: 56, y: 108 } : { x: 38, y: 108 };
  const kneeR = cave ? { x: 74, y: 108 } : { x: 92, y: 108 };
  return {
    bones: [[hipL, hipR], [hipL, kneeL], [kneeL, ftL], [hipR, kneeR], [kneeR, ftR],
            [{ x: 65, y: 60 }, { x: 65, y: 14 }]],
    joints: { kneeL, kneeR },
    head: null,
  };
}

/* ══════════════════════════════════════════
   SVG DRAWING
   ══════════════════════════════════════════ */
function figureSvg(pose, highlightKeys, tone, label) {
  const stroke = tone === 'good' ? '#3AABFF' : '#C9D3E3';
  const hi     = tone === 'good' ? '#22D4A0' : '#F59E0B';
  const bones = pose.bones.map(([a, b]) =>
    `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"
       stroke="${stroke}" stroke-width="3" stroke-linecap="round"/>`).join('');
  const joints = Object.entries(pose.joints).map(([k, p]) => {
    if (highlightKeys.includes(k)) {
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="9" fill="${hi}" fill-opacity="0.18" stroke="${hi}" stroke-width="2"/>
              <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="${hi}"/>`;
    }
    return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.5" fill="${stroke}"/>`;
  }).join('');
  const head = pose.head
    ? `<circle cx="${pose.head.x.toFixed(1)}" cy="${pose.head.y.toFixed(1)}" r="8" fill="none" stroke="${stroke}" stroke-width="2.5"/>`
    : '';
  return `
    <figure class="fig">
      <svg viewBox="0 0 ${FIG_W} ${FIG_H}" width="${FIG_W}" height="${FIG_H}" role="img" aria-label="${label}">
        <line x1="2" y1="${GROUND}" x2="${FIG_W - 2}" y2="${GROUND}" stroke="rgba(255,255,255,0.12)" stroke-width="1.5"/>
        ${bones}${head}${joints}
      </svg>
      <figcaption class="${tone === 'good' ? 'good' : 'yours'}">${label}</figcaption>
    </figure>`;
}

/* ══════════════════════════════════════════
   DEPTH PER REP
   One bar per rep, plus a plain headline for the pattern.
   ══════════════════════════════════════════ */
const FULL_DEPTH = 0.95;

function depthHeadline(depths) {
  if (!depths.length) return '';
  const shortReps = depths.filter(d => d < FULL_DEPTH).length;
  if (shortReps === 0) return 'Every rep reached full depth.';
  // The fade: a run of full reps, then most of the rest fall short.
  const firstShort = depths.findIndex(d => d < FULL_DEPTH);
  const tail = depths.slice(firstShort);
  const tailShort = tail.filter(d => d < FULL_DEPTH).length;
  if (firstShort >= 2 && tailShort / tail.length >= 0.66) {
    return `Strong start. Depth fades after rep ${firstShort}.`;
  }
  if (shortReps === depths.length) return 'No rep reached full depth this set.';
  return `${shortReps} of ${depths.length} reps stopped short of full depth.`;
}

function depthBarsHtml(summary) {
  const depths = (summary.repDepths || []).map(d => Math.max(0, Math.min(1, d)));
  if (!depths.length) return '';
  const bars = depths.map((d, i) => {
    const h = Math.round(30 + d * 70);   // keep short reps visible
    const warn = d < FULL_DEPTH ? ' warn' : '';
    return `<i class="depth-bar${warn}" style="height:${h}%" title="Rep ${i + 1}: ${Math.round(d * 100)}% depth"></i>`;
  }).join('');
  const label = depths.map((d, i) => `rep ${i + 1} ${Math.round(d * 100)} percent`).join(', ');
  return `
    <p class="depth-headline">${depthHeadline(depths)}</p>
    <div class="compare-sub">Depth per rep</div>
    <div class="depth-bars" role="img" aria-label="Depth per rep: ${label}">${bars}</div>
    <div class="depth-axis"><span>Rep 1</span><span>Rep ${depths.length}</span></div>`;
}

/* ══════════════════════════════════════════
   PICK WHAT TO COMPARE
   Uses the lowest-scoring rep of the set.
   ══════════════════════════════════════════ */
function pickCompareRep(summary) {
  const scores = summary.repScores || [];
  let idx = 0;
  scores.forEach((s, i) => { if (s <= scores[idx]) idx = i; });
  const depths = summary.repDepths || [];
  const depth  = depths[idx] !== undefined ? depths[idx] : 1;
  return { repNum: idx + 1, depth };
}

function compareHtml(exerciseId, summary, opts) {
  const o = opts || {};
  const { repNum, depth } = pickCompareRep(summary);
  const yourLabel = o.yourLabel || `Your rep ${repNum}`;
  const short = depth < 0.95;
  let figs, caption;

  if (exerciseId === 'pushup') {
    figs = figureSvg(pushupSidePose(1), ['elbow'], 'good', 'Good rep') +
           figureSvg(pushupSidePose(depth), ['elbow'], 'yours', yourLabel);
    caption = short
      ? `Watch the elbow. On rep ${repNum} your chest stopped higher than the good rep, which bends the elbows to about 90 degrees.`
      : `Watch the elbow. On rep ${repNum} your depth matched the good rep.`;
  } else {
    figs = figureSvg(squatSidePose(1), ['knee'], 'good', 'Good rep') +
           figureSvg(squatSidePose(depth), ['knee'], 'yours', yourLabel);
    caption = short
      ? `Watch the knee. On rep ${repNum} your hips stopped above knee height. The good rep sits until the hips reach the knees.`
      : `Watch the knee. On rep ${repNum} your depth matched the good rep.`;
  }

  let front = '';
  if (exerciseId === 'squat' && summary.hasValgus) {
    front = `
      <div class="compare-sub">Front view of the knees</div>
      <div class="compare-figs">
        ${figureSvg(squatFrontLegs(false), ['kneeL', 'kneeR'], 'good', 'Knees over toes')}
        ${figureSvg(squatFrontLegs(true),  ['kneeL', 'kneeR'], 'yours', 'Your knees caved in')}
      </div>
      <p class="compare-caption">Your knees drifted in during the set. Keep them pointed over your toes.</p>`;
  }

  return `
    ${depthBarsHtml(summary)}
    <div class="compare-sub">Side view</div>
    <div class="compare-figs">${figs}</div>
    <p class="compare-caption">${caption}</p>
    ${front}`;
}

function renderCompare(exerciseId, summary) {
  const card = document.getElementById('compareCard');
  const body = document.getElementById('compareBody');
  if (!card || !body) return;
  if (!summary || !summary.repScores || !summary.repScores.length) {
    card.style.display = 'none';
    body.innerHTML = '';
    return;
  }
  body.innerHTML = compareHtml(exerciseId, summary);
  card.style.display = '';
}

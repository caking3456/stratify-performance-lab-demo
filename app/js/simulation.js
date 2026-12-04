/**
 * simulation.js — Biomechanics Simulation Engine
 * Stratify Performance Lab
 *
 * Drives a realistic exercise simulation:
 *  - Rep phase cycling (setup → eccentric → bottom → concentric)
 *  - Joint angle interpolation with jitter
 *  - Movement quality scoring
 *  - Fatigue modeling across reps
 *
 * Educational use only. Not a substitute for clinical evaluation.
 */

class BiomechanicsSimulation {
  constructor() {
    this.exercise     = null;
    this.isRunning    = false;
    this._raf         = null;
    this._lastTick    = 0;

    // Session state
    this.repCount      = 0;
    this.targetReps    = 8;
    this.setNumber     = 1;

    // Per-rep data
    this.repScores     = [];
    this.repDepths     = [];   // 0–1 depth reached on each rep (1 = a good bottom)
    this._repTarget    = 1;    // depth this rep will reach

    // Current frame state
    this.phase         = 'setup';   // setup | eccentric | bottom | concentric
    this._phaseTime    = 0;         // seconds elapsed in this phase
    this._phaseDur     = { setup:1.0, eccentric:2.0, bottom:0.5, concentric:1.5 };

    // Interpolated angles (0=top position, 1=bottom position)
    this._depth        = 0;         // 0.0–1.0
    this._targetDepth  = 0;

    // Quality fault state
    this._faultRep     = -1;
    this._hasValgus    = false;

    // Callbacks
    this.onFrame      = null;  // called every animation tick
    this.onRepComplete = null; // called when a rep finishes
    this.onSetComplete = null; // called when targetReps reached
  }

  /* ── Public API ─────────────────────────────────────────── */

  load(exerciseId, targetReps) {
    this.exercise      = getExercise(exerciseId);
    this.targetReps    = targetReps;
    this._reset();
  }

  start() {
    if (this.isRunning) return;
    this.isRunning  = true;
    this._lastTick  = performance.now();
    this._schedule();
  }

  stop() {
    this.isRunning = false;
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = null; }
    return this._buildSetSummary();
  }

  reset() {
    this.stop();
    this._reset();
  }

  /* ── Internal ────────────────────────────────────────────── */

  _reset() {
    this.repCount        = 0;
    this.repScores       = [];
    this.repDepths       = [];
    this._repTarget      = 1;
    this.phase           = 'setup';
    this._phaseTime      = 0;
    this._depth          = 0;
    this._targetDepth    = 0;
    this._faultRep       = Math.floor(Math.random() * 3) + 3; // fault appears rep 3-5
    this._hasValgus      = false;
  }

  _schedule() {
    this._raf = requestAnimationFrame((ts) => {
      if (!this.isRunning) return;
      const dt = Math.min((ts - this._lastTick) / 1000, 0.1); // seconds, capped
      this._lastTick = ts;
      this._tick(dt);
      this._schedule();
    });
  }

  _tick(dt) {
    this._phaseTime += dt;

    // Advance depth based on phase
    switch (this.phase) {
      case 'setup':
        this._depth = 0;
        if (this._phaseTime >= this._phaseDur.setup) this._nextPhase('eccentric');
        break;

      case 'eccentric':
        this._depth = Math.min(this._phaseTime / this._phaseDur.eccentric, 1.0) * this._repTarget;
        if (this._phaseTime >= this._phaseDur.eccentric) this._nextPhase('bottom');
        break;

      case 'bottom':
        this._depth = this._repTarget;
        if (this._phaseTime >= this._phaseDur.bottom) this._nextPhase('concentric');
        break;

      case 'concentric':
        this._depth = Math.max(1.0 - this._phaseTime / this._phaseDur.concentric, 0.0) * this._repTarget;
        if (this._phaseTime >= this._phaseDur.concentric) {
          this._depth = 0;
          this._completeRep();
          this._nextPhase('eccentric'); // start next rep immediately
        }
        break;
    }

    // Build frame and dispatch
    if (this.onFrame) {
      this.onFrame(this._buildFrame());
    }
  }

  _nextPhase(p) {
    if (p === 'eccentric') this._repTarget = this._depthForRep(this.repCount + 1);
    this.phase      = p;
    this._phaseTime = 0;
  }

  // Depth fades a little once the fault rep arrives, as it would with fatigue
  _depthForRep(n) {
    const faded = Math.max(0, n - this._faultRep + 1);
    return Math.max(0.7, 1 - faded * (0.04 + Math.random() * 0.03));
  }

  _completeRep() {
    this.repCount++;
    this.repDepths.push(this._repTarget);

    // Quality degrades with fatigue
    const fatiguePenalty = (this.repCount - 1) * (2.5 + Math.random() * 1.5);
    const faultPenalty   = (this.repCount >= this._faultRep) ? (5 + Math.random() * 8) : 0;
    const baseScore      = 90 + Math.random() * 5;
    const depthPenalty   = (1 - this._repTarget) * 25;
    const score          = Math.max(60, Math.round(baseScore - fatiguePenalty - faultPenalty - depthPenalty));
    this._hasValgus      = (this.repCount >= this._faultRep);

    this.repScores.push(score);

    if (this.onRepComplete) {
      this.onRepComplete({ repNum: this.repCount, score, hasValgus: this._hasValgus });
    }

    if (this.repCount >= this.targetReps) {
      this.isRunning = false;
      if (this.onSetComplete) {
        this.onSetComplete(this._buildSetSummary());
      }
    }
  }

  _buildFrame() {
    const ex    = this.exercise;
    const d     = this._depth; // 0=top, 1=bottom
    const noise = () => (Math.random() - 0.5) * 2.5; // small jitter

    // Interpolate joint angles between top (rest) and bottom (depth) positions
    const base  = ex.baseAngles;
    const angles = {};
    for (const [key, val] of Object.entries(base)) {
      angles[key] = Math.round(val * d + (val * 0.08) * (1 - d) + noise());
    }

    const depthPct = Math.round(d * 95 + 5);

    // Tempo: track approximate eccentric:isometric:concentric ratio
    const tempo = '2:1:2';

    return {
      type:       'frame',
      phase:      this.phase,
      repCount:   this.repCount,
      depthPct,
      tempo,
      angles,
      hasValgus:  this._hasValgus,
      fatigueFlag: this.repCount >= this._faultRep,
    };
  }

  _buildSetSummary() {
    if (!this.repScores.length) return null;

    const avgScore  = Math.round(this.repScores.reduce((a,b) => a+b, 0) / this.repScores.length);
    const fatigue   = scoreDropPct(this.repScores);

    const grade = avgScore >= 88 ? 'Excellent — keep it up' :
                  avgScore >= 78 ? 'Good — a few things to refine' :
                  avgScore >= 65 ? 'Fair — let\'s work on some things' :
                                   'Needs work — try lighter weight and slow it down';

    const summaryText = this._buildSummaryText(avgScore);

    return {
      exercise:     this.exercise.label,
      setNumber:    this.setNumber,
      targetReps:   this.targetReps,
      completedReps:this.repCount,
      avgScore,
      fatiguePct:   fatigue,
      repScores:    [...this.repScores],
      repDepths:    [...this.repDepths],
      grade,
      summaryText,
      recommendations: this.exercise.recommendations,
      hasValgus:        this._hasValgus,
    };
  }

  _buildSummaryText(avgScore) {
    const ex   = this.exercise;
    const reps = this.repCount;
    const faultRep = this._faultRep;

    const scoreContext = avgScore >= 88 ? 'Movement quality was consistently high.' :
                         avgScore >= 78 ? `Movement quality was good through rep ${faultRep - 1}, with notable degradation thereafter.` :
                         `Significant form breakdown occurred beginning at rep ${faultRep}.`;

    return `${reps} of ${this.targetReps} reps completed. ${scoreContext} Check the Tips and Exercises tabs below.`;
  }
}

/* ── Fatigue from movement scores ─────────────────────────
   Percent drop in Movement Score from the first rep to the last.
   Used by the exercise prescription to flag fatigue.
   ─────────────────────────────────────────────────────────── */
function scoreDropPct(scores) {
  if (!scores || scores.length < 2 || !scores[0]) return 0;
  return Math.max(0, Math.round((1 - scores[scores.length - 1] / scores[0]) * 100));
}

function lerp(a, b, t) { return a + (b - a) * t; }

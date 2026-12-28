/**
 * cue-rules.js — the Stratify cue library as data.
 *
 * Source: "Stratify cue library (draft)", Dec 11, 2026.
 * Every trigger is a starting value. Tune them on your own filmed sets,
 * either here or in the app's "Tune triggers" panel (which saves to this
 * browser and can copy the changed values back out as JSON).
 *
 * How to read a rule
 *   id       stable key, used for saved tuning
 *   fault    short name shown in the rep checks
 *   tier     1 control, 2 range of motion, 3 tempo, 4 consistency (1 wins)
 *   metric   which measurement the engine computes (see analysis.js METRICS)
 *   op       'gt' = fault when the value is above the trigger
 *            'lt' = fault when the value is below the trigger
 *   trigger  the starting value
 *   unit     's' seconds, 'deg' degrees, 'pct' percent of a body length,
 *            'x' times the set's fastest rep
 *   scope    'rep' checked on every rep, 'set' checked once per set
 *   cue      what the client hears, 12 words or fewer
 *   next     what the next set should look like
 *   why      one number from this set. Fills {count} {n} {worst} {trigger}
 *   fine     when this is not a fault (shown in the tune panel)
 *   variants only for these variants of the lift
 *   coachReview  flag sends the set to coach review and gives no cue
 *   draft    wording not yet in Chris's library; confirm before use
 *
 * Angles are the inside angle at the joint, 180 = straight.
 * Distances are a share of a body length (foot, thigh, arm, standing
 * height) because one phone camera has no scale.
 */
(function (root) {
  'use strict';

  const RULES = {
    version: '2026-12-19',

    tracking: {
      minVisibility: 0.6,   // pose model's visibility score per key point
      maxShakyShare: 0.2,   // more than this share of shaky frames: no cue
      // Side-view check: mean of shoulder and hip width over torso length.
      // Side-view clips measured 0.0-0.25, front and back views 0.44-0.89.
      maxViewWidth: 0.35,
    },

    flagging: {
      minReps: 2,           // a fault must show in at least 2 reps...
      minShare: 1 / 3,      // ...or a third of the set, whichever is more
    },

    scoring: {
      // Rep score = 100 minus these points for each check the rep missed.
      // A borderline check costs half.
      penalty: { 1: 20, 2: 15, 3: 10, 4: 5 },
      // Borderline = within this distance of the trigger, per unit.
      nearBand: { s: 0.25, deg: 3, pct: 1.5, x: 0.1 },
    },

    timing: {
      // A rep starts when the joint has moved this share of the way from
      // rest, and reaches the far end within this share of its peak.
      startLevel: 0.05,
      farLevel: 0.03,
    },

    loadDrop: {
      tiers: [1, 2],
      overShare: 0.5,       // tier 1 or 2 fault on more than half the reps
      text: 'If appropriate for your training goal, consider a lighter load.',
    },

    messages: {
      clean: 'Clean set. Keep this weight and tempo next set.',
      cleanWhy: 'Every check passed on {n} of {n} reps.',
      cleanNext: 'Same weight, same tempo.',
      sameCue: 'Same cue as last set, because that fault is still there.',
      coachReview: 'The projected shoulder-to-hip distance changed. Camera angle or posture may explain it. A coach should review the footage; this is not a measurement of spinal curvature.',
      shaky: 'Tracking was shaky on {share}% of frames, so the app gives no cue for this set.',
      shakyNext: 'Film again from the side, phone at hip height, about 2 to 3 m away, whole body and any equipment in frame.',
      shakyLeftOut: '{k} rep(s) with unsure tracking were left out of the checks and score.',
      tooFew: 'The app found {n} full rep(s). It needs at least 2 to give a cue.',
      tooFewNext: 'Film the whole set, with a 2-second still start.',
      view: 'This set looks filmed from the front or back, so the app gives no cue. Side-view checks only work from the side.',
      viewNext: 'Film again from the side, phone at hip height, about 2 to 3 m away, whole body and any equipment in frame.',
      lying: 'This looks like a press on a bench, so the app gives no cue. The press review is for standing presses for now.',
      lyingNext: 'To review a standing press, film it from the side with your whole body in frame. Bench and incline press reviews are not built yet.',
      // Press filmed from the front: a bench or incline clip shouldn't be sent to film again from the side.
      viewNextPress: 'Film a standing press from the side, phone at hip height, about 2 to 3 m away, whole body in frame. Bench and incline press reviews are not built yet.',
      viewLeftOut: '{k} rep(s) filmed from the front or back were left out of the checks and score.',
      // Fixed line when the client says the set hurt. Chris to word this.
      pain: 'Stop this exercise for today and check with your coach or a clinician.',
    },

    lifts: {
      squat: {
        label: 'Squat',
        sub: 'Side view',
        variants: { unspecified: 'Select squat style', back: 'Back squat', goblet: 'Goblet squat', bodyweight: 'Bodyweight squat' },
        rules: [
          {
            id: 'squat.heels', fault: 'Heels lift', tier: 1,
            metric: 'heelRise', op: 'gt', trigger: 2, unit: 'pct', scope: 'rep',
            cue: 'Push the floor away through your whole foot.',
            next: 'Heels stay down on every rep.',
            why: 'Your heels came up on {count} of {n} reps, as much as {worst} of your height.',
            fine: 'Lifting shoes raise the heel the whole time; only a heel that rises during the rep counts.',
          },
          {
            id: 'squat.hipsFirst', fault: 'Hips rise first', tier: 1,
            metric: 'hipsRiseFirst', op: 'gt', trigger: 10, unit: 'deg', scope: 'rep',
            cue: 'Keep your torso controlled as you stand.',
            next: 'Chest angle holds within 5 degrees from the bottom to knee height.',
            why: 'Your chest tipped forward {worst} on the way up on {count} of {n} reps.',
            fine: 'Low-bar squats lean more the whole way, so the rule looks only at the change in lean.',
          },
          {
            id: 'squat.barForward', fault: 'Shoulders ahead of midfoot (proxy)', tier: 1,
            variants: ['back'],
            metric: 'shoulderAheadBottom', op: 'gt', trigger: 33, unit: 'pct', scope: 'rep',
            cue: 'Keep a controlled torso as you descend.',
            next: 'Review the projected shoulder position; it is not a bar-path measurement.',
            why: 'At the bottom your shoulders sat {worst} of a foot length ahead of midfoot on {count} of {n} reps.',
            fine: 'None.',
          },
          {
            id: 'squat.depth', fault: 'Above reference depth', tier: 2,
            // Trigger 8: set by Chris from his own goblet squat clips (Dec 20). The hip
            // landmark sits above the hip crease, so parallel squats read a few % above 0.
            metric: 'hipAboveKnee', op: 'gt', trigger: 8, unit: 'pct', scope: 'rep',
            cue: 'Sit until your hip crease is level with your knees.',
            next: 'Hip crease at knee height on every rep.',
            why: 'Your hips stopped above your knees on {count} of {n} reps, by up to {worst} of a thigh length.',
            fine: 'Box or pin squats to a set height, or a client whose depth target you set.',
          },
          {
            id: 'squat.fastDown', fault: 'Drops too fast', tier: 3,
            // Trigger 0.7 s: Chris, Dec 28 (was 0.6 s from Dec 20). He wants his
            // bodyweight and goblet squats (descents 0.53 to 0.67 s) cued to slow down.
            metric: 'eccTime', op: 'lt', trigger: 0.7, unit: 's', scope: 'rep',
            cue: 'Slow the way down.',
            next: 'Lower each rep a little slower than this set, under control to the bottom.',
            why: '{count} of {n} reps took under {trigger} on the way down, the quickest in {worst}.',
            fine: 'Speed or jump work done on purpose.',
          },
          {
            id: 'squat.uneven', fault: 'Uneven depth', tier: 4,
            metric: 'bottomKneeSpread', op: 'gt', trigger: 10, unit: 'deg', scope: 'set',
            cue: 'Touch the same depth on every rep.',
            next: 'All reps within 10 degrees of each other at the bottom.',
            why: 'Your bottom knee angle varied by {worst} across the set.',
            fine: 'None.',
          },
          {
            id: 'squat.slowdown', fault: 'Big slowdown', tier: 4,
            metric: 'concRatio', op: 'gt', trigger: 1.4, unit: 'x', scope: 'rep',
            cue: 'Stop one rep sooner next set.',
            next: 'Same weight, ending the set before the lift slows that much.',
            why: 'Your slowest rep took {worst} as long to stand up as your fastest.',
            fine: 'Sets taken to failure on purpose.',
          },
        ],
      },

      rdl: {
        label: 'RDL',
        sub: 'Romanian deadlift, side view',
        variants: { unspecified: 'Select equipment', barbell: 'Barbell', dumbbell: 'Dumbbell' },
        rules: [
          {
            id: 'rdl.rounding', fault: 'Torso projection changed (experimental)', tier: 1,
            // Trigger 18 (Chris, Dec 20): shoulders rounding forward under dumbbells read 13-14% on a neutral hinge.
            metric: 'torsoShrink', op: 'gt', trigger: 18, unit: 'pct', scope: 'rep',
            coachReview: true,
            cue: '', next: 'Send this video to your coach before your next set.',
            why: 'Shoulder-to-hip distance shrank {worst} from setup on {count} of {n} reps.',
            fine: 'Experimental. The pose model has no points on the spine, so this only sends the set to coach review.',
          },
          {
            id: 'rdl.barAway', fault: 'Hands ahead of midfoot', tier: 1,
            metric: 'wristAheadBelowKnee', op: 'gt', trigger: 33, unit: 'pct', scope: 'rep',
            cue: 'Keep the weights close to your legs.',
            next: 'Review hand position relative to the legs throughout each rep.',
            why: 'Below the knee your hands drifted {worst} of a foot length ahead of midfoot on {count} of {n} reps.',
            fine: 'Trap bar lifts, where the handles sit beside the body.',
          },
          {
            id: 'rdl.leanBack', fault: 'Leans back at the top', tier: 1,
            metric: 'leanBackTop', op: 'gt', trigger: 10, unit: 'deg', scope: 'rep',
            cue: 'Finish tall, like your back is against a wall.',
            next: 'Torso within 5 degrees of vertical at the top.',
            why: 'You leaned back {worst} at the top on {count} of {n} reps.',
            fine: 'None.',
          },
          {
            id: 'rdl.squatting', fault: 'Squatting the RDL', tier: 2,
            metric: 'kneeBendIncrease', op: 'gt', trigger: 30, unit: 'deg', scope: 'rep',
            cue: 'Push your hips back to the wall behind you.',
            next: 'Knee angle changes less than 15 degrees during the rep.',
            why: 'Your knees bent {worst} more on the way down on {count} of {n} reps.',
            fine: 'Deadlifts from the floor need more knee bend; this rule is for RDLs only.',
          },
          {
            id: 'rdl.short', fault: 'Short hinge', tier: 2,
            metric: 'wristAboveMidThigh', op: 'gt', trigger: 0, unit: 'pct', scope: 'rep',
            cue: 'Hinge at the hips to your intended range.',
            next: 'Bar reaches the knees or lower on every rep.',
            why: 'Your hands stopped above mid-thigh on {count} of {n} reps.',
            fine: 'A shorter range you set for the client.',
          },
          {
            id: 'rdl.fastDown', fault: 'Drops too fast', tier: 3,
            metric: 'eccTime', op: 'lt', trigger: 1.5, unit: 's', scope: 'rep',
            cue: 'Slow the way down.',
            next: 'Lower each rep a little slower than this set, under control to your end range.',
            why: '{count} of {n} reps took under {trigger} on the way down, the quickest in {worst}.',
            fine: 'Deadlift lowering can be quicker; this rule is for RDLs only.',
          },
          {
            id: 'rdl.slowdown', fault: 'Big slowdown', tier: 4,
            metric: 'concRatio', op: 'gt', trigger: 1.4, unit: 'x', scope: 'rep',
            cue: 'Stop one rep sooner next set.',
            next: 'Same weight, ending the set before the lift slows that much.',
            why: 'Your slowest rep took {worst} as long to stand up as your fastest.',
            fine: 'Sets taken to failure on purpose.',
          },
        ],
      },

      ohp: {
        label: 'Overhead press',
        sub: 'Standing press, side view',
        variants: { strict: 'Strict press', push: 'Push press' },
        rules: [
          {
            id: 'ohp.leanBack', fault: 'Leans back', tier: 1,
            metric: 'leanBackPress', op: 'gt', trigger: 10, unit: 'deg', scope: 'rep',
            cue: 'Squeeze your glutes and stand like your back is on a wall.',
            // Measured from your stance in the rack before each rep (Chris, Dec 28).
            next: 'Lean no more than 10 degrees past your starting stance; take 5 to 10% off if needed.',
            why: 'You leaned back {worst} past your starting stance while pressing on {count} of {n} reps.',
            fine: 'A lean of 5 to 10 degrees to clear the face is normal.',
          },
          {
            id: 'ohp.barForward', fault: 'Hands ahead of midfoot', tier: 1,
            metric: 'wristAheadTop', op: 'gt', trigger: 25, unit: 'pct', scope: 'rep',
            cue: 'Finish with the weights over your base of support.',
            next: 'Review hand position relative to midfoot at the top.',
            why: 'At the top your hands finished {worst} of a foot length ahead of midfoot on {count} of {n} reps.',
            fine: 'None.',
          },
          {
            id: 'ohp.pushDip', fault: 'Dip tips forward', tier: 1,
            metric: 'dipTorsoTilt', op: 'gt', trigger: 5, unit: 'deg', scope: 'rep',
            variants: ['push'], draft: true,
            cue: 'Dip straight down with your chest tall.',
            next: 'Torso within 5 degrees of vertical in the dip.',
            why: 'Your torso tipped {worst} in the dip on {count} of {n} reps.',
            fine: 'Push press only. Cue wording is a draft, not yet in the library.',
          },
          {
            id: 'ohp.lockout', fault: 'Not locked out', tier: 2,
            // Off by default (Chris, Dec 20): from the side, dumbbells hide the arm and the
            // elbow reads 15-20 degrees short of straight. Coach can switch it on in Tune.
            off: true,
            metric: 'elbowTop', op: 'lt', trigger: 165, unit: 'deg', scope: 'rep',
            cue: 'Punch the ceiling at the top.',
            next: 'Elbows straight at the top on every rep.',
            why: 'Your elbows stopped at {worst} at the top on {count} of {n} reps.',
            fine: 'Elbows that can’t fully straighten; you set that client’s top angle.',
          },
          {
            id: 'ohp.shortBottom', fault: 'Short bottom', tier: 2,
            metric: 'wristAboveChinBottom', op: 'gt', trigger: 0, unit: 'pct', scope: 'rep',
            cue: 'Return to your intended shoulder-height starting position.',
            next: 'Return to a consistent rack position within your chosen range.',
            why: 'Your hands turned around above your chin on {count} of {n} reps.',
            fine: 'Pin presses or partial reps on purpose.',
          },
          {
            id: 'ohp.legDrive', fault: 'Leg drive on a strict press', tier: 3,
            metric: 'kneeDipBeforePress', op: 'gt', trigger: 10, unit: 'deg', scope: 'rep',
            variants: ['strict'],
            cue: 'Lock your knees and let your arms do the work.',
            next: 'Knees stay straight the whole set.',
            why: 'Your knees bent {worst} before the press on {count} of {n} reps.',
            fine: 'Switch the lift to push press and the app checks the dip instead.',
          },
          {
            id: 'ohp.fastDown', fault: 'Drops too fast', tier: 3,
            metric: 'eccTime', op: 'lt', trigger: 1.0, unit: 's', scope: 'rep',
            cue: 'Lower it for a two count.',
            next: 'Every rep lowers for 2 seconds.',
            why: '{count} of {n} reps came down in under {trigger}, the quickest in {worst}.',
            fine: 'None.',
          },
          {
            id: 'ohp.slowdown', fault: 'Big slowdown', tier: 4,
            metric: 'concRatio', op: 'gt', trigger: 1.4, unit: 'x', scope: 'rep',
            cue: 'Stop one rep sooner next set.',
            next: 'Same weight, ending the set before the lift slows that much.',
            why: 'Your slowest press took {worst} as long as your fastest.',
            fine: 'Sets taken to failure on purpose.',
          },
        ],
      },

      pulldown: {
        label: 'Lat pulldown',
        sub: 'Seated pulldown, side view',
        rules: [
          {
            id: 'pulldown.swing', fault: 'Torso swing', tier: 1,
            metric: 'torsoSwing', op: 'gt', trigger: 15, unit: 'deg', scope: 'rep',
            cue: 'Lock your chest in place and pull the bar to it.',
            next: 'Torso angle stays within 10 degrees through the rep.',
            why: 'Your torso swung {worst} during the rep on {count} of {n} reps.',
            fine: 'A steady lean back of 10 to 20 degrees is fine, so the rule looks only at the change in lean.',
          },
          {
            id: 'pulldown.short', fault: 'Short pull', tier: 2,
            metric: 'wristAboveChinFar', op: 'gt', trigger: 0, unit: 'pct', scope: 'rep',
            cue: 'Pull the bar to your upper chest.',
            next: 'Full pull on every rep.',
            why: 'The bar stopped above your chin on {count} of {n} reps.',
            fine: 'Programs that pull only to the chin.',
          },
          {
            id: 'pulldown.armsLong', fault: 'Arms not long at the top', tier: 2,
            metric: 'elbowStart', op: 'lt', trigger: 160, unit: 'deg', scope: 'rep',
            cue: 'Let your arms get all the way long at the top.',
            next: 'Arms straight at the top on every rep.',
            why: 'Your elbows stayed at {worst} at the top on {count} of {n} reps.',
            fine: 'Long-length partial reps on purpose.',
          },
          {
            id: 'pulldown.fastReturn', fault: 'Drops the return', tier: 3,
            metric: 'eccTime', op: 'lt', trigger: 1.0, unit: 's', scope: 'rep',
            cue: 'Let the bar back up for a two count.',
            next: 'Every return takes 2 seconds.',
            why: '{count} of {n} reps went back up in under {trigger}, the quickest in {worst}.',
            fine: 'None.',
          },
          {
            id: 'pulldown.slowdown', fault: 'Big slowdown', tier: 4,
            metric: 'concRatio', op: 'gt', trigger: 1.4, unit: 'x', scope: 'rep',
            cue: 'Stop one rep sooner next set.',
            next: 'Same weight, ending the set before the lift slows that much.',
            why: 'Your slowest pull took {worst} as long as your fastest.',
            fine: 'Sets taken to failure on purpose.',
          },
        ],
      },
    },

    // Front-view squat checks (camera facing the lifter, or behind). Depth and
    // back angle need a side view; from the front the app checks knees, balance
    // and lowering speed. The knee trigger was set on a set filmed with the knees
    // caving in on purpose; balance is provisional (no shifted set filmed yet).
    front: {
      squat: {
        rules: [
          {
            id: 'front.kneesIn', fault: 'Knees cave in', tier: 1,
            // Knee width over ankle width near the bottom. Set Dec 23 from Chris's front clips:
            // normal reps read 1.24-1.44, reps with the knees caving in on purpose 0.74-1.00.
            metric: 'kneeRatio', op: 'lt', trigger: 1.1, unit: 'x', scope: 'rep',
            cue: 'Push your knees out over your toes.',
            // Which knee came in, from each knee's position against its own foot (Chris, Dec 23).
            cueBySide: {
              left: 'Push your left knee out over your toes.',
              right: 'Push your right knee out over your toes.',
              both: 'Push both knees out over your toes.',
            },
            next: 'Knees over your toes from the bottom all the way up.',
            why: 'On {count} of {n} reps your knees came closer together than your feet near the bottom.',
          },
          {
            id: 'front.shift', fault: 'Shifts to one side', tier: 2,
            // Hip midpoint offset from the feet midpoint, as a share of stance width. Chris's reps: 0.00-0.05.
            metric: 'shift', op: 'gt', trigger: 0.15, unit: 'x', scope: 'rep',
            cue: 'Sit straight down between your feet.',
            next: 'Even weight on both feet, bottom to top.',
            why: 'On {count} of {n} reps your hips drifted toward one foot at the bottom.',
          },
          {
            id: 'front.fastDown', fault: 'Drops too fast', tier: 3,
            // Same trigger and cue as the side-view tempo check (0.7 s, Chris, Dec 28).
            metric: 'eccTime', op: 'lt', trigger: 0.7, unit: 's', scope: 'rep',
            cue: 'Slow the way down.',
            next: 'Lower each rep a little slower than this set, under control to the bottom.',
            why: '{count} of {n} reps took under {trigger} s on the way down.',
          },
        ],
        clean: 'Knees tracked over your feet and your weight stayed even.',
        cleanNext: 'Keep the same set-up next set.',
        tooFew: 'Too few clear reps to check. Film again facing the camera, with both knees and feet in frame the whole set.',
      },
    },
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = RULES;
  else root.STRATIFY_CUE_RULES = RULES;
})(typeof window !== 'undefined' ? window : globalThis);

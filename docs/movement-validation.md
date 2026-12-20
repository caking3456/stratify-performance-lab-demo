# Stratify movement validation — development
The aim is repeatable, traceable measurement, not a medical diagnosis or a universal movement grade.

## Test matrix
- Side-view squat: bodyweight, goblet and back squat; RDL: dumbbell and barbell; overhead press: strict and push; lat pulldown.
- Test complete sets, slow and fast cadence, setup/cooldown, partial clips, both camera-facing directions, clothing/lighting differences and low landmark visibility.
- For each clip, record pseudonymous clip ID, exercise/variant, camera view, manual rep count, manual phase boundary timestamps (two independent reviews when possible), automated count/times, measurement versions, tracking visibility and review disposition.
- Reference angles require an explicit joint/plane convention and timestamped independent annotations; internal angle 180 degrees = straight. Hip bend = 180 minus internal hip angle. Use mean absolute error and bias against the reference; do not treat 2D estimates as joint range measured with clinical instrumentation.
- Provisional engineering targets: count agreement >=95% of sets; angle MAE <=5 degrees against the agreed reference protocol; report confidence intervals/sample size when sufficient. These are proposed engineering goals, not evidence of accuracy.
- Do not upload identifiable footage or raw pose data to GitHub or the development database. Keep footage within the device/private approved test workspace. Use only synthetic pose fixtures in repository tests. Obtain consent before including anyone else in testing.

## Regression checks
Run `node tests/analysis.test.js && node tests/passport.test.mjs && node tests/passport-metrics.test.mjs`.
The rack-position segmentation test is synthetic; retest the real press clip independently before claiming it fixes that footage.
A press with too few reps has no overall score; insufficient quality remains review-required.
The dashboard compares only eligible completed video reviews with retained visibility information and matching movement, variant, engine version and KPI version. Experimental scores remain history-only, not trend metrics. Missing or unknown variants for squat/RDL/press are not treated as comparable sets.

## Staging acceptance
1. Sign in with the test account on the protected staging site.
2. Complete a non-sensitive test video review and verify count/metric results against reference.
3. Save, navigate to Passport in the same tab, confirm history, then reload.
4. Save a second comparable test assessment. Verify baseline/latest/change, metric selector, tracking visibility display and version segregation.
5. Export and inspect metric-only data; switch accounts, verify ownership isolation; sign out and verify no prior history or trend data remain visible.
6. Repeat on mobile. Do not merge to main or accept real client data until the validation and privacy review is complete.

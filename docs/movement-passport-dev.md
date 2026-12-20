# Movement Passport development backend

- Supabase project: stratify-performance-lab-dev (https://vcuxoygdcienatrzkhzx.supabase.co), development only.
- The draft branch connects the Passport and Set Review to Supabase using the publishable key. Never use service-role or secret keys in browser code.
- Supabase Auth email/password; session-scoped login in the current browser tab. Configure Auth Site URL and allowed redirect URLs for the exact HTTPS development preview before testing signup email confirmation. Do not use real client data in development.
- Browser-only legacy records are not migrated automatically; their export remains available. No new video or raw pose frame uploads.
- Records are client-generated and never marked official by this UI or by the authenticated RLS policy. Only video reviews with usable reps can save through the UI; sample and import data excluded.
- RPC saves one assessment and its rep rows atomically; the same set in the current review uses a stable UUID for retry safety. History pulls only the signed-in user's rows, and deletion cascades to rep metrics.
- The SDK is pinned to 2.120.1 on jsDelivr for the no-build prototype. Before public release, bundle/vendor the pinned dependency with a lockfile and review CSP, privacy, consent, authentication, retention, and data protection.
- Test on a private staging URL: create/verify two test accounts; sign in as A, save a real non-sensitive test set, confirm history/export and retry behavior; sign in as B, confirm empty history; sign back into A, delete the assessment and check history. No production launch until reviewed.

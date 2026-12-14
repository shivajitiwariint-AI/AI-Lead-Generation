# Discovery subscription enforcement

Plan and payment behavior is unchanged. Existing Plan rows are authoritative. Discovery GET checks research and read permission. Mutations check the active subscription and research write permission. Profile edits add company settings access and the Company Owner role. Accept requires lead write access and checks maxLeads inside the existing capacity lock. A campaign reference requires campaign access and updates require write permission. Automated work retains tenant, plan, operating-mode and AI gates. Free-only controls narrow provider access further.

The rate limiter, 20-row import bound, 100-candidate review and five acceptances per run are operational bounds, not extra plan entitlements. A saved search grants no paid feature or campaign activation. No Medhavya exception exists.

Existing API guard, plan policy and usage tests passed. Route tests use fixtures. Real payment verification, renewal, database lock contention, end-to-end acceptance at plan capacity and all plan permutations on a live database were not exercised for V2.

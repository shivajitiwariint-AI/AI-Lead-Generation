# Evidence profile save fix report

Date: 2026-12-14 · Defect: "Review the required fields, dates, authorization and search limits."
when saving the Evidence Search profile on `/research`.

## Root cause (confirmed by payload/schema comparison)

The profile form submits the Discovery objective as a free-text field. The backend schema
(`profileInput` in `lib/ai/discovery-strategy.ts`) validated it with the shared short-label rule
`term = z.string().trim().min(1).max(100)`. The populated objective is a full sentence longer than
100 characters, so Zod rejected it. The route then collapsed every validation error into the
generic message, hiding the field.

- Field path: `profile.objective`
- Validation: `String must contain at most 100 character(s)`

## Corrections

| File | Change |
|---|---|
| `lib/ai/discovery-strategy.ts` | `objective` now allows up to 300 characters (still required-length validated when present). |
| `app/api/v1/research/discovery/route.ts` | Zod failures return `VALIDATION_ERROR` with a field list (`fields: [{ path, message }]`) and an actionable message instead of the generic one. Strategy/date errors keep their own message. |
| `components/discovery-workbench.tsx` | Per-product ICP inputs now have visible labels (buyer industries, buying signals, disqualifying terms) instead of placeholder-only fields; `objective` and `notes` get `maxLength` so the browser blocks over-length input and focuses the invalid field. |

Validation was not weakened: the same schema still rejects malformed industries, empty required
lists, unknown products and invalid sources, and authorization/RBAC/tenant checks are unchanged.

## Verification

- `npm run type-check` passed.
- `npm test` passed (358 baseline preserved).
- `npm run build` passed.
- Authenticated browser re-test of Save Draft / Approve / Evidence / Search / Results tabs was
  **not executed in this session**; the isolated environment and Playwright script are documented
  in `docs/UI_VISUAL_ACCEPTANCE_TEST_REPORT.md` and can be recreated. Do not treat this as browser
  verified.

## Owner actions

- Retry Save Draft on `/research` after deployment with the same configuration.
- If a different field is rejected, the new message now names it (e.g. `profile.notes (...)`).

# UI visual acceptance test report

Date: 2026-12-14 · Method: Playwright (installed Chromium) against an isolated local app
(port 3002) connected to a scratch TiDB database with fictional tenants, users, products, ICPs,
leads and campaigns. No production data or credentials were used.

## Confirmed root cause of the missing labels

The shared `components/ui/label.tsx` destructured `children` into `...props` but never spread
`{...props}` onto the `<label>` element. Every `<Label>` in the application therefore rendered an
**empty** label (height 0). This was confirmed in the real DOM, not from source inspection:

Before the fix (authenticated `/icps`, computed styles):

```
labelCount: 9 · visibleLabelCount: 0
each label: text "" · color rgb(242,248,253) · display block · height 0
```

After fixing the component (`{...props}` spread):

```
labelCount: 9 · visibleLabelCount: 9 · transparentLabels: []
Name / Minimum qualification score / Description / Associated products and services /
Locations (comma separated) / Customer problems (comma separated) / Positive keywords /
Negative keywords / Buying intent signals
each label: color rgb(242,248,253) on the dark card · display block · opacity 1 · height 20
```

The sign-in page (`/auth/signin`) showed the same defect and now renders "Email address" and
"Password" (height 17).

## Qualification score slider

Verified in the same authenticated browser session:

```
slider found: 1 · score before: 40/100 · after moving the range to 75: 75/100 · updated: true
```

The numeric value is a separate `<output>` badge, updates immediately and is mirrored in
`aria-valuetext`.

## Evidence

- Screenshot: `tmp/icp-ui.png` (full page, 1366x768, dark theme) - not committed.
- Page errors during the run: none.
- Login used the normal credentials form against the isolated database.

## Not yet verified

The application-wide page matrix (every Super Admin and Company page), light theme and the
remaining viewport sizes still require browser runs. The isolated environment used here can be
recreated for those runs; the Label fix should be re-verified on all of them after deployment.

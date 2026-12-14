# UI component style guide

Short conventions extracted from the existing shared components (`components/ui/*`).

## Forms
- Every field: visible `<Label>` (block, `text-sm font-semibold text-foreground`) associated with
  `htmlFor`/`id`. Placeholders are hints, never the only label.
- Group of buttons (multi-select): `<Label id="...">` + `<div role="group" aria-labelledby="...">`.
- Helper text: `text-[11px] text-muted-foreground` directly under the control.
- Sliders: show the numeric value as a separate `<output>` badge and set `aria-valuetext`.
- Errors: inline, field-specific, `text-destructive`; never silent.

## States
- Loading: spinner inside the card.
- Empty: explain why and offer the next action.
- Error: show the API message plus Retry - never render zero records for a failed request.
- Restricted: explain permission/module/subscription denial; do not show the form.

## Color
- Text: `foreground` / `muted-foreground`; never rely on inheritance for form labels.
- Semantic: success `emerald`, warning `amber`, error `destructive`, info `primary`.
- Do not communicate state by color alone - pair with an icon or text.

## Buttons
- Primary action per card at most; destructive actions use `variant="destructive"` and a
  confirmation dialog.
- Icon-only buttons require `aria-label` and `title`.

## Tables
- Header `text-muted-foreground`, right-align numeric columns, overflow-x container, loading and
  empty rows inside the table body.

# Changelog: @lucida-analytics/cli

## 0.1.16 (2026-12-15)

Fixed:
- `plan` and `pull` no longer fail with `lc-api 404: not found` for a key without insight access: test-account filters are read with `settings:read`, and a key that still cannot read them plans `ingest` and `sdk` as before.
- API errors name the failing request: `lc-api 404: not found (GET /v1/projects/<id>/test-account-filters)`.
- A pulled `settings/testAccountFilters.yaml` with no filters shows `filters: []`.

## 0.1.15 (2026-12-14)

Added:
- `settings/testAccountFilters.yaml` section (plan, apply, `--exit-code`); `plan` fails on an unknown settings section.

## 0.1.14 (2026-12-14)

Added:
- `test-account-filters` kind (replaced by the settings section in 0.1.15).

## 0.1.13 (2026-11-26)

Added:
- `atlas_sso` plan/apply section.

## 0.1.12 (2026-11-25)

Added:
- `origin move` / `origin remove`, doctor origin and worker CSP checks, `init --settings-only`.

## 0.1.11 (2026-11-22)

Added:
- `lucida init` for browser extensions (wxt, plasmo, chrome-extension).

## 0.1.10 (2026-11-22)

Added:
- `lucida init --framework expo`.

## 0.1.9 (2026-11-19)

Added:
- Kinds `settings`, `toolbar-origins`, `webhook-sources`, `tracking-plans`, `web-goals`, `revenue`.

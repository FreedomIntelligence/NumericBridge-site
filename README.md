# NumericBridge Site

Static frontend for [numericbridge.com](https://numericbridge.com/) (HTML, JS, CSS, and static brand assets). Published catalog records, evidence, and search indexes live separately in the [server catalog](https://github.com/FreedomIntelligence/NumericBridge/blob/main/docs/community-storage.md) via [NumericBridge](https://github.com/FreedomIntelligence/NumericBridge)—**never** copy catalog data or private submissions into this repository.

## Pages & runtime data contracts

| Page / Route | Data source & behavior |
|---|---|
| `index.html` (`#/`, `#/list`) | Overview, project results, comparison board, platform coverage, and measurement list |
| `index.html#/cases` | Target selector, recommended configs, v5 comparison-backed issues, and verified/community solutions (`cases.js`, `cases.css`) |
| `index.html#/report/<case-id>` | Measured report for a comparison or verification |
| `index.html#/compare` | Hardware platform comparison; optionally reads `GET /data/published-cases.json` (schema v1: `checked_at`, `generation`, `cases`; degrades cleanly to full catalog if absent). **Show optimization effect** resolves per-case before/after readings with original units and scope. |
| `index.html#/upstream` | Upstream PR/MR tracker with global refresh stamp, inline CI status pills, and Side Peek details. Optionally augments `upstream.json` via same-origin `GET /data/public-pr-status.json` (schema v1: UTC `refreshed_at`, `pull_requests` keyed by canonical GitHub PR URL with `state`, `checks`, `updated_at`, `fetched_at`; stale at ≥ 15 min; polls every 1 min while visible; matches published URLs only; never calls GitHub directly; missing/invalid snapshots leave published data intact). |
| [submit.html](submit.html) | Local preview & confirmed upload of `draft-<sha256>.json` via same-origin `POST /v1/public-submissions` (`X-Draft-SHA256`) and receipt-scoped `GET /v1/public-submissions/{receipt_id}` (`Authorization: Bearer …`). Does not persist the secret token; downloaded receipt JSON must stay private. Receipt = queued for review, not published. |
| [quickstart.html](quickstart.html) | Client-side agent prompt builder from the pinned NumericBridge Workflow template (including release pin, setup, and log-summary tips). |
| `archive.html`, `rsi.html` | Evaluation/repair archives and RSI iteration summaries. |

**Shared component invariant**: When editing `repair-metrics.js`, keep `NumericBridge-admin/numericbridge_admin/repair_metrics.js` **byte-identical**.

## Deployment checklist

- Keep all `data/` and `evidence/` requests same-origin relative URLs.
- When deploying a new static release on production (`/opt/numericbridge-site/releases/<tag>`):
  1. Create **both** catalog symlinks inside the new release dir **before** flipping `/opt/numericbridge-site/current`:
     ```sh
     ln -s /var/lib/numericbridge-catalog/current/site/data     "<release>/data"
     ln -s /var/lib/numericbridge-catalog/current/site/evidence "<release>/evidence"
     ```
  2. Atomically switch `/opt/numericbridge-site/current` and verify HTTP `200` on `/`, `/data/search-index.json`, `/data/upstream.json`, `/quickstart.html`, and `/submit.html`.
- Update `community/site/frontend-revision.txt` in `NumericBridge` when pinning a reviewed frontend revision. Public MCP and private admin services deploy independently.

## Local tests

```sh
node --test *.test.cjs
```

For Chrome/Playwright interaction regressions against a local loopback preview serving published data (network locked to preview; submission writes mocked):

```sh
NUMERICBRIDGE_PREVIEW_URL=http://127.0.0.1:8000 node --test *.test.cjs
```

Optional overrides: `NUMERICBRIDGE_PLAYWRIGHT_MODULE`, `NUMERICBRIDGE_CHROME`, and `CASES_BASELINE_REF` (DOM diff baseline for `#/cases`).

Public asset attributions live in [assets/README.md](assets/README.md).

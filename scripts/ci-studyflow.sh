#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/integration/server"
node --check src/index.js
node --check src/v12-routes.js
node --check src/mail.js
node --check src/ocr.js
node --check src/external-search.js
node --check src/question-io.js
node --check ../web/app.js
node --check ../web/v12.js
node --check ../web/sw.js
node --check ../web/learn-store.js
node --check ../web/vendor-loader.js
node --check ../web/dl-extra-labs.js
node "$ROOT/scripts/smoke-modules.js"
npm test

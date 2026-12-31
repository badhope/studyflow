#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/integration/server"
node --check src/index.js
node --check src/v12-routes.js
node --check src/ai-routes.js
node --check src/notify-routes.js
node --check src/recap-routes.js
node --check src/wrongbook-routes.js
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
(cd "$ROOT" && integration/server/node_modules/.bin/eslint --config eslint.config.mjs \
  integration/server/src integration/server/test apps/ai-engine/src apps/ai-engine/test \
  scripts/*.js integration/web/*.js)
npm test

// Safari's engine under the name the tests use for their browser: PW=tests/e2e/webkit.mjs node tests/quicktap.mjs http://localhost:8123/
import { webkit } from '@playwright/test';
export const chromium = { launch: ({ headless } = {}) => webkit.launch({ headless: headless ?? true }) };

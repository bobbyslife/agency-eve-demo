/**
 * Baseline environment for the test suite.
 *
 * `src/env.ts` validates required variables at import time. Setting them here
 * ensures any test that imports a module using `env` starts with valid values.
 * Tests that need to mutate specific variables should mock `src/env.ts` instead
 * of mutating `process.env` after imports.
 */
process.env["DATABASE_URL"] = "postgresql://localhost:5432/agency_test"
process.env["SLACK_BOT_TOKEN"] = "xoxb-test"
process.env["SLACK_CLIENT_ID"] = "test-client-id"
process.env["SLACK_CLIENT_SECRET"] = "test-client-secret"
process.env["SLACK_REDIRECT_URI"] = "https://localhost/slack/oauth/callback"
process.env["PROPAGANDA_WORKSPACE_ID"] = "T-PROPAGANDA"
process.env["PROPAGANDA_REVIEW_CHANNEL_ID"] = "C-REVIEW"

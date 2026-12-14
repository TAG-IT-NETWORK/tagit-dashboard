<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.

<!-- END:turborepo-agent-rules -->

# Dashboard review guidance

This repository is public. Use synthetic data and mock signers. Keep secrets,
customer data and sensitive findings out of PRs, issues, logs and artifacts.
Never sign, submit a transaction or deploy during review.
Report concerns privately through `SECURITY.md`.

## Code Review Rules

- Check server-side authorization for each admin and business operation.
  Verify the actor's role, tenant and access to the specific resource.
  Test denied access and cross-tenant requests as well as the allowed case.
- Keep private credentials and unrelated customer fields out of client bundles,
  serialized responses, browser storage and telemetry. Treat tap links and
  parameters as untrusted. Require server verification before showing a valid
  tag and never infer ownership from a tap.
- Confirm the exact action, account, network and recipient before signing.
  Verify that cancellation prevents submission. Require human review for role,
  custody, transfer, key and tag-binding changes. Honor the release and
  implementation restrictions in `CLAUDE.md`, including SEC-RESET-002.

## Validation

Use Node 20 and pnpm 9.15.0 from the repository root. Run
`pnpm install --frozen-lockfile`, `pnpm typecheck` and
`pnpm --filter @tagit/admin test`. Repeat the test command for `@tagit/ui`,
`@tagit/verify` and `@tagit/business`. With Playwright Chromium installed,
run `pnpm build` and `pnpm --filter @tagit/admin test:e2e --project=chromium`.
Preserve the full-history secret scan. Report checks that could not run.

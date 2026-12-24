# 0007. Opt-in AI providers behind one method

Status: accepted, 2026-12-24. Verification: **needs live-account check**. Covers spike 5.

## Context

Full extraction, summaries and Ask need a language model the person chooses.

## Decision

- Interface with one method, `generateStructured({system, messages, schema, signal})`. No provider is `null`.
- Cloud: two `fetch` adapters, Anthropic Messages and OpenAI Chat Completions (also used for OpenRouter). Defaults `claude-sonnet-5-6`, `gpt-6.2-sol`, `anthropic/claude-sonnet-5.6`; the model ID is editable.
- Chrome: Prompt API, detected with `LanguageModel.availability()`, never by version. WebGPU: `@mlc-ai/web-llm` 0.2.89 with `Qwen3.5-2B-q4f16_1-MLC` at a pinned revision, its runtime library vendored.
- The key is kept in `ai.json` in the person's app-data folder and in memory. Only the provider name is stored locally. On a second device the key syncs but the local name does not, so the provider stays off there until the person turns it on for that device.
- Each adapter is one file in `ai/providers/`, found by glob.
- The CSP lists a fixed set of hosts, from `ai/hosts.ts`. A boot script adds a second policy that narrows it to the active provider, so switching provider reloads the page. A custom endpoint is a build setting for self-hosted copies.

## Evidence

| Source | Shows |
|---|---|
| <https://platform.claude.com/docs/en/manage-claude/authentication> | browser calls need `anthropic-dangerous-direct-browser-access: true` |
| <https://platform.claude.com/docs/en/manage-claude/api-and-data-retention> | some models require 30-day retention |
| <https://developer.chrome.com/docs/ai/prompt-api> | hardware needs, `responseConstraint`, main thread only |
| <https://github.com/mlc-ai/web-llm> | JSON-schema mode; tool calling is work in progress |

## Rejected

- Vendor SDKs: about 100 KB gzipped each for one POST
- A per-provider chat method: two of four tiers lack dependable tool calling
- `connect-src https:` with a free-form endpoint: removes the barrier against exfiltration

## Consequences

- Sonnet 5.6 is the default over Opus 5.6 because Opus requires 30-day retention, which matters for passports and wills.
- Live check: calls with real keys, on-device quality and speed, by running bundled sample documents through each available tier.

# effect-rn — Elm Architecture on Effect for the client

**Summary**: Chef de Party is the proving ground for "effect-rn": a pure `update`
that returns Effect commands, run by a small runtime that works under React
today and React Native later. This PR adds the runtime as
`packages/effect-tea` and nothing else. Which screen adopts it first, and
whether the server moves to `effect/ai`, wait on the broader UX rethink.

Status: in flight. No ADR yet: `docs/decisions/` requires a trigger, and
nothing in the app has adopted this. Write one when the first consumer lands.

## Why

- **Foldkit doesn't fit.** It's Effect plus the Elm Architecture, but it
  renders to the DOM through Snabbdom and rules out React interop, so it can't
  run in React Native or alongside existing React components.
- **Copy the pattern, not the framework.** One model, a pure `update`, and side
  effects returned as data. `packages/effect-tea` does this in about 350 lines
  on `effect` 4.2 and `react`.
- **Why here rather than ROSTR.** It's a personal project with real AI flows
  (the party wizard, recipe chat), so it's a low-stakes place to find the
  pattern's rough edges before proposing it anywhere else.

## What's in this PR

- `packages/effect-tea/`, a pnpm workspace package (`pnpm-workspace.yaml` is new):
  - `Command`: `run`, `keyed` (latest wins, interrupting the in-flight one), `cancel`, `delay`, `fire`, `map`.
  - `Program`: `init`, a pure `update`, and keyed `subscriptions` (Streams the runtime starts and stops as the model changes).
  - `makeStore`: a framework-free runtime. Commands can't fail by type, defects go to `onDefect`, and `onUpdate` sees every transition.
  - `useProgram`: a `useSyncExternalStore` hook. It's StrictMode-safe: in-flight commands are replayed on remount.
  - `example/`: a recipe search, with the program plus a React DOM view, against `GET /api/recipes`. It filters in the client because there's no search endpoint.
  - 27 tests: runtime semantics, the example's `update`, an end-to-end debounce and abort test, and the hook under StrictMode.
- The root `pnpm test` also runs the package's `tsc` and `vitest`, so CI covers it.
- Nothing in `src/` or `client/` imports it yet.

## The landscape (as of Dec 2026)

- **`effect/ai`** ships in core Effect 4. It provides `LanguageModel`
  (generate, `generateObject` with Schema, streaming), `Tool`/`Toolkit`,
  `Chat`, `EmbeddingModel`, an MCP server and client, an AG-UI server over
  SSE, and OpenTelemetry GenAI spans. Provider packages exist for Anthropic,
  OpenAI, OpenAI-compatible APIs, OpenRouter and Bedrock; the Google provider
  is still Effect 3 only. Every module is marked unstable or experimental.
- **`effect/ui`** (new in 4.2) is Effect's own Elm-style component system:
  components with Schemas, pure `init`/`update`/`view`, Commands as data,
  subscriptions, and a message log.
- **`@effect/ui-native`** (4.2.0, published 2026-12-02) renders `effect/ui`
  through React Native's Fabric renderer **without React**. It needs the New
  Architecture and Hermes, and you register the whole app with
  `NativeApp.register`. The README doesn't describe mixing with React screens.

`effect-tea` overlaps with `effect/ui`. The reason to keep it is incremental
adoption inside existing React screens. If `ui-native` matures and a native
Chef de Party app happens, rename `effect-tea`'s pieces to match `effect/ui`
(Command, Subscription, Component) before migrating.

## How AI flows would sit on it

- **Model calls stay on the Worker.** The client never holds provider keys.
- **A streamed reply is a subscription** keyed by reply ID while the model is
  streaming. Done, Failed or Stop removes the key, the runtime interrupts the
  stream, and the request is aborted. There's no extra cancellation code.
- **Client-side tool calls become messages.** A tool that acts in the UI
  (open a recipe, jump to the timeline) arrives as a message and goes through
  the same pure `update` as a click, so it's testable without a model.
- **Tests use fake service Layers** that emit scripted deltas, run through
  `makeStore`.

## Open questions (wait on the UX rethink)

1. **First consumer.** If the wizard stays, its client state
   (`client/party-wizard/useWizardState.ts`, about 140 lines of `useState` and
   `fetch`) is the obvious candidate. If the UX moves away from the wizard,
   pick whichever new flow has the most async state: streaming chat, optimistic
   edits, or polling.
2. **Server AI SDK.** Keep the Vercel AI SDK
   ([ADR 0005](../docs/decisions/0005-langfuse-ai-observability.md) wires its
   telemetry into Langfuse), add a parallel `effect/ai` endpoint behind a flag
   to compare, or migrate. This decision shouldn't be made before the UX shape
   is known, and it would need an ADR either way.
3. **Relationship to [ADR 0002](../docs/decisions/0002-wizard-deterministic-step-handlers.md).**
   The deterministic step handlers on the server are already "state plus event
   gives the next state plus effects." If the wizard survives, check whether
   client and server can share the step types through one Schema module.
4. **Native app.** Only worth revisiting if a mobile Chef de Party is on the
   table. That would need token auth, because Auth.js session cookies won't
   carry over as they are, plus a choice between React Native with
   `effect-tea` and `@effect/ui-native`.

## Next steps

- [ ] Finish the UX rethink, then pick the first consumer (question 1).
- [ ] Port that flow behind the existing UI, test first, keeping its E2E specs green.
- [ ] Write the ADR, with that PR as the trigger.
- [ ] Decide question 2 separately, with its own ADR.

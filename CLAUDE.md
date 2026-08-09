# CLAUDE.md

Working instructions for this repository. Read this before making any change.

## Product and decision context

This repository is the QRPh revolving-credit-line fork being converted into a physical Philippine credit-card model. The current model includes interchange and revolving interest; rewards are pending. The model answers whether the product should launch and on what terms. Preserve the central finding: losses are comparatively resistant, demand is fragile, and willingness-to-pay requires a pilot.

## Source-of-truth and validation

`src/model.js` `DEFAULTS` is the single source of truth; generated artifacts must be regenerated and checked after changes. After any `DEFAULTS` change run `.\make.ps1 all` (Windows) or the documented equivalent sequence: regen, JS audits, cockpit assembly, and consistency check. Never hand-edit `dist/` or generated `data/` files. Keep the cockpit offline and free of browser storage.

Preserve account and balance conservation identities, timed-shock-off defaults, and the dual cash/statutory basis. Excel is out of scope unless explicitly requested. See `docs/project-milestones.md` for complete historical decisions and quantitative baselines.

## Repository and scope

`src/` contains model and cockpit source; `data/` and `dist/` are generated; `build/` contains builders; `tests/` contains audits; `docs/` contains methodology and milestone history. Cockpit and Python stay in exact agreement; cross-sell currently exists only in the cockpit.

## Engineering conventions

- Currency is Philippine Pesos and horizon is 36 months.
- Do not weaken offline checks or edit generated outputs directly.
- Churn applies only to good-standing accounts; preserve stock/flow semantics and money/account-side symmetry.
- Keep narrative plain-language and executive-readable.

## Fork status

This is the `rlc-model` fork at commit `4fb67fe`, evolving toward a physical credit card (interchange, revolving interest, rewards). At Milestone 0 the engine was byte-identical to the RLC original. `master` is pristine reference; `card-model` is the working branch. Windows uses `.\make.ps1 <target>` because GNU make/python3 may be unavailable. Keep `Makefile` and `make.ps1` sequences aligned.

## Project-agent architecture

The Master plans, sets acceptance criteria, and delegates directly to at most three direct agents concurrently (`pod-a`, `pod-b`, `pod-c`, `reviewer`, `test-runner`, `integrator`); validation and integration agents wait for a free slot. There is no intermediate orchestrator and no nested delegation. Coding pods implement only their exclusive bounded ownership and return compact handoffs; reviewer is read-only; test-runner validates only; integrator reconciles accepted completed work without delegation. Agents use medium effort unless a task explicitly requires otherwise.

### Persistence and interruption

Any agent may terminate at any point, including mid-task, on hitting a budget limit. Work exists only if it is on disk.

- **Persist first, not last.** Write the handoff file early, before the work is complete, with unfinished sections marked `PENDING`, and rewrite it after each meaningful step. Findings that live only in an agent's transcript are lost if the agent stops.
- **A result does not exist until it is written down.** Running a step and recording it are one indivisible step, never batched — record each result before starting the next unit of work. A handoff section must not still read `PENDING` or `IN PROGRESS` once its answer is known. A terse entry that survives beats a detailed entry that vanishes.
- **Assume interruption.** Every step should leave the work in a recoverable state. A stop should never cost more than one step's result.
- **Priority under budget pressure.** Persist current state > primary validation > secondary work > polish. A green pipeline with a terse handoff beats elegant documentation over unvalidated work.
- **Read-only agents.** The reviewer has no write access, so its final response is its deliverable. It is briefed output-first: report findings from what it has already read rather than reading further, and mark unreached items `NOT REVIEWED` rather than omitting or guessing.
- **Verify before reporting.** A completion notification is not evidence that work was persisted. The Master checks the actual on-disk state — handoff files, changed files — before reporting any agent's results as fact, and never relays an agent's claims as outcomes without that check.
- **Resuming.** An interrupted agent retains its transcript, so resuming it is usually cheaper than re-spawning. On resume, instruct it to persist what it already has before continuing any new work.

### Mutation testing

Validation should prove assertions have teeth by deliberately injecting faults and confirming the suite catches them, not merely that the suite passes.

- Apply mutations only in a throwaway copy outside the repo, never in the working tree.
- When the feature under test is uncommitted, restore mutated files from a saved pristine file copy. Never restore with `git checkout`/`restore`/`stash`/`reset` — the repo's git HEAD does not contain uncommitted work, so a git-based restore silently deletes the feature under test.
- After every restore, verify the feature is still present (e.g. an expected symbol count, plus a passing baseline run) before running the next mutation. A silent corruption must be converted into a loud stop.
- A mutation must perturb something genuinely independent: verify the target is not an alias of another variable, or the test proves nothing.

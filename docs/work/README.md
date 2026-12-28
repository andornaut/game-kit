# Work items

Use one `docs/work/<id>.md` per tracked change to record its scope, decisions and outcome.
Proceed on approved work when the owner and current state are clear and consistent. An owner or
operator confirmation can resolve a gap. Record useful history in the existing item. Keep checks
for current authority, protected prompts and delivery receipts. Live assignments, blocks and
messages stay in the coordination store. Return to the [documentation index](../README.md).

Read the [summaries](../summaries/README.md) first. They replace the oldest closed work files and
state what still holds, by topic. A work file closed later wins over a summary, and one that is not
closed is planned work. Whoever changes a rule updates its summary.

Front matter, sections, owner resolution and AI review follow the Coordination Kit
[work-file reference](https://github.com/andornaut/coordination-kit/blob/main/docs/reference/work-files.md).
Game Kit work IDs are `gk-` and a zero-padded sequence (`gk-0001`), allocated in order of
recording.

For new items, include Scope, Criteria, Decisions, References, Verification and Outcome. Link the
design and related work in References. Summarize each decision and its reason in Decisions. At
intake, confirm the work ID, owner, approval and shipment boundary against the current work
record. Before implementation, name the checks, expected results and evidence in Verification.

Use the coordinator-installed CLI. `--workspace` (or `COORDINATION_KIT_WORKSPACE`) names the coordinator
checkout that holds `coordination-kit.json`, not this repository, which has no configuration of
its own. `check game-kit` validates the work files.

- Only `main` edits approved scope. Approval commits the work-file stub on `main`, and that
  commit allocates the ID.
- Workers edit only their own work file and the design prose that ships with their feature.
- Before closing, match the exact shipped revision and required checks against the evidence for
  the approved boundary. For source work, verify that revision on published `main`. For release
  or deployment work, verify the corresponding release or deploy receipt. Track game adoption
  separately from Kit publication. Record the revision and outcome, set `status: done` on `main`,
  then close the item with `work close <id>`.
- A changed or reverted decision is a new work item with `supersedes`. A finished item's outcome
  is never rewritten.
- Work files are public: no session IDs, hostnames, local home-directory paths or quoted
  conversation, only short approval references.
- Earlier work may be recorded in Git history or the
  [GitHub releases](https://github.com/andornaut/game-kit/releases).
- Locally, the pre-commit hook runs Prettier on staged files, and `make lint` runs Markdown lint
  with the other static checks. Hosted CI runs the attribution check on every change and skips
  runtime jobs on changes confined to `docs/`; see
  [Standalone verification](../guides/development.md#standalone-verification).
- Work files are not part of the release archive.

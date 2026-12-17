# Work items

Use one `docs/work/<id>.md` per tracked change to record its scope, decisions and outcome.
Proceed on approved work when the owner and current state are clear and consistent. An owner or
operator confirmation can resolve a gap. Record useful history in the existing item. Keep checks
for current authority, native queue bindings, transfers, protected prompts and delivery receipts.
Live claims, blocks, receipts and acceptance stay in the coordination store. Browse by area in the
[design index](../design/README.md), whose areas link their tables in `index/<area>.md`, or return
to the [documentation index](../README.md).

Front matter, sections, owner resolution and AI review follow the Coordination Kit
[work-file reference](https://github.com/andornaut/coordination-kit/blob/main/docs/reference/work-files.md).
Game Kit work IDs are `gk-` and a zero-padded sequence (`gk-0001`), allocated in order of
recording. `design` names an area in `docs/design/`, and `shipment` is `source`, `release` or
`deployment`.

For new items, include Scope, Criteria, Decisions, References, Verification and Outcome. Link the
design and related work in References. Summarize each decision and its reason in Decisions. At
intake, confirm the work ID, owner, approval and shipment boundary against the current work
record. Before implementation, name the checks, expected results and evidence in Verification.

Use the coordinator-installed CLI. `--root` (or `COORDINATION_KIT_ROOT`) names the coordinator
checkout that holds `coordination-kit.json`, not this repository, which has no configuration of
its own. `check game-kit` validates the design index and work files.

- Only `main` edits the work index tables in `index/` and approved scope. Approval commits the
  work-file stub and its index row on `main`, and that commit allocates the ID.
- Workers edit only their own work file and the design prose that ships with their feature.
- Before closing, match the exact shipped revision and required checks against the evidence for
  the approved boundary. For source work, verify that revision on published `main`. For release
  or deployment work, verify the corresponding release or deploy receipt. Track game adoption
  separately from Kit publication. Record stage commits with
  `work commit <id> <sha> --stage merged|published|deployed`, record the revision and outcome, set
  `status: done` on `main`, then close the item with `work verify <id> [--evidence <ref>]`.
- A changed or reverted decision is a new work item with `supersedes`. A finished item's outcome
  is never rewritten.
- Work files are public: no session IDs, hostnames, local home-directory paths or quoted
  conversation, only short approval references.
- Earlier work may be recorded in the [migration and release notes](../reference/migrations.md)
  or Git history.
- Locally, the pre-commit hook runs Prettier on staged files, and `make lint` runs Markdown lint
  with the other static checks. Hosted CI runs the attribution check on every change and skips
  runtime jobs on changes confined to `docs/`; see
  [Standalone verification](../guides/development.md#standalone-verification).
- Work files are not part of the release archive.

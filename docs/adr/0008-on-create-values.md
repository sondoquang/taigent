# Status, assignees, estimate and due date of a new item are written once, at creation (`on_create`)

Status, assignee, points and time estimates belong to the people doing the work, so the manifest never managed them and `apply` never sent them. That left every new story and task unassigned, in the project's first status and unestimated, and the only way to fix that was by hand on Taiga: agents may write to Taiga only through `taigent`, and `taigent status` edits only the user's own tickets, which a new unassigned story is not. A story or task may now carry `on_create` (`status`, `assignee`, story `points` by role, `due_date`, and `custom_attributes` such as a task's `Estimate`). `plan` resolves those names against the project and `apply` sends them with the create, once. After that `on_create` is ignored: it is never compared, never part of the baseline or of the review digest, never blocks an item and never written again. The skills ask the user for the values just before apply; the assignee, the estimate and the due date may be left out (a BA defines the work, a developer estimates it later), the status is always asked. For work assigned to the user, `taigent tickets --new` plans it with the user's tickets to suggest the earliest due date that pushes none of them late; a due date the user picks that pushes tickets late yields their proposed new due dates, written with `taigent due` only once the user agrees.

## Considered Options

- **Managed fields** (status, assignee, points compared and updated like the subject): rejected. People move status and reassign work every day; each move would block the item as a remote edit or be reverted.
- **A separate write command** (`taigent assign`, `taigent estimate`) run after apply: rejected for this need. It needs a second confirmation step and its own safety rule for items that are not the user's tickets, while the values are known when the user confirms the plan.
- **Fill only when empty on every apply**: rejected. Taiga's first status cannot be told from a status someone chose, so the rule would either rewrite deliberate choices or never fire.

## Consequences

- `on_create` on an item already on Taiga does nothing; changing those values afterwards is done on Taiga (or with `taigent status` for one's own ticket).
- Names are checked only for items `plan` creates (rule `on-create-value`, exit 4), so a member who left the project or a renamed status never breaks the plan of items that exist.
- Story points are per role on Taiga; `on_create.points` names the roles, and only roles whose points count (computable) are accepted.
- The due-date suggestion only knows the logged-in user's tickets (`taigent tickets`): work assigned to someone else gets no suggestion, and the user's tasks are not part of the plan.

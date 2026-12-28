# Architecture Decision Records

One file per decision that is hard to change later. A record is never edited after it is accepted:
a new decision gets a new record that says which one it supersedes.

| # | Decision | Status |
|---|---|---|
| [0001](0001-notification-channels.md) | Patient messages go through one `Notifier`, free channels first | Accepted |
| [0002](0002-tenant-isolation.md) | Enforce the clinic filter in the database client, not by hand | Accepted |
| [0003](0003-hosting.md) | One VPS with Docker Compose for the pilot | Accepted |
| [0004](0004-live-updates.md) | Live dashboard: in-process SSE now, Redis pub/sub at the second instance | Accepted |

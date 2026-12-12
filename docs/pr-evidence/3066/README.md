# hadron-portal#3066: the Add-memory picker

Disposable `scripts/e2e/stack.sh` stack (server `4cf5829874`), synthetic users only, plus one PUBLIC memory in `e2e-beta`
that `e2e-alpha` subscribed to. Chromium, dev login.

The caller in the screenshots is `shared@e2e.test`, a member of **both** organizations (made ADMIN of `e2e-alpha` for the
run), on an `e2e-alpha` Agent. `alpha-admin` (one organization) and `platform-admin` were offered the same set, apart from
`e2e-alpha group`, which `shared` cannot read. No `e2e-beta` memory of its own was offered to anyone. Adding
`Beta handbook` through the UI succeeded.

- `picker-light-1280.png`, `picker-dark-1280.png`, `picker-dark-390.png`

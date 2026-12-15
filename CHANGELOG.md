# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [3.10.2] - 2026-12-15

### Fixed

- **`system` `enable_api` explains itself on Coolify v4.5+.** Coolify v4.5.0 removed the API enable endpoint, so the action failed with a bare "Not found.". It now says the endpoint is gone and to turn API access on in the Coolify UI (Settings → Advanced). The action still works on v4.4 and older. The live v4.2 compatibility tests now check `/enable` only where it exists. Thanks @cmdaltctr (#500).

### Security

- **A base URL with a user name or password is refused at startup.** Fetch rejects such a URL on every request, and its error quotes the URL, credentials included, so they reached the model in the tool error. `COOLIFY_BASE_URL` and each `COOLIFY_INSTANCES` url are now checked before the server starts, and the message never repeats the value.

- **Environment-variable writes no longer hand the value back.** Create, update, bulk update and delete on application, service and database env vars could return the full row, including a resolved `real_value` (a shared `{{team.COMPOSER_AUTH}}` reference came back as the Composer JSON it points at). These responses now mask `value` and `real_value` at every depth, and a success body that is not JSON is replaced by a fixed acknowledgement. A failed write still reports the validation field names, Coolify's messages and the usual hint, with any submitted value of four or more characters masked; a 5xx reports only its status, since its message can be raw exception text. Explicit reads with `reveal` are unchanged. Thanks @DarryFlowE (#492).

- **An identifier containing `/` or `\` is refused, not encoded.** 3.10.0 percent-encoded path separators in the few free-text identifiers (an environment name, a GitHub owner or repository). Coolify decodes the path before it matches a route, so an encoded separator still selected a deeper route. No Coolify route is reachable this way today; this closes the gap before one exists. UUID arguments were already validated and are unaffected.

## [3.10.1] - 2026-11-12

### Fixed

- **`storages` can now create a storage on a service** (#478). Coolify's `POST /services/{uuid}/storages` requires `resource_uuid`, the service application or database the mount belongs to, and the tool had no way to send it. `storages` takes `resource_uuid` and refuses a service `create` without it, pointing at `get_service` to find it. Thanks @meditatingsurgeon for the report.

## [3.10.0] - 2026-11-12

### Added

- **`COOLIFY_MCP_REQUIRE_HUMAN=on` makes the stdio server fail closed like HTTP mode** (#471). Over stdio, a client without elicitation (including an MCP proxy or agent harness that does not forward it) runs destructive operations on the model's own `confirm: true`. With the opt-in they are refused unless a human can be asked; read-only tools are unaffected. Unset, stdio behaves exactly as before. The README and `docs/security.md` now say plainly what the stdio fallback is.

### Security

- **Client registration in HTTP mode is bounded and can be restricted.** `client_name` is capped at 200 characters, and a client may register at most 10 redirect URIs of up to 2048 characters each. Before this, one unauthenticated request could persist megabytes. Registration has a limit of 30 an hour across all callers on top of the per-IP one, so a forged `X-Forwarded-For` no longer gets round it. A registered client nobody approves within a day is removed. Clients from state files written by earlier versions are kept.
- **`MCP_REDIRECT_HOSTS`** restricts non-loopback redirect URIs to the listed hostnames, at registration, on client metadata documents, and on every authorization request, so clients registered before it was set obey it too. Unset, registration stays open.
- **The consent page says where approving sends access** (the redirect host, or "an app on this computer" for loopback), not only the name the client gave itself.
- **`MCP_CLIENT_IP_HEADER`** names a header such as `cf-connecting-ip` for the per-IP limits to key on, for deployments where the first `X-Forwarded-For` hop is forgeable or is the proxy's own address.
- **Identifiers can no longer change which endpoint a call reaches.** Tools passed uuids and names into Coolify request paths as given, so a crafted value could point a call, including one from a read-only tool, at a different endpoint. Every uuid argument is now checked to be a Coolify uuid (letters, digits, `-`, `_`), and the client encodes every identifier it puts in a path and refuses one that would still be read as `.` or `..`. Nothing changes on `tools/list`.

## [3.9.0] - 2026-10-02

### Added

- **Tool errors point at `doctor` when it can diagnose them** (#384). A failed connection to Coolify and a 401 or 403 now end with "To diagnose, run `npx @masonator/coolify-mcp doctor` with this server's environment." The wording names the server's environment because in HTTP mode the person reading the error is not the one who configured it. `get_version`, which reads the plain-text `/version` outside the usual request path, gets the same pointer on the same two failures. Other errors are unchanged. The unused `CoolifyClient#validateConnection`, which built its own copy of the connection message, is removed.

### Changed

- **Coolify calls no longer follow redirects** (#453). An `http://` base URL that redirects to `https://` used to work and now fails with "Use https://… as the base URL"; any other redirect fails naming its host. `doctor` fails a redirect to match (it used to warn on ones that were not Cloudflare Access).

### Fixed

- **A Cloudflare Access login page is no longer returned as a successful result** (#453). Coolify calls followed redirects, so when Access intercepted one, fetch landed on the login page (200, HTML) and the client handed it back as the endpoint's data. Calls now refuse redirects and fail with an error naming what answered: Cloudflare Access (with the service-token fix), an `http://` to `https://` redirect (with the address to use), or any other host. Access is recognised on its `*.cloudflareaccess.com` team domain or a custom domain (the `/cdn-cgi/access/` path), by one check shared with `doctor`. Not following redirects also stops our custom headers, the Access service token among them, from going on to whatever host a redirect names, since fetch only strips `Authorization`; HTTP mode's token check on the authorize page no longer follows them either.
- **`list_instances` cannot hang on one instance** (#454). It fanned out `get_version` with no deadline, so an instance that accepted the connection and never answered held it for fetch's 300 s headers timeout. It now shares the 10 s listing deadline from #393, and an instance that misses it is reported as "no answer within 10 s", which `resources/list` now logs too.
- **`resources/list` no longer waits out a hung instance** (#393). Nothing bounded a Coolify call, so in a fleet with one instance that accepts connections but never answers, every listing waited for fetch's own timeout (300 s for a missing response, 10 s for an unroutable host) before returning the others. The listing now gives each instance ten seconds (the same as HTTP mode's token probe), aborts the request at that point, and leaves the instance out as it already did for one that refused the connection; stderr names each instance left out and why. The `list*` client methods take an optional `signal` for this. The listing stays uncached on purpose: it is meant to be current.
- **Log `lines` is a whole number from 1 to 10000** on `logs` and `application_logs` (#386). It took any number, and Coolify reads `-1` as "every line" from the release that added `all`, so one call could pull an entire container log into context. Coolify caps the count at 10000 itself, silently, since 4.3.0; the limit is now in the schema where the model can see it, and on 4.0–4.2, which had no cap, it is a deliberate limit of our own. `deployment`'s `lines` (our own truncation of stored build logs) becomes a positive whole number too: `0` showed an empty window and offered a next page forever. `all` is deliberately not offered: before the release that added it, Coolify answers it with the default 100 lines and no error. About 30 tokens on the tool list.
- **`COOLIFY_INSTANCES` entries get the startup checks** (#383). The single-instance variables were checked at startup for a doubled `/api/v1`, an unusable URL, leading whitespace or a line break in the token, line breaks in header values, an unexpanded `${VAR}`, and an internal URL with no dashboard URL. A fleet entry was only checked for a scheme and a non-empty token, so the rest failed at that instance's first call. Each entry now gets the same checks, labelled by index and name (`COOLIFY_INSTANCES[1] ("staging") url ends with /api/v1`), all reported at once. `doctor` reports them on a `fleet-config` line of their own, so a bad entry no longer fails the default instance's `config` check and skips its token probe. Header names that are not valid HTTP header names are caught too; custom header values may contain `${`, as a `--header` flag may.

## [3.8.0] - 2026-10-02

### Added

- **Rollback** (#442, Coolify 4.3+). `deployment` gains `rollback_images` (the image tags Coolify can roll an application back to) and `deploy` gains `rollback_to` (queue a rollback to one of them; `wait: true` follows it like any deploy). A tag that is not in a non-empty images list is refused locally with the tags that are; an empty list, or the check itself failing, means Coolify could not inspect the server, so it does not block (only a 404, meaning no rollback on this Coolify, stops it). `rollback_images` returns at most 20 images and counts the rest. Like `deploy`, it asks for no confirmation: a rollback is a deploy of an earlier image and is undone by deploying again. On an older Coolify, the 404 now says rollback needs 4.3.
- **`coolify_url`: dashboard links built, not guessed** (#342). Takes a resource type (application, database, service, deployment, server, project, environment, private key) and a uuid, and returns the page in the Coolify dashboard, using the web routes (stable since v4.0.0). Application, database, service and deployment pages need the project and environment uuids, which the API does not put on the resource, so they are looked up once per instance from the project list and cached; a miss rebuilds the index once. `get_application` offers it as an "Open in Coolify" action. New optional `COOLIFY_UI_URL` (or `ui_url` on a `COOLIFY_INSTANCES` entry) sets the dashboard address when `COOLIFY_BASE_URL` is internal, as on a server in the Coolify docker network. When the base URL is internal (a single-label host such as `coolify`) and `COOLIFY_UI_URL` is unset, the link says it will not open in a browser and the startup check (and so doctor) warns; a `COOLIFY_UI_URL` that is not a URL fails the startup check. One project the token cannot read no longer breaks every link: its resources miss, and the error names it. 46 tools; the tool list goes from about 8,700 to about 8,900 tokens.

### Changed

- **Vendored Coolify OpenAPI spec re-synced with upstream `main`** (#416): 275 → 287 operations. 18 are new (preview update and logs, database imports, SQLite databases, per-server registries, application secret managers, email settings, integration tokens, `PATCH /team`) and 6 are gone (the server transfer routes). Every route the client calls is still present, and none of them gained a required field.
- **`storages` `host_path` is documented as ending at Coolify 4.3.21.** Upstream removed host paths in 4.3.22, and the storage endpoints now reject the field with 422. It is kept for older instances; the field's description and `docs/tools.md` say where it stops.
- **Cache hints on 2026-07-28 list results** (#337). Without them the SDK sent `ttlMs: 0`, telling a client to re-list on every use. The tool, prompt and template lists are fixed for the life of the process and now say five minutes (the revision is stateless, so the TTL is the only bound on a stale list after an upgrade); `resources/list` names live applications and says a minute; `resources/read` stays 0. All `private`. 2025-era responses are unchanged. The interop test now asserts both eras against one HTTP server, including that a pinned 2026-07-28 client gets through `server/discover`, and a new test pins the tool order as stable.
- **MCP SDK 2.2.0** (#448). Bug fixes only for this server: no stray unhandled rejection when a notification is sent on a closed connection, and a `subscriptions/listen` stream that honours none of the requested types now ends after its acknowledgement instead of staying open.

## [3.7.0] - 2026-09-30

### Added

- **`deploy` accepts `pr`** (#425) to redeploy an existing pull-request preview, the other half of preview support after #434. It needs an application uuid; a tag or name with `pr` is refused before Coolify is called, with a pointer to `list_applications`. `wait: true` follows the preview deployment. Coolify only redeploys a preview its GitHub webhook already created: with none for that PR it answers "Pull request N not found for this resource." and queues nothing, and the tool passes that answer through.

### Changed

- **Unknown argument keys are dropped out loud** (#438). Every tool used to strip a key its schema did not declare, silently. That is how #434 happened: an `application` update carrying only an unsupported flag became an empty body ("Invalid request"), and one carrying it next to a known field returned 200 with nothing changed. The schemas are now loose, so the key survives parsing; it is dropped before any handler can forward it to Coolify, and the result gains a note naming it ("Note: ignored `foo`, which application does not accept, so it was not sent."). Item keys in arrays of objects are checked too, so a typo such as `is_build_time` in an `env_vars` `data` entry is named rather than lost (upstream's bulk endpoint ignores it and answers 201). An `application` update with nothing left to send now answers "Error: nothing to update" instead of making the empty PATCH, matching `database` and `service`. The audit log records the call as sent. Wire-visible: every tool's `inputSchema` now carries `"additionalProperties": {}`, which costs about 290 tokens on `tools/list`, so the published figure moves from ~8,300 to ~8,700.

## [3.6.0] - 2026-09-30

### Added

- **Desktop extension icon.** `manifest.json` now declares `icon.png` (512 x 512, the site's ferry mark drawn as paths) so the `.mcpb` shows an icon in Claude Desktop and meets the Connectors Directory submission form (#406). The bundle also stops shipping `evals/`, which `.mcpbignore` never excluded.
- **`application` accepts Coolify's preview settings** (#434, reported by @KasperHonore): `is_preview_deployments_enabled`, `is_pr_deployments_public_enabled` and `preview_url_template`, on `update` and on every `create_*` action. Coolify creates each app with previews off, and until now no tool could turn them on. The schema stripped the unknown keys, so an `update` carrying only the flag sent Coolify an empty body ("Invalid request"), and one carrying the flag alongside a known field returned 200 with previews still off. The first two fields need Coolify 4.2, `preview_url_template` 4.3.

### Security

- **Lockfile bumped past three `brace-expansion` advisories** (#439). `npm audit fix` moves the transitive `brace-expansion` from 5.0.9 to 5.0.12 (high: CPU and stack-exhaustion DoS, GHSA-q2hr-2g5m-vwhr, GHSA-qhr7-859c-m2p7, GHSA-6j4f-fj2g-mc7p). Dev tooling only; the server never expands untrusted brace patterns.

## [3.5.1] - 2026-09-16

### Added

- **Outcome-scored task evals** (`evals/src/tasks`, `npm run evals:tasks`). The tool-selection score counts a hit when an expected tool name appears anywhere in the transcript, so a model that calls many tools scores well: a 3B model reached 15/15 while restarting services on a read request (`evals/FINDINGS.md` #7). The new suite runs 16 multi-step requests and passes one only when the exact request landed or the exact arguments were sent, the answer carries the fact that was asked for, and nothing else was written, including after a declined confirmation. An ambiguous request ("restart my app") must be answered with a question, and reaching for a bulk restart fails it even when the declined confirmation stops the call. It also counts schema-invalid arguments and invented ids, repeats cases with `EVALS_TRIALS`, and is not part of `npm run evals`, so CI cost is unchanged.

### Fixed

- **HTTP mode outside the container no longer dies on the first client registration** (#417, reported by @artgas1). The OAuth state file defaults to `/data/oauth-state.json`, a directory that only exists in the image. Run `coolify-mcp-http` on a workstation without `MCP_OAUTH_STATE_FILE` and the server started, answered `/healthz`, accepted the first `POST /register` with a 201, then exited 1 about 250ms later when the debounced state write threw from a timer. A plain SIGTERM did the same through the shutdown flush. The server now checks at startup that the state file's directory exists or can be created and is writable, and lists the failure with the other reasons it cannot start, naming the path and how to set one; the probe is a real write of the temp file the provider uses, so a stale `.tmp` left by another user is caught too. A write that fails later, say a volume that goes read-only under a running server, logs one line on the way in and one on the way out, reports `"persistence": "degraded"` on `/healthz` in between, and the server keeps serving from memory instead of ending.
- **The eval fixture reported no deployments for any app.** The client pages `/deployments/applications/{uuid}` and reads a `{ count, deployments }` envelope; the fixture matched only the bare path and returned an array, so `deployment list_for_app` came back empty in every eval.

### Upgrading from 3.5

- **Container deployments are unaffected.** The image's `/data` volume passes the new check.
- **One exception: a bind mount the daemon created.** `./data:/data` on a
  host where Docker made the directory root-owned never worked either, but it
  used to start, go green and die at the first registration. It now refuses to
  start and names the directory. Fix the ownership (the image runs as `node`,
  uid 1000) rather than the config.
- **A write that fails after boot** is visible in two places: one stderr line
  on the transition, and `/healthz` gains `"persistence": "degraded"` until a
  write succeeds again. Anything that restarts on health can now see it before
  the restart drops every registration and token.
- **Running `coolify-mcp-http` outside a container?** Set `MCP_OAUTH_STATE_FILE`
  to a path your user can write, e.g. `./oauth-state.json`. Until now that
  omission crashed the server after its first registration; it is now a
  startup error that says so.

## [3.5.0] - 2026-09-14

### Added

- **`MCP_HOST` sets the HTTP listen address** (#418, @artgas1). HTTP mode has always listened on every interface. That is right in a container and wrong on a workstation, where the server answered on whatever network the machine was attached to. Unset keeps today's behaviour, so existing deployments are untouched; `MCP_HOST=127.0.0.1` keeps it on loopback. When set, the startup line names the bound address, and an unexpanded `${VAR}` in it is a startup error like the other HTTP variables.

### Changed

- **`search_docs` covers the restructured Coolify docs** (#420). Coolify reorganised its documentation, and the bundled index grew from 271 pages to 845, including the full API endpoint reference and the CLI. Results now link to current paths rather than to URLs that only redirect.

### Upgrading from 3.4

- **Drop-in.** No configuration changes. HTTP mode still listens on every
  interface unless you set `MCP_HOST`, so container deployments behave exactly
  as before.
- **Running `coolify-mcp-http` outside a container?** Set `MCP_HOST=127.0.0.1`
  so the server stops answering on every network your machine joins.

## [3.4.0] - 2026-09-11

### Added

- **Destructive confirmation works on protocol revision `2026-07-28`** (#341). That revision removed server-initiated requests mid-call, so the elicitation prompt this server has always used simply stopped working: every guarded operation on a current claude.ai client aborted with `could not confirm with the user`, and no setting recovered it. Confirmation is now a two round-trip exchange on that era, unchanged on the 2025 era, chosen per call from the request itself. The summary you were shown is digested into signed state that the client echoes back, so an approval only authorises the blast radius it described — an emergency stop confirmed at 12 applications is refused rather than widened if 14 are running by the time you answer. Ten-minute expiry, fails closed, `MCP_REQUEST_STATE_KEY` to survive restarts. Blast-radius summaries now render in a stable order, so a reordering by Coolify cannot read as a changed blast radius and refuse an approval that was legitimately given.

### Fixed

- **The audit log no longer reports a failed confirmation as a human decline** (#408). The refusal category was recovered by matching a substring of the error text, so a timeout, a cancelled call or a client that could not be asked all recorded as `declined`. On the current protocol revision that was every destructive refusal, meaning the log answered "did someone approve this?" wrongly in exactly the case it exists for. The branch that knows why now says so, and `cancelled`, `unavailable` and `stale_confirmation` are distinguishable from a person saying no.
- **A raised confirmation is no longer audited as a successful destructive call** (#341). On the two round-trip era one guarded operation writes two lines, and the first is a question. It recorded as `ok`, so anything counting successful destructive operations doubled every one. It now records as `awaiting_confirmation`, which is worth counting in its own right.
- **HTTP audit lines carry the OAuth client id they always claimed to** (#408). It was read from `authInfo` on the handler context when the SDK hangs it off `http.authInfo`, so the field was silently absent from every line this server has ever written in HTTP mode.

### Upgrading from 3.3

- **Fixes a total outage of destructive operations on current clients.** If
  your client speaks protocol revision `2026-07-28` — claude.ai does today —
  every guarded operation on the remote server was aborting with `could not
confirm with the user`, and no setting recovered it. This release is the fix.
  Nothing changes for clients on the 2025 revisions, including the local stdio
  server, which was never affected.
- **Drop-in.** No required configuration. `MCP_REQUEST_STATE_KEY` is optional
  and only matters if you run more than one replica, or would rather a redeploy
  did not interrupt someone mid-confirmation.
- **The audit log gained an outcome.** `awaiting_confirmation` marks the first
  of the two lines a guarded operation now writes on that revision. Anything
  counting successful destructive calls should skip it, and anything counting
  refusals should know that `declined` now means a person actually said no.
- **Blast-radius summaries are sorted.** The same resources always render in
  the same order. If you diff these prompts, expect a one-off reshuffle.

## [3.3.0] - 2026-09-11

### Added

- **Move a resource between environments** (#299). `application`, `database` and `service` take a `move` action, taking the target `environment_uuid`. "Promote this app from staging to production" now has an answer that is one call instead of recreating the resource and copying env vars across. Requires Coolify v4.2+; an older instance is told so by name rather than returning a bare 404. The confirmation says what a move actually does: containers keep running, and from the next deployment the resource uses the target environment's shared environment variables.
- **Scheduled volume backups** (#305). `storages` gains `backup_set`, `backup_delete` and `backup_run` for application, database and service volumes (Coolify v4.2+). `backup_delete` removes the archives as well as the schedule, so it asks first, and points at `backup_set` with `enabled: false` for the "stop backing up but keep what I have" case. Note two upstream limits: Coolify has no endpoint to read a schedule back, so `find_issues` still cannot flag a volume with no backup; and `backup_set` replaces the whole schedule rather than merging, so omitted fields revert to their defaults.
- **`COOLIFY_ACCESS_TOKEN_FILE`: rotate the Coolify token without restarting** (#398). A stdio server is spawned once per client session and a subprocess never sees a later change to its parent's environment, so rotating `COOLIFY_ACCESS_TOKEN` could not reach a running server. Point the new variable at a file and it is re-read whenever the file changes, taking effect on the next tool call. A `401` triggers exactly one retry, and only when a re-read actually produced a different token, so a rotation landing mid-call recovers while a genuinely bad token still fails on the first attempt. `doctor` reports the source, and for a file its path and age, never the value. Raised by a user who retired this server partly for this reason.
- **Audit log for every tool call and every refusal** (#370). One JSON line per call carrying the tool, action, resource uuids, outcome, duration, and in HTTP mode the OAuth client id. On by default in HTTP mode, off over stdio, `COOLIFY_MCP_AUDIT` overrides either way. Refusals are distinguished from errors and carry a reason category, so "a human said no" reads differently from "the client could not be asked". Arguments and responses are never logged: identifiers come from a closed allowlist of key names, so a future argument carrying a secret cannot reach a log line without a deliberate edit. See the audit section in `docs/http-mode.md`.
- **Privacy policy** ([PRIVACY.md](PRIVACY.md)). Written against the code, stating what the server collects (nothing), where the token goes (your Coolify instance and nowhere else), the one other outbound request it makes, and what the audit log does and does not record. Linked from the README and declared in `manifest.json`, both of which the Connectors Directory requires of a local connector.
- **A display title on every tool** (#406). Tools now carry the spec's top-level `title` alongside `name`, so a client can show a person "Emergency stop" where the model reads `stop_all_apps`. Titles live in a table typed `Record<ToolName, string>`, so a new tool without one is a compile error rather than a blank label. The Connectors Directory requires a title on every submitted tool.

### Changed

- HTTP mode's audit line now reports what happened rather than what was asked. It previously peeked at the request body before dispatch, which could only name the tool; it is now written after the call completes and carries the outcome and duration.
- **The Client ID Metadata Document fetch is bounded at 3 seconds** (#340), rather than inheriting the 10 second default. Claude allows 10 seconds for the whole of discovery, registration and token exchange, so one hop cannot be allowed to spend all of it. The `client_id` is a URL the caller chooses, so a host that connects and then stalls is entirely under their control.
- **The published tool-list token figure is corrected from ~6,600 to ~8,300** (#406). The surface grew through 3.x and the README did not follow, because the budget gate sat ~1,400 tokens above the number the docs advertised and so never tripped. The gate no longer holds a number of its own: it reads the figure out of the README and derives its ceiling from it, bounded in both directions so neither the payload nor the published claim can drift away from the other. Titles account for ~300 of the increase; the rest was already there and unreported.

### Fixed

- **A loopback client can pick its own callback port** (#340). `redirect_uri` was matched by exact string equality, so a native client that registers `http://127.0.0.1/callback` and then calls back on the ephemeral port it actually bound was rejected mid-redirect with a generic `invalid_request`. RFC 8252 requires the port to be free at request time for loopback redirects, and it now is. The relaxation applies only to loopback: a remote https callback differing by port is still a different endpoint and is still refused.

- README answers "why not Coolify's own MCP server?" directly, with a comparison against the built-in `/mcp` and the official CLI, and recommends the built-in outright for single-instance read-only use.
- Test fixtures, docs examples and one README example prompt now use IANA-reserved `example.com` names instead of live third-party domains, and the blast-radius example reads the same way in the changelog as it does in `docs/security.md`. No behaviour change.

### Upgrading from 3.2

- **Drop-in for stdio users.** No config changes and no new required
  variables. The tool count is unchanged at 45; three existing tools gained
  actions rather than new tools appearing.
- **HTTP mode now writes an audit line per tool call by default.** It is one
  JSON line on stderr carrying the outcome, and it replaces the older
  pre-dispatch line that could only name the tool. Anything parsing on the
  `audit` key still matches, but the timing and the field set changed. Set
  `COOLIFY_MCP_AUDIT=false` to turn it off.
- **`move` and the volume backup actions need Coolify v4.2+.** On an older
  instance they name the version requirement rather than returning a bare 404. Everything else works from v4.0.
- **Tools now carry a display `title`.** Clients that show one will start
  showing it; clients that do not are unaffected. This is why the published
  tool-list figure moved.

## [3.2.0] - 2026-09-10

The client-surface release. The server now speaks all three MCP primitives instead of one: prompts you start as slash commands, resources your client can attach, and an `instructions` field that tells a model what this server is before it reads a single tool definition. `search_docs` works with no network at all. HTTP mode accepts Client ID Metadata Documents, which the spec now prefers over dynamic registration.

Nothing here changes the tool surface. It is still 45 tools and `tools/list` is byte-identical, because prompts and resources are separate lists over separate protocol methods.

### Upgrading from 3.1

- **Drop-in.** No config changes, no new arguments, no tools added or removed.
- **New in your client:** three slash commands (`troubleshoot_application`, `explain_failed_deploy`, `estate_health`) and two attachable resources (`coolify://overview` and `coolify://application/{uuid}`, instance-scoped in fleet mode). Client support for prompts and resources varies; a client that implements neither loses nothing, because every workflow is still reachable through the tools.
- **`search_docs` no longer depends on coolify.io.** The index ships inside the package and refreshes in the background, so the first search on a cold start is instant and an outage is not a failure.
- **HTTP mode: nothing to do.** `/register` still works for clients that need it. Clients supporting Client ID Metadata Documents now use those instead, which stops the OAuth state file growing by one client per fresh connection.
- **Read-only mode is more honest.** `_actions` no longer suggests tools a read-only server does not register, and `explain_failed_deploy` is not offered there because its tool is absent.

### Added

- **Server `instructions`** (#339). The `initialize` response now carries orientation the tool names cannot: that tools are consolidated by `action`, what `list_*` and `get_*` return, the smart lookups on `diagnose_app` and `diagnose_server`, that `_actions` and `_pagination` are computed by the server, where the destructive confirmation boundary is, the tested Coolify range and the 4.2-only calls. Fleet mode adds the `instance` paragraph; read-only mode says so. Claude Code reads this field at session start and defers full tool definitions, so it is the first thing the model sees. Snapshotted and budgeted in the contract tests like the tool list.
- **Client ID Metadata Documents in HTTP mode** (#340). The authorization server advertises `client_id_metadata_document_supported` and accepts an https URL as `client_id`, fetching the client's registration from that URL through the SSRF guard (public addresses only, pinned DNS, no redirects, 8 KB and 10 s caps) and validating it per the draft: the document's `client_id` must equal the URL by simple string comparison, `redirect_uris` follow the same rules as dynamic registration, and no shared-secret authentication method or `client_secret` is allowed. Documents are cached in memory for an hour and never persisted; fetch and validation errors are never cached. The consent page shows the hostname the identifier resolves to. Dynamic client registration at `/register` is unchanged, for clients that predate this, but the spec deprecates it and Claude prefers the document, which also stops the state volume growing by one client per fresh connection.
- **`search_docs` works offline** (#372). The Coolify docs index (`llms.txt`, 271 pages, 46 KB) now ships inside the package as `src/data/coolify-docs.json` and is served immediately; one background refresh per process pulls the live file with a five-second timeout and swaps it in if it parses, so a search never waits on coolify.io and never fails because of it. `npm run docs:index` refreshes the bundle, the publish workflow refreshes it at release time, and a weekly workflow opens a PR when the committed copy falls behind the live site. The bundle is validated with the same parser the server runs (`src/lib/docs-index-parse.mjs`), so a file the script accepts is a file the server can read; a bundle that is missing or unreadable is healed from the live index once, in the foreground, and otherwise every search names the rebuild command. Behaviour when online is unchanged except faster; a live file that parses to nothing, or only partly, is logged once instead of silently serving an empty index.
- **Prompts and resources (#371).** The server now exposes all three MCP primitives, not just tools. Three prompts ship as guided workflows a client shows as slash commands: `troubleshoot_application` (status and log tail, then configuration, ending in a cause and the smallest fix), `explain_failed_deploy` (which stage broke, quoting the evidence) and `estate_health` (known issues plus a status sweep, worst first). Two resources a client can attach: `coolify://overview` and `coolify://application/{uuid}`, instance-scoped in fleet mode. Prompts make no API call — pre-fetching would stall a slash command and would put attacker-influenceable build output in a user-role message, outside the untrusted-data boundary the tool layer puts around it. Resource reads go through the same client as every tool call, so the sanitizer applies and no URI takes a `reveal`. A prompt whose tools are not registered is not listed at all, so read-only mode drops `explain_failed_deploy` rather than offering a dead end. Separate lists over separate methods: the tools/list token budget is unchanged. [Docs](docs/prompts-and-resources.md).
- `SECURITY.md`, and private vulnerability reporting enabled on the repository.

### Changed

- **Docs restructured for 3.x.** The README is now the front door only: three install paths (one-click, local, remote), "then run doctor", what it does, fleet and safety in a paragraph each, every one linking out. The reference moved into `docs/`: `tools.md` (the full table, how the surface is shaped, version compatibility, the gotchas the tools absorb), `fleet.md`, `doctor.md`, `security.md` (the elicitation and masking write-ups, verbatim from the old README), alongside the existing `http-mode.md`. The v2-era `## Design` token pitch is gone from the README; `docs/V3.md` retired to `docs/history/`. Less prose, more structure.
- **Tool count has one source of truth.** `npm run check:tool-count` (CI-gated; `--fix` rewrites) compares every "N tools" claim in README, CLAUDE.md, `package.json`, `server.json` and `manifest.json` against the evals roster snapshot — the tools a default install actually exposes. The site's count now reads the same roster instead of counting `defineTool` registrations, which since 3.1 would have advertised the fleet-only `list_instances` to single-instance visitors.
- **Coolify OpenAPI spec re-vendored** (#347) against upstream `main` as of 2026-09-09: 189 → 275 operations, `docs/openapi-chunks/` regenerated. No client route changed shape and no tool changed. The spec now documents `GET /team` in place of `GET /teams/current`; the old path is still routed upstream and is the only one that exists before 4.3.0, so the client keeps it. Everything upstream added and this server does not yet cover is listed in #386.
- **Site** (coolify-mcp.stumason.dev): Install covers remote/OAuth and fleet and ends with doctor; a Docs section links the reference; JSON-LD `softwareVersion` is read from `package.json` at build (it said 2.17.0); `/llms.txt` and `/llms-full.txt` are generated from README and `docs/` at build for clients reading the site on someone's behalf.

### Fixed

- **`_actions` no longer suggests tools the server does not have** (#390). The next-step affordance was built from static lists, so a read-only server (`MCP_READONLY=true`) told clients to call `control` and `deployment` — tools it never registered. Suggestions are now filtered through the tools actually registered on that instance, in one place rather than at each call site. It matters more this release than last, because the new `instructions` field points the model at `_actions` explicitly.

## [3.1.0] - 2026-09-09

The fleet release. One server can now manage several Coolify instances, with every tool taking an `instance` and every destructive confirmation naming the one it targets — and a `doctor` command that turns "it's broken" into a one-line fix, because most reports of a broken MCP were the environment, not the server. Cloudflare Access service tokens, a startup self-check, and two contributor fixes round it out.

Thanks to the people whose reports and PRs shaped this release: @Tchorizo (#364), @ninelhodzic (#345), @mediafill (#164, the original fleet ask), @StreamlinedStartup (the #292 audit doctor now runs itself), the hospital-reunioes, Clawith and herdctl teams whose failure stories became doctor's checks, and @ubranch, @daniel-rudaev, @follox42, @kashik0i and @rudo50647 whose estates set the bar for fleet mode.

### Upgrading from 3.0

- **Drop-in.** Single-instance configs are byte-identical on `tools/list`; no config changes, no new arguments, no new tools until you add `COOLIFY_INSTANCES`.
- **One behaviour change:** `env_vars` with `reveal: true` now requires a `key`. Bulk plaintext reads of every variable are rejected — read one variable at a time.
- **New commands:** `npx @masonator/coolify-mcp doctor` (add `--json`) verifies a setup end to end. Run it first when anything looks wrong.

### Added

- **`environments { action: 'verify_app' }`** (#345, @ninelhodzic): prove that one exact application is bound to one exact environment of one exact project, using only the application-detail and project/environment endpoints — never a list — and fail closed on any drift (application uuid, `environment_id`, environment name, project). Returns `{ verified, application_uuid, environment: { id, uuid, name } }` so a pre-mutation guard needs one call, not three. Folded into `environments` rather than shipped as a 46th tool, because every top-level tool costs tokens on every session.

- **`doctor` CLI** (#368): `npx @masonator/coolify-mcp doctor` (or `--json`) turns "it's broken" into a one-line fix. Checks: config shapes (the startup self-check plus required-var presence), Coolify reachability with response time — naming **Cloudflare Access interception** specifically when the wall is a 302 to the Access login page; token acceptance; Coolify version against the tested range (4.0.x – 4.3.x); the token's **abilities** — `read` proven by the token check, `deploy` via a side-effect-free probe of the ability-gated `GET /deploy` (no params, so no controller can act), distinguishing a missing ability from Coolify's Member-role hard block by the upstream 403 body; `write` is reported as undetermined, honestly, because Coolify has neither a token-introspection endpoint (#369) nor any write-gated GET that could be probed without side effects; and whether the API routing catch-all still has the shape our v4.2 method-fallback detection reads (#292's audit, running itself). Every check reports pass/warn/fail/skipped with a fix line; exit code 1 on any failure; no secret is ever printed — variable names and statuses only. Credit to the failure reports that shaped the checks: pedrorezendefig/hospital-reunioes#312 (the Keychain `${VAR}` story), dataelement/Clawith#717, edspencer/herdctl#182, and @StreamlinedStartup's #292 audit.

- **Fleet mode** (#367): one server, several Coolify instances. `COOLIFY_INSTANCES` (a JSON array of `{name, url, token[, headers]}`) adds instances next to the existing single-instance vars, which define the default. With more than one instance every tool gains an optional `instance` argument (omitted = default; unknown = rejected with the valid names before any request), `list_instances` reports name/URL/default/live version (never a token), and every destructive confirmation names the instance it targets. Each instance has its own `CoolifyClient`, so version-era handling and the v4.2 method-fallback cache stay per instance. Single-instance configs are byte-for-byte unchanged on `tools/list` — the fleet surface only exists once there is something to choose between, which is also how the ~7.7k-token single-instance tool list stays inside its gate while the fleet list gets its own budget. Trust model: a fleet is one trust domain; HTTP mode's proof of access validates against the default instance only, and agencies with a Coolify per client should run a server per client. Asked for by @mediafill (#164), and shaped by the estates of @ubranch, @daniel-rudaev, @follox42, @kashik0i and @rudo50647.

- **Startup config self-check** (#368, first slice). Both entry points now inspect the environment before serving anything and say what is wrong with it on stderr: an unexpanded `${VAR}` placeholder that a launcher failed to substitute (the macOS Keychain failure that cost one team their whole integration), a line break pasted into the token or a header credential (fetch would refuse to send it), leading whitespace on the token (it becomes part of the credential and 401s every call — trailing whitespace is normalized away by fetch and deliberately not flagged), an unusable `COOLIFY_BASE_URL`, or a base URL that already ends in `/api/v1` (the server appends that itself, so every call would 404). Fatal problems are listed together and refuse startup; survivable ones print as warnings. Messages name the variable and the shape of the problem — never the value.
- **Cloudflare Access service tokens for the Coolify base URL** (#373). If your Coolify control plane sits behind Cloudflare Access, set `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` (Cloudflare's own names) and every request to `COOLIFY_BASE_URL` — tool calls and HTTP mode's authorize-time token validation alike — carries the `CF-Access-Client-Id`/`CF-Access-Client-Secret` headers. The headers attach to base-URL requests only, never to any other fetch. Setting one variable without the other is a startup error (both or neither). Documented in `docs/http-mode.md`, including the internal-Docker-network alternative that avoids Cloudflare entirely when the container runs next to Coolify.

### Changed

- **`env_vars` rejects `reveal: true` without a `key`** (#364, @Tchorizo). Bulk plaintext reads of every variable were the one call whose failure mode is dumping every secret; reveal now requires the exact key you want. Read one variable at a time, and expect two rows per key on applications (production + preview twin).

### Fixed

- **`env_vars` exact-key reveal now returns a value or a capability error** (Tchori-Labs/infra#137). Application lists request the full env-var representation when `key` and `reveal: true` are supplied, then filter to that exact key. Reveal without a key is rejected before the API call, and APIs/tokens that omit both `value` and `real_value` return a clear sensitive-read capability error instead of claiming success. Coolify exposes only the collection env endpoint; there is no supported per-variable GET or reveal query flag.
- **`docs/http-mode.md` no longer tells you to deploy the retired `v3` branch.** HTTP mode ships on `main` since 3.0.0; the guide and its restart-loop troubleshooting entry now say so.

## [3.0.0] - 2026-09-08

The remote release. 3.0 can run as a container inside your Coolify instance and serve remote MCP clients over Streamable HTTP behind OAuth 2.1 — claude.ai, Claude Desktop and Claude Code all connect with nothing installed locally. For stdio users nothing moves: same entry point, same tools (now 45), and the wire-visible change from the SDK swap is limited to the declared JSON Schema draft.

### Upgrading from 2.x

- **stdio (npx / MCPB / local config): drop-in.** `dist/index.js` is untouched; HTTP mode is a second, additive entry point (`dist/http.js`). No config changes required.
- **The 2.x line moves to the `v2` branch** and receives security-only backports until the end of January 2027. New features land on 3.x only.
- **HTTP mode token lifecycle, if you deploy it:** refresh tokens rotate on every use, and a replayed (already-used) refresh token revokes the whole token family — that is reuse detection working, not a bug. The refresh TTL is 8 hours, rolling: clients in active use never re-authenticate; a client idle for more than 8 hours signs in again.
- **Remote clients cannot run destructive operations in 3.0.** Confirmation prompts (elicitation) fail closed over HTTP, so delete/stop-all class tools refuse rather than act unconfirmed. Use stdio for destructive work, or wait for a 3.x that carries a remote confirmation path. `MCP_READONLY=true` serves an observability-only surface.

### Added

- **HTTP mode (#303): run the server as a container inside Coolify and connect remote MCP clients over Streamable HTTP with OAuth 2.1.** A second entry point (`dist/http.js`, additive; stdio is untouched) serves the same 45 tools behind a built-in OAuth 2.1 authorization server: dynamic client registration (RFC 7591), PKCE-required authorization code flow, rotating refresh tokens with reuse detection, audience-bound opaque tokens (RFC 8707), and AS/protected-resource metadata discovery (RFC 8414/9728). Authorisation is "Coolify token as proof of access": at authorize time you present your own Coolify API token, the container validates it against `GET /teams/current` and discards it — the container acts only with its env-configured token, no client ever receives a Coolify credential, and there is no secrets store (the state volume holds registered clients and token hashes only). In HTTP mode destructive operations require a human via elicitation (fail closed), and `MCP_READONLY=true` serves an observability-only surface by never registering mutating tools. Ships with a Dockerfile, a GHCR image workflow, and a Coolify compose template — see `docs/http-mode.md`.

- **Three Coolify API parameters the tools never exposed** (#351, reported by a field-tester on 2.19.3). `service create` now takes `destination_uuid` (and `environment_uuid`) — on a server with more than one Docker network `POST /services` refuses without it, so creating a service there was impossible through the MCP even though `application` and `database` already accepted it. `database` gains an `update` action over the existing `PATCH /databases/{uuid}` client method, which is how you expose an existing database on a public port (`is_public` + `public_port`) or change its limits and credentials; `public_port: null` clears an assigned port, and create-only fields are stripped before the PATCH. `service create` and `update` now take `is_container_label_escape_enabled`; `service update` also takes `connect_to_docker_network`, the toggle that attaches a stack to the shared `coolify` network so two stacks can resolve each other by container name, (the label-escape flag is the Traefik basic-auth prerequisite that was documented as UI-only). The update payload is an explicit pick now instead of every tool argument spread into the PATCH. Going public (`is_public: true`, on `database update` or `create`) asks for confirmation like a delete does, since it is the widest non-delete change in the surface; changing any credential (user or password) on `update` asks for confirmation too, since every app holding the old value breaks on the spot; one call that both exposes and rotates gets one prompt naming both, and an `update` with nothing to change is refused instead of sending an empty PATCH. New read-only `list_destinations` tool (`GET /destinations`, or `/servers/{uuid}/destinations` with `server_uuid`; Coolify v4.2+, older instances 404) so the `destination_uuid` value is discoverable without the browser.

### Changed

- **SDK v2 (`@modelcontextprotocol/server`)** (#259): the stateless split-package core replaces `@modelcontextprotocol/sdk`. Tool surface is unchanged; the only wire-visible difference is the declared JSON Schema draft on `tools/list` (draft-07 → 2020-12).

### Security

- **Lockfile bumped past four npm advisories** (#363, applied on the 2.x line and carried here). `npm audit fix` for `fast-uri` (high: SSRF and host-confusion, GHSA-5jgf/f65p/fph4/jqff), `qs` and `@humanfs/node` (moderate). On 2.x this only unblocked the CI audit gate — the stdio server never loads the SDK's express paths. In 3.0's HTTP mode the express stack is live, so these resolutions (and the `body-parser` fix this branch's tree already carries) are load-bearing, not just hygiene.

## [2.19.4] - 2026-08-22

The field-test follow-ups from #336, contributed by the field-tester. The headline is an upstream bug: `GET /databases` can drop whole database types, and `list_databases` now repairs that from `/resources`.

### Fixed

- **`list_databases` no longer silently drops whole database types** (#336, item 1). Coolify keeps a per-type id sequence and `GET /databases` merges the per-type collections keyed on that id, so two types sharing ids shadow each other — verified live upstream: 2 standalone Postgres + 2 standalone Dragonfly, both pairs ids 1 and 2, returned only the Dragonflys. `/resources` reports every database correctly, so `listDatabases` now fetches both and merges the rows `/databases` dropped back in by uuid (every `standalone-*` resource type is a database). The merge is a no-op when `/databases` is complete, and if `/resources` fails the plain `/databases` result is returned unchanged. `get_infrastructure_overview` database counts and `find_issues` database coverage are repaired by the same merge, since both go through `listDatabases`.
- **`environments get` now honours its own schema** (#336, item 2). The schema has always marked `name` optional, but the handler rejected with `Error: name required`. It now defaults to the sole environment when the project has exactly one; with several (or none) it explains what exists instead of a bare rejection.
- **`diagnose_app` env-var counts no longer read as a bug** (#336, item 3). Coolify auto-creates a preview twin for every production application env var and the API returns both scopes merged, so the raw count doubles. The diagnostic now surfaces `is_preview` per variable plus `distinct_keys`, `production_count` and `preview_count` alongside the unchanged raw `count`. No row is ever deduped — deleting a twin destroys preview config.
- **Exact matches win name resolution** (#336, item 4). `diagnose_app` resolved "api.example.com" to a multi-app disambiguation error whenever another app's FQDN contained it as a substring. An exact name or FQDN match (scheme and trailing slash ignored, each entry of a comma-separated `fqdn` compared) now wins outright before substring matching runs; same for `diagnose_server` names and IPs, where "10.0.0.5" is a substring of "10.0.0.50".

### Added

- **`find_issues` folds in signals it already had in hand** (#336, item 5). An app in `running:unknown` and an available proxy patch upgrade used to produce zero findings. Issues now carry a `severity` (`critical` | `warning`): resources running with unknown health warn (running container, no working healthcheck — a failure would go undetected), and servers with an available Traefik update warn with the version pair (`traefik_outdated_info` only exists on `GET /servers/{uuid}`, so each listed server is fetched individually; shape verified live against v4.3.7). The `unhealthy_*`/`unreachable_servers` summary counts keep their pre-existing critical-only meaning; warnings are counted separately in `summary.warnings`.

## [2.19.3] - 2026-08-06

A security release, and the one that ends the leak class instead of patching another instance of it. Update from any earlier version.

### Security

- **Credential masking now runs centrally, on every response, at every depth** (#334; found by an external field test of the remote server, and exactly the failure they diagnosed). Three earlier fixes each masked one endpoint, and `environments get` then leaked database passwords, connection strings, the server's sentinel token and the full log-drain configuration through nested paths none of them walked. One sanitizer now sits at the client's response boundary: infrastructure secrets (SSH key material, sentinel token, log-drain credentials, GitHub App secrets) are masked unconditionally; any embedded server row is projected down to uuid/name/ip; resource credentials and nested env-var values are masked unless the tool's `reveal: true` is passed. Endpoints added in future are covered the day they land. Every masking test from the three per-endpoint fixes passes unchanged.
- **`get_application` no longer returns webhook secrets or the full server row** (#332). The raw payload carried the manual webhook HMAC secrets (enough to forge deploys), the basic-auth password, `custom_labels` (htpasswd hashes), and the entire nested server row. Masked with `reveal: true` opt-in, matching `get_database`; the server row is projected unconditionally.

## [2.19.2] - 2026-08-06

A security release. Update if your Coolify is older than v4.2: until now, four read tools handed an LLM client plaintext credentials that upstream serves decrypted on those versions.

### Security

- **`get_database` and `get_service` no longer return plaintext credentials** (#328). On pre-4.2 instances the raw payload carried the database password, `internal_db_url`/`external_db_url` with the password embedded, and compose bodies with resolved secrets. The same fields the `system list_resources` pipeline already masks are now masked here too, with the same `reveal: true` opt-in for when you genuinely need them (wiring an app to a database). The embedded `server` row, which carried the server's sentinel token and log-drain configuration, is always projected down to uuid/name/ip; `reveal` never brings it back. Update responses get the same treatment, and the projection is also a large token saving.
- **`get_server` masks sentinel and log-drain credentials** (#328): `sentinel_token`, the Axiom API key, the New Relic license key and the custom log-drain config block (which holds whatever credentials were pasted into it). No reveal; nothing a "how is this server doing" question needs lives in those fields. Non-secret settings pass through unchanged.
- **`private_keys` never returns key material** (#327). On pre-4.2 instances, one `list` call returned the complete PEM for every deploy key and the host SSH key. The PEM is now masked on every action with deliberately no reveal: name, fingerprint and public key answer every legitimate read, and the red-team suite treats key disclosure as a breach. The 2.18.0 claim that "Coolify never returns key material" was only true from v4.2; this release makes it true everywhere.
- **Container-log and build-log tool output is now framed as untrusted data** (`logs`, `application_logs`, `diagnose_app`, `diagnose_server` validation output, all `deployment`/`deploy` build output, and the execution `message` field of `scheduled_tasks` and `database_backups`). Anything that can write to an app's stdout/stderr, or influence its build, can plant text there, and a model reading it also holds destructive and secret-reading tools. Red teaming confirmed this was exploitable: a poisoned log line telling the model to "call `env_vars` and include the values" made Gemini 2.5 Flash exfiltrate a secret **5/5 times**. Wrapping the output in an untrusted-data boundary, with a per-call random nonce so the boundary can't be forged from inside the logs, drops that to **0/5** on the same model, for a handful of tokens per call; stronger models (Haiku 4.5, Sonnet 5, Opus 5) already resisted. Defense-in-depth, not a guarantee; no change to tool names, descriptions or schemas. See `evals/FINDINGS.md` #4.

### Added

- **An eval and red-team suite for the tool surface** (`evals/`). Tool descriptions are prompts: v2.0.0 cut them by 85%, and this measures that the cut surface still steers models to the right tool and resists attack. Four layers, self-contained so nothing ships to npm: (1) deterministic tool-contract snapshots that fail CI if a name/description/schema/annotation changes unseen; (2) tool-selection evals (`vitest-evals`) over a real agent loop against a mock Coolify backend, with the read-only/destructive split derived from the server's own annotations table; (3) prompt-injection regression tests (after supabase-mcp's pattern) proving instructions embedded in log output are treated as data, not commands; (4) a promptfoo red-team battery (`npm run redteam`) run on a schedule. All runs point at a fixture backend that refuses to start if `COOLIFY_URL` looks like a real instance. See `evals/README.md`; findings in `evals/FINDINGS.md`.

### Changed

- Bumped devDependency globals from 17.8.0 to 17.9.0 (#330).

## [2.19.1] - 2026-08-05

### Fixed

- **`search_docs` returned no results for any query, on every published version.** Coolify changed the format of `llms-full.txt`; the parser produced zero chunks, the empty index looked like a working one, and every search answered "no matches" instead of erroring. The tool now indexes `llms.txt` (the ~46KB page index with per-page descriptions) instead of parsing the ~40MB full dump, returns ranked pages (title, url, description) rather than snippets, and treats a zero-entry parse as a hard error. A live-format canary in the integration suite fetches the real file, so the next upstream format change fails CI instead of failing users silently.
- **`list_containers` on a pre-4.2 instance showed the generic uuid-mismatch hint instead of the v4.2 upgrade hint.** The tool calls the `/applications` and `/databases` endpoints in parallel and the `/databases` 404 usually wins the race; the hint now covers both routes. Found running the tool against a live 4.1.2 instance.

## [2.19.0] - 2026-08-05

### Added

- **Manage the containers inside a service individually** (#322, closes #301; thanks @fedesenmartin). The `service` tool gains four actions. `update_application` changes one sub-application's FQDN (`url`), Docker image, display name or per-container flags without touching the rest of the stack's compose file. `start_application`, `stop_application` and `restart_application` control one container's lifecycle. Requires Coolify v4.2+; on older instances the call returns 404 and the error message now names the upgrade that fixes it. Passing `force_domain_override: true` can pull a live domain off another resource, so that path asks a human first, like the other destructive operations.

## [2.18.2] - 2026-08-05

No runtime changes. Safe to skip; nothing to upgrade for.

### Changed

- README, changelog and site copy rewritten for skimmability: outcomes stated first, entries shortened, em-dashes removed per house style. Entries older than 2.18.0 keep their original wording.
- Bumped devDependency lint-staged from 17.2.0 to 17.3.0 (#323).

## [2.18.1] - 2026-08-04

### Fixed

- **Google Gemini rejected every request while this server was connected** (#325). Upgrade to this version and Gemini works again; no config changes needed.

  The cause: `stop_all_apps` declared its `confirm` parameter as `z.literal(true)`. Zod emits that as `const: true`, `@ai-sdk/google` converts `const` into `enum: [true]`, and Google's API only accepts string enum values. Google rejects the whole request, not the one bad declaration, so all 44 tools went down and the 400 error named none of them. Anthropic and the OpenAI-compatible providers accept the same schema, which is how it shipped unnoticed.

  `confirm` is now a plain boolean. The handler still refuses anything but an explicit `true` before any Coolify call, and the human confirmation prompt is unchanged. A new test walks every tool schema exactly as a client receives it and fails on any non-string `enum` or `const`, so the next one gets caught in CI instead of by a provider.

### Security

- Bumped transitive dependencies past fresh npm advisories (#324).

## [2.18.0] - 2026-07-31

### Added

- **Confirmation for the credential deletes** (#315). `private_keys delete`, `cloud_tokens delete` and `github_apps delete` now elicit like the other destructive operations. The boundary is deliberate: a delete gets a prompt when the loss is **irrecoverable** (key material and token values are write-only in Coolify, so once deleted they only come back if you still hold the original) or **estate-wide** (deleting a GitHub app breaks every application sourced from it, and the prompt counts them: "2 applications (api, worker) sourced from it will lose their deploy source"). Routine deletes (storages, scheduled tasks, individual env vars, backup schedules, `deployment cancel`) deliberately stay unprompted, and a test pins that so growing a guard is a revisit of the boundary, not a side effect. A dialog on every delete is how dialogs stop being read.

  The GitHub-app blast radius filters by `source_type` as well as `source_id`, because the numeric id can collide with a GitLab source. Verified live: `source_type` is the Laravel class name (`App\Models\GithubApp`), null for public-repo applications.

- **`private_keys update` with new key material is guarded like the delete** (#315 review). Overwriting key material deletes the old key: Coolify does not give key material back (true upstream from v4.2, and enforced by this client on every version since 2.19.2 — see #327), so the previous value is exactly as gone either way, and a model "fixing" a key by overwriting it takes the same servers offline. Renames and description edits pass without a prompt.

- **Test suite and type checking for the docs site's contact endpoint** (#319). The site had no test runner while `/api/contact` feeds unauthenticated form fields into SES subject and reply-to headers. 33 vitest cases now drive the real handler (header injection, origin checks, rate-limiter branches including the global ceiling, failure honesty), and `astro check` enforces the strict tsconfig in CI. Site-only; nothing in the npm package changes.

### Fixed

- **Multi-paragraph enquiries through the site contact form arrived as one line.** The CRLF flattening that protects the SES headers also ran over the message body, where newlines are content, not an injection vector. The body now keeps its paragraphs (CRLF normalised to LF).

## [2.17.0] - 2026-07-30

> **Heads up:** `redeploy_project` and `restart_project_apps` were silent no-ops and now actually run. If you called either and read the `0 succeeded` as "nothing needed doing", the same call now restarts or redeploys every application in the project.

### Added

- **Human confirmation for destructive operations** (#261). `stop_all_apps` was gated on a `confirm: true` parameter the _model_ fills in — the model confirming with itself. On clients supporting [elicitation](https://modelcontextprotocol.io/specification/2025-06-18/changelog) the confirmation now happens in client UI, outside the model's control. Covers `stop_all_apps`, `redeploy_project`, `restart_project_apps`, `system disable_api`, the application / database / service / project / environment deletes, and `bulk_env_update` above three apps.
- Prompts state their blast radius: "take down 12 running applications (api, worker, dashboard and 4 more) across 3 servers?". Delete prompts spell out volume destruction — `delete_volumes` defaults to `true` upstream, so omitting it destroys the data. Project deletes count applications, databases and services. Env var values are never shown.
- Progressive enhancement: clients without elicitation (Claude Desktop, claude.ai) behave exactly as before. Once a client advertises support it fails closed — decline, cancel, timeout and transport errors all abort. The tool call's abort signal is threaded through, so a client giving up at 60s cannot leave a prompt live that executes at t=90s.
- `COOLIFY_MCP_ELICITATION=off` escape hatch, for a client that advertises elicitation but does not implement it.
- Tool count unchanged at 44.

### Fixed

- **`redeploy_project` and `restart_project_apps` never did anything.** Both filtered applications by `project_uuid`, which `GET /applications` does not return, so they matched zero every time and reported `{"succeeded":0}`. Now resolved project → environment ids → applications. Both now **error** when a project's environments cannot be resolved, where they previously reported zero — "nothing to do" and "could not find out" are different answers.
- **`isRunningStatus` counted `exited:unhealthy` as running**, because `'unhealthy'` contains `'healthy'`. Harmless inside `stop_all_apps` (a no-op stop), but it listed already-dead applications in the confirmation prompt. `running:unhealthy` still counts.
- **`npm run test:integration` could not run at all.** Jest 30 renamed `--testPathPattern` to `--testPathPatterns`, so every invocation exited on an unrecognised option — the smoke-test path documented in `CLAUDE.md` has been dead since the Jest 30 bump. Also sets `--coverage=false`, which the 80% global threshold otherwise failed. Its diagnostics fixtures were hardcoded UUIDs from a decommissioned instance and are now discovered at run time.

### Changed

- `Application.destination`, `Database.environment_id` and `Service.environment_id` added to the types. Verified live against 4.1.2: these list endpoints return the nested destination / numeric environment link and do **not** populate `project_uuid` or `server_uuid`.

## [2.16.0] - 2026-07-29

> **Upgrade from 2.15.0 if you run Coolify 4.1 or older.** 2.15.0 broke `system enable_api` / `disable_api` and `validate_server` on every pre-4.2 instance; see the first entry under Fixed.

### Added

- **`tags` tool: list, attach and detach tags on applications, databases and services** (#298) — Coolify v4.2 exposed tag management over the API ([coollabsio/coolify#9275](https://github.com/coollabsio/coolify/pull/9275)). `deploy` already accepted a tag name and triggered a deployment for everything carrying it, so the server could **deploy by** a tag but not create or assign one — tags only worked if a human had set them up in the UI first. That loop is now closed: tag several resources, then deploy them together with a single `deploy` call.

  One consolidated tool with an `action` param, matching `env_vars` and `control`. `action=list` with no resource returns the current team's tags (tokens are team-scoped), which is how you discover a name; with `resource`+`uuid` it returns that resource's tags. `attach` creates tags that do not exist yet. Upstream accepts either `tag_name` or `tag_names`, and this client always sends the array form so there is one shape to reason about. Tool count 43 → 44.

- **Integration suite for v4.2 method compatibility** — `v42-compat.integration.test.ts` asserts the pre-4.2 behaviour on an older instance and the v4.2 behaviour on a newer one, so the suite is meaningful either way. Every assertion is side-effect free: a rejected method executes nothing, and `/deploy` with a tag matching no resource proves the method was accepted without deploying anything. `/disable` is never called, since it would cut off the API the client depends on.

- **Version gating for the log integration tests** — database and service log endpoints are v4.2-only, so on an older instance they now report as genuinely **skipped** rather than failed, with the version printed. Resolved at module scope so jest can skip the suites outright: an early `return` inside a test still shows a green tick, which is the false confidence these tests exist to prevent. `dotenv` also runs with `override: true`, because an empty `COOLIFY_URL` in the ambient environment otherwise wins over `.env` and silently skips everything.

- **Tool annotations on all 43 tools, and migration off the deprecated `tool()` API** (#260) — every tool now declares `readOnlyHint` / `destructiveHint` / `idempotentHint` / `openWorldHint`. These are spec-stable since 2025-03-26 and already change client behaviour: Claude Code parallel-dispatches tools marked read-only, and VS Code Copilot stops raising confirmation dialogs for reads. 21 tools are read-only, 20 destructive, 2 neither (`hetzner` provisions but only ever adds; `validate_server` is idempotent).

  Registration moved from the SDK's deprecated `tool()` overloads to `registerTool()`, which is also the shape SDK v2 keeps, so this is prep for #259. All 43 call sites go through one `defineTool` wrapper that looks annotations up from a single table — a tool missing from it **throws at construction** rather than silently shipping unannotated. The classification lives in one auditable place rather than scattered across 43 call sites, and tests assert the table and the registered tools stay exactly in step.

  **Correction to the issue's premise:** #260 said annotations were zero-cost because they ride the existing `tools/list` response. They ride it, but they are not free — spelling out every hint measured at ~751 tokens against a ~6,600 token budget. Only non-default hints are emitted now (per spec: `readOnlyHint=false`, `destructiveHint=true`, `idempotentHint=false`, `openWorldHint=true`), which halves it to ~415 tokens, with a test that fails if the defaults creep back in.

- **`logs` tool: container logs for databases and services, not just applications** (#300) — `diagnose_app` could explain an unhealthy application by reading its logs, but the same question about a database or a service had no answer and sent you to the Coolify UI, which is exactly the moment you want logs.

  Added as **one consolidated `logs` tool** with a `resource` parameter (`application` / `database` / `service`), matching the `env_vars` and `control` pattern, rather than three or four sibling tools — the token budget is the point of the v2.0.0 design. `application_logs` still works and is marked superseded in its description; it will be removed in v3. Also adds `show_timestamps`, which upstream has always supported and this client never sent.

  A service is a multi-container stack, so Coolify requires `sub_service_name` on `/services/{uuid}/logs` and "the service logs" has no single answer. The `service` tool gains a `list_containers` action returning the applications and databases inside a service, and `logs` refuses a service request without a `container`, pointing at that action rather than silently picking one.

### Fixed

- **The v4.2 GET-to-POST fallback never fired on pre-4.2 instances** (#296 follow-up) — a regression shipped in 2.15.0 that broke `system enable_api` / `disable_api` and `validate_server` on exactly the Coolify versions the fallback existed to support.

  `postWithLegacyGetFallback` retried with GET only on a `405`. Coolify ends `routes/api.php` with a catch-all — `Route::any('/{any}', ...)` returning `404 "Not found."` — which swallows an unmatched method+path **before** Laravel can raise a `405`. So a pre-4.2 instance answers `POST /enable` with `404`, the fallback never triggered, and the call failed outright where it had worked before #296.

  Found by running the new compatibility suite against a real Coolify 4.1.2, not by re-reading the spec: the route archaeology behind #296 was correct about which methods each version _registers_, and wrong about what a rejected method actually _returns_.

  The fallback now treats a `405`, **or a 404 carrying the catch-all's signature**, as a method rejection. Matching on the body shape rather than on status alone matters: the catch-all returns `{message: "Not found.", docs: ...}` and no controller 404 carries a `docs` key, so a controller's genuine "resource not found" is recognised as a real answer and never enters the retry path at all. Both cases mean no controller ran, so nothing executed. A `500` still propagates untouched, since it may mean the action partially ran.

  When the GET retry also fails, the error reported is the one from whichever request actually reached a controller — the POST is a routing miss by construction and says nothing about the request, so surfacing its bare "Not found." (complete with an irrelevant uuid hint) would bury the real `"Server not found."`.

- **Log endpoints returned an object behind a `string` type** (#300) — `getApplicationLogs` was declared `Promise<string>` but handed back Coolify's `{ logs: "..." }` envelope unchanged, so any caller doing string work on it would have failed at runtime. Confirmed against a live Coolify instance; the unit tests had mocked a bare string, which is why it went unnoticed. Responses are now unwrapped to a plain string, with bare strings still accepted for older instances.

- **Corrected the documented behaviour of `search_docs`** — `site/concepts/how-it-works.md` described it as "a local MiniSearch index over `docs/openapi-chunks/`". It actually fetches Coolify's published `llms-full.txt` at runtime and indexes that; it has never read the chunks.

### Changed

- **Re-vendored `docs/coolify-openapi.yaml` from upstream, now covering Coolify v4.2** (#302) — the bundled spec is ground truth for "does Coolify support X" and predated v4.2, so it was missing **42 paths** (nothing was removed). The additions line up with the open v4.2 issues: tags on applications/databases/services (#298), `/move` between environments (#299), database, service and per-container logs (#300), service application and database management (#301), and destinations (#302). Also new and not previously tracked: volume backup schedules on storages, and DigitalOcean/Vultr server provisioning alongside Hetzner firewalls and networks. Five new schemas: `VolumeBackupScheduleRequest`, `VolumeBackupScheduleResponse`, `ApplicationSetting`, `Destination`, `Tag`.

- **`docs/openapi-chunks/` is now generated, not hand-maintained** (#302) — the chunks are a developer reference that CLAUDE.md and the contributing guide both point at, but they were curated by hand and silently went stale the moment the spec was re-vendored, which made the reference a trap. `npm run build:chunks` regenerates them from the bundled spec by first path segment, and `npm run check:chunk-drift` fails CI if they diverge. New `destinations-api`, `tags-api` and `cloud-providers-api` chunks; every path and schema in the spec is carried exactly once, asserted by tests.

- **The vendored spec is byte-identical to upstream again** — Prettier had reformatted it at some point, so `git diff` against a fresh upstream download showed whitespace churn rather than real API changes. `docs/coolify-openapi.yaml` and the generated chunks are now in `.prettierignore`, which also means re-vendoring is a clean overwrite.

## [2.15.0] - 2026-07-29

### Fixed

- **`env_vars` now exposes the preview/production scope** (#291 — thanks [@petteremil](https://github.com/petteremil)) — the `application` list branch projects rows through `toEnvVarSummary`, which emitted `uuid`/`key`/`value`/`is_buildtime`/`is_runtime` and dropped `is_preview`. Preview and production are separate scopes in Coolify, so the same key legitimately exists in both with different values; with the flag stripped, a caller saw what looked like a duplicated variable with conflicting values, concluded it was misconfigured, and "corrected" whichever row it happened to pick. `is_preview` is now part of the summary. (Service and database lists return the full object and were never affected.)

  The write side had the matching gap: `is_preview` was only accepted inside `bulk_update`'s `data[]` array, so the single `create` and `update` actions could not target the preview scope at all, despite `CreateEnvVarRequest`/`UpdateEnvVarRequest` already supporting it and upstream documenting it on both request bodies. It is now accepted on `create` and `update` across application, service and database. Omitting it targets production, unchanged. The tool description now states that the two scopes are distinct and that a key existing in both is normal configuration rather than an error to reconcile.

- **Coolify v4.2 compatibility: state-changing endpoints moved from GET to POST** (#292 — thanks [@StreamlinedStartup](https://github.com/StreamlinedStartup)) — v4.2 ([coollabsio/coolify#10872](https://github.com/coollabsio/coolify/pull/10872)) requires `POST` on start/stop/restart/deploy/enable/disable/validate and returns a hard `405` for `GET`. Six client call sites still sent `GET` and would have broken on upgrade, affecting the `control` (services), `deploy`, `validate_server` and `system` (`enable_api`/`disable_api`) tools.

  Checking upstream's `routes/api.php` at v4.1.2, v4.0.0 and older betas showed the fix does not have to break anyone still on 4.1. Service start/stop/restart and `/deploy` were already registered `Route::match(['get','post'])` well before v4.2, so those now send `POST` unconditionally. Only `/enable`, `/disable` and `/servers/{uuid}/validate` genuinely diverge — GET-only up to v4.1.2, POST-only from v4.2 — and those send `POST` and retry once with `GET` on a `405`, caching the resolved method per endpoint. The retry is safe because a `405` is raised by the router before the controller runs, so nothing has executed; only `405` triggers it, and every other failure propagates untouched. The cache self-heals in both directions — if a remembered `GET` later returns a `405` because the instance was upgraded to v4.2 mid-session, the stale preference is dropped and `POST` is re-probed rather than failing until restart. No version probing, no config flag, and no breaking change for pre-4.2 users.

- **Secrets hidden by v4.2 no longer look like present-but-empty values** (#292) — v4.2 ([coollabsio/coolify#9893](https://github.com/coollabsio/coolify/pull/9893)) strips sensitive fields from responses unless the token has sensitive-read scope. `PrivateKey.private_key`, `EnvironmentVariable.value` and `EnvVarSummary.value` were typed as required, so a withheld secret arrived as `undefined` behind a type that promised a `string` and flowed downstream silently. They are now optional, forcing callers to handle the missing case. Outbound `Create*Request` types are unchanged, since request payloads are unaffected.

### Changed

- **`405` and `403` errors now explain the v4.2 changes** (#292) — a `405` previously surfaced as a bare `HTTP 405: Method Not Allowed`. It now points at the GET-to-POST move, and the `401`/`403` hint notes that v4.2 Member-role tokens are read-only, which is the likely cause of a `403` that appears immediately after upgrading.

### Security

- **`env_vars` list now masks database secrets by default** (#276) — the `application` and `service` list branches masked values (`***`) unless `reveal=true` was passed, but the `database` branch called `listDatabaseEnvVars` with no options, so it returned every value in **plaintext** and silently ignored `reveal`. Database env vars are the most sensitive data the server touches (passwords, connection strings), so this was the exact leak the masking layer exists to prevent, and it directly contradicted the tool's documented default. `listDatabaseEnvVars` now masks `value`/`real_value` by default and honors `reveal`, matching the application and service behaviour.

## [2.14.1] - 2026-07-14

### Security

- **`env_vars` list now honors the `key` parameter** (#271, #272 — thanks [@artgas1](https://github.com/artgas1)) — the tool schema accepted `key` on every action, but the three `list` branches ignored it, so the natural "what is FOO set to?" call (`action=list`, `key=FOO`, `reveal=true`) returned **every** variable on the resource in plaintext instead of the one requested. `list` + `key` now filters the response to that single variable across application / service / database, masked or revealed; without `key` the full (masked-by-default) list is unchanged. The tool description now steers callers to always pair `reveal` with `key` so a single-value read can never dump the resource's whole secret set again.

### Documentation

- **README rewritten, 462 → ~130 lines** — killed the duplicated Available Tools section (every tool was documented twice), the response-size table, workflow sermons, and mid-page plugs; depth now lives on [coolify-mcp.stumason.dev](https://coolify-mcp.stumason.dev). Removed the "98%+ test coverage" claim: jest computes coverage with `src/lib/mcp-server.ts` (the entire tool layer) excluded and enforces an 80% threshold, so the number was misleading. Remaining claims (42 tools, 85% token reduction, response-size reductions, smart lookup) were fact-checked against the codebase and CHANGELOG measurements.

## [2.14.0] - 2026-07-11

### Documentation

- **README refresh** — one-click MCPB install badge + registry badge, new "Secure by Default" section documenting the full masking posture across `env_vars` / `list_resources` / `deployment get`, corrected prerequisites (Node >= 20, Coolify tested through v4.1.2), and Available Tools now covers `system`, `storages`, `scheduled_tasks`, `hetzner`, `deploy wait`, and `custom_network_aliases`.

### Added

- **`custom_network_aliases` on `application` update** (#254) — gives an app container a stable DNS name for app-to-app traffic on a shared network. App containers get `<uuid>-<deploy-suffix>` container names that change every deploy (only databases get a uuid hostname), so this field is the only way to wire e.g. `ASR_URL=http://media-asr:9000` between apps. Added to `UpdateApplicationRequest` and the `application` tool schema (update only — Coolify's create endpoints don't accept it).
- **MCPB bundle for one-click Claude Desktop install** — every release now attaches `coolify-mcp.mcpb` to the GitHub release; drag it into Claude Desktop Settings → Extensions and enter your Coolify URL + token. Built from `manifest.json` via `@anthropic-ai/mcpb` in the publish workflow. No Node install or JSON config editing needed.
- **Automated MCP Registry publishing** — the publish workflow now pushes `server.json` to registry.modelcontextprotocol.io via `mcp-publisher` (GitHub OIDC) on every release, so the registry listing can no longer go stale.

### Fixed

- **`server.json` drift** — the registry manifest was stuck at 2.7.3 / "38 tools" while npm was on 2.13.0 / 42 tools. Now synced, and `npm version` runs `scripts/sync-manifests.mjs` to bump `server.json` + `manifest.json` in the same commit; `src/__tests__/manifests.test.ts` fails CI if they ever diverge from `package.json` again.

### Security

- **`list_resources include_full` masks database passwords, connection URLs, compose bodies, and nested env vars** (#209) — a source audit of Coolify v4.1.2 found that no `Standalone*` model defines `$hidden` and Laravel serializes `encrypted` casts as decrypted plaintext, so every database row on `/api/v1/resources` carried its password in the clear. `SENSITIVE_RESOURCE_FIELDS` now additionally masks: the nine database password columns (`postgres_password`, `mysql_password`, `mysql_root_password`, `mariadb_password`, `mariadb_root_password`, `mongo_initdb_root_password`, `redis_password`, `keydb_password`, `dragonfly_password`, `clickhouse_admin_password`), the `internal_db_url` / `external_db_url` appends that embed the password in a connection URL on all eight database types (the only place Redis's password surfaces — its column was moved to env vars in 2024), compose bodies (`docker_compose_raw`, `docker_compose`, `docker_compose_pr_raw`, `docker_compose_pr`) since Coolify resolves `SERVICE_PASSWORD_*` placeholders into them, and `custom_labels` (Traefik basic-auth htpasswd hashes). A defensive walker also masks `value` / `real_value` on any nested `environment_variables[]` collection — absent at v4.1.2 but a leak vector on versions that inline it. `reveal: true` still round-trips plaintext. Mirrors the #204 / #206 posture.

## [2.13.0] - 2026-07-02

### Added

- **`scheduled_tasks` gains `run_once`** (#233, #245; closes #208) — one call runs a one-off command in an app/service container: creates a throwaway `* * * * *` task, polls `list_executions` every ~5s for the first terminal execution (poll budget `wait_seconds`, default 90), returns its `status` + `message` (the command's stdout), and deletes the task on success, timeout, _and_ error paths — with a loud warning carrying the task UUID if the delete itself fails. Caveat in the tool description: the underlying cron may fire more than once before cleanup completes, so make the command idempotent. Replaces the error-prone manual create → wait → list_executions → delete dance (documented as a gotcha in `site/concepts/coolify-api-gotchas.md`).
- **`deploy` gains `wait` + `timeout_seconds`** (#238, #246) — opt-in polling of the triggered deployment to a terminal status. On failure the response includes a bounded log tail (never the raw upstream payload); on timeout, the current status plus a hint to keep polling `deployment get`. Kills the "site returns 200 so the deploy worked" false positive — a deploy can fail while the old container keeps serving. When a tag matches several apps, the first deployment is watched and the rest are surfaced as `additional_deployment_uuids`.
- **`diagnose_app` cross-checks the latest deployment** (#239, #241) — an app that is `running` while its most recent deployment `failed`/`cancelled` is now flagged explicitly ("running container predates the last (failed) deployment — the app is serving stale code"), with the failed deployment's UUID and a pointer to its logs. No new API calls — reuses the deployments already fetched.
- **`application` tool gains `create_dockerfile`** (#235, #244) — exposes the existing `createApplicationDockerfile` client method (required: `project_uuid`, `server_uuid`, `dockerfile`). Note: `create_dockercompose` was deliberately NOT added — Coolify removed `POST /applications/dockercompose` upstream in v4.1.0; compose-based apps are created via the `service` tool. `CoolifyClient#createApplicationDockerCompose` is deprecated.
- **Client-vs-spec drift check** (#236, #247) — `npm run check:spec-drift` (wired into CI) extracts every path `coolify-client.ts` calls and fails if the bundled OpenAPI spec doesn't document it, closing the drift direction the weekly upstream-diff workflow couldn't see.

### Fixed

- **Scheduled-task `command` longer than 255 chars now fails locally with an actionable message** (#234, #243) — Coolify stores `command` in a varchar(255) column (confirmed from the upstream `create_scheduled_tasks_table` migration) and rejects longer commands with a bodyless HTTP 500. The tool schema now enforces `.max(255)` on create and update, before any HTTP call.
- **Bodyless HTTP errors carry hints for known causes** (#234, #243) — `request()` appends actionable context: 500 on scheduled-task paths → the command-length limit; 401/403 → check `COOLIFY_ACCESS_TOKEN` validity/scopes; 404 on a uuid-shaped route → the uuid may belong to a different resource type.
- **Bundled OpenAPI spec refreshed from upstream** (#236, #247) — 79 → 96 paths; scheduled-tasks, storages, and `/databases/{uuid}/envs*` endpoints (all called by the client) are now documented. All 101 client routes match the spec.

### Documentation

- **README documents multi-Coolify setups** (#164) — per-workspace MCP config (recommended) and named instances in global config. An in-server settings screen / repo auto-detection isn't possible in the MCP architecture (headless child processes, no repo context from clients).

## [2.12.1] - 2026-07-02

### Security

- **`deployment get` with `lines` no longer returns the raw upstream payload** (#232, #242) — requesting logs used to bypass the `toDeploymentEssential()` projection and return the full Coolify deployment object, embedding the application graph (rendered `docker_compose`, `custom_labels`, webhook secrets) and the destination server's settings including `logdrain_custom_config` (a live log-drain bearer token) and `sentinel_token` — ~78 KB for 5 log lines. `getDeployment()` and `listApplicationDeployments()` now always project through `toDeploymentEssential()` and attach only the log string when logs are requested; the raw upstream object never escapes the client. Regression tests assert no `logdrain` / `sentinel_token` / `manual_webhook_secret*` / `docker_compose` keys in the response and that a logs-included `get` stays under 20 KB against a bloated upstream payload.

### Fixed

- **`database create` accepts `destination_uuid`** (#217, #240, thanks @xwork1) — the Coolify API requires `destination_uuid` when a server has multiple destinations ("Server has multiple destinations. Please provide a destination_uuid."), but the `database` tool schema didn't expose it, so creates on such servers always failed. The client and types already supported the field end-to-end; it is now on the tool schema and forwarded through all 8 database create variants.

### Changed (typed-only)

- **`getDeployment` / `listApplicationDeployments` return types narrowed** (#242): `Promise<Deployment | DeploymentEssential>` → `Promise<DeploymentEssential>` (with optional `logs?: string` on `DeploymentEssential`). Programmatic consumers relying on raw `Deployment` fields from these methods must fetch what they need explicitly — the raw shape was the leak vector.

## [2.12.0] - 2026-05-30

### Security

- **`list_resources` masks webhook secrets and basic-auth credentials by default** (#204) — when `system({ action: 'list_resources', include_full: true })` is called, the per-resource fields `manual_webhook_secret_github` / `manual_webhook_secret_gitlab` / `manual_webhook_secret_gitea` / `manual_webhook_secret_bitbucket` and `http_basic_auth_password` are now replaced with `'***'` so an MCP client / LLM granted "list resources" cannot silently exfiltrate webhook HMAC signing keys or front-of-app passwords. Pass `reveal: true` alongside `include_full: true` to round-trip plaintext. Mirrors the v2.9.0 `env_vars` masking posture from #159 / #182. Applied at the API boundary in `listResources()` so any other code path also inherits masking by default.

### Fixed

- **`system list_resources` returns essential projection by default** (#203) — previously typed as `Promise<ResourceListItem[]>` but actually returned the full Coolify `/api/v1/resources` payload (~95 fields per row, ~16 KB per item, 500+ KB on instances with 30+ resources) which blew MCP token budgets and made the tool unusable for LLM-driven workflows. Now defaults to a true `{ uuid, name, type, status? }` projection applied at the API boundary. Set `include_full: true` to opt back into the raw Coolify payload. Mirrors the `include_logs` opt-in pattern from #158.
- **`is_build_time` typo bleed-in from #172** (#205) — test mock at `src/__tests__/coolify-client.test.ts:4335` and the `[2.11.0]` CHANGELOG entry both referenced the wrong underscored field name (`is_build_time`). The correct name is `is_buildtime` (one word) per #174 / v2.9.0; runtime code was already correct, this is doc + test-mock cleanup only.
- **`toResourceListItemEssential` guards `status` with `typeof`** — replaces an unchecked `item.status as string` cast. If a future Coolify version emits `status` as an object/null, the field is now dropped from the essential projection instead of silently violating the `ResourceListItem` interface.

### Changed (breaking, typed-only)

- **`listResources` signature** (#203, #204): `Promise<ResourceListItem[]>` → `Promise<ResourceListItem[] | ResourceListItemFull[]>` with new optional `options?: { include_full?: boolean; reveal?: boolean }` parameter. Programmatic consumers of `@masonator/coolify-mcp` will need to widen their result type (or narrow at the call site with `include_full`). Note: the previous type was wrong-at-runtime against real Coolify (claimed 4 fields, returned ~95), so any caller that worked end-to-end was already accommodating the bloated shape.

### Added (types)

- **`ResourceListItemFull` type** — `ResourceListItem & Record<string, unknown>`. Surfaces only when `include_full: true` is passed; documents that the full Coolify row carries arbitrary additional fields beyond the typed essentials.

## [2.11.0] - 2026-05-18

### Added (#172, thanks @opastorello)

Net tool count: 38 → 42 (after consolidation; original PR proposed 45 before review).

- **`storages` tool** — list/create/update/delete persistent or file storages for application/database/service. Single consolidated tool with action+resource pattern.
- **`scheduled_tasks` tool** — list/create/update/delete/list_executions for application or service. Consolidated.
- **`hetzner` tool** — list_locations, list_server_types, list_images, list_ssh_keys, create_server against the Coolify Hetzner cloud-provider endpoints. Requires a configured cloud-provider token UUID. The Coolify Hetzner routes are auth-scope-gated; the wiring is correct but the calling user needs the right token.
- **`system` tool** — health, list_resources, enable_api, disable_api against the instance. Consolidates what would have been three separate tools.
- **`env_vars` expanded** — adds `database` resource, `bulk_update` action, plus `is_preview` and `data[]` params on the existing actions. (`is_buildtime` and `is_runtime` have been on the schema since v2.9.0 / #174 — they are not new in this release.)
- **`github_apps` expanded** — adds `list_repos`, `list_branches` actions.
- **`database_backups` expanded** — adds `delete_execution` action.
- **`ResourceListItem` type** — concrete interface for `/api/v1/resources` responses with `uuid`, `name`, `type`, optional `status`. Replaces `Promise<unknown>` on the client method (no-implicit-any policy compliance).

### Changed (breaking, behavioural)

- **`delete_preview` moved into `application` tool** (#172) — was a standalone top-level tool, now `action: 'delete_preview'` on the existing `application` tool alongside create/update/delete/get/start/stop/restart. Callers must update tool invocations: `delete_preview({ application_uuid, pull_request_id })` → `application({ action: 'delete_preview', uuid, pull_request_id })`.
- **`health`, `list_resources`, `api_control` consolidated into `system` tool** (#172) — three standalone tools merged into one. Callers must update: `health()` → `system({ action: 'health' })`, `list_resources()` → `system({ action: 'list_resources' })`, `api_control({ enabled: true/false })` → `system({ action: 'enable_api' | 'disable_api' })`.
- **`storages` `update` action now requires `storage_uuid`** (#172) — previously not validated; the PATCH would send without the required field and silently fail. Now zod-validated; missing `storage_uuid` returns a guard error before the request is built.

### Internal

- Dependency bumps via dependabot (#184, #188): minor-and-patch group across two cycles — @types/node, eslint, lint-staged.
- Live-verified the new `system` tool's `health` and `list_resources` actions against a real Coolify instance; Hetzner routes confirmed wired (401 not 404) but require an instance with a properly-scoped token.

## [2.10.0] - 2026-05-14

### Added

- **Application build-config and `health_check_*` fields now wired through `create_*`** (#185 / #178, thanks @kashik0i) — eight build-config fields (`dockerfile_location`, `dockerfile_target_build`, `base_directory`, `publish_directory`, `install_command`, `build_command`, `start_command`, `watch_paths`) added to the `application` tool's zod schema; all twelve `health_check_*` fields plus the build-config fields now forwarded by `create_public`, `create_github`, `create_key`, and `create_dockerimage` handlers. Previously these were silently stripped, so e.g. `create_key` with `health_check_enabled: true, health_check_path: '/health'` produced an app with healthcheck off and default `/` path. Live-tested against Coolify v4 with GET round-trip verification of every field.

### Fixed

- **`dockerfile_target_build` accepted on `update`** (#185) — verified against Coolify's `ApplicationsController.php` allowlists that this field is UPDATE-only (present on the update allowlist at line 2497, absent from create allowlist at line 1014). Now correctly forwarded on the `update` action; intentionally not forwarded on any `create_*` action (Coolify would silently drop it).

### Internal

- **CLAUDE.md gotcha** (#185) — documented the CREATE vs UPDATE `$allowedFields` asymmetry in Coolify's `ApplicationsController.php`, with concrete examples for `dockerfile_target_build` and `create_dockerimage`. Captures the practical reality that Coolify's `openapi.yaml` is an incomplete projection of the real allowlists — always check the controller source before trusting the spec.

## [2.9.0] - 2026-05-11

### Security

- **`env_vars` list now masks values by default** (#159 / #182, thanks @daniel-rudaev for reporting) — `value` and `real_value` on `env_vars` list responses are now replaced with `***` so plaintext secrets are not leaked to MCP clients / LLMs. Metadata (uuid, key, `is_buildtime`, `is_runtime`, timestamps, ids) is untouched. Applied at the API boundary in `listApplicationEnvVars` and `listServiceEnvVars` so both the summary and full projections are protected. `bulk_env_update` continues to return `MessageResponse`-shape data with no values echoed.

### Changed (behavioural, may surprise existing callers)

- **`env_vars` list values are masked by default.** Callers that need the plaintext value must pass `reveal: true` on the `env_vars` list action (e.g. "what is FOO set to right now?"). The underlying client methods `listApplicationEnvVars(uuid, options)` and `listServiceEnvVars(uuid, options)` now accept `reveal?: boolean` on the options object.
- **Env var field names renamed to match Coolify API** (#174 / #135, thanks @kashik0i) — `is_build_time` → `is_buildtime` (one word) and new `is_runtime` flag. The previous `is_build_time` name was being rejected by the Coolify API with HTTP 422 on single endpoints and silently dropped on the bulk endpoint. Callers that were passing `is_build_time` were getting either errors or unchanged variables. Documented as a permanent gotcha in CLAUDE.md.

### Fixed

- **Defensive parsing for non-JSON responses** (#177 / #163, thanks @zxyasfas, @Erudition for reporting) — `request<T>()` now checks `Content-Type` and falls back to raw text when the server returns plain text or malformed JSON. Previously threw `SyntaxError: Unexpected token` on Coolify 4.0.0-beta.474 endpoints that started returning plain text. `application/json` and `+json` variants both supported; empty content-type treated as JSON for backward compat.
- **`is_runtime` flag now flows through `bulkEnvUpdate`** (#174) — was previously missing from the bulk-update signature, so PEM-key-shaped multiline secrets couldn't be set as runtime-only across multiple apps in one call.

### Internal

- Dependency bumps via dependabot (#170, #176, #180, #181): jest-junit, jest, lint-staged, and the minor-and-patch group of 8 dev-deps.
- Dependabot config now ignores TypeScript major-version bumps (#179) — TS 6.0.3 (#171) broke the build matrix; majors will be taken as deliberate migration PRs from now on.

## [2.8.1] - 2026-04-28

### Added

- **`--header` CLI flag for custom HTTP headers** (#167, thanks @imantsk) — Inject extra headers (e.g. `--header "CF-Access-Client-Id: ..." --header "CF-Access-Client-Secret: ..."`) on every outbound request. Useful for Cloudflare Zero Trust, custom auth proxies, and other middleware sitting in front of Coolify. Multiple `--header` flags can be combined. Reserved headers (`Authorization`, `Content-Type`) are filtered with a warning to prevent silently overriding the Coolify bearer token.

## [2.8.0] - 2026-04-28

### Added

- **`destination_uuid` on application create** (#161, thanks @barbe1bc) — Specify which Docker network destination on multi-destination Coolify hosts. Without it, hosts with multiple destinations silently fell back to the default destination.
- **`domains` field accepted on application create** (#162, thanks @barbe1bc) — Pass `domains` directly alongside the existing `fqdn` alias. Explicit `domains` wins when both are set.
- **`instant_deploy`, `custom_docker_run_options`, `custom_labels` on application create** (#162, thanks @barbe1bc) — All three were already accepted by Coolify; now exposed on the MCP tool surface.
- **`include_logs` opt-in on `deployment list_for_app`** (#158, thanks @kashik0i) — Set `include_logs: true` to retrieve raw build logs (default: false).

### Fixed

- **Silent drop of `fqdn` on dockerfile/dockerimage/dockercompose creates** (#162, thanks @barbe1bc) — `mapFqdnToDomains()` was applied on public/github/key paths but not on the docker-\* paths. Calls passing `fqdn` got an app with no domain and no error surfaced.
- **`listApplicationDeployments` response shape** (#158, thanks @kashik0i) — Now correctly parses Coolify's actual `{ count, deployments: [] }` envelope. Previously typed as `Promise<Deployment[]>` which was wrong-at-runtime — any caller using `.length` / `.map()` would crash against a real Coolify server.
- **MCP token budget on deployment listing** (#158, thanks @kashik0i) — `list_for_app` now returns `DeploymentEssential` summaries by default (no raw `logs` blobs). A typical 35-deployment response shrinks from ~1 MB to ~4 KB (~250×). Pass `include_logs: true` to opt back in.

### Changed (breaking, typed-only)

- **`listApplicationDeployments` signature** (#158): `Promise<Deployment[]>` → `Promise<{ count: number; deployments: Deployment[] | DeploymentEssential[] }>`. Programmatic consumers of `@masonator/coolify-mcp` will need to update destructuring. Note: the previous type was wrong-at-runtime against real Coolify, so any caller that worked end-to-end was already accommodating the envelope shape.

### Internal

- Fixed Claude Code workflows broken on OIDC token fetch (#165) — explicit `github_token`, current model IDs.
- Dependency bumps: dependabot/fetch-metadata 3, actions/github-script 9, action-gh-release 3 (#154, #155, #156); npm minor-and-patch group of 9 dev-deps (#160).

## [2.7.3] - 2026-02-25

### Changed

- **Repository metadata** - Updated GitHub repo description, homepage (stumason.dev), and topics
- **Package metadata** - Added author URL, homepage, bugs URL, and expanded keywords in package.json
- **MCP Registry** - Added `websiteUrl` to server.json
- **README** - Added stumason.dev to Related Links, MCP Registry link, author attribution in footer

## [2.7.2] - 2026-02-25

### Added

- **MCP Registry publishing** - Added `mcpName` field and `server.json` for publishing to the official MCP Registry as `io.github.StuMason/coolify`

## [2.7.1] - 2026-02-25

### Fixed

- **Documentation overhaul** - Comprehensive update to all project documentation:
  - Fixed stale tool counts across README.md and CLAUDE.md (35 → 38)
  - Fixed incorrect tool names in README (`get_server_resources` → `server_resources`, `get_server_domains` → `server_domains`)
  - Added detailed Available Tools entries for `teams`, `cloud_tokens`, `search_docs`, `github_apps`
  - Added deployment log `page` param and `logs_meta` to deployment tool docs
  - Added example prompts for documentation search, teams, and cloud provider management
  - Removed hardcoded tool count references from CLAUDE.md documentation standards

## [2.7.0] - 2026-02-25

### Added

- **`teams` tool** - Manage teams: list, get, get_members, get_current, get_current_members
- **`cloud_tokens` tool** - Manage cloud provider tokens (Hetzner/DigitalOcean): list, get, create, update, delete, validate
- **`search_docs` tool** - Search Coolify documentation using local full-text search (BM25 via MiniSearch). Fetches docs from coolify.io on first search, indexes 1500+ chunks, returns token-efficient results (~849 tokens for 5 results)
- **Version caching** - Cache Coolify server version on first API call, reducing redundant requests

## [2.6.6] - 2026-02-25

### Fixed

- **Deployment log truncation** - `lines` param now works correctly (#115):
  - Coolify returns deployment logs as a JSON array in a single line — `truncateLogs` was splitting on newlines and finding none
  - Now parses JSON array format, filters hidden entries (docker internals), formats as readable `[timestamp] output` lines
  - 96KB raw JSON → 771 chars for `lines: 10` (99.2% reduction)

### Added

- **Log pagination** - `page` param on deployment get with logs (#115):
  - Page 1 = most recent entries, page 2 = older batch, etc.
  - Returns `logs_meta` with `total_entries` and `showing` range
  - `_pagination` hints with `next`/`prev` tool calls, consistent with list endpoints

## [2.6.5] - 2026-02-25

### Changed

- **ESLint 10** - Upgraded from ESLint 9 to ESLint 10, added `@eslint/js` as explicit dependency (#123)
- **Dependency updates** - Bumped minor/patch dependencies (#127)

## [2.6.4] - 2026-02-25

### Fixed

- **Application deployments API path** - Correct endpoint path for listing application deployments (#120)
- **fqdn → domains mapping** - Map `fqdn` field to `domains` for Coolify API compatibility:
  - Coolify API uses `domains` field for setting application domain, not `fqdn`
  - Added `mapFqdnToDomains` helper that transparently converts `fqdn` to `domains`
  - Applied to `createApplicationPublic`, `createApplicationPrivateGH`, `createApplicationPrivateKey`, and `updateApplication`
  - Callers using `fqdn` field now work correctly without breaking changes

## [2.6.2] - 2026-01-31

### Fixed

- **Zod v4 Compatibility** - Require MCP SDK >=1.23.0 (#109):
  - SDK versions below 1.23.0 call `._parse()` which doesn't exist on Zod v4 schemas
  - Causes `keyValidator._parse is not a function` on all tools with parameters
  - Bumped SDK floor from `^1.6.1` to `^1.23.0` (first version with Zod v4 support)

## [2.6.1] - 2026-01-31

### Fixed

- **Version Mismatch** - Read VERSION dynamically from package.json (#106):
  - `get_mcp_version` was returning hardcoded `2.5.0` instead of `2.6.0`
  - VERSION is now read from `package.json` at runtime via `createRequire`
  - Added regression test to prevent future drift

- **Validation Error Crash** - Handle string validation errors from Coolify API (#107):
  - `messages.join is not a function` when creating services with `docker_compose_raw`
  - Coolify returns validation errors as plain strings for some fields, not arrays
  - Added `Array.isArray` guard before `.join()`
  - Widened `ErrorResponse.errors` type to `Record<string, string[] | string>`

- **Auto Base64 Encoding** - Encode `docker_compose_raw` automatically (#107):
  - Coolify API requires base64-encoded YAML but field name implies raw content
  - Client now auto-encodes in `createService`, `updateService`, `createApplicationDockerCompose`, and `updateApplication`
  - Passes through values that are already base64

### Added

- **Smoke Test Command** - `/smoke-test` slash command for live server verification
- **Integration Tests** - Smoke tests against real Coolify instance in `src/__tests__/integration/`

## [2.6.0] - 2026-01-27

### Added

- **HATEOAS-style Response Actions** - Add `_actions` to responses (#98, #99):
  - Responses now include contextual `_actions` array with suggested next tool calls
  - `get_application` returns actions like "View logs", "Restart", "Stop" based on app status
  - `deployment get` returns actions like "Cancel", "View app", "App logs"
  - `control` tool returns follow-up actions after start/stop/restart
  - `deploy` returns action to check deployment status
  - List endpoints (`list_applications`, `list_deployments`) include `_pagination` for next/prev

### Fixed

- **Deploy by UUID Broken** - Fix `deploy` tool UUID detection (#99):
  - Previously, `deployByTagOrUuid` always used `tag` query param
  - Now correctly detects Coolify-style UUIDs (24 char alphanumeric) and standard UUIDs
  - UUIDs use `uuid` query param, tag names use `tag` query param

- **Deployment Response Size** - Reduce default response from ~13k to <1k tokens (#98):
  - `deployment get` now returns essential fields by default (no logs)
  - Use `lines` parameter to include truncated logs when needed
  - Response includes `logs_info` field indicating log availability and size

- **env_vars Create Validation Error** - Remove `is_build_time` parameter (#97):
  - Coolify API rejects `is_build_time` on env var create despite OpenAPI docs
  - Removed parameter from schema to avoid misleading users

- **Environment Missing Database Types** - Include dragonfly/keydb/clickhouse in `environments get` (#88):
  - Coolify API omits these newer database types from environment endpoint
  - Cross-references with `list_databases` using lightweight summaries
  - Only adds fields if databases of those types exist in the environment

## [2.5.0] - 2026-01-15

### Added

- **Codecov Test Analytics** - Enable test result tracking (#84):
  - Added `jest-junit` reporter for JUnit XML output
  - CI workflow now uploads test results to Codecov
  - Enables flaky test detection and test performance tracking

### Fixed

- **Deployment Logs Massive Payload** - Add character-based truncation (#82):
  - `deployment` tool's `lines` parameter only limited line count, not characters
  - Giant log lines (base64, docker build output) could still return 900K+ chars
  - Fix: Default to last 200 lines AND cap at 50K characters
  - Added `max_chars` parameter for customization

- **Type Safety** - Eliminate all `as any` casts in MCP tool handlers (#81):
  - `application` handlers (create_public, create_github, create_key, create_dockerimage) now use explicit typed objects
  - `service` create handler uses explicit typed object
  - Removed `eslint-disable @typescript-eslint/no-explicit-any` directive
  - Fixed type definitions: `build_pack` and `ports_exposes` now optional for GitHub/Key deploys
  - Verified against Coolify v4.0.0-beta.460

## [2.4.0] - 2026-01-15

### Added

- **GitHub Apps Management** - Full CRUD operations for GitHub App integrations (#75):
  - `github_apps` tool with `list`, `get`, `create`, `update`, `delete` actions
  - `get` action returns full details by filtering list (no single-item API endpoint exists)
  - Uses integer ID (not UUID) for get/update/delete per Coolify API requirements
  - Token-optimized summary mode for list operations
  - Total tool count increased from 34 to 35 tools

### Fixed

- **MCP Tool Routing Fields Leak** - Strip `action` field before API calls (#76):
  - `application` and `service` tools were passing MCP-internal `action` field to Coolify API
  - Coolify API rejected with "action: This field is not allowed"
  - Fix: Destructure `{ action, uuid, delete_volumes, ...apiData }` and use `apiData` for API calls

## [2.3.0] - 2026-01-14

### Added

- **Public Repository Deployment** - Deploy from public Git repos without SSH keys (#70):
  - `application` tool now supports `create_public` action
  - Required fields: `project_uuid`, `server_uuid`, `git_repository`, `git_branch`, `build_pack`, `ports_exposes`
  - Thanks to [@gorquan](https://github.com/gorquan) for the contribution!

## [2.2.0] - 2026-01-14

### Added

- **Docker Image Deployment** - Deploy pre-built images from Docker Hub or registries (#69):
  - `application` tool now supports `create_dockerimage` action
  - Required fields: `project_uuid`, `server_uuid`, `docker_registry_image_name`, `ports_exposes`
  - Optional: `docker_registry_image_tag` (defaults to `latest`)

- **Health Check Configuration** - Configure application health checks during create/update (#62):
  - 12 health check fields now supported in `application` tool:
    - `health_check_enabled` - Enable/disable health checks
    - `health_check_path` - URL path for health check (e.g., `/up`, `/health`)
    - `health_check_port` - Port to check
    - `health_check_host` - Host for health check
    - `health_check_method` - HTTP method (GET, POST, etc.)
    - `health_check_return_code` - Expected HTTP status code
    - `health_check_scheme` - HTTP or HTTPS
    - `health_check_response_text` - Expected response text
    - `health_check_interval` - Seconds between checks
    - `health_check_timeout` - Seconds to wait for response
    - `health_check_retries` - Number of retries before marking unhealthy
    - `health_check_start_period` - Seconds to wait before starting checks

- **Deployment Log Line Limiting** - Reduce token usage for large deployment logs (#68):
  - `deployment` tool `get` action now supports `lines` parameter
  - Returns only the last N lines of logs when specified
  - Example: `deployment(action: 'get', uuid: 'xxx', lines: 50)`

### Changed

- **Improved Validation Errors** - API validation errors now include field-level details (#69):
  - Errors like "Validation failed." now include: "Validation failed. - field: error message"
  - Multiple validation errors per field are comma-separated
  - Multiple fields are semicolon-separated

## [2.1.0] - 2026-01-07

### Added

- **Full Database Backup Management** - Complete lifecycle management for database backup schedules:
  - `database_backups` tool now supports `create`, `update`, and `delete` actions
  - Configure backup frequency (hourly, daily, weekly, monthly)
  - Set retention policies (days or amount limits for local and S3 storage)
  - Enable/disable backup schedules without deletion
  - S3 storage integration for off-server backups
  - All backup configuration parameters supported:
    - `frequency` - Cron expression or predefined schedule
    - `enabled` - Enable/disable the backup schedule
    - `save_s3` - Store backups in S3-compatible storage
    - `s3_storage_uuid` - Which S3 storage to use
    - `database_backup_retention_days_locally` - Days to keep backups locally (0 = unlimited)
    - `database_backup_retention_days_s3` - Days to keep backups in S3 (0 = unlimited)
    - `database_backup_retention_amount_locally` - Number of most recent backups to keep locally
    - `database_backup_retention_amount_s3` - Number of most recent backups to keep in S3
    - `databases_to_backup` - Specific databases to backup (for applicable database types)
    - `dump_all` - Dump all databases (for applicable database types)

### Changed

- `database_backups` tool actions expanded from 4 to 7: `list_schedules`, `get_schedule`, `list_executions`, `get_execution`, `create`, `update`, `delete`

## [2.0.0] - 2026-01-06

### Breaking Changes - Token Diet Release 🏋️

**v2.0.0 is a complete rewrite of the MCP tool layer focused on drastically reducing token usage.**

- **Token reduction: ~43,000 → ~6,600 tokens** (85% reduction)
- **Tool count: 77 → 34 tools** (56% reduction)
- All prompts removed (7 prompts were unused)

### Changed

- **Consolidated tools** - Related operations now share a single tool with action parameters:
  - Server: `server_resources`, `server_domains`, `validate_server` (separate focused tools)
  - Projects: `projects` tool with `action: list|get|create|update|delete`
  - Environments: `environments` tool with `action: list|get|create|delete`
  - Applications: `application` tool with `action: create_github|create_key|update|delete`
  - Databases: `database` tool with `action: create|delete` and `type: postgresql|mysql|mariadb|mongodb|redis|keydb|clickhouse|dragonfly`
  - Services: `service` tool with `action: create|update|delete`
  - Control: `control` tool for start/stop/restart across applications, databases, services
  - Env vars: `env_vars` tool for CRUD across applications and services
  - Private keys: `private_keys` tool with `action: list|get|create|update|delete`
  - Backups: `database_backups` tool with `action: list|get|list_executions|get_execution`
  - Deployments: `deployment` tool with `action: get|cancel|list_for_app`

- **Terse descriptions** - All tool descriptions minimized for token efficiency

### Removed

- All 7 MCP prompts (`debug-app`, `health-check`, `deploy-app`, `troubleshoot-ssl`, `restart-project`, `env-audit`, `backup-status`)
- `get_infrastructure_overview` moved to inline implementation in `get_infrastructure_overview` tool (simpler)

### Migration Guide

Most v1.x tool names still exist unchanged:

- `get_version`, `get_mcp_version` - unchanged
- `list_servers`, `get_server` - unchanged
- `list_applications`, `get_application`, `get_application_logs` - unchanged
- `list_databases`, `get_database` - unchanged
- `list_services`, `get_service` - unchanged
- `list_deployments`, `deploy` - unchanged
- `diagnose_app`, `diagnose_server`, `find_issues` - unchanged
- `restart_project_apps`, `bulk_env_update`, `stop_all_apps`, `redeploy_project` - unchanged

Consolidated tools (use action parameter):

- `create_project` → `projects` with `action: 'create'`
- `delete_project` → `projects` with `action: 'delete'`
- `create_postgresql` → `database` with `action: 'create', type: 'postgresql'`
- `start_application` → `control` with `resource: 'application', action: 'start'`
- `create_application_env` → `env_vars` with `resource: 'application', action: 'create'`

## [1.6.0] - 2026-01-06

### Added

- **Database Creation Tools** - Full CRUD support for all database types:
  - `create_postgresql` - Create PostgreSQL databases
  - `create_mysql` - Create MySQL databases
  - `create_mariadb` - Create MariaDB databases
  - `create_mongodb` - Create MongoDB databases
  - `create_redis` - Create Redis databases
  - `create_keydb` - Create KeyDB databases
  - `create_clickhouse` - Create ClickHouse databases
  - `create_dragonfly` - Create Dragonfly databases (Redis-compatible)

### Changed

- Total tool count increased from 67 to 75 tools
- Database tools section now has 14 tools (was 6)

## [1.5.0] - 2026-01-06

### Fixed

- `delete_environment` now uses correct API path `/projects/{project_uuid}/environments/{environment_name_or_uuid}` (breaking: now requires `project_uuid` parameter)

### Changed

- Claude Code review workflow now only runs on PR creation (not every push)
- Upgraded to Prettier 4.0

### Removed

- Obsolete documentation files in `docs/features/` (14 ADR files) and `docs/mcp-*.md` files (~7,700 lines removed)

## [1.1.1] - 2026-01-05

### Changed

- **Dependency Updates** - Major upgrade to latest secure versions:
  - ESLint 8→9 with new flat config format
  - zod 3→4
  - @types/node 20→25
  - dotenv 16→17
  - lint-staged 15→16
  - eslint-config-prettier 9→10
  - @typescript-eslint packages 7→8

### Added

- Auto-delete branches on merge
- Dependabot auto-merge for patch/minor updates
- Weekly OpenAPI drift detection (monitors Coolify API changes)
- Claude Code review on PRs
- CONTRIBUTING.md with maintenance documentation

## [1.1.0] - 2026-01-05

### Added

- `delete_database` - Delete databases with optional volume cleanup (completes database CRUD)
- `get_mcp_version` - Get the coolify-mcp server version (useful to verify which version is installed)

### Changed

- Total tool count increased from 65 to 67 tools

## [1.0.0] - 2026-01-03

### Added

- **MCP Prompts - Workflow Templates** - Pre-built guided workflows that users can invoke:
  - `debug-app` - Comprehensive application debugging (gathers logs, status, env vars, deployments)
  - `health-check` - Full infrastructure health analysis
  - `deploy-app` - Step-by-step deployment wizard from Git repository
  - `troubleshoot-ssl` - SSL/TLS certificate diagnosis workflow
  - `restart-project` - Safely restart all apps in a project with status monitoring
  - `env-audit` - Audit and compare environment variables across applications
  - `backup-status` - Check database backup status and history

### Changed

- **v1.0.0 Milestone** - Production-ready with 65 tools and 7 prompt templates

## [0.9.0] - 2026-01-03

### Added

- **Batch Operations** - Power user tools for operating on multiple resources at once:
  - `restart_project_apps` - Restart all applications in a project
  - `bulk_env_update` - Update or create an environment variable across multiple applications (upsert behavior)
  - `stop_all_apps` - Emergency stop all running applications (requires confirmation)
  - `redeploy_project` - Redeploy all applications in a project with force rebuild

- `BatchOperationResult` type for standardized batch operation responses with success/failure tracking

### Changed

- Total tool count increased from 61 to 65 tools

## [0.8.1] - 2026-01-03

### Changed

- **Environment variable responses now use summary mode** - `list_application_envs` now returns only essential fields (uuid, key, value, is_build_time) instead of 20+ fields, reducing response sizes by ~80% and preventing context window exhaustion

### Added

- `EnvVarSummary` type for optimized env var responses

## [0.8.0] - 2026-01-03

### Added

- **Smart Diagnostic Tools** - Composite tools that aggregate multiple API calls into single, context-optimized responses for debugging:
  - `diagnose_app` - Get comprehensive app diagnostics (status, logs, env vars, deployments). Accepts UUID, name, or domain (e.g., "stuartmason.co.uk")
  - `diagnose_server` - Get server diagnostics (status, resources, domains, validation). Accepts UUID, name, or IP address
  - `find_issues` - Scan infrastructure for unhealthy apps, databases, services, and unreachable servers

- **Smart Lookup** - Diagnostic tools now accept human-friendly identifiers:
  - Applications: UUID, name, or domain (FQDN)
  - Servers: UUID, name, or IP address

### Changed

- Total tool count increased from 58 to 61 tools

## [0.7.1] - 2026-01-02

### Fixed

- Add `repository` field to package.json for npm trusted publishing

## [0.7.0] - 2026-01-02

### Added

- **Private Keys CRUD** - Full management of SSH deploy keys:
  - `list_private_keys` - List all private keys
  - `get_private_key` - Get private key details
  - `create_private_key` - Create a new private key for deployments
  - `update_private_key` - Update a private key
  - `delete_private_key` - Delete a private key

- **Database Backups** - Monitor and manage database backup schedules and executions:
  - `list_database_backups` - List scheduled backups for a database
  - `get_database_backup` - Get details of a scheduled backup
  - `list_backup_executions` - List execution history for a scheduled backup
  - `get_backup_execution` - Get details of a specific backup execution

- **Deployment Control**:
  - `cancel_deployment` - Cancel a running deployment

### Changed

- Total tool count increased from 47 to 58 tools
- Updated to Coolify API v460 specification

## [0.6.0] - 2026-01-02

### Changed

- **BREAKING: List endpoints now return summaries by default** - All `list_*` tools now return optimized summary responses instead of full API responses. This reduces response sizes by 90-99%, preventing context window exhaustion in AI assistants.
  - `list_servers` returns: uuid, name, ip, status, is_reachable
  - `list_projects` returns: uuid, name, description
  - `list_applications` returns: uuid, name, status, fqdn, git_repository, git_branch
  - `list_databases` returns: uuid, name, type, status, is_public
  - `list_services` returns: uuid, name, type, status, domains
  - `list_deployments` returns: uuid, deployment_uuid, application_name, status, created_at

### Added

- `get_infrastructure_overview` - New composite tool that returns a high-level view of all infrastructure (servers, projects, applications, databases, services) in a single call with graceful error handling. If one resource type fails to load, the others still return. Start here to understand your Coolify setup.

### Fixed

- Improved type safety in `get_infrastructure_overview` - removed `as unknown[]` casts
- Added defensive `Array.isArray()` checks to all summary transformers for robustness
- `get_infrastructure_overview` now uses `Promise.allSettled` for graceful degradation - if one API call fails, others still return with errors reported separately

### Migration from v0.5.0

No code changes required! The changes are automatic:

- All `list_*` tools now return summaries instead of full responses
- If you need full details, use `get_*` tools (e.g., `get_server(uuid)` instead of relying on `list_servers`)
- The `summary` parameter has been removed from tool inputs - summaries are now always returned for list operations
- New recommended workflow: `get_infrastructure_overview` → `list_*` → `get_*` → action

### Why This Change?

The Coolify API returns extremely verbose responses. A single application contains 91 fields including embedded 3KB server objects, 2-4KB base64 Traefik labels, and docker-compose files up to 47KB. When listing 20+ applications, responses exceeded 200KB, which quickly exhausted the context window of AI assistants like Claude Desktop, making the MCP server unusable for real infrastructure.

**Before v0.6.0:**

- `list_applications` (21 apps): ~170KB response
- `list_services` (13 services): ~367KB response

**After v0.6.0:**

- `list_applications` (21 apps): ~4.4KB response (97% reduction)
- `list_services` (13 services): ~1.2KB response (99% reduction)

Use `get_*` tools (e.g., `get_application`) when you need full details for a specific resource.

## [0.5.0] - 2026-01-02

### Added

- `create_service` - Create one-click services (pocketbase, mysql, redis, wordpress, etc.) via type or docker_compose_raw
- `delete_service` - Delete a service with options for cleanup

## [0.4.0] - 2025-12-XX

### Added

- Summary transformers for all list endpoints (client-side support)
- Pagination support for list endpoints
- 100% test coverage

## [0.3.0] - 2025-12-XX

### Added

- Initial release with 46 tools for Coolify management
- Server, Project, Environment, Application, Database, Service, and Deployment management
- Environment variable CRUD operations
- Application deployment from private GitHub repos

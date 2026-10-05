# Approval dashboard rollout and recovery

This repairs the existing Whitelist/Builder dashboard. It does not add a feature
wishlist, change approval roles, or restart Minecraft.

## Root causes confirmed in source

- Nginx sent /api/control/* to the public read-only backend on 8081. Its improvised
  HTTP handler proxy was incomplete; POST still returned 405.
- The Builder repository lacked list_pending(), although the read service called it.
- Control writes accepted an unverified actor (defaulting to 0) and called async
  Discord role grants without awaiting them.
- The dashboard omitted CSRF, treated unsuccessful decision results as successful,
  and swallowed load errors. Gallery login also always returned to Gallery.

## Deployment order

Merge both companion PRs first.

1. In dusit-server-stack **Deploy to OCI**, run dry_run, then sync_only, then
   deploy_bot with confirmation DEPLOY. Use main. This deploys reviewed bot code;
   it does not install the protected gateway.
2. In the **OCI server shell, as ubuntu**, obtain a fresh website checkout using
   the same restricted GitHub SSH identity as the existing website deploy script:

```bash
control_checkout="$(mktemp -d /home/ubuntu/dusit-control-source.XXXXXXXX)"
GIT_SSH_COMMAND='ssh -i /home/ubuntu/.ssh/dusit_official_github -o IdentitiesOnly=yes' \
  git clone --depth 1 --branch main git@github.com:kavin-chaiyasena/dusit-official.git "$control_checkout"
sudo bash "$control_checkout/backend/gallery/install-control.sh"
```

The installer checks the deployed bot API, configuration, Gallery tests and Nginx
before activation. It backs up changed code/config and prints a rollback command.
It creates one root-only shared token file and systemd drop-ins for both services,
patches only the control location in the existing API snippet, and restarts
**Approval Bot and Gallery only**. OAuth sessions will require login again.
The DB/schema, existing TLS, map routes and Gallery routes are preserved.
Repeated installation preserves the shared token.

It expects the existing Gallery installation at /opt/dusit-gallery and the bot
environment file at /root/dusit-approval-bot.env. Unknown configuration or a missing
prerequisite fails before activation; never replace the whole live Nginx site.

3. In dusit-official **Deploy Dusitchintana Website**, run the manual workflow
   on main with confirmation DEPLOY.
4. Open https://dusit.dyn.mk/admin.html and log in with an account that has the
   same exact ADMIN_ROLE_ID required by /approve and /approve_builder. No
   DusitTelecom role is required for approvals. The Gallery management page links
   to the approval dashboard.

## Verification

The installer verifies anonymous control requests return 401 from both the
protected service and the public origin; this means routing and the login gate
are working, not that a real approval has been exercised.

After static deployment, check in the browser:

- Whitelist and Builder requests submitted in Discord appear on the dashboard.
- An account without the approval role cannot list or decide requests.
- For a real request you intend to decide, check its result in Discord and the
  recorded reviewer. Approved roles must be present or explicitly flagged for
  reconciliation. Repeating a decision must not repeat Minecraft commands.
- Gallery ownership/role checks still work, and /api/health still reports read-only.
- If an operation times out, refresh and inspect the recorded state before retrying.
  The API intentionally does not cancel an in-flight Minecraft decision.

Local regression tests use real temporary SQLite databases and mocked Discord/
Minecraft integrations. Production Discord OAuth, Nginx configuration and actual
Minecraft command effects require the above rollout verification.

## Recovery

Activation failure invokes the printed recovery script automatically. For a later
rollback, run the exact command printed by the installer:

```text
sudo bash /root/maintenance/dusit-control.<generated-id>/rollback.sh
```

This restores the previous Gallery code, token/drop-ins and API snippet and
restarts Bot/Gallery. It does not reverse decisions made after activation.
To revert the bot code itself, use the code backup path printed by deploy_bot and
the existing stack recovery procedure. Static files have the normal webroot backup.

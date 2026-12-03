# Website source state — 2026-09-05

Prepared for PR review; not merged or deployed by the assistant.

News now consumes explicitly approved Discord publications. The companion stack
PR supplies persistent editor drafts, optional triggers, selected messages/thread
supplements, copied PDF/images and revision/withdrawal control. Changelog consumes
the bot's existing GitHub source and technical lifecycle events with evidence labels.

New pages: news.html (archive and ?id= detail), changelog.html. The site now uses a
Minecraft-inspired theme with a lightweight parallax background. Old example news
removed. Static seeds intentionally contain no news.

Runtime API and Nginx integration must be installed before normal use. Public
catalog and media live in /var/lib/dusit-publications and survive static deploys.
See the companion stack's docs/WEBSITE_PUBLICATIONS.md for rollout and rollback.

Validation: 11 backend HTTP tests and 5 frontend DOM tests passed locally, including
media revocation, unsafe paths, text preservation, supplements and source/deploy
filters. Browser preview was blocked by the cloud environment; visual/mobile and
live Discord checks remain rollout gates. No new announcement has been published.

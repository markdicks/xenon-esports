# Tournament brackets and PPP artwork

## Access and setup

Open the bot workspace's **Community events → Brackets** tab. The existing server owner/administrator and event-management role rules apply, with fresh Discord checks on every read and save. The bot calls the website over authenticated HTTPS; the existing Hostinger MySQL connection stores brackets and their audit history. There are no new environment variables or bot database credentials.

Create a draft for one of the existing events, choose its format, seed count and series lengths, and enter teams in seed order. Blank seed names mean **to be confirmed**, not a bye. Higher seeds receive real byes when the chosen count is not a power of two. No historical RSC teams or results are imported.

Formats:

- Single elimination, 2–32 entrants.
- Double elimination, 2–32 entrants, with a grand-final reset if the lower finalist wins the first final.
- RSC six-seed playoffs: seeds 1–2 begin in the upper final; 3 vs 6 and 4 vs 5 begin in lower quarter-finals. Their winners meet in the lower semi-final, then face the upper-final loser in the lower final. Finals can reset. Seeds 3–6 start with one elimination loss remaining; this differs from standard double elimination. Default series are BO5 for the quarter-finals and BO7 thereafter.

Select **Publish bracket**, then copy the direct `/brackets/<random-id>` link or copy **Bracket** under **OBS browser sources**. Published brackets are unlisted by default. The linked Valorant bracket can be added to the event page with **List on event page**. Viewing pages and the read API send no-index and no-referrer headers. Anyone with a published link can view and share it. Unpublishing returns 404 from the read API and puts the OBS browser source back in its waiting state. The public API is read-only.

Spectators see updated scores automatically every five seconds while the tab is visible. Failed refreshes retain the last received result with an updates-delayed notice. Match cards show series lengths, feeder matches, byes, pending seeds and the champion.

## Results and corrections

Both scores must be present and exactly one must reach the series winning score before the winner advances. Partial scores can be saved. Corrections preserve unrelated matches and clear only affected later results; clearing recorded downstream scores requires an explicit confirmation. Renaming preserves results. A format-only change from single to double elimination keeps the upper-bracket results and adds the lower bracket and grand final. Use **Brackets → Edit setup and seeding → Format**, or **Tournament Admin → Teams & setup → Convert to double elimination** for an adopted tournament. The viewing and OBS links carry over. Other changes to seeds, format or series lengths can reset recorded scores.

Every save checks the last loaded revision, so one staff member cannot silently overwrite another's edit. Failed/unconfirmed saves retain the form; reload the saved bracket before retrying. Draft creation uses a request ID so a repeated submission does not create another bracket.

## Database and deployment

### Valorant 5v5 team signup

The website applies `sql/016_valorant_teams.sql` on first access if the configured database account can create tables. Otherwise apply it manually after 011 and 015. It enables the Valorant team intake and preserves its state on reruns. Deploy the bot membership lookup before the website exposes team signup. Use the existing matching `WEBSITE_BOT_TOKEN`, the bot's `DISCORD_GUILD_ID`, the website's `DISCORD_BOT_URL`, and the trusted community form proxy settings. The public route is `/events/valorant/signup`. See the [tournament operations guide](tournament-operations.md) for the event schedule, check-in, reminders and optional signup edits.

In **Community events → Brackets → Valorant team signups**, open an incomplete team and choose **Assign a solo player**. Search by Riot ID or Discord username, select an available solo signup, and assign the player as a starter. This reserves the player for that team and records who made the assignment. Assigning the fifth starter puts the team in the linked bracket automatically. Staff can still place players after closing public signup, until they share the bracket or record a score.

The signup list shows solo players, partial rosters, confirmed teams, substitutes, captains and broadcast logos. The solo entry links to its assigned team. A captain can complete a partial signup or add a substitute to a full team using the original browser and Discord account. Updates keep the original signup reference and carry over staff-assigned starters. Existing rosters remain readable without another database migration.

The first verified signup creates the linked staff bracket. Teams enter it when they have five starters, in the order their rosters are completed. An optional substitute does not fill a starting slot. The default is single elimination, best of one in early rounds and best of three in the final. Staff can change the format and series lengths in the linked bracket. Close team signup before scoring or enabling the unlisted viewer. Riot IDs are self-reported, and the Discord check confirms the submitted account's current server membership.

For initial bracket setup, `sql/015_event_brackets.sql` creates `event_brackets` and `event_bracket_audit` in the existing website database. Staff API access also creates missing tables automatically if the existing database user has CREATE permission. Otherwise run this migration once using Hostinger's database tools. Public viewing never creates tables. Existing tables and event settings are not rewritten.

Changes and their old/new state are committed in the same transaction as their audit entry. Audit records include the Discord actor ID and server nickname. API failures expose safe messages and diagnostic codes, not driver errors or secrets.

The supplied artwork is stored unchanged under `public/collaborations/ppp/`: the full 1920×396 banner, crowned XP collaboration logo, and full anti-femicide poster. PPP event and collaboration components link an awareness badge to the dedicated PPP page's community-safety section. The full poster remains visible at its original aspect ratio. Rocket League is not labelled as a PPP event.

Local automated tests cover progression for every size, both final outcomes, pending seeds, score validation, downstream invalidation, request deduplication, transactional rollback, stale revisions, guild isolation, current Discord permissions, safe failures and unlisted viewing. Target-MySQL execution is a deployment check; transaction fixtures are not a live MySQL service.

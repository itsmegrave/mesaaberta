/**
 * Every feature flag the app knows about, with the value used when GrowthBook cannot answer
 * (unreachable, slow, or the flag not created yet). Defaults keep unfinished work hidden, so
 * new flags default to `false`. Create a feature with the same key in GrowthBook.
 */
export const flagDefaults = {
  // Off: the site as usual. On: every visitor gets the maintenance screen; admins still get through.
  maintenance_mode: false,
  // Off: an event's lease is a time only (today's dispatcher). On: each claim carries a token and
  // every update is conditional on it, so a dispatcher whose lease expired cannot finish or release
  // the new claim (ADR 0003). Target admins first: `isAdmin = true`.
  api_events_fenced_leases: false,
  // Off: nothing is published. On: after an event commits its reference (id, type, version) is sent
  // to the `domain-events-canary` queue, whose consumer only counts it (ADR 0003, stage 2). Needs the
  // DOMAIN_EVENTS queue binding; without it this flag does nothing. Target admins first.
  api_events_queue_shadow: false,
  // Off: the analytics handlers run with every other handler, right after the event commits. On:
  // the request leaves them pending and publishes the event's reference, and the queue consumer on
  // the background Worker runs them (ADR 0003, stage 3). The consumer only does so when its
  // QUEUE_LIVE_HANDLERS variable names them; until then the sweeper runs them within five minutes.
  // Needs the DOMAIN_EVENTS queue binding. Target admins first.
  api_events_queue_analytics: false,
  // The same hand-over for the handlers that write the bell's notifications (`bellHandlers`): on,
  // a notification reaches its reader a few seconds later (the queue's batch wait) instead of right
  // after the response. The consumer must name them in QUEUE_LIVE_HANDLERS too. Target admins first.
  api_events_queue_bell: false,
  // The same hand-over for the handlers that send e-mail (`MAIL_HANDLER_NAMES`): calendar invites
  // and the notice of a ban. On, a mail leaves a few seconds later. Resend deduplicates a repeated
  // send for 24 hours only, so watch retries before widening this. The consumer must name the
  // handlers in QUEUE_LIVE_HANDLERS and have the mail settings. Target admins first.
  api_events_queue_mail: false,
  // The one switch for the badge system, off for everyone until it is released (no percentage ramp:
  // it is a new feature). Off hides everything members can see: the "Conquistas" strip and the
  // owner's progress and hide toggle on the profile, the bell notice and the feed filter, and the
  // unread count of those notices. Badges are still earned and stored quietly, so turning it on
  // starts with the history already in place. Targeted by the person's id (profile and bell agree).
  use_badges: false,
  // Off: a new changelog day reaches nobody's bell. On: the first request after a release that
  // carries a changelog day dated within the last three days records one announcement for every
  // active account, linking to that day on /changelog (once per day: the date is the key). Not a
  // ramp: it is one notice. Turning it off stops new days; bells already written stay.
  use_changelog_notices: false,
  // The one switch for quem mestra rating the players they marked present, off for everyone until
  // it is released (a new feature, no percentage ramp). Off hides all of it: the "Avalie quem
  // jogou" card on the manage page (and its action refuses), the score "como participante" on join
  // requests and in the profile's "Mesas jogadas" tile. Targeted by the person's id: the GM on the
  // manage page, the profile's owner on a profile.
  use_player_ratings: false,
  // The one switch for more than one account looking after a partner, off for everyone until it is
  // released (a new feature, no percentage ramp). Off hides "Quem cuida do parceiro" on the edit
  // page and its invite refuses; invites already sent can still be answered. The rest works the
  // same either way: with nobody invited, a partner's one owner is its submitter. Targeted by the
  // person's id.
  use_partner_owners: false,
  // The one switch for the signed-in Início and what feeds it, off for everyone until it is
  // released (admins + 30% first, then everyone). Off hides "Sistemas favoritos" in Editar perfil
  // (the page answers 404) and the favorite systems on public profiles. Targeted by the person's id:
  // the signed-in person in Editar perfil, the profile's owner on a profile.
  use_signed_in_home: false,
  // The one switch for following people, off for everyone until it is released (admins + 30%
  // first). Off hides the Seguir button on profiles and on a table's GM row (the action refuses),
  // "Seguindo" in Editar perfil (its page answers 404) and the owner's follower count. Targeted by
  // the signed-in person's id.
  use_follows: false,
  // The one switch for reminding quem mestra to close a session (on for everyone in GrowthBook). On,
  // a GM whose table still awaits confirmation is e-mailed an hour after the session ended and a
  // week after, and ten days after it (at least three after the last e-mail) the session is settled
  // for them: a one-shot is concluded, a campaign or adventure counts it as held and moves to its
  // next weekly date. Either way the players are asked to rate it, in the bell and by e-mail. Off,
  // the table waits as before. Read by the sweeper, targeted by the GM's id (`isAdmin` too).
  use_session_close_reminders: false,
  // The one switch for blocking and reporting in Mensagens, off for everyone until it is released
  // (then on for everyone). Off hides Bloquear and Denunciar in a conversation and "Pessoas
  // bloqueadas" in Editar perfil, and their actions refuse. Blocks already made keep working either
  // way (the inbox, direct messages, invitations and follows read them). Targeted by the signed-in
  // person's id.
  use_message_safety: false,
  // The game systems directory, off until it is released (a new feature: on for everyone at once,
  // visitors included). Off: /systems and /s/:slug answer 404, the menus and the footer leave
  // Sistemas out and system names stay plain text. Targeted by the person's id.
  api_directory_systems: false,
  // Quem mestra, the directory of people who run games, off until it is released (then on for
  // everyone at once). Off: the "Na mesa, você…" field in Editar perfil, the role tag on the public
  // profile and the note to people the backfill listed are hidden, and a save keeps what is stored.
  // Targeted by the person's id.
  api_directory_gms: false,
  // Onde jogar, the directory of places to play in person, off until it is released (then on for
  // everyone at once). Off: /places and /pp/:slug answer 404, the menus, the footer and the table
  // form leave places out and a table page hides its place. The admin screens stay open to admins,
  // so places can be sent and approved before the release. Targeted by the person's id.
  api_directory_places: false,
  // The place tags catalog (Trello "Diretórios conectados" 1), a new feature (created on for
  // everyone). Off: the place form offers only the six old Comodidades with no suggestions, Onde
  // jogar filters by those six and a place page shows them as "Comodidades". On: the form picks from
  // the whole catalog and suggests new tags (shown once an admin approves them), the page shows one
  // "Tags" section and the list filters by any tag. Either way the tags are stored the same.
  // Targeted by the person's id.
  use_place_tags: false,
  // Linking the directories (Trello "Diretórios conectados" 2 and 3), a new feature (created on for
  // everyone). Off: a partner has no page of its own (/p/:id answers 404) and its card on
  // /partners links nowhere. Targeted by the person's id.
  use_directory_links: false,
  // The lista de espera on full tables, a new feature (created on for everyone). Off: a full table
  // offers nothing, its page shows no line and the GM's page no list, and the actions refuse. Lines
  // already joined still move up when a seat frees. Targeted by the person's id.
  use_waitlist: false,
  // Safety tools and the content rating on tables, a new feature (created on for everyone). Off:
  // the table form leaves both out (a save keeps what is stored), a table page does not show them
  // and the list shows 18+ tables like any other. Targeted by the person's id.
  use_table_safety: false,
  // The content rating drawn as the ClassInd self-classification symbol (AL, A6…A18) on table
  // cards and the table page, a new feature (created on for everyone). Only where
  // `use_table_safety` is on too. Off: the page shows the rating as a "14+" chip, as before, and
  // cards show none. Targeted by the person's id.
  use_content_rating_symbol: false,
  // "Começa já" on /tables, a new feature (created on for everyone): the tables of the list that
  // start within six hours and still have a seat, in a row of their own. Off: no row. Targeted by
  // the person's id.
  use_starting_soon: false,
  // Procuro mesa (`/players`), a new feature (created on for everyone): people say they are looking
  // for a table and GMs find them. Off: the page is a 404, the menus leave it out and the switch
  // refuses. Signed-in people only. Targeted by the person's id.
  use_players_directory: false,
  // Combinar (`/matches`), the "RPG tinder", a new feature (created on for everyone): an opt-in
  // card, a deck of people whose cards fit, yes or no, and a match when both said yes. Adults only.
  // Off: its pages are a 404, the menus leave it out and nothing is answered. Signed-in people
  // only. Targeted by the person's id.
  use_matchmaking: false,
  // Combinar's graph, a new feature (created on for everyone): people who played a table together
  // (old tables too) stay out of each other's deck for MATCH_PLAYED_DAYS, Quem já jogou comigo
  // lists them, people in common come first in the deck, and two who matched and have not played
  // get a bell reminder (the sweep). Off: none of it. Targeted by the person's id; the sweep asks
  // anonymously.
  use_play_graph: false,
  // The westmarch (open table) kind, a new feature (created on for everyone): a roster larger than
  // any one session. Off: the form does not offer it and refuses it; tables that are one stay as
  // they are. Targeted by the person's id.
  use_open_tables: false,
  // Iniciantes, a new feature (created on for everyone): tables tagged "Iniciantes" get a mark on
  // their card and page, and the "Primeira mesa" guide (`/beginners`) explains how to start. Off:
  // the guide is a 404 and nothing is marked (the tag and its filter stay). Targeted by the
  // viewer's id, or anonymously.
  use_beginner_tables: false,
  // The subscribed calendar feed (`/calendar/<secret>.ics`), a new feature (created on for
  // everyone). Off: Minhas mesas does not offer it and a feed address answers 404. Targeted by the
  // feed owner's id.
  use_calendar_feed: false,
  // "Quando posso jogar" on profiles, a new feature (created on for everyone): the days and parts
  // of the day a person can play, on their profile, on Procuro mesa and as its filter. Off: the
  // profile section is a 404 and nothing shows it. Targeted by the viewer (a profile: the person).
  use_profile_availability: false,
  // "Adicionar à agenda" on a table's page, a new feature (created on for everyone): the table in
  // Google Agenda or as an `.ics`, for its GM and confirmed players. Off: no button, and
  // /t/:slug/calendar is a 404. Targeted by the person's id.
  use_table_calendar: false,
  // Sessões, a new feature (created on for everyone): quem mestra schedules, moves, notes and
  // cancels a campaign's or adventure's sessions in Gerenciar mesa, and the table page lists them.
  // Off: neither shows and the four session actions are a 404. Visitors are evaluated too.
  use_table_sessions: false,
  // Campanha aberta, a new feature (created on for everyone): players on the roster sign up for
  // each session up to its size, then wait for it; quem mestra puts people in or takes them out.
  // Needs use_table_sessions. Off: no places on the sessions and the four actions are a 404.
  use_session_signup: false,
  // The MCP server (apps/mcp, mcp.mesaaberta.app): Claude and other MCP clients read the site as
  // the admin who approved them. Admins only is enforced in code; this is only the kill switch.
  // Off: the consent page is a 404 and every MCP request is refused, even with a valid token.
  use_mcp: false,
  // Admin conversations, a new feature (created on for everyone): "Mandar mensagem" on every admin
  // review queue (partners, places, claims, partner links, crowdfunding, catalog suggestions), the
  // tables and the people list opens an "[Admin] @username" conversation with the owner of the row
  // or the person, apart from their everyday direct one; it reaches people with direct messages off
  // and they can always answer. Admins only; this is the kill switch. Off: the rows don't offer it
  // and a person's admin page opens the everyday direct conversation, as before. Targeted by the
  // admin's id.
  use_admin_messages: false,
  // Retrospectiva (`/u/<username>/review/<year>`), a new feature (created on for everyone): a
  // person's year at the tables, private unless they make it public. Off: the pages are a 404 and
  // the profile has no link. Targeted by the person whose year it is.
  use_year_review: false,
  // The Overdrive theme, a new feature (created on for everyone): a pedal beside the light/dark
  // switch turns the comic look on (Gibi in light, Neon in dark), remembered in the browser. Off:
  // no pedal, and a pedal already pressed is ignored, so everyone sees the classic theme. Targeted
  // by the viewer's id, or anonymously.
  use_overdrive_theme: false,
  // Passkeys, a new feature (created on for everyone): "Entrar com passkey" on /login and a
  // Passkeys list in Conta e acesso to add and remove them, through Supabase Auth's passkeys (its
  // Authentication > Passkeys setting must be on). Off: no button, no list, and the passkey
  // actions refuse. Visitors are evaluated anonymously; the settings by the person's id.
  use_passkeys: false,
  // Combinar on the signed-in Início, a new feature (created on for everyone): an invitation for
  // someone who never made a card, or their new matches and the cards waiting today. Needs
  // `use_matchmaking` too. Off: Início has no Combinar section. Targeted by the person's id.
  use_home_matches: false,
  // The street from the CEP on "Cadastrar lugar" and "Editar lugar", a new feature (created on for
  // everyone): once the CEP is found, an empty "Rua e número" is filled with the street it is on.
  // Off: only the neighbourhood, city and state come from the CEP. Targeted by the person's id.
  use_cep_street: false,
  // "Relatar bug" beside the breadcrumbs, in the account menu and in the footer, a new feature
  // (created on for everyone): a bug joins the admins' report queue with the page and the browser.
  // Off: no button, and its action refuses; bugs already sent stay in the queue. Signed-in people
  // only. Targeted by the person's id.
  use_bug_reports: false,
} as const satisfies Record<string, boolean>;

export type FlagName = keyof typeof flagDefaults;

/**
 * Flags that take the site away rather than show hidden work. The local preview mode, which turns
 * every flag on, leaves these off: it should never lock the developer out.
 */
export const killSwitches: ReadonlySet<FlagName> = new Set(['maintenance_mode']);

export const isFlagName = (name: string): name is FlagName => Object.hasOwn(flagDefaults, name);

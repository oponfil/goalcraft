// The nav on every page. Signed out: a language picker and "Sign in". Signed in: "Goals" and a round
// profile button (the Google photo, or a plain silhouette) whose menu holds the rarely used
// settings: the language, email when an agent asks, and signing out. A signed-in person's language
// is kept in their account too.
import { account, openBilling } from './billing.js?v=4adcbf3f';
import { supabase, siteUrl } from './auth.js?v=4adcbf3f';
import { t, lang, chosen, LANGS, SHORT, setLang, onLangSaved, adoptLang, FLOW_UNITS, flowUnit, setFlowUnit, onFlowSaved, TANK_VIEWS, tankView, setTankView, onTanksSaved } from './i18n.js?v=4adcbf3f';

// The profile button's picture for people without a Google photo.
const SILHOUETTE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.5" r="4"/><path d="M4 20.5c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5z"/></svg>';

const links = document.querySelector('nav .links');
const signin = document.querySelector('.links a.signin');
const { data: { session } } = await supabase.auth.getSession();

// Language picker: a plain select, so phones get their native list. Short: closed it shows just the
// code (in the nav); long: always the full names (in the profile menu).
function languagePicker(short) {
  const pick = document.createElement('select');
  pick.className = 'lang';
  pick.title = pick.ariaLabel = t('nav.lang');
  for (const [code, name] of Object.entries(LANGS)) pick.add(new Option(`${SHORT[code]} · ${name}`, code, false, code === lang));
  if (short) {
    const label = () => { [...pick.options].forEach(o => { o.textContent = o.value === pick.value && !pick.matches(':focus') ? SHORT[o.value] : `${SHORT[o.value]} · ${LANGS[o.value]}`; }); };
    pick.addEventListener('focus', label); pick.addEventListener('blur', label); label();
  } else [...pick.options].forEach(o => { o.textContent = LANGS[o.value]; });
  pick.addEventListener('change', () => setLang(pick.value));
  return pick;
}

if (links && !session) (signin || links.lastElementChild)?.before(languagePicker(true));

if (session) {
  const saved = session.user.user_metadata?.lang;
  onLangSaved(code => supabase.auth.updateUser({ data: { lang: code } }));
  // A new device follows the account; a language picked here (or none in the account yet) is
  // written to the account.
  if (saved && !chosen) adoptLang(saved);
  else if (saved !== lang) supabase.auth.updateUser({ data: { lang } }).catch(() => {});
  // The flow unit follows the account, which every change is written to.
  onFlowSaved(unit => supabase.auth.updateUser({ data: { flow_unit: unit } }));
  setFlowUnit(session.user.user_metadata?.flow_unit, { remote: false });
  onTanksSaved(view => supabase.auth.updateUser({ data: { tank_view: view } }));
  setTankView(session.user.user_metadata?.tank_view, { remote: false });
}

if (signin && session) {
  const user = session.user, meta = user.user_metadata || {};
  const goals = new URL(signin.getAttribute('href').replace('login/', 'app/'), location.href).href;
  signin.textContent = t('nav.goals');
  signin.removeAttribute('data-i18n');
  signin.href = goals;

  // The profile button: the Google photo when there is one, else a silhouette.
  const profile = document.createElement('div');
  profile.className = 'profile';
  const button = document.createElement('button');
  button.className = 'avatar';
  button.title = button.ariaLabel = `${t('nav.profile')} · ${user.email}`;
  const photo = meta.avatar_url || meta.picture;
  if (photo) {
    const img = document.createElement('img');
    img.src = photo; img.alt = ''; img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => { img.remove(); button.innerHTML = SILHOUETTE; });
    button.append(img);
  } else button.innerHTML = SILHOUETTE;

  const menu = document.createElement('div');
  menu.className = 'profile-menu';
  menu.hidden = true;
  const email = document.createElement('div');
  email.className = 'email'; email.textContent = user.email;

  const langRow = document.createElement('label');
  langRow.className = 'row';
  langRow.append(document.createTextNode(t('nav.lang')), languagePicker(false));

  // Flows on every funnel per hour, day or week.
  const flowRow = document.createElement('label');
  flowRow.className = 'row';
  const flowPick = document.createElement('select');
  flowPick.className = 'lang';
  for (const u of FLOW_UNITS) flowPick.add(new Option(t(`flow.${u}`), u, false, u === flowUnit));
  flowPick.addEventListener('change', () => setFlowUnit(flowPick.value));
  window.addEventListener('goalcraft-flow', e => { flowPick.value = e.detail; });
  flowRow.append(document.createTextNode(t('nav.flow')), flowPick);

  // The tanks' look on every funnel: a switch, off for fixed tanks (the default), on for tanks that
  // grow with what they hold.
  const tanksRow = document.createElement('label');
  tanksRow.className = 'row switch-row';
  const tanksPick = document.createElement('input');
  tanksPick.type = 'checkbox'; tanksPick.className = 'switch'; tanksPick.setAttribute('role', 'switch');
  tanksPick.checked = tankView === 'grow';
  tanksPick.addEventListener('change', () => setTankView(tanksPick.checked ? 'grow' : 'fixed'));
  tanksRow.append(document.createTextNode(t('nav.tanksGrow')), tanksPick);

  // The time zone every agent's schedule runs in, one for the person (the browser's until they set one):
  // a change moves all of them at once. Where this browser is now, when it is elsewhere.
  const tzRow = document.createElement('label');
  tzRow.className = 'row tz-row';
  const tzPick = document.createElement('select');
  tzPick.className = 'lang';
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offsetOf = zone => { try { return new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find(p => p.type === 'timeZoneName')?.value.replace('GMT', 'UTC') || 'UTC'; } catch { return 'UTC'; } };
  const minutes = o => { const m = /UTC([+-])(\d+)(?::(\d+))?/.exec(o); return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +(m[3] || 0)) : 0; };
  const zones = (Intl.supportedValuesOf?.('timeZone') ?? [here]).map(z => ({ z, o: offsetOf(z) })).sort((a, b) => minutes(a.o) - minutes(b.o) || a.z.localeCompare(b.z));
  for (const { z, o } of zones) tzPick.add(new Option(`${o} · ${z.split('/').pop().replace(/_/g, ' ')}`, z));
  const tzNote = document.createElement('span');
  tzNote.className = 'tz-note';
  const showTz = zone => {
    if (zone && ![...tzPick.options].some(o => o.value === zone)) tzPick.add(new Option(`${offsetOf(zone)} · ${zone}`, zone));
    tzPick.value = zone || here;
    tzNote.textContent = zone && offsetOf(zone) !== offsetOf(here) ? t('nav.tzHere', `${offsetOf(here)} · ${here.split('/').pop().replace(/_/g, ' ')}`) : '';
  };
  tzPick.addEventListener('change', async () => {
    const was = tzPick.dataset.zone;
    const { error } = await supabase.rpc('set_time_zone', { tz: tzPick.value });
    if (error) { showTz(was); return; }
    tzPick.dataset.zone = tzPick.value; showTz(tzPick.value);
  });
  tzRow.append(document.createTextNode(t('nav.tz')), tzPick, tzNote);
  tzRow.title = t('nav.tzTip');
  supabase.from('accounts').select('time_zone').maybeSingle().then(({ data }) => {
    if (!data) { tzRow.remove(); return; }
    // None yet: the browser's, written to the account.
    if (!data.time_zone) supabase.rpc('set_time_zone', { tz: here }).then(({ error }) => { if (!error) { tzPick.dataset.zone = here; showTz(here); } });
    else { tzPick.dataset.zone = data.time_zone; showTz(data.time_zone); }
  });

  // Adding another funnel (on the Connect page): seldom done, so here rather than on the board. (Emails about agents'
  // questions are hidden for now: no switch for them here, so none are sent.)
  const addFunnel = document.createElement('a');
  addFunnel.className = 'add-funnel';
  addFunnel.href = siteUrl('connect/');
  addFunnel.textContent = `+ ${t('nav.addFunnel')}`;
  // The session can be older than a change made elsewhere: read the account's current settings.
  supabase.auth.getUser().then(({ data }) => {
    const m = data?.user?.user_metadata;
    if (!m) return;
    if (FLOW_UNITS.includes(m.flow_unit)) { setFlowUnit(m.flow_unit, { remote: false }); flowPick.value = m.flow_unit; }
    if (TANK_VIEWS.includes(m.tank_view)) { setTankView(m.tank_view, { remote: false }); tanksPick.checked = m.tank_view === 'grow'; }
  });

  // The plan: Free with a way up to Pro, or Pro with its end date and, when paid, the
  // subscription settings at Polar.
  const planRow = document.createElement('div');
  planRow.className = 'row plan-row';
  const planName = document.createElement('span');
  // Free starts up to 100 runs a week (a schedule or Run now): how many this week has used, under
  // the plan, red once used up; when the count starts over on hover. Pro has no limit, so no line.
  const planRuns = document.createElement('span');
  const planAction = document.createElement('a');
  planAction.href = siteUrl('pricing/');
  planRow.append(planName, planAction);
  planName.textContent = `${t('nav.plan')}: …`;
  let paying = false, planAsked = 0, planShown = false;
  planAction.addEventListener('click', e => {
    if (!paying) return;
    e.preventDefault();
    if (planAction.classList.contains('busy')) return;
    openBilling('portal', planAction).catch(() => { planAction.textContent = t('billing.failed'); });
  });
  // Read again whenever the board refreshes (app/index.html) and when the menu opens, so a plan that
  // changed since shows without reloading the page. What is shown stays if it can't be read.
  const showPlan = async () => {
    const asked = ++planAsked;
    const me = await account().catch(() => null);
    const week = me && !me.pro ? (await supabase.rpc('my_launch_week')).data?.[0] : null;
    // A newer reading is under way, or the subscription settings are being opened.
    if (asked !== planAsked || planAction.classList.contains('busy')) return;
    if (!me) { if (!planShown) planRow.style.display = 'none'; return; }
    planShown = true; planRow.style.display = '';
    const date = me.until ? me.until.toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    planName.textContent = `${t('nav.plan')}: ${me.pro ? (date ? t('nav.proUntil', date) : 'Pro') : t('nav.planFree')}`;
    // Cancelled but still running to the end of the paid month: say so next to the date.
    if (me.pro && me.paying && me.status === 'canceled') planName.textContent += `, ${t('nav.canceled')}`;
    paying = me.paying;
    planAction.textContent = paying ? t('nav.manage') : me.pro ? '' : t('nav.upgrade');
    planAction.style.display = planAction.textContent ? '' : 'none';
    if (!week || week.cap == null) { planRuns.remove(); return; }
    planRuns.className = 'plan-runs' + (week.used >= week.cap ? ' over' : '');
    planRuns.textContent = t('nav.weekRuns', week.used, week.cap);
    planRuns.title = t('nav.weekRunsTip', new Date(week.resets_at).toLocaleString(lang, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }));
    planName.after(planRuns);
  };
  showPlan();
  addEventListener('goalcraft-refresh', showPlan);

  const out = document.createElement('a');
  out.href = '#'; out.className = 'signout';
  out.textContent = t('nav.signout');
  out.addEventListener('click', async e => {
    e.preventDefault();
    // Only this browser: a global sign-out would also cut off the agents connected by OAuth.
    await supabase.auth.signOut({ scope: 'local' });
    location.replace(siteUrl(''));
  });

  menu.append(email, planRow, langRow, flowRow, tanksRow, tzRow, addFunnel, out);
  profile.append(button, menu);
  signin.after(profile);

  const close = () => { menu.hidden = true; button.setAttribute('aria-expanded', 'false'); };
  button.addEventListener('click', () => {
    menu.hidden = !menu.hidden;
    button.setAttribute('aria-expanded', String(!menu.hidden));
    if (!menu.hidden) showPlan();
  });
  document.addEventListener('pointerdown', e => { if (!profile.contains(e.target)) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
}


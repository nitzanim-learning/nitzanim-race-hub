'use strict';
const byId = id => document.getElementById(id);
const stationLinks = Array.from(document.querySelectorAll('.stations a'));
const connection = byId('connection');
const setStatus = (state, text) => {
  connection.dataset.state = state;
  connection.textContent = text;
};
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

if (byId('preload')) {
  const button = byId('preload'), stop = byId('stop-preload'), status = byId('prep-status');
  const progress = byId('progress');
  const states = stationLinks.map(link => link.parentElement.querySelector('.state'));
  let active = null;
  const syncPrep = () => {
    setStatus(navigator.onLine ? 'online' : 'offline', navigator.onLine ? 'טעינה מקוונת' : 'אין חיבור לאינטרנט');
    button.disabled = Boolean(active) || !navigator.onLine;
    stop.hidden = !active;
    if (!navigator.onLine) active?.abort();
  };
  const waitForStation = (link, signal) => new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.className = 'preload-frame';
    frame.title = `טעינה ברקע: ${link.textContent}`;
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    frame.allow = "camera 'none'; microphone 'none'; geolocation 'none'";
    const expected = new URL(link.href);
    let timer, timeout, done = false, reading = false;
    const finish = (success) => {
      if (done) return;
      done = true;
      clearInterval(timer);
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      frame.remove();
      if (success) resolve(); else reject();
    };
    const abort = () => finish(false);
    frame.addEventListener('load', async () => {
      const check = async () => {
        if (reading || done) return;
        reading = true;
        try {
          const child = frame.contentWindow;
          if (!child || child.location.origin !== expected.origin || child.location.pathname !== expected.pathname || !child.document.querySelector('main') || !child.navigator.serviceWorker) return;
          const registration = await child.navigator.serviceWorker.getRegistration(expected.href);
          if (registration?.scope !== expected.href || registration.active?.state !== 'activated') return;
          const workerUrl = new URL(registration.active.scriptURL);
          if (workerUrl.origin === expected.origin && workerUrl.pathname.startsWith(expected.pathname)) finish(true);
        } catch { finish(false); }
        finally { reading = false; }
      };
      clearInterval(timer);
      timer = setInterval(check, 250);
      await check();
    });
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, {once:true});
    timeout = setTimeout(() => finish(false), 14000);
    frame.src = expected.href;
    document.body.append(frame);
  });
  stop.addEventListener('click', () => active?.abort());
  button.addEventListener('click', async () => {
    if (active || !navigator.onLine) return;
    active = new AbortController();
    const {signal} = active;
    let ready = 0;
    progress.value = 0;
    for (const state of states) { state.textContent = 'ממתינה'; state.dataset.state = 'waiting'; }
    syncPrep();
    for (const [index, link] of stationLinks.entries()) {
      if (signal.aborted) break;
      const state = states[index];
      state.textContent = 'טוענת…';
      status.textContent = `${link.textContent} בטעינה (${index + 1} מתוך ${stationLinks.length}).`;
      try {
        await waitForStation(link, signal);
        ++ready;
        state.textContent = 'הטעינה הושלמה · מוכנה לבדיקה';
        state.dataset.state = 'ready';
      } catch {
        state.textContent = signal.aborted ? 'הטעינה הופסקה' : 'לא אומת, פתחי ידנית';
        state.dataset.state = 'error';
      }
      if (!signal.aborted) progress.value = index + 1;
    }
    status.textContent = `${ready} מתוך ${stationLinks.length} תחנות מוכנות לבדיקה. ` + (signal.aborted ? 'הטעינה הופסקה.' : ready === stationLinks.length ? 'עכשיו הפעילי מצב טיסה ופתחי את התחנות מהקישורים.' : 'פתחי ידנית את התחנות שלא אומתו ובדקי שוב.');
    active = null;
    syncPrep();
    button.focus();
  });
  window.addEventListener('offline', syncPrep);
  window.addEventListener('online', syncPrep);
  syncPrep();
}

if (byId('pin-gate')) {
  const gate = byId('pin-gate'), pin = byId('pin'), board = byId('board');
  const summary = byId('board-summary'), error = byId('pin-error'), list = byId('race-results');
  const offlineNote = byId('offline-note'), data = window.raceData;
  const clock = new Intl.DateTimeFormat('he-IL',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const fullDate = new Intl.DateTimeFormat('he-IL',{timeZone:'Asia/Jerusalem',dateStyle:'short',timeStyle:'short'});
  const day = new Intl.DateTimeFormat('he-IL',{timeZone:'Asia/Jerusalem',dateStyle:'short'});
  const collator = new Intl.Collator('he',{numeric:true});
  const staff = byId('staff');
  byId('staff-link').addEventListener('click', () => { staff.open = true; });
  if (location.hash === '#staff-entry' || location.hash === '#board-heading') staff.open = true;
  let unlocked = false, inFlight, lastUpdated;
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const message = value => { if (summary.textContent !== value) summary.textContent = value; };
  const isOnline = () => navigator.onLine;
  const netState = () => {
    offlineNote.hidden = unlocked || isOnline();
    byId('refresh').disabled = !isOnline();
    if (!isOnline()) setStatus('offline','אין חיבור לאינטרנט');
    else setStatus('online','מקוון בלבד');
  };
  const parseRows = records => {
    const teams = new Map();
    for (const row of records) {
      const station = Number(row.station), time = new Date(row.completed_at);
      if (typeof row.team_name !== 'string' || !Number.isInteger(station) || station < 1 || station > stationLinks.length || !row.completed_at || !Number.isFinite(+time)) continue;
      const team = row.team_name.trim() || 'קבוצה';
      if (!teams.has(team)) teams.set(team, new Map());
      const stations = teams.get(team);
      if (!stations.has(station) || time < stations.get(station)) stations.set(station, time);
    }
    return Array.from(teams.entries()).sort(([nameA, a], [nameB, b]) => b.size - a.size || collator.compare(nameA, nameB));
  };
  const draw = records => {
    const teams = parseRows(records);
    const fragment = document.createDocumentFragment();
    const today = day.format(new Date());
    for (const [team, stations] of teams) {
      const card = el('li', null, 'team');
      const title = el('h3');
      title.append(el('bdi', team));
      card.append(title,el('p',`${stations.size} מתוך ${stationLinks.length} הושלמו`,'soft'));
      const rows = el('ul');
      for (const [index, link] of stationLinks.entries()) {
        const completedAt = stations.get(index + 1);
        const item = el('li',null,`tone-${index+1}`);
        item.append(el('span',link.textContent));
        if (completedAt) {
          const date = fullDate.format(completedAt);
          const visible = day.format(completedAt) === today ? clock.format(completedAt) : date;
          const time = el('time',visible);
          time.dateTime = completedAt.toISOString();
          time.title = date;
          time.setAttribute('aria-label', date);
          const completion = el('span', 'הושלמה', 'complete');
          completion.append(time);
          item.append(completion);
        } else item.append(el('span','טרם הושלמה','state'));
        rows.append(item);
      }
      card.append(rows);
      fragment.append(card);
    }
    list.replaceChildren(fragment);
    return teams.length;
  };
  const fetchRows = async signal => {
    const entries = [];
    let cursor = 0;
    for (let page = 0; page < 25; page += 1) {
      const search = new URL('rest/v1/race_progress', data.projectUrl);
      search.search = new URLSearchParams({select:'id,team_name,station,completed_at',order:'id.asc',id:`gt.${cursor}`,limit:'500'});
      const headers = {apikey:data.key};
      if (data.token) headers.Authorization = `Bearer ${data.token}`;
      const response = await fetch(search,{headers,cache:'no-store',signal});
      if (!response.ok) throw new Error('Data unavailable');
      const result = await response.json();
      if (!Array.isArray(result)) throw new Error('Invalid data');
      entries.push(...result);
      if (result.length < 500) return entries;
      const next = Number(result.at(-1)?.id);
      if (!Number.isSafeInteger(next) || next <= cursor) throw new Error('Invalid cursor');
      cursor = next;
    }
    throw new Error('Incomplete result');
  };
  const refresh = async () => {
    if (!unlocked || inFlight) return;
    netState();
    if (!isOnline()) {
      list.replaceChildren();
      lastUpdated = null;
      message('אין חיבור. הלוח יתעדכן שוב כשהאינטרנט יחזור.');
      return;
    }
    if (!data?.projectUrl || !data?.key) {
      setStatus('unavailable','הלוח אינו מחובר לנתוני המרוץ');
      message('הקישורים לתחנות זמינים גם בלי הלוח. התקדמות קבוצות עדיין לא זמינה כאן.');
      return;
    }
    const controller = new AbortController();
    inFlight = controller;
    if (!lastUpdated) message('טוענת את מצב המרוץ…');
    const timer = setTimeout(() => controller.abort(),10000);
    try {
      const entries = await fetchRows(controller.signal);
      if (!unlocked || inFlight !== controller || !isOnline()) return;
      const count = draw(entries);
      lastUpdated = new Date();
      setStatus('online','מקוון · מתעדכן אוטומטית');
      message((count ? `קבוצות שדיווחו: ${count}.` : 'עדיין לא התקבלו דיווחי סיום.') + ` עדכון אחרון: ${clock.format(lastUpdated)}.`);
    } catch {
      if (!unlocked || inFlight !== controller) return;
      if (!isOnline()) { netState(); return; }
      setStatus('unavailable','אין עדכון כרגע');
      const last = lastUpdated ? `מוצג העדכון מ-${clock.format(lastUpdated)}.` : '';
      message(`לא התקבל עדכון מהשרת. ${last} הלוח ינסה שוב.`);
    } finally {
      clearTimeout(timer);
      if (inFlight === controller) inFlight = null;
    }
  };
  gate.addEventListener('submit',event => {
    event.preventDefault();
    if (pin.value !== '2912') {
      error.hidden = false;
      pin.setAttribute('aria-invalid','true');
      pin.select();
      return;
    }
    unlocked = true;
    pin.value = '';
    error.hidden = true;
    pin.removeAttribute('aria-invalid');
    gate.hidden = true;
    board.hidden = false;
    byId('board-heading').focus();
    refresh();
  });
  pin.addEventListener('input', () => { error.hidden = true; pin.removeAttribute('aria-invalid'); });
  byId('refresh').addEventListener('click',refresh);
  const lockBoard = (focusPin = false) => {
    unlocked = false;
    inFlight?.abort();
    inFlight = null;
    list.replaceChildren();
    lastUpdated = null;
    board.hidden = true;
    gate.hidden = false;
    message('');
    netState();
    if (focusPin) pin.focus();
  };
  byId('lock').addEventListener('click', () => lockBoard(true));
  staff.addEventListener('toggle', () => { if (!staff.open && unlocked) lockBoard(); });
  window.addEventListener('online', () => {netState(); refresh();});
  window.addEventListener('offline', () => {
    inFlight?.abort();
    inFlight = null;
    netState();
    refresh();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (!document.hidden) refresh(); }, 15000);
  netState();
}

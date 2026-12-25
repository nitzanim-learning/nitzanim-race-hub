'use strict';
const byId = id => document.getElementById(id);
const stationLinks = Array.from(document.querySelectorAll('.stations a'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

if (byId('preload')) {
  const button = byId('preload'), stop = byId('stop-preload'), status = byId('prep-status');
  const progress = byId('progress');
  const states = stationLinks.map(link => link.parentElement.querySelector('.state'));
  let active = null;
  const syncPrep = () => {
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
    status.textContent = `${ready} מתוך ${stationLinks.length} תחנות מוכנות לבדיקה. ` + (signal.aborted ? 'הטעינה הופסקה.' : ready === stationLinks.length ? 'עכשיו פתחי את התחנות מהקישורים.' : 'פתחי ידנית את התחנות שלא אומתו ובדקי שוב.');
    active = null;
    syncPrep();
    button.focus();
  });
  window.addEventListener('offline', syncPrep);
  window.addEventListener('online', syncPrep);
  syncPrep();
}

const staff = byId('staff');
if (staff) {
  byId('staff-link').addEventListener('click', () => { staff.open = true; });
  if (location.hash === '#staff-entry' || location.hash === '#board-heading') staff.open = true;
}

const finish = byId('race-finish');
if (finish) {
  const prefix = 'nitzanim_v1_';
  const read = key => { try { return localStorage.getItem(prefix + key); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(prefix + key, value); return true; } catch { return false; } };
  const track = Array.from({length: 6}, (_, i) => `station0${i+1}_complete`);
  const completeStation = key => ['true', '1'].includes(read(key));
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  if (!read('hub_intro_seen') && write('hub_intro_seen', '1') && !motion.matches) {
    const hero = document.querySelector('.hero-compact');
    hero.classList.add('first-visit');
    setTimeout(() => hero.classList.remove('first-visit'), 850);
  }

  const help = byId('team-help');
  const defaultHelp = help.textContent;
  const badges = Array.from(document.querySelectorAll('[data-race-station-status]'));
  const progressLabel = byId('race-map-progress');
  const mapInstructions = byId('map-instructions');
  const defaultMapInstructions = mapInstructions.textContent;
  const homeProgress = byId('home-progress');
  const homeLabel = byId('home-progress-label');
  const homeSegments = homeProgress?.querySelectorAll('.home-progress-track i');
  const cards = badges.map(badge => badge.closest('li'));
  const filter = byId('map-filter');
  const filterButton = byId('stations-left');
  const filterStatus = byId('stations-shown');
  let remainingOnly = false;
  const updateFilter = () => {
    const left = cards.filter(card => !card.hasAttribute('data-done')).length;
    filter.hidden = !remainingOnly && document.activeElement !== filterButton && (left === 0 || left === cards.length);
    filterButton.setAttribute('aria-pressed',String(remainingOnly));
    for (const card of cards) card.hidden = remainingOnly && card.hasAttribute('data-done');
    const text = remainingOnly ? (left ? `מוצגות רק התחנות שנותרו (${left}).` : 'אין תחנות שנותרו במכשיר הזה.') : '';
    if (filterStatus.textContent !== text) filterStatus.textContent = text;
  };
  filterButton.addEventListener('click', () => { remainingOnly = !remainingOnly; updateFilter(); });
  filterButton.addEventListener('blur', updateFilter);

  const updateMap = () => {
    const nickname = (read('team_name') || '').trim();
    const started = Number(read('start_time'));
    if (nickname && nickname === read('hub_registered_team') && Number.isFinite(started) && started > 0) {
      const text = document.createElement('bdi');
      text.textContent = nickname;
      help.replaceChildren('נרשמתן בשם ', text, '. המשיכו באותו טלפון ובאותו דפדפן כדי לשמור על ההתקדמות.');
    } else help.textContent = defaultHelp;
    const completed = track.map(completeStation);
    badges.forEach((badge, i) => {
      const done = completed[i];
      badge.textContent = done ? 'הושלמה' : 'טרם הושלמה';
      badge.dataset.state = done ? 'ready' : 'waiting';
      cards[i].toggleAttribute('data-done', done);
    });
    const count = completed.filter(Boolean).length;
    const text = `השלמתן ${count} מתוך ${track.length} תחנות במכשיר הזה.`;
    if (progressLabel.textContent !== text) progressLabel.textContent = text;
    const instructions = count === track.length ? 'מילת הסיום והתעודה מחכות לכן במסך הסיום.' : defaultMapInstructions;
    if (mapInstructions.textContent !== instructions) mapInstructions.textContent = instructions;
    updateFilter();
    if (homeLabel && homeSegments?.length === track.length) {
      homeLabel.textContent = `הושלמו ${count} מתוך ${track.length} במכשיר הזה`;
      homeSegments.forEach((segment, i) => segment.toggleAttribute('data-filled', i < count));
      homeProgress.hidden = false;
    }
  };
  updateMap();
  const replay = byId('finish-again');
  const reopen = byId('reopen-finish');
  const word = byId('finish-word');
  const confetti = byId('finish-confetti');
  const header = byId('finish-title');
  const key = /^nitzanim_v1_station0[1-6]_complete$/;
  let shown = location.hash === '#stations-heading';
  const finished = () => track.every(completeStation);
  const openFinish = () => {
    if (!finished() || finish.open || typeof finish.showModal !== 'function') return;
    shown = true;
    // Assemble the stations' existing letters by printed station number, only when all six are saved.
    word.textContent = String.fromCodePoint(0x05e0, 0x05d9, 0x05e6, 0x05e0, 0x05d9, 0x05dd);
    if (!motion.matches) {
      confetti.replaceChildren(...Array.from({length: 22}, (_, i) => {
        const piece = document.createElement('i');
        piece.style.setProperty('--x', `${(i * 37 + 9) % 100}%`);
        piece.style.setProperty('--turn', `${(i * 41) % 360}deg`);
        piece.style.setProperty('--delay', `${(i % 7) * .09}s`);
        piece.style.setProperty('--color', ['#a5e5ff','#bb9bff','#ff9abc','#ffd480'][i % 4]);
        return piece;
      }));
    }
    finish.showModal();
    header.focus();
  };
  const sync = () => {
    const complete = finished();
    replay.hidden = !complete;
    if (complete && !read('hub_finished_at')) write('hub_finished_at', String(Date.now()));
    if (!complete) {
      if (finish.open) finish.close();
      shown = false;
      return;
    }
    if (!shown && !document.hidden && location.hash !== '#bonus-station-title') openFinish();
  };
  byId('finish-close').addEventListener('click', () => finish.close());
  finish.addEventListener('close', () => {
    word.replaceChildren();
    confetti.replaceChildren();
    if (!replay.hidden) reopen.focus();
  });
  reopen.addEventListener('click', openFinish);
  window.addEventListener('storage', event => {
    if (event.key === null || key.test(event.key) || ['hub_registered_team','team_name','start_time'].some(field => event.key === prefix + field)) {
      updateMap();
      sync();
    }
  });
  window.addEventListener('pageshow', () => { updateMap(); sync(); });
  document.addEventListener('visibilitychange', sync);
  sync();
}

byId('print-qr')?.addEventListener('click', () => window.print());

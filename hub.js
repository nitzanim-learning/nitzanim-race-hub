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

  const registration = byId('team-registration'), form = byId('team-form');
  const input = byId('team-name'), status = byId('team-status'), help = byId('team-help');
  const submit = form.querySelector('button'), start = document.querySelector('.hero .start-race');
  const firstStop = start.getAttribute('href');
  const firstLabel = start.firstChild;
  const name = () => (read('team_name') || '').trim();
  const registered = () => name() && name() === read('hub_registered_team');
  const begun = () => track.some(completeStation);
  const updateRegistration = () => {
    registration.hidden = false;
    const racing = registered(), alreadyBegun = begun();
    form.hidden = Boolean(racing || alreadyBegun);
    start.href = form.hidden ? firstStop : '#team-registration';
    firstLabel.textContent = form.hidden ? 'לתחנה 01: כספת ניצנים ' : 'להרשמה ולזינוק ';
    if (racing) {
      const nickname = document.createElement('bdi');
      nickname.textContent = name();
      help.replaceChildren('נרשמתן בשם ', nickname, '. המשיכו במכשיר ובדפדפן האלה כדי לשמור על ההתקדמות שלכן.');
    } else if (alreadyBegun) {
      help.textContent = 'כבר התחלתן את המרוץ. עברו לתחנה הבאה במכשיר הזה. התוצאות שלכן יופיעו ללא דירוג.';
    } else if (!input.value && name()) input.value = name().slice(0, 40);
  };
  start.addEventListener('click', () => { if (!form.hidden) input.focus({preventScroll:true}); });
  const showStatus = (text, error=false) => {
    status.textContent = text;
    status.classList.toggle('error', error);
  };
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled || registered() || begun()) return;
    const nickname = input.value.normalize('NFC').trim().replace(/\s+/gu, ' ');
    const size = Array.from(nickname).length;
    if (size < 2 || size > 40 || nickname === 'קבוצה' || /[\p{Cc}\p{Cf}]/u.test(nickname)) {
      input.setAttribute('aria-invalid', 'true');
      showStatus('בחרו כינוי ייחודי באורך 2 עד 40 תווים.', true);
      input.focus();
      return;
    }
    input.removeAttribute('aria-invalid');
    if (!write('hub_storage_check','1')) {
      showStatus('הדפדפן לא מאפשר לשמור את הרישום. נסו בדפדפן אחר.', true);
      return;
    }
    submit.disabled = input.readOnly = true;
    showStatus('שומרות את הכינוי…');
    try {
      const {projectUrl, key} = window.raceData || {};
      const endpoint = new URL('rest/v1/race_teams', projectUrl);
      endpoint.searchParams.set('select', 'team_name,started_at');
      const response = await fetch(endpoint, {
        method:'POST', headers:{apikey:key,'Content-Type':'application/json',Prefer:'return=representation'},
        body:JSON.stringify({team_name:nickname}), signal:AbortSignal.timeout(8000)
      });
      if (response.status === 409) {
        input.setAttribute('aria-invalid', 'true');
        showStatus('הכינוי הזה כבר תפוס. נסו כינוי אחר.', true);
        input.focus();
        return;
      }
      if (!response.ok) throw new Error('Unconfirmed registration');
      const [saved] = await response.json();
      const time = Date.parse(saved?.started_at);
      if (saved?.team_name !== nickname || !Number.isFinite(time)) throw new Error('Invalid registration response');
      if (!write('team_name',nickname) || !write('start_time',String(time)) || !write('hub_registered_team',nickname)) {
        showStatus('הכינוי נרשם, אבל לא נשמר במכשיר הזה. פנו למדריכה.', true);
        return;
      }
      showStatus('נרשמתן! לחצו על התחנה שלכן כדי להתחיל.');
      updateRegistration();
      start.focus();
    } catch {
      showStatus('לא קיבלנו אישור רישום. נסו שוב, או התחילו מהקישורים לתחנות בלי דירוג.', true);
    } finally { submit.disabled = input.readOnly = false; }
  });
  input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
  updateRegistration();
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
    // Assemble the stations' existing letters in route order, only when all six are saved.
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
    if (!shown && !document.hidden) openFinish();
  };
  byId('finish-close').addEventListener('click', () => finish.close());
  finish.addEventListener('close', () => {
    word.replaceChildren();
    confetti.replaceChildren();
    if (!replay.hidden) reopen.focus();
  });
  reopen.addEventListener('click', openFinish);
  window.addEventListener('storage', event => {
    if (event.key === null || key.test(event.key) || event.key === prefix + 'hub_registered_team') {
      updateRegistration();
      sync();
    }
  });
  window.addEventListener('pageshow', () => { updateRegistration(); sync(); });
  document.addEventListener('visibilitychange', sync);
  sync();
}

byId('print-qr')?.addEventListener('click', () => window.print());

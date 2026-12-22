'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const summary = byId('board-summary'), list = byId('race-results');
  const connection = byId('connection');
  const setStatus = (state, text) => {
    connection.dataset.state = state;
    connection.textContent = text;
  };
  const stationNames = ["כספת ניצנים", "קליק קבוצתי", "מכבש המניפסטים", "קיר הקולות", "מעגל האמון והקול", "מעבדת Python"];
  const data = window.raceData;
  const clock = new Intl.DateTimeFormat('he-IL',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const fullDate = new Intl.DateTimeFormat('he-IL',{timeZone:'Asia/Jerusalem',dateStyle:'short',timeStyle:'short'});
  const day = new Intl.DateTimeFormat('he-IL',{timeZone:'Asia/Jerusalem',dateStyle:'short'});
  const collator = new Intl.Collator('he',{numeric:true});
  let inFlight, lastUpdated;
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const message = value => { if (summary.textContent !== value) summary.textContent = value; };
  const parseRows = records => {
    const teams = new Map();
    for (const row of records) {
      const station = Number(row.station), time = new Date(row.completed_at);
      if (typeof row.team_name !== 'string' || !Number.isInteger(station) || station < 1 || station > stationNames.length || !row.completed_at || !Number.isFinite(+time)) continue;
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
      card.append(title,el('p',`${stations.size} מתוך ${stationNames.length} הושלמו`,'soft'));
      const rows = el('ul');
      for (const [index, label] of stationNames.entries()) {
        const completedAt = stations.get(index + 1);
        const item = el('li',null,`tone-${index+1}`);
        item.append(el('span',label));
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
    if (inFlight) return;
    if (!data?.projectUrl || !data?.key) {
      setStatus('unavailable','נתוני המרוץ לא זמינים');
      message('הקישורים לתחנות זמינים גם בלי הלוח. התקדמות קבוצות עדיין לא זמינה כאן.');
      return;
    }
    const controller = new AbortController();
    inFlight = controller;
    byId('refresh').disabled = true;
    if (!lastUpdated) message('טוענת את מצב המרוץ…');
    const timer = setTimeout(() => controller.abort(),10000);
    try {
      const entries = await fetchRows(controller.signal);
      const count = draw(entries);
      lastUpdated = new Date();
      setStatus('online','מתעדכן אוטומטית');
      message((count ? `קבוצות שדיווחו: ${count}.` : 'עדיין לא התקבלו דיווחי סיום.') + ` עדכון אחרון: ${clock.format(lastUpdated)}.`);
    } catch {
      setStatus('unavailable','אין עדכון כרגע');
      const last = lastUpdated ? `מוצג העדכון של ${clock.format(lastUpdated)}.` : '';
      message(`לא התקבל עדכון מהשרת. ${last} הלוח ינסה שוב.`);
    } finally {
      clearTimeout(timer);
      inFlight = null;
      byId('refresh').disabled = false;
    }
  };
  byId('refresh').addEventListener('click', refresh);
  window.addEventListener('online', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (!document.hidden) refresh(); }, 15000);
  refresh();
})();

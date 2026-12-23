'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const summary = byId('board-summary'), list = byId('race-results'), table = byId('race-table');
  const connection = byId('connection'), data = window.raceData;
  const labels = ['כספת ניצנים','קליק קבוצתי','מעבדת הפתרונות','מערכת הקולות','מעגל האמון והקול','מעבדת Python'];
  const locale = 'he-IL', tz = {timeZone:'Asia/Jerusalem'};
  const clock = new Intl.DateTimeFormat(locale,{...tz,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const day = new Intl.DateTimeFormat(locale,{...tz,dateStyle:'short'});
  const collator = new Intl.Collator('he',{numeric:true});
  let inFlight = false, lastUpdated;
  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const setStatus = (state, text) => { connection.dataset.state = state; connection.textContent = text; };
  const message = value => { if (summary.textContent !== value) summary.textContent = value; };
  const summarize = (registrations, reports) => {
    const signed = new Map(), historic = new Map();
    for (const row of registrations) {
      const time = Date.parse(row.started_at);
      if (typeof row.team_name !== 'string' || !row.team_name || !Number.isFinite(time)) continue;
      signed.set(row.team_name,{name:row.team_name,start:time,stations:new Map()});
    }
    for (const row of reports) {
      const station = Number(row.station), time = Date.parse(row.completed_at);
      if (typeof row.team_name !== 'string' || !Number.isInteger(station) || station < 1 || station > labels.length || !Number.isFinite(time)) continue;
      const name = row.team_name.trim() || 'קבוצה';
      const active = signed.get(name);
      if (!(active && time >= active.start) && !historic.has(name)) historic.set(name,{name,stations:new Map()});
      const {stations} = active && time >= active.start ? active : historic.get(name);
      if (!stations.has(station) || time < stations.get(station)) stations.set(station,time);
    }
    const teams = [...signed.values(),...historic.values()];
    for (const t of teams) {
      t.elapsed = t.start !== undefined && t.stations.size === labels.length ? Math.floor((Math.max(...t.stations.values())-t.start)/1000) : null;
      t.group = t.elapsed !== null ? 0 : t.start !== undefined ? 1 : 2;
    }
    return teams.sort((a,b) => a.group-b.group || (a.elapsed ?? 0)-(b.elapsed ?? 0) || b.stations.size-a.stations.size || collator.compare(a.name,b.name));
  };
  const toDuration = seconds => {
    const parts = [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60];
    return parts.map(v => String(v).padStart(2,'0')).join(':');
  };
  const cell = (label, value, className='') => {
    const node = el('td');
    node.setAttribute('role','cell');
    node.className = className;
    const caption = el('span',label);
    caption.className = 'cell-label';
    caption.setAttribute('aria-hidden','true');
    node.append(caption,value);
    return node;
  };
  const draw = (registrations, reports) => {
    const teams = summarize(registrations,reports), fragment = document.createDocumentFragment();
    const today = day.format(new Date());
    let rank = 0, prior = -1;
    teams.forEach(({name, group, stations, elapsed}, i) => {
      const row = el('tr');
      row.setAttribute('role','row');
      let label = group === 2 ? 'ללא דירוג' : 'במרוץ';
      if (group === 0) {
        if (elapsed !== prior) rank = i+1;
        label = String(rank);
        prior = elapsed;
      }
      const standing = cell('דירוג',el('bdi',label),'rank');
      if (group === 0 && rank === 1) standing.dataset.first = 'true';
      const title = el('th');
      title.scope = 'row';
      title.setAttribute('role','rowheader');
      title.append(el('bdi',name));
      row.append(standing,title,cell('הושלמו',el('bdi',`${stations.size} / ${labels.length}`),'count'),
        cell('זמן כולל',el('bdi',elapsed === null ? 'טרם נקבע' : toDuration(elapsed)),'elapsed'));
      labels.forEach((station, index) => {
        const time = stations.get(index+1);
        const stamp = time === undefined ? el('span','טרם דווח') : el('time',clock.format(time));
        const c = cell(`${String(index+1).padStart(2,'0')} · ${station}`,stamp);
        if (time !== undefined) {
          stamp.dateTime = new Date(time).toISOString();
          const date = day.format(time);
          stamp.title = `${date} ${clock.format(time)}`;
          if (date !== today) c.append(el('small',date));
        }
        row.append(c);
      });
      fragment.append(row);
    });
    list.replaceChildren(fragment);
    table.hidden = !teams.length;
    return teams.length;
  };
  const fetchRows = async (signal, resource, select, field) => {
    const entries = [];
    let cursor = null;
    for (let page=0; page<25; page++) {
      const search = new URL(`rest/v1/${resource}`, data.projectUrl);
      search.search = new URLSearchParams({select,order:`${field}.asc`,limit:'500'});
      if (cursor !== null) search.searchParams.set(field,`gt.${cursor}`);
      const response = await fetch(search,{headers:{apikey:data.key},cache:'no-store',signal});
      if (!response.ok) throw new Error('Data unavailable');
      const result = await response.json();
      if (!Array.isArray(result)) throw new Error('Invalid data');
      entries.push(...result);
      if (result.length < 500) return entries;
      const next = result.at(-1)?.[field];
      if (next == null || cursor === next) throw new Error('Invalid cursor');
      cursor = next;
    }
    throw new Error('Incomplete result');
  };
  const refresh = async () => {
    if (inFlight) return;
    if (!data?.projectUrl || !data?.key) {
      setStatus('unavailable','נתוני המרוץ לא זמינים');
      message('לא הצלחנו לטעון את הדירוג.');
      return;
    }
    const controller = new AbortController();
    inFlight = byId('refresh').disabled = true;
    if (!lastUpdated) message('טוענת את מצב המרוץ…');
    const timer = setTimeout(() => controller.abort(),10000);
    try {
      const [registrations,reports] = await Promise.all([
        fetchRows(controller.signal,'race_teams','team_name,started_at','team_name'),
        fetchRows(controller.signal,'race_progress','id,team_name,station,completed_at','id')
      ]);
      const count = draw(registrations,reports);
      lastUpdated = new Date();
      setStatus('online','מתעדכן אוטומטית');
      message((count ? `שורות בלוח: ${count}.` : 'עדיין אין קבוצות רשומות או דיווחי סיום.') + ` עדכון אחרון: ${clock.format(lastUpdated)}.`);
    } catch {
      controller.abort();
      setStatus('unavailable','אין עדכון כרגע');
      const last = lastUpdated ? ` מוצג העדכון של ${clock.format(lastUpdated)}.` : '';
      message(`לא התקבל עדכון מהשרת.${last} הלוח ינסה שוב.`);
    } finally {
      clearTimeout(timer);
      inFlight = byId('refresh').disabled = false;
    }
  };
  byId('refresh').addEventListener('click',refresh);
  window.addEventListener('online',refresh);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) refresh(); });
  setInterval(() => { if (!document.hidden) refresh(); },15000);
  refresh();
})();

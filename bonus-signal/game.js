import { configured, rpc, subscribe } from './transport.js';
const app = document.querySelector('#app');
const announce = document.querySelector('#announce');
const connection = document.querySelector('#connection');
const query = new URL(location.href);
const cleanCode = (value) => String(value || '').toUpperCase().replace(/[^ACDEFHJKMNPRTUVWXY3479]/g,'').slice(0,5);
const invite = cleanCode(query.searchParams.get('room'));
const store = {
  get(key){ try { return sessionStorage.getItem(`nitz-signal:${key}`); } catch { return ''; } },
  set(key,value){ try { if (value) sessionStorage.setItem(`nitz-signal:${key}`,value); else sessionStorage.removeItem(`nitz-signal:${key}`); } catch { /* play continues in memory */ } }
};
const uid = () => globalThis.crypto?.randomUUID?.();
let token = store.get('token') || uid();
store.set('token',token);
let room = null, codeInput = invite, relaxed = false, pending = false, querying = false, rerun = false;
let reason = '', feedback = '', lastKey = null, clockBase = null, socketLive = false, networkOkay = null;
let gesture = null, skipPointerClick = false, lockPull = null, skipLockClick = false, lockPending = false;
let soloRun = 0, soloSymbols = [], soloCatch = 0, teamSignal = null, roomCatch = false;
let topic = '', roomGeneration = 0, stop = null, lastVersion = '', pendingRefresh = 0, socketRequest = 0, lastRead = 0;
const G = [
  ['ירח','#d7c1ff','<path d="M19 3a9 9 0 1 0 10 13A9 9 0 0 1 19 3Z"/>'],
  ['כוכב','#ffdd9e','<path d="m16 2 3.6 9.8 10.4.4-8.2 6.5 2.8 10-8.6-5.7-8.6 5.7 2.8-10L2 12.2l10.4-.4Z"/>'],
  ['ברק','#aaffdd','<path d="M18 2 5 18h10l-1 12 13-17H17z"/>'],
  ['גל','#a9dcff','<path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" d="M3 12q4 5 8 0t8 0t10 0M3 21q4 5 8 0t8 0t10 0"/>'],
  ['עלה','#d4f3a2','<path d="M26 4C7 3 3 11 8 21c7 7 21 2 18-17Z"/><path d="M5 27 20 12" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>'],
  ['יהלום','#ffc2d6','<path d="m16 2 12 14-12 14L4 16Z"/>']
];
const STAGES = ['איתות ראשון','ממסר קצה','מסלול ירחי','חיבור לרשת'];
const errors = {
  code:'הקוד צריך לכלול 5 אותיות באנגלית או ספרות. אפשר גם להדביק אותו.',
  missing:'החדר לא נמצא, או שתוקפו פג. בדקי את הקוד או פתחי חדר חדש.',
  full:'בחדר הזה כבר יש שש שחקניות. פתחו חדר נוסף למשחק נפרד.',
  in_play:'המשחק כבר התחיל. בקשי ממנהלת החדר להחזיר את הקבוצה לחדר ההמתנה כדי לצרף אותך.',
  seat:'המקום שלך כבר לא זמין בחדר. אם החדר פתוח, אפשר להצטרף שוב.',
  few:'כדי להתחיל, צריכות להיות לפחות שתי שחקניות בחדר.',
  host:'רק מי שפתחה את החדר יכולה לבצע את הפעולה הזאת.',
  network:'לא קיבלנו תשובה מהשרת. בדקי את החיבור ונסי שוב.',
  disabled:'המשחק עוד לא חובר לשרת חדרים. בינתיים אי אפשר לפתוח חדר או להצטרף.',
  busy:'לא הצלחנו לפתוח חדר כרגע. נסי שוב בעוד רגע.'
};
const glyph = id => `<svg class="glyph" aria-hidden="true" viewBox="0 0 32 32" fill="currentColor">${G[id][2]}</svg>`;
function node(id){ return document.getElementById(id); }
function button(label,action,kind='',opts=''){ return `<button class="control ${kind}" type="button" data-action="${action}" ${opts}>${label}</button>`; }
function setStatus(){
  const state = !room?.solo&&networkOkay===false ? 'offline' : room && socketLive ? 'live' : 'neutral';
  connection.dataset.status=state;
  connection.lastElementChild.textContent = state==='offline' ? 'מתחברות מחדש' : state==='live' ? 'חדר חי' : room?.solo ? 'משחק לבד' : room ? 'חדר משותף' : 'משימת בונוס';
}
function home(){
  return `<div class="stack">
    <section class="hero" aria-labelledby="screen-title">
      <div class="art"><span class="art-tag" aria-hidden="true">NITZANIM / SIGNAL CONTROL</span></div>
      <div class="hero-copy"><div class="eyebrow">משימת בונוס / לבד או בקבוצה</div>
        <h1 id="screen-title" tabindex="-1">מבצע אות</h1><p>רשת השידור נקטעה. לכל אחת יש חלק מהפתרון. חברו את האותות והחזירו את הרשת לפעולה.</p>
      </div>
    </section>
    <div class="stack home-columns">
      <section class="panel home-controls" aria-label="פתיחה והצטרפות למשחק">
        <div class="play-options">${button('פתיחת חדר חדש','create','','id="create"')}${button('משחק לבד','solo-start','secondary','id="solo-start"')}</div>
        <label class="relaxed"><input id="relaxed" type="checkbox" ${relaxed ? 'checked' : ''}> לשחק בלי אתגר זמן</label>
        <hr class="rule">
        <form class="home-form" id="join-form"><label for="code-input">כבר יש לכן חדר?</label><input id="code-input" class="code-input" dir="ltr" value="${codeInput}" placeholder="הקלידי קוד חדר" maxlength="8" spellcheck="false" autocapitalize="characters" autocomplete="off" required><button type="submit" class="control secondary" id="join">הצטרפות</button></form>
        <p class="error" id="error" hidden></p>
      </section>
      <section class="brief demo" aria-labelledby="demo-title"><div class="eyebrow">אימון מהיר · בלי חדר</div><h2 id="demo-title">נסי להעביר אות</h2>
        <div class="demo-board"><button class="demo-chip" id="demo-chip" type="button" aria-describedby="demo-tip" aria-label="שליחת ברק באימון">${glyph(2)}</button><span class="demo-arrow" aria-hidden="true">←</span><div class="demo-gate" id="demo-gate" aria-hidden="true"><span>✦</span></div></div>
        <p class="demo-tip" id="demo-tip">גררי את הברק למשדר או הקישי עליו.</p><p class="demo-result" id="demo-result" role="status"></p><p class="demo-team">בחדר כולן מקבלות סמל להעביר לחברה.</p>
      </section>
    </div>
  </div>`;
}
function lobby(s){
  const n=s.players.length;
  return `<div class="stack"><section class="panel stack">
    <div class="room-head"><div><div class="eyebrow">מבצע אות / חדר המתנה</div><h1 id="screen-title" tabindex="-1">הקבוצה מתאספת</h1><p>את מספר ${s.me}. כל שחקנית משתמשת בטלפון משלה.</p></div></div>
    <div class="lobby-bracket"><div class="room-code" aria-label="קוד החדר: ${s.code}">${s.code}</div><div class="actions">${button('העתקת קוד','copy','secondary small','id="copy"')}${button('שיתוף קישור','share','secondary small','id="share"')}</div></div>
    <div><h2>בחדר עכשיו: ${n} מתוך 6</h2>${crew(s,true)}</div>
    ${s.host ? `${button('מתחילות באימון','start','','id="start"'+(n<2?' disabled':''))}<p>${n<2 ? 'מחכות לעוד שחקנית אחת לפחות.' : 'כדאי לחכות עד שכולן יופיעו כאן. אחרי ההתחלה אי אפשר להצטרף.'}</p>` : '<p>מחכות שמי שפתחה את החדר תתחיל את האימון.</p>'}
    <p class="error" id="error" hidden></p>
    ${button(s.host?'חזרה למסך הבית':'יציאה מהחדר','leave','quiet small','id="leave"')}
    </section><section class="brief"><div class="eyebrow">לפני שמתחילות</div><p>שבו קרוב כדי שתוכלו להראות זו לזו את המסך או למסור את האיתות בקול. אין צורך בשמות, בהרשמה או בהפעלת מיקרופון.</p></section></div>`;
}
function crew(s,lobby=false){
  return `<ul class="crew-list">${s.players.map(p=>`<li data-me="${p.idx===s.me}"><strong>${p.idx===s.me?'את · ':''}מס׳ ${p.idx}</strong>${lobby ? (s.host&&p.idx!==s.me?`<button class="control quiet small" data-action="remove" data-value="${p.idx}" id="remove${p.idx}" type="button" aria-label="הסרת שחקנית מספר ${p.idx}">הסרה</button>`:'') : `<small>${p.locked?'נעולה':`${p.step}/${s.slots}`}</small><div class="pips" data-done="${p.step===s.slots}" aria-hidden="true">${'●'.repeat(p.step)}${'○'.repeat(s.slots-p.step)}</div>`}</li>`).join('')}</ul>`;
}
function radar(s){
  const complete=s.players.reduce((a,p)=>a+p.step+(p.locked?1:0),0), goal=s.players.length*(s.slots+(s.stage===3?1:0));
  return `<section class="station"><div class="station-top"><span class="pill" id="stage-pill">${s.stage===0?'אימון':`סבב ${s.stage} מתוך 3`}</span>${s.solo?'':'<span class="pill team-signal" id="team-signal" hidden></span>'}<span class="pill" id="clock">${s.deadline?'':'בלי שעון'}</span></div><div class="beacons">${STAGES.map((label,i)=>`<div class="beacon" data-lit="${i<s.stage || (i===s.stage&&s.phase!=='play')}" data-current="${i===s.stage}"><b aria-hidden="true">${i===0?'◎':i}</b><span>${i===0?'אימון':`סבב ${i}`}</span></div>`).join('')}</div><progress max="${goal}" value="${complete}" aria-label="${s.solo?'התקדמות במשחק':'התקדמות הקבוצה'}"></progress></section>`;
}
function board(s){
  const clue = s.solo ? (s.clue===null ? '' : `<div class="handoff-top"><span class="eyebrow">האות הבא שלך</span><span class="handoff-step" dir="ltr">${s.step+1}/${s.slots}</span></div><div class="clue-badge" style="--symbol:${G[s.clue][1]}">${glyph(s.clue)}<b>${G[s.clue][0]}</b></div>`) : s.clue === null ? `<div class="handoff-done"><span aria-hidden="true">✓</span><h2>שחקנית ${s.clueFor} סיימה</h2></div>` : `<div class="handoff-top"><span class="eyebrow">הראי לה את האות</span><span class="handoff-step" dir="ltr">${s.players.find(p=>p.idx===s.clueFor).step+1}/${s.slots}</span></div><div class="handoff-route"><div class="clue-badge" style="--symbol:${G[s.clue][1]}">${glyph(s.clue)}<b>${G[s.clue][0]}</b></div><div class="handoff-link" aria-hidden="true"><svg viewBox="0 0 56 20" focusable="false"><path d="M53 10H8m7-7-7 7 7 7"/></svg><span></span></div><div class="handoff-seat"><span class="handoff-number" aria-hidden="true">${s.clueFor}</span><h2>לשחקנית ${s.clueFor}</h2></div></div>`;
  let pad;
  if (s.step<s.slots) pad = `<h2>האיתות שלך · ${s.step+1}/${s.slots}</h2><div class="receiver" id="receiver" aria-hidden="true"><div class="receiver-grid"></div><div class="portal"><span></span><span></span><b>✦</b></div><div class="receiver-label">גררי לכאן את הסמל שלך</div></div><div class="key-grid">${G.map(([label,c],i)=>`<button id="key${i}" class="key" type="button" data-action="pick" data-value="${i}" style="--symbol:${c}">${glyph(i)}<b>${label}</b></button>`).join('')}</div><div class="feedback" id="feedback" aria-hidden="true"></div><p class="tap-hint">אפשר גם להקיש על הסמל.</p>`;
  else if (s.stage===3&&!s.locked) pad=`<h2>האות שלך מוכן</h2><p>${s.solo?'נעלי את החיבור כדי להדליק את הרשת.':'נעלי את החיבור שלך. הרשת תידלק כשכולן יינעלו.'}</p><button class="power-switch" id="lock" type="button" data-action="lock" aria-label="נעילת החיבור" aria-describedby="power-tip"><span class="power-target" aria-hidden="true">✦</span><span class="power-guide" aria-hidden="true">←</span><span class="power-thumb" aria-hidden="true">${glyph(2)}</span></button><p class="power-tip" id="power-tip">משכי את המתג שמאלה או הקישי עליו.</p>`;
  else pad=`<h2>${s.locked?'החיבור נעול':'הממסר שלך מוכן'}</h2><p>העבירי את האיתות למי שעדיין משחקת. עוברים שלב כשכולן מסיימות.</p>`;
  return `<div class="stack flight-screen"><div class="room-head"><div><div class="eyebrow">מבצע אות / ${s.solo?'משחק לבד':`את שחקנית ${s.me}`}</div><h1 id="screen-title" tabindex="-1">${STAGES[s.stage]}</h1></div></div>
    ${radar(s)}
    <div class="board">${clue?`<section class="clue${s.solo?' solo-clue':''}" aria-label="${s.solo?'האות הבא שלך':'האיתות שאת מעבירה'}">${clue}</section>`:''}<section class="pad" aria-label="האיתות שלך">${pad}</section></div>
    ${s.solo?'':`<section class="crew"><h2>מצב הקבוצה</h2>${crew(s)}</section>`}<p class="error" id="error" hidden></p>
    ${s.solo?button('יציאה ממשחק לבד','solo-exit','quiet small','id="solo-exit"'):s.host?'<details class="brief"><summary>ניהול החדר</summary><p>אם טלפון התנתק, פתחו שוב את העמוד באותה לשונית. אם הוא לא חוזר, אפשר להתחיל מחדש ולהסיר אותו בחדר ההמתנה.</p>'+button('חזרה לחדר ההמתנה','reset','quiet','id="reset"')+'</details>':''}
    </div>`;
}
function restoredNetwork(s){
  const positions=s.players.map((p,i)=>{
    const angle=(i+.5-s.players.length/2)*2*Math.PI/s.players.length;
    return {p,x:(160+108*Math.sin(angle)).toFixed(1),y:(92-60*Math.cos(angle)).toFixed(1),i};
  });
  return `<div class="restored-art" aria-hidden="true"><svg class="restored-map" viewBox="0 0 320 184" focusable="false">
    <ellipse class="restored-orbit" cx="160" cy="92" rx="108" ry="60"/>
    <ellipse class="restored-orbit inner-orbit" cx="160" cy="92" rx="77" ry="43"/>
    ${positions.map(({x,y,i})=>`<path class="restored-track" d="M${x} ${y}L160 92"/><path class="restored-ray" pathLength="1" style="--delay:${i*75}ms" d="M${x} ${y}L160 92"/>`).join('')}
    <circle class="restored-wave" cx="160" cy="92" r="36"/>
    <circle class="restored-core" cx="160" cy="92" r="24"/>
    <path class="restored-bolt" d="m162 75-13 20h10l-2 14 15-22h-11z"/>
    ${positions.map(({p,x,y,i})=>`<g class="restored-seat" data-you="${p.idx===s.me}" style="--delay:${i*75}ms" transform="translate(${x} ${y})"><circle class="restored-halo" r="17"/><circle class="restored-disc" r="12"/><text y=".5" text-anchor="middle" dominant-baseline="central">${p.idx}</text></g>`).join('')}
    </svg></div>`;
}
function clearedRelay(stage){
  const points=[[257,66],[191,44],[125,81],[59,55]];
  const tracks=['M257 66H229L208 44H191','M191 44H165L140 81H125','M125 81H97L79 55H59'];
  return `<div class="cleared-art" aria-hidden="true"><svg class="cleared-map" viewBox="0 0 320 122" focusable="false">
    ${tracks.map((d,i)=>`<path class="cleared-track" d="${d}"/>${i<=stage?`<path class="cleared-ray" data-new="${i===stage}" pathLength="1" d="${d}"/>`:''}`).join('')}
    ${points.map(([x,y],i)=>`<g class="cleared-node" data-lit="${i<=stage+1}" data-new="${i===stage+1}" transform="translate(${x} ${y})"><circle class="cleared-ring" r="19"/><circle class="cleared-disc" r="12"/>${i===0?'<path class="cleared-mark" d="m0-6 6 6-6 6-6-6z"/>':i<=stage+1?'<path class="cleared-mark" d="m-5 0 3 3 6-7"/>':'<circle class="cleared-dot" r="2.5"/>'}</g>`).join('')}
    </svg></div>`;
}
function debrief(s){
  const won=s.phase==='win';
  const medals='✦'.repeat(s.medals)+'◇'.repeat(3-s.medals);
  return `<div class="stack"><section class="hero">${won?restoredNetwork(s):clearedRelay(s.stage)}<div class="hero-copy debrief"><div class="eyebrow">${won?'מבצע אות / משימה הושלמה':s.stage===0?'האימון הושלם':`סבב ${s.stage} מתוך 3 הושלם`}</div><h1 id="screen-title" tabindex="-1">${won?'הרשת חזרה!':'האות התקבל!'}</h1><p>${s.solo?(won?'העברת את כל האותות והחזרת את הרשת לפעולה.':'העברת את כל האותות בסבב הזה.'):won?'כל אחת העבירה את האות שלה. ביחד חיברתן את הרשת.':s.stage===0?'עכשיו כשהכרתן את הלוח, מתחילות במשימה.':'כולן העבירו את האיתות. בסבב הבא תצטרכו להעביר רצף ארוך יותר.'}</p>${won&&s.timed?`<div class="prize" aria-hidden="true">${medals}</div><p>אותות בזמן: ${s.medals} מתוך 3. המשימה הושלמה בכל מקרה!</p>`:''}</div></section>
    <section class="panel stack">${s.host?button(won?(s.solo?'משחק נוסף לבד':'משחק נוסף, באותו החדר'):'מעבר לסבב הבא',won?'again':'next','','id="advance"'):won?'<p>כדי לשחק שוב עם אותה הקבוצה, חכי שמנהלת החדר תפתח משחק נוסף.</p>':'<p>מחכות שמנהלת החדר תעביר את כולן לסבב הבא.</p>'}<p class="error" id="error" hidden></p>${won?'<a class="control secondary" href="../index.html#stations-heading">חזרה למפת המרוץ</a>':''}${s.solo?button('יציאה ממשחק לבד','solo-exit','quiet small','id="solo-exit"'):''}</section></div>`;
}
function titleKey(s){ return s?`${s.phase}/${s.stage}`:'home'; }
let paintedKey = '', freshClueKey = '';
function clueKey(s){ return s?.phase==='play'&&s.clue!==null?`${s.code}/${s.run}/${s.stage}/${s.clueFor}/${s.players.find(p=>p.idx===s.clueFor)?.step}/${s.clue}`:''; }
function paint(force=false){
  const version=room?`${room.code}/${room.rev}/${room.phase}/${room.stage}/${room.me}/${room.step}/${room.clue}`:'home';
  if((force||version!==lastVersion)&&!gesture&&!lockPull&&!roomCatch){
    const focusId=document.activeElement?.id, key=titleKey(room), first=paintedKey==='';
    app.innerHTML=!room?home():room.phase==='lobby'?lobby(room):room.phase==='play'?board(room):debrief(room);
    for(const target of app.querySelectorAll('.art,.station')) target.prepend(document.querySelector('#art').content.cloneNode(true));
    if(node('code-input')) node('code-input').addEventListener('input',e=>{ codeInput=cleanCode(e.target.value); e.target.value=codeInput; });
    if(node('relaxed')) node('relaxed').addEventListener('change',e=>{ relaxed=e.target.checked; });
    if(!first && paintedKey!==key){ node('screen-title').focus({preventScroll:true}); window.scrollTo(0,0); }
    else if(focusId) node(focusId)?.focus({preventScroll:true});
    const clueCard=app.querySelector('.clue');
    if(clueCard&&freshClueKey&&freshClueKey===clueKey(room))clueCard.dataset.fresh='true';
    freshClueKey='';
    paintedKey=key;
    lastVersion=version;
    app.setAttribute('aria-busy','false');
  }
  const error=node('error');
  if(error){ error.hidden=!reason;error.textContent=reason; }
  const output=node('feedback');
  if(output){ output.textContent=feedback; output.classList.toggle('good',feedback==='האות נקלט!'); }
  for(const key of app.querySelectorAll('.key')){
    if(Number(key.dataset.value)===lastKey&&feedback) key.dataset.state=feedback==='האות נקלט!'?'correct':'wrong';
    else delete key.dataset.state;
  }
  for(const el of app.querySelectorAll('[data-action], #join')){
    const action=el.dataset.action;
    el.disabled=action==='start'&&room.players.length<2 || (room?.solo&&soloCatch!==0&&action==='pick') || pending || (!room?.solo&&action!=='solo-start'&&(!token||(!configured&&['create',undefined].includes(action))));
  }
  const power=node('lock');
  if(power){
    if(lockPending)power.dataset.committing='true';else delete power.dataset.committing;
    node('power-tip').textContent=lockPending?'בודקות שהחיבור נקלט…':'משכי את המתג שמאלה או הקישי עליו.';
  }
  if(node('receiver')&&feedback) node('receiver').dataset.response=feedback==='האות נקלט!'?'correct':'wrong';
  else if(node('receiver')) delete node('receiver').dataset.response;
  setStatus(); tick();
}
function tick(){
  if(roomCatch)return;
  const el=node('clock'); if(!el||!room) return;
  const remaining=room.deadline?Math.ceil((Date.parse(room.deadline)-(clockBase?.server+(performance.now()-clockBase?.local)))/1000):null;
  const value=remaining===null?'בלי שעון':remaining>0?`${remaining} שנ׳ לאתגר הזמן`:'אפשר להמשיך גם בלי שעון';
  if(el.textContent!==value) el.textContent=value;
  const activity=node('team-signal');if(!activity)return;
  const show=teamSignal&&room.code===teamSignal.code&&room.run===teamSignal.run&&room.stage===teamSignal.stage&&performance.now()<teamSignal.until;
  activity.hidden=!show;node('stage-pill').hidden=!!show;
  if(show&&activity.dataset.revision!==String(teamSignal.rev)){
    const ripple=document.createElement('span');
    ripple.textContent=teamSignal.label;activity.replaceChildren(ripple);
    activity.dataset.revision=teamSignal.rev;
  }
}
let lastAnnouncement=0;
function say(value){
  const event=++lastAnnouncement;
  announce.textContent='';
  requestAnimationFrame(()=>{ if(event===lastAnnouncement) announce.textContent=value; });
}
function setupSocket(next){
  if(topic===next) return;
  topic=next; stop?.();stop=null;socketLive=false;
  const req=++socketRequest;
  if(!topic) return;
  subscribe(topic,()=>{ if(req===socketRequest) scheduleRead(); },(live)=>{
    if(req!==socketRequest)return; socketLive=live;setStatus();if(live)scheduleRead();
  }).then(close=>{ if(req===socketRequest)stop=close; else close(); })
    .catch(()=>{ if(req===socketRequest){ socketLive=false;setStatus(); } });
}
function changed(s){
  if(room?.code===s.code&&s.rev<room.rev) return false;
  if(gesture&&(s.run!==room?.run||s.stage!==room?.stage||s.phase!==room?.phase||s.step!==room?.step)) dropGesture();
  if(lockPull&&(s.run!==room?.run||s.phase!=='play'||s.stage!==3||s.locked))dropLockPull();
  const old=room;
  if(old?.run!==s.run||old?.stage!==s.stage){feedback='';lastKey=null;}
  const newClue=old?.phase==='play'&&s.phase==='play'&&s.clue!==null&&(old.clue!==s.clue||old.players.find(p=>p.idx===s.clueFor)?.step!==s.players.find(p=>p.idx===s.clueFor)?.step);
  const sameRound=old?.code===s.code&&old.run===s.run&&old.phase==='play'&&s.phase==='play'&&old.stage===s.stage;
  const prior=sameRound?new Map(old.players.map(p=>[p.idx,p])):null;
  const grew=prior&&s.players.some(p=>p.step>(prior.get(p.idx)?.step??0)||(p.locked&&!prior.get(p.idx)?.locked));
  if(!sameRound)teamSignal=null;
  else{
    const peers=s.players.filter(p=>p.idx!==s.me&&p.step>(prior.get(p.idx)?.step??0));
    if(peers.length)teamSignal={code:s.code,run:s.run,stage:s.stage,rev:s.rev,until:performance.now()+1800,
      label:peers.length===1?`✦ אות משחקנית ${peers[0].idx}`:'✦ אותות מהקבוצה'};
  }
  if(newClue) say(`איתות לשחקנית ${s.clueFor}: ${G[s.clue][0]}`);
  if(clueKey(s)!==clueKey(old))freshClueKey=clueKey(s);
  room=s;clockBase={server:Date.parse(s.serverTime),local:performance.now()};
  store.set('room',room.code);setupSocket(room.topic);paint();
  const radarCard=app.querySelector('.station');
  if(grew&&radarCard)radarCard.dataset.gain='true';
  return true;
}
function leaveLocal(){ if(lockPull)dropLockPull();room=null;teamSignal=null; roomGeneration++;store.set('room',''); lastVersion=''; setupSocket(''); networkOkay=null; paint(); }
async function call(action,opts={}){
  return rpc({p_action:action,p_token:token,p_code:opts.code||room?.code||null,p_rev:opts.rev??null,p_symbol:opts.symbol??null,p_timed:!relaxed,p_run:room?.run||null});
}
function scheduleRead(){
  if(pendingRefresh) return;
  pendingRefresh=setTimeout(()=>{pendingRefresh=0;void read();},100);
}
async function read(code=room?.code){
  if(room?.solo||!code||!token||!configured) return;
  if(querying||pending){ rerun=true;return; }
  querying=true;lastRead=Date.now();
  const gen=roomGeneration;
  try{
    const s=await call('read',{code});if(gen!==roomGeneration)return;
    networkOkay=true;
    if(s.error){ reason=errors[s.error]||errors.network; codeInput=code;leaveLocal();say(reason); }
    else changed(s);
  }catch{ if(gen===roomGeneration){ networkOkay=false;if(!room){ reason=errors.network;paint(); }else setStatus(); } }
  finally{ querying=false;if(rerun){rerun=false;scheduleRead();} }
}
// Solo uses the same board and controls. No room code, token, or network state is needed.
function renderSolo(s,stamp){
  const next={...s,serverTime:new Date(stamp).toISOString(),players:[{idx:1,step:s.step,locked:s.locked}],
    clue:s.phase==='play'&&s.step<s.slots?soloSymbols[s.step]:null};
  if(clueKey(next)!==clueKey(room))freshClueKey=clueKey(next);
  room=next;clockBase={server:stamp,local:performance.now()};paint();
}
function soloStage(stage,timed,run,medals=0){
  const stamp=Date.now(),slots=Math.max(1,stage);
  soloSymbols=Array.from({length:slots},()=>Math.floor(Math.random()*G.length));
  feedback='';lastKey=null;
  renderSolo({solo:true,code:'solo',run,rev:0,phase:'play',stage,step:0,slots,medals,timed,
    me:1,host:true,locked:false,clueFor:1,deadline:stage&&timed?new Date(stamp+(30+stage*15)*1000).toISOString():null},stamp);
}
function playSolo(action,{symbol,rev}={}){
  if(action==='solo-start'&&!room&&!pending){
    roomGeneration++; setupSocket(''); reason=''; networkOkay=null;
    soloStage(0,!relaxed,++soloRun); return;
  }
  if(!room?.solo) return;
  if(action==='solo-exit'){clearTimeout(soloCatch);soloCatch=0;feedback='';lastKey=null;leaveLocal();return;}
  if(soloCatch)return;
  if(action==='again'&&room.phase==='win'){soloStage(0,room.timed,++soloRun);return;}
  if(action==='next'&&room.phase==='clear'){soloStage(room.stage+1,room.timed,room.run,room.medals);return;}
  if(room.phase!=='play') return;
  const stamp=Date.now(),s={...room};
  if(action==='pick'&&s.step<s.slots&&rev===s.stage*10+s.step){
    lastKey=symbol;
    if(symbol!==s.clue){feedback='זה לא האות. בדקי את הסמל שמופיע למעלה.';say(feedback);paint();return;}
    feedback='האות נקלט!';s.step++;s.rev++;
  }else if(action==='lock'&&s.stage===3&&s.step===s.slots&&!s.locked){
    s.locked=true;s.rev++;
  }else return;
  if(s.step===s.slots&&(s.stage<3||s.locked)){
    s.phase=s.stage===3?'win':'clear';
    if(s.stage>0&&(!s.deadline||stamp<=Date.parse(s.deadline)))s.medals++;
  }
  const label=s.phase==='play'&&s.step<s.slots?` האות הבא: ${G[soloSymbols[s.step]][0]}`:'';
  say(`${feedback}${label}`);
  const finish=()=>{
    renderSolo(s,Date.now());
    const dial=app.querySelector('.station');if(dial)dial.dataset.gain='true';
  };
  if(action==='pick'&&s.step===s.slots&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    // Leave the actual receiver on screen long enough to show the last catch.
    const playing=room;
    lightCatch(node('receiver'),symbol,'soloCaught',s.step);
    soloCatch=setTimeout(()=>{soloCatch=0;if(room===playing)finish();},360);
    paint();
  }else finish();
}
function lightCatch(receiver,symbol,marker,value){
  receiver.querySelector('.portal b').innerHTML=glyph(symbol);
  receiver.style.setProperty('--caught-symbol',G[symbol][1]);
  receiver.dataset[marker]='true';
  const bar=app.querySelector('.station progress');if(bar)bar.value=value;
}
function onFailure(key){ reason=errors[key]||errors.network; say(reason); }
async function mutate(action,opts={}){
  if(room?.solo||action==='solo-start'){playSolo(action,opts);return;}
  if(pending||!configured||!token) return;
  if(action==='create'||action==='join') roomGeneration++;
  pending=true;lockPending=action==='lock';reason='';feedback='';lastKey=null;paint();
  const before=room;
  try{
    const s=await call(action,opts);networkOkay=true;
    if(s.error) onFailure(s.error);
    else if(s.left){leaveLocal();}
    else {
      const receiver=node('receiver');
      if(action==='pick'&&s.feedback==='correct'&&s.phase==='clear'&&before?.phase==='play'&&before.stage===s.stage&&
        room?.phase==='play'&&room.run===s.run&&receiver&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
        // Keep only this phone's old board long enough to show its accepted catch.
        // The server state and other players progress immediately.
        roomCatch=true;
        feedback='האות נקלט!';lastKey=opts.symbol;say(feedback);
        lightCatch(receiver,opts.symbol,'roomCaught',s.players.reduce((a,p)=>a+p.step,0));
        changed(s);
        await new Promise(resolve=>setTimeout(resolve,360));
      }else changed(s);
      if(action==='pick'&&s.feedback&&before?.stage===room?.stage&&room?.phase==='play'){
        feedback=s.feedback==='correct'?'האות נקלט!':'זה לא האות. בדקי שוב עם הקבוצה.'; lastKey=opts.symbol; say(feedback);
      }
    }
  }catch{ networkOkay=false;onFailure('network'); }
  finally{ roomCatch=false;pending=false;lockPending=false;paint();if(rerun){rerun=false;scheduleRead();} }
}
app.addEventListener('submit',event=>{
  if(event.target.id!=='join-form')return;
  event.preventDefault();if(codeInput.length!==5){onFailure('code');paint();return;}
  void mutate('join',{code:codeInput});
});
function contains(el,x,y){
  if(!el)return false;
  const box=el.getBoundingClientRect();
  return x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom;
}
function dropLockPull(){
  const p=lockPull;if(!p)return;
  lockPull=null;
  p.target.style.removeProperty('--pull-offset');delete p.target.dataset.pull;delete p.target.dataset.ready;
  if(p.target.hasPointerCapture(p.id))p.target.releasePointerCapture(p.id);
  return p;
}
function lockAtEnd(){
  if(room?.phase==='play'&&room.stage===3&&room.step===room.slots&&!room.locked)void mutate('lock',{rev:33});
}
app.addEventListener('pointerdown',event=>{
  const target=event.target.closest('#lock');
  if(!target||target.disabled||pending||lockPull||event.button!==0||!event.isPrimary)return;
  const thumb=target.querySelector('.power-thumb'),goal=target.querySelector('.power-target');
  const span=thumb.getBoundingClientRect().x-goal.getBoundingClientRect().x;
  skipLockClick=false;
  lockPull={target,id:event.pointerId,x:event.clientX,y:event.clientY,span,moved:false,fromThumb:contains(thumb,event.clientX,event.clientY)};
  target.setPointerCapture(event.pointerId);
});
app.addEventListener('pointermove',event=>{
  const p=lockPull;if(!p||p.id!==event.pointerId)return;
  const x=p.x-event.clientX;
  if(Math.hypot(x,event.clientY-p.y)>8)p.moved=true;
  if(p.moved&&p.fromThumb){
    p.target.dataset.pull='true';p.target.dataset.ready=String(x>=p.span*.75);
    p.target.style.setProperty('--pull-offset',`${Math.max(0,Math.min(x,p.span))}px`);
  }
});
app.addEventListener('pointerup',event=>{
  const p=lockPull;if(!p||p.id!==event.pointerId)return;
  const x=p.x-event.clientX,moved=p.moved||Math.hypot(x,event.clientY-p.y)>8;
  const on=contains(p.target,event.clientX,event.clientY)&&p.fromThumb&&x>=p.span*.75;
  const tap=!moved&&contains(p.target,event.clientX,event.clientY);
  dropLockPull();skipLockClick=true;
  if(on||tap){
    const state=room;
    requestAnimationFrame(()=>{if(room?.run===state?.run)lockAtEnd();});
  }else paint();
});
for(const name of ['pointercancel','lostpointercapture'])app.addEventListener(name,event=>{
  if(lockPull?.id===event.pointerId){dropLockPull();paint();}
});
function placeHalo(g,x,y){
  g.orb.style.setProperty('--drag-x',`${x}px`);
  g.orb.style.setProperty('--drag-y',`${y}px`);
  const hit=contains(node('receiver'),x,y);
  g.orb.dataset.over=String(hit);
  if(node('receiver')) node('receiver').dataset.over=String(hit);
}
function dropGesture(){
  const g=gesture;if(!g)return;
  gesture=null;
  g.orb?.remove();
  delete g.button.dataset.grabbed;
  if(node('receiver'))delete node('receiver').dataset.over;
  if(g.button.hasPointerCapture(g.id))g.button.releasePointerCapture(g.id);
  return g;
}
let demoDrag = null, skipDemoClick = false;
function demoFeedback(ok){
  const gate=node('demo-gate'), result=node('demo-result');if(!gate||!result)return;
  gate.dataset.caught=result.dataset.ok=String(ok);result.textContent=ok?'האות נקלט!':'נסי לשחרר מעל המשדר.';
}
function endDemo(event,commit){
  if(demoDrag?.id!==event.pointerId)return;
  const g=demoDrag;demoDrag=null;
  g.orb?.remove();delete g.button.dataset.grabbed;
  const gate=node('demo-gate');if(gate)delete gate.dataset.over;
  if(g.button.hasPointerCapture(g.id))g.button.releasePointerCapture(g.id);
  if(g.moved){skipDemoClick=true;if(commit)demoFeedback(contains(gate,event.clientX,event.clientY));}
}
app.addEventListener('pointerdown',event=>{
  const button=event.target.closest('#demo-chip');if(!button||demoDrag||event.button!==0||!event.isPrimary)return;
  skipDemoClick=false;demoDrag={id:event.pointerId,x:event.clientX,y:event.clientY,button,moved:false};
  button.setPointerCapture(event.pointerId);
});
app.addEventListener('pointermove',event=>{
  const g=demoDrag;if(!g||g.id!==event.pointerId)return;
  if(!g.moved&&Math.hypot(event.clientX-g.x,event.clientY-g.y)>9){
    g.moved=true;g.button.dataset.grabbed='true';
    g.orb=document.createElement('span');g.orb.className='drag-orb demo-orb';g.orb.setAttribute('aria-hidden','true');g.orb.style.setProperty('--symbol',G[2][1]);g.orb.innerHTML=glyph(2);document.body.append(g.orb);
    if(node('demo-gate'))delete node('demo-gate').dataset.caught;
    if(node('demo-result'))node('demo-result').textContent='';
  }
  if(g.moved){
    const over=contains(node('demo-gate'),event.clientX,event.clientY);const gate=node('demo-gate');
    if(gate)gate.dataset.over=String(over);g.orb.dataset.over=String(over);
    g.orb.style.setProperty('--drag-x',`${event.clientX}px`);g.orb.style.setProperty('--drag-y',`${event.clientY}px`);
  }
});
app.addEventListener('pointerup',event=>endDemo(event,true));
for(const name of ['pointercancel','lostpointercapture']) app.addEventListener(name,event=>endDemo(event,false));
app.addEventListener('click',event=>{
  if(!event.target.closest('#demo-chip'))return;
  if(event.detail>0&&skipDemoClick){skipDemoClick=false;return;}
  demoFeedback(true);
});
app.addEventListener('pointerdown',event=>{
  const key=event.target.closest('.key');
  if(!key||key.disabled||pending||gesture||event.button!==0||!event.isPrimary)return;
  skipPointerClick=false;
  gesture={id:event.pointerId,x:event.clientX,y:event.clientY,button:key,symbol:Number(key.dataset.value),moved:false,orb:null};
  key.setPointerCapture(event.pointerId);
});
app.addEventListener('pointermove',event=>{
  const g=gesture;if(!g||g.id!==event.pointerId)return;
  if(!g.moved&&Math.hypot(event.clientX-g.x,event.clientY-g.y)>9){
    g.moved=true;
    g.button.dataset.grabbed='true';
    g.orb=document.createElement('span');g.orb.className='drag-orb';g.orb.setAttribute('aria-hidden','true');
    g.orb.style.setProperty('--symbol',G[g.symbol][1]);
    g.orb.innerHTML=glyph(g.symbol);
    document.body.append(g.orb);
  }
  if(g.moved)placeHalo(g,event.clientX,event.clientY);
});
app.addEventListener('pointerup',event=>{
  const g=gesture;if(!g||g.id!==event.pointerId)return;
  const x=event.clientX,y=event.clientY;
  const hit=g.moved?contains(node('receiver'),x,y):contains(g.button,x,y);
  dropGesture();skipPointerClick=true;
  if(hit&&room?.phase==='play'&&room.step<room.slots){
    const state=room, opts={symbol:g.symbol,rev:room.stage*10+room.step};
    // Let the touch sequence finish before a local repaint removes its target.
    if(state.solo)requestAnimationFrame(()=>{if(room===state)void mutate('pick',opts);});
    else void mutate('pick',opts);
  }else if(g.moved){
    paint();
    const original=node(`key${g.symbol}`);
    if(original){original.dataset.returning='true';original.addEventListener('animationend',()=>{delete original.dataset.returning;},{once:true});}
  }else paint();
});
for(const name of ['pointercancel','lostpointercapture'])app.addEventListener(name,event=>{
  if(gesture?.id===event.pointerId){dropGesture();paint();}
});
// A drag can suppress the browser's next synthesized click. Accept a clean
// touch on the solo continue button directly; clicks and keyboard still work.
let soloNextTouch=null;
app.addEventListener('pointerdown',event=>{
  const target=event.target.closest('#advance[data-action=next]');
  if(!room?.solo||!target||target.disabled||event.pointerType!=='touch'||!event.isPrimary)return;
  soloNextTouch={target,id:event.pointerId,x:event.clientX,y:event.clientY};
});
app.addEventListener('pointermove',event=>{
  const p=soloNextTouch;
  if(p?.id===event.pointerId&&Math.hypot(event.clientX-p.x,event.clientY-p.y)>10)soloNextTouch=null;
});
app.addEventListener('pointercancel',event=>{
  if(soloNextTouch?.id===event.pointerId)soloNextTouch=null;
});
app.addEventListener('pointerup',event=>{
  const p=soloNextTouch;
  if(p?.id!==event.pointerId)return;
  soloNextTouch=null;
  if(!p.target.isConnected||Math.hypot(event.clientX-p.x,event.clientY-p.y)>10||!contains(p.target,event.clientX,event.clientY))return;
  // Keep the target mounted through touchend and any ordinary click.
  const state=room;
  requestAnimationFrame(()=>{if(room===state&&room?.solo&&room.phase==='clear')playSolo('next');});
});
app.addEventListener('click',async event=>{
  const target=event.target.closest('[data-action]');if(!target)return;
  const action=target.dataset.action;
  if(action==='pick'&&event.detail>0&&skipPointerClick){skipPointerClick=false;return;}
  if(action==='lock'&&event.detail>0&&skipLockClick){skipLockClick=false;return;}
  if(action==='copy'||action==='share'){
    const link=new URL('./',location.href);link.searchParams.set('room',room.code);
    try{
      if(action==='share'&&navigator.share) await navigator.share({title:'מבצע אות',text:'מצטרפות למשחק הבונוס',url:link.href});
      else{await navigator.clipboard.writeText(action==='share'?link.href:room.code);say(action==='share'?'הקישור הועתק':'הקוד הועתק');target.textContent=action==='share'?'הקישור הועתק':'הקוד הועתק';setTimeout(()=>{if(target.isConnected)target.textContent=action==='share'?'שיתוף קישור':'העתקת קוד';},2000);}
    }catch(error){if(error.name!=='AbortError'){ reason=`לא הצלחנו להעתיק אוטומטית. אפשר למסור את הקוד ${room.code}.`;say(reason);paint(); }}
    return;
  }
  if(action==='leave'&&room?.host){leaveLocal();return;}
  const symbol=['pick','remove'].includes(action)?Number(target.dataset.value):null;
  if(action==='reset'&&!window.confirm('להחזיר את כולן לחדר ההמתנה ולהתחיל את המשחק מחדש?'))return;
  const rev=action==='pick'?room.stage*10+room.step:action==='lock'?33:action==='next'?room.stage:null;
  void mutate(action,{symbol,rev});
});
window.addEventListener('online',()=>{scheduleRead();});
window.addEventListener('offline',()=>{ networkOkay=false; setStatus(); });
document.addEventListener('visibilitychange',()=>{ if(!document.hidden)scheduleRead(); });
setInterval(tick,250);
setInterval(()=>{ if(!document.hidden && (!socketLive||Date.now()-lastRead>=12_000)) void read(); },3000);
if(!configured||!token) reason=errors.disabled;
paint();
const savedCode=cleanCode(store.get('room'));
if(savedCode&&(!invite||invite===savedCode)) void read(savedCode);

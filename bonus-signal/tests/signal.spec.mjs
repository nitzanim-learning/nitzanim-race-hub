import { test, expect, devices } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
const game='/bonus-signal/';
const out=process.env.SIGNAL_CAPTURES;
async function capture(page,name){ if(out){await mkdir(out,{recursive:true});await page.screenshot({path:`${out}/${name}.png`,fullPage:true,animations:'disabled'});} }
const readClue=page=>page.locator('.clue-badge b').innerText();
const pick=(page,label)=>page.getByRole('button',{name:label,exact:true}).click();
const codeOf=page=>page.locator('.room-code').innerText();
async function withinViewport(page){
  const sizes=await page.evaluate(()=>({actual:document.documentElement.scrollWidth,expected:innerWidth}));
  expect(sizes.actual).toBeLessThanOrEqual(sizes.expected);
}

test('two independent phone sessions: live lobby, distinct clues, all three rounds, reconnect, rematch',async({browser})=>{
  const a=await browser.newContext({...devices['iPhone 13'], browserName:'chromium'});
  const b=await browser.newContext({...devices['Pixel 7'], browserName:'chromium'});
  const host=await a.newPage(), guest=await b.newPage();
  const crash=[];for(const p of [host,guest])p.on('pageerror',e=>crash.push(e.message));
  await host.goto(game);
  await expect(host.getByRole('heading',{name:'מבצע אות'})).toBeVisible();
  await expect(host.getByLabel('לשחק בלי אתגר זמן')).not.toBeChecked();
  await withinViewport(host);await capture(host,'01-entry');
  await host.getByRole('button',{name:'פתיחת חדר חדש'}).click();
  await expect(host.getByRole('heading',{name:'בחדר עכשיו: 1 מתוך 6'})).toBeVisible();
  await expect(host.getByRole('button',{name:'מתחילות באימון'})).toBeDisabled();
  const code=await codeOf(host);
  await guest.goto(`${game}?room=${code}`);
  await expect(guest.getByLabel('כבר יש לכן חדר?')).toHaveValue(code);
  await guest.getByRole('button',{name:'הצטרפות',exact:true}).click();
  await expect(host.getByRole('heading',{name:'בחדר עכשיו: 2 מתוך 6'})).toBeVisible({timeout:2200});
  await expect(guest.getByText('את מספר 2.')).toBeVisible();
  await capture(host,'02-lobby');
  await host.getByRole('button',{name:'מתחילות באימון'}).click();
  await expect(guest.getByRole('heading',{name:'איתות ראשון'})).toBeVisible({timeout:2200});
  const relay=guest.locator('.handoff-route');
  await expect(relay.locator('.handoff-number')).toHaveText('1');
  await expect(relay.getByRole('heading',{name:'לשחקנית 1'})).toBeVisible();
  expect(await relay.locator('.handoff-link span').evaluate(e=>getComputedStyle(e).animationName)).toBe('handoff-transit');
  const symbol=await readClue(guest);
  const wrong=(await host.locator('.key b').allTextContents()).find(s=>s!==symbol);
  await pick(host,wrong);
  await expect(host.locator('#feedback')).toContainText('זה לא האות');
  await withinViewport(guest);
  await guest.reload();
  await expect(guest.getByRole('heading',{name:'איתות ראשון'})).toBeVisible();
  await expect(guest.locator('.room-head .eyebrow')).toContainText('שחקנית 2');
  for(let stage=0;stage<=3;stage++){
    if(stage>0){await host.getByRole('button',{name:'מעבר לסבב הבא'}).click();await expect(guest.locator('.station-top')).toContainText(`סבב ${stage} מתוך 3`);}
    if(stage===2){await capture(host,'03-live-phone1');await capture(guest,'04-live-phone2');}
    for(let beat=0;beat<Math.max(stage,1);beat++){
      const aKey=await readClue(guest),bKey=await readClue(host);
      await Promise.all([pick(host,aKey),pick(guest,bKey)]);
      for(const p of [host,guest]){
        if(beat+1<Math.max(stage,1)){
          await expect(p.locator('.pad h2')).toContainText(`${beat+2}/${stage}`);
          await expect(p.locator('.crew-list small').filter({hasText:`${beat+1}/${stage}`})).toHaveCount(2);
        }
      }
    }
    if(stage<3){
      for(const p of [host,guest]){
        await expect(p.getByRole('heading',{name:'האות התקבל!'})).toBeVisible();
        await expect(p.locator('.cleared-node[data-lit=true]')).toHaveCount(stage+2);
        await expect(p.locator('.cleared-ray')).toHaveCount(stage+1);
        expect(await p.locator('.cleared-ray[data-new=true]').evaluate(e=>getComputedStyle(e).animationName)).toBe('clear-travel');
      }
      await expect(host.getByRole('button',{name:'מעבר לסבב הבא'})).toBeEnabled();
      if(stage===2)await capture(host,'20-cleared-relay');
    }
    else {
      await guest.emulateMedia({reducedMotion:'reduce'});
      let resume;
      const waitForTest=new Promise(resolve=>{resume=resolve;});
      const heldLock=async route=>{
        if(route.request().postDataJSON()?.p_action!=='lock')return route.continue();
        await waitForTest;
        await route.fulfill({status:503,body:'{}',contentType:'application/json'});
      };
      await host.route('**/api/signal',heldLock);
      const power=host.getByRole('button',{name:'נעילת החיבור'});
      await power.click();
      try{
        await expect(power).toHaveAttribute('data-committing','true');
        await expect(power).toBeDisabled();
        await expect(host.locator('#power-tip')).toContainText('בודקות');
        const thumb=await power.locator('.power-thumb').boundingBox(),target=await power.locator('.power-target').boundingBox();
        expect(Math.abs(thumb.x-target.x)).toBeLessThan(1);
        await capture(host,'22-lock-awaiting-response');
      }finally{resume();}
      await expect(host.locator('#error')).toContainText('לא קיבלנו תשובה');
      await expect(power).toBeEnabled();
      await expect(power).not.toHaveAttribute('data-committing','true');
      await host.unroute('**/api/signal',heldLock);
      await Promise.all([power.click(),guest.getByRole('button',{name:'נעילת החיבור'}).press('Enter')]);
      for(const p of [host,guest]){await expect(p.getByRole('heading',{name:'הרשת חזרה!'})).toBeVisible();await expect(p.getByText('אותות בזמן: 3 מתוך 3.')).toBeVisible();}
      await expect(host.locator('.restored-seat')).toHaveCount(2);
      await expect(guest.locator('.restored-seat')).toHaveCount(2);
      await expect(host.locator('.restored-seat[data-you=true] text')).toHaveText('1');
      await expect(guest.locator('.restored-seat[data-you=true] text')).toHaveText('2');
      expect(await host.locator('.restored-wave').evaluate(e=>getComputedStyle(e).animationName)).toBe('restore-wave');
      expect(await guest.locator('.restored-wave').evaluate(e=>getComputedStyle(e).animationName)).toBe('none');
      await withinViewport(host);await withinViewport(guest);
      await capture(host,'05-finish');
    }
  }
  await host.getByRole('button',{name:'משחק נוסף, באותו החדר'}).click();
  await expect(guest.getByRole('heading',{name:'הקבוצה מתאספת'})).toBeVisible();
  expect(await codeOf(guest)).toBe(code);
  expect(crash).toEqual([]);
  await a.close();await b.close();
});

test('320px screen / 6 phones / separate rooms / explicit no-motion and no-time preference',async({browser})=>{
  const contexts=[];
  async function phone(){ const ctx=await browser.newContext({viewport:{width:320,height:640},hasTouch:true,reducedMotion:'reduce'});contexts.push(ctx);return ctx.newPage(); }
  const host=await phone();const separate=await phone();
  await host.goto(game);await withinViewport(host);
  expect(await host.locator('.pulse-line').evaluate(e=>getComputedStyle(e).animationName)).toBe('none');
  await host.getByLabel('לשחק בלי אתגר זמן').check();
  await host.getByRole('button',{name:'פתיחת חדר חדש'}).click();
  const code=await codeOf(host);
  await separate.goto(game);await separate.getByRole('button',{name:'פתיחת חדר חדש'}).click();
  expect(await codeOf(separate)).not.toBe(code);
  const players=[];
  for(let i=0;i<5;i++) players.push(await phone());
  await Promise.all(players.map(async p=>{await p.goto(`${game}?room=${code}`);await p.getByRole('button',{name:'הצטרפות',exact:true}).click();}));
  await expect(host.getByRole('heading',{name:'בחדר עכשיו: 6 מתוך 6'})).toBeVisible();
  await expect(separate.getByRole('heading',{name:'בחדר עכשיו: 1 מתוך 6'})).toBeVisible();
  await withinViewport(host);
  await host.getByRole('button',{name:'מתחילות באימון'}).click();
  const roster=[host,...players];
  const views=await Promise.all(roster.map(async (p)=>{
    await expect(p.getByRole('heading',{name:'איתות ראשון'})).toBeVisible();
    const target=Number((await p.locator('.clue h2').innerText()).match(/\d+/)[0]);
    const me=Number((await p.locator('.room-head .eyebrow').innerText()).match(/\d+/)[0]);
    return {p,target,me,symbol:await readClue(p)};
  }));
  for(const v of views){
    expect(v.me).not.toBe(v.target);
    await expect(v.p.locator('.handoff-number')).toHaveText(String(v.target));
    await withinViewport(v.p);
  }
  expect(await host.locator('.handoff-link span').evaluate(e=>getComputedStyle(e).animationName)).toBe('none');
  const layout=await host.evaluate(()=>({height:innerHeight,scrolledY:scrollY,receiverTop:document.querySelector('#receiver').getBoundingClientRect().top,lastKeyBottom:Math.max(...[...document.querySelectorAll('.key')].map(e=>e.getBoundingClientRect().bottom)),keyHeight:Math.min(...[...document.querySelectorAll('.key')].map(e=>e.getBoundingClientRect().height))}));
  expect(layout.scrolledY).toBe(0);
  expect(layout.receiverTop).toBeGreaterThan(0);
  expect(layout.lastKeyBottom).toBeLessThanOrEqual(layout.height);
  expect(layout.keyHeight).toBeGreaterThanOrEqual(44);
  if(out) await host.screenshot({path:`${out}/08-compact-board-320px.png`,animations:'disabled'});
  await Promise.all(views.map(v=>pick(v.p,views.find(other=>other.target===v.me).symbol)));
  await expect(host.getByRole('heading',{name:'האות התקבל!'})).toBeVisible();
  const clearedRay=host.locator('.cleared-ray[data-new=true]');
  expect(await clearedRay.evaluate(e=>getComputedStyle(e).animationName)).toBe('none');
  expect(await clearedRay.evaluate(e=>getComputedStyle(e).strokeDashoffset)).toBe('0px');
  await expect(host.locator('.cleared-node[data-lit=true]')).toHaveCount(2);
  await capture(host,'21-cleared-relay-compact-reduced');
  for(let stage=1;stage<=3;stage++){
    await host.getByRole('button',{name:'מעבר לסבב הבא'}).click();
    await Promise.all(roster.map(p=>expect(p.locator('.station-top')).toContainText(`סבב ${stage} מתוך 3`)));
    await expect(host.locator('#clock')).toHaveText('בלי שעון');
    for(let beat=0;beat<stage;beat++){
      const clues=await Promise.all(roster.map(async p=>({target:Number((await p.locator('.clue h2').innerText()).match(/\d+/)[0]),symbol:await readClue(p)})));
      await Promise.all(views.map(({p,me})=>pick(p,clues.find(c=>c.target===me).symbol)));
      if(beat+1<stage) await Promise.all(roster.map(p=>expect(p.locator('.crew-list small').filter({hasText:`${beat+1}/${stage}`})).toHaveCount(6)));
    }
    if(stage===3) await Promise.all(roster.map(p=>p.getByRole('button',{name:'נעילת החיבור'}).click()));
    await Promise.all(roster.map(p=>expect(p.getByRole('heading',{name:stage===3?'הרשת חזרה!':'האות התקבל!'})).toBeVisible()));
  }
  await expect(host.locator('.restored-seat')).toHaveCount(6);
  expect(await host.locator('.restored-wave').evaluate(e=>getComputedStyle(e).animationName)).toBe('none');
  await withinViewport(host);await capture(host,'07-final-six-reduced-motion');
  for(const ctx of contexts)await ctx.close();
});

test('touch flight to central receiver, release outside without scoring, teammate update during drag',async({browser})=>{
  const a=await browser.newContext({...devices['iPhone 13'],browserName:'chromium'});
  const b=await browser.newContext({...devices['Pixel 7'],browserName:'chromium'});
  const host=await a.newPage(),guest=await b.newPage();
  const cdp=await a.newCDPSession(host);
  let picks=0;
  host.on('request',r=>{if(r.url().endsWith('/api/signal')&&r.postDataJSON()?.p_action==='pick') picks++;});
  const touch=async(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x,y,id:3,radiusX:3,radiusY:3}]});
  await host.goto(game);
  await host.getByRole('button',{name:'פתיחת חדר חדש'}).click();
  await guest.goto(`${game}?room=${await codeOf(host)}`);
  await guest.getByRole('button',{name:'הצטרפות',exact:true}).click();
  await host.getByRole('button',{name:'מתחילות באימון'}).click();
  await expect(guest.getByRole('heading',{name:'איתות ראשון'})).toBeVisible();
  const forA=await readClue(guest),forB=await readClue(host);
  const receiver=host.locator('#receiver');
  await host.locator('.pad').scrollIntoViewIfNeeded();
  const choice=host.getByRole('button',{name:forA,exact:true});
  const chip=await choice.boundingBox(),gate=await receiver.boundingBox();
  const x=chip.x+chip.width/2,y=chip.y+chip.height/2;
  const gx=gate.x+gate.width/2,gy=gate.y+gate.height/2;
  await touch('touchStart',x,y);
  await touch('touchMove',x,y-15);
  await expect(host.locator('.drag-orb')).toBeVisible();
  await touch('touchEnd');
  await expect(host.locator('.drag-orb')).toHaveCount(0);
  expect(picks).toBe(0);
  await touch('touchStart',x,y);
  await touch('touchMove',gx,gy);
  await expect(receiver).toHaveAttribute('data-over','true');
  await withinViewport(host);
  await capture(host,'06-touch-signal-flight');
  await pick(guest,forB);
  await expect(guest.getByRole('heading',{name:'הממסר שלך מוכן'})).toBeVisible();
  await expect(host.locator('.drag-orb')).toBeVisible();
  await touch('touchEnd');
  await expect(receiver).toHaveAttribute('data-room-caught','true');
  await expect(receiver.locator('.portal b svg')).toHaveCount(1);
  await expect(host.getByRole('progressbar')).toHaveAttribute('value','2');
  if(out)await host.screenshot({path:`${out}/19-group-last-signal.png`,animations:'allow'});
  await expect(guest.getByRole('heading',{name:'האות התקבל!'})).toBeVisible();
  await expect(host.getByRole('heading',{name:'האות התקבל!'})).toBeVisible();
  expect(picks).toBe(1);
  await a.close();await b.close();
});

test('home practice accepts keyboard and touch without a network room',async({browser})=>{
  const ctx=await browser.newContext({...devices['Pixel 7'],browserName:'chromium',reducedMotion:'reduce'});
  const page=await ctx.newPage(), cdp=await ctx.newCDPSession(page);
  let roomCalls=0;page.on('request',r=>{if(r.url().endsWith('/api/signal'))roomCalls++;});
  await page.goto(game);
  const chip=page.getByRole('button',{name:'שליחת ברק באימון'}), gate=page.locator('#demo-gate'), result=page.locator('#demo-result');
  await chip.press('Enter');
  await expect(result).toHaveText('האות נקלט!');
  await expect(gate).toHaveAttribute('data-caught','true');
  await page.locator('.demo-board').scrollIntoViewIfNeeded();
  const a=await chip.boundingBox(), b=await gate.boundingBox();
  const x=a.x+a.width/2,y=a.y+a.height/2,gx=b.x+b.width/2,gy=b.y+b.height/2;
  const touch=async(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:3,radiusX:3,radiusY:3}]});
  await touch('touchStart',x,y);await touch('touchMove',x,y-15);await touch('touchEnd');
  await expect(result).toHaveText('נסי לשחרר מעל המשדר.');
  await touch('touchStart',x,y);await touch('touchMove',gx,gy);
  await expect(gate).toHaveAttribute('data-over','true');
  await expect(result).toBeEmpty();
  await capture(page,'09-home-practice-in-flight');
  await touch('touchEnd');
  await expect(result).toHaveText('האות נקלט!');
  await expect(page.locator('.demo-orb')).toHaveCount(0);
  expect(await gate.locator('span').evaluate(e=>getComputedStyle(e).animationName)).toBe('none');
  expect(roomCalls).toBe(0);
  await withinViewport(page);await capture(page,'10-home-practice-caught');
  await ctx.close();
});

test('one phone can play all rounds, lock, replay, and exit with no room calls',async({browser})=>{
  const context=await browser.newContext({viewport:{width:320,height:640},hasTouch:true,isMobile:true});
  const page=await context.newPage(), requests=[], errors=[];
  page.on('request',r=>{if(r.url().includes('/api/signal'))requests.push(r.method());});
  page.on('websocket',ws=>requests.push(ws.url()));
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(game);
  await withinViewport(page);await capture(page,'11-solo-entry');
  await page.getByRole('button',{name:'משחק לבד',exact:true}).tap();
  await expect(page.getByRole('heading',{name:'איתות ראשון'})).toBeVisible();
  await expect(page.getByLabel('האות הבא שלך')).toBeVisible();
  await expect(page.locator('.room-code, .crew-list')).toHaveCount(0);
  const clue=await readClue(page);
  const wrong=(await page.locator('.key b').allTextContents()).find(x=>x!==clue);
  await page.getByRole('button',{name:wrong,exact:true}).tap();
  await expect(page.locator('#feedback')).toContainText('זה לא האות');
  await expect(page.getByRole('progressbar')).toHaveAttribute('value','0');
  await capture(page,'12-solo-first-signal');
  const cdp=await context.newCDPSession(page);
  const key=page.getByRole('button',{name:clue,exact:true}); await key.scrollIntoViewIfNeeded();
  const [a,b]=await Promise.all([key.boundingBox(),page.locator('#receiver').boundingBox()]);
  const touch=(type,r)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:r?[{x:r.x+r.width/2,y:r.y+r.height/2,id:7}]:[]});
  await touch('touchStart',a);
  await touch('touchMove',b);
  await expect(page.locator('#receiver')).toHaveAttribute('data-over','true');
  await touch('touchEnd');
  await expect(page.locator('#receiver')).toHaveAttribute('data-solo-caught','true');
  await expect(page.locator('#receiver .portal b svg')).toHaveCount(1);
  await expect(page.getByRole('progressbar')).toHaveAttribute('value','1');
  if(out)await page.screenshot({path:`${out}/14-solo-catch.png`,animations:'allow'});
  await expect(page.getByRole('heading',{name:'האות התקבל!'})).toBeVisible();
  for(let stage=1;stage<=3;stage++){
    const advance=page.getByRole('button',{name:'מעבר לסבב הבא'});
    await advance.tap();
    await expect(page.locator('#clock')).toContainText('לאתגר הזמן');
    for(let step=0;step<stage;step++){
      await expect(page.locator('.handoff-step')).toHaveText(`${step+1}/${stage}`);
      await page.getByRole('button',{name:await readClue(page),exact:true}).press('Enter');
    }
    if(stage<3) await expect(page.getByRole('heading',{name:'האות התקבל!'})).toBeVisible();
  }
  const power=page.getByRole('button',{name:'נעילת החיבור'});
  await power.scrollIntoViewIfNeeded();
  await capture(page,'17-power-switch-before');
  const start=await power.locator('.power-thumb').boundingBox(),end=await power.locator('.power-target').boundingBox();
  const early={...start,x:start.x+(end.x-start.x)*.3};
  await touch('touchStart',start);await touch('touchMove',early);
  await expect(power).toHaveAttribute('data-ready','false');
  await touch('touchEnd');await expect(power).toBeVisible();
  await expect(power).not.toHaveAttribute('data-pull','true');
  await expect(power.locator('.power-thumb')).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
  await touch('touchStart',start);await touch('touchMove',end);
  await expect(power).toHaveAttribute('data-ready','true');
  await capture(page,'18-power-switch-at-target');
  await touch('touchEnd');
  await expect(page.getByRole('heading',{name:'הרשת חזרה!'})).toBeVisible();
  await expect(page.getByText('אותות בזמן: 3 מתוך 3.')).toBeVisible();
  for(const name of ['ניצנים, חזרה למפת המרוץ','למפת המרוץ','חזרה למפת המרוץ']){
    await expect(page.getByRole('link',{name,exact:true})).toHaveAttribute('href','../index.html#stations-heading');
  }
  await withinViewport(page);await capture(page,'13-solo-finish');
  await page.getByRole('button',{name:'משחק נוסף לבד'}).press('Enter');
  await expect(page.getByRole('heading',{name:'איתות ראשון'})).toBeVisible();
  await page.getByRole('button',{name:'יציאה ממשחק לבד'}).tap();
  await expect(page.getByRole('button',{name:'פתיחת חדר חדש'})).toBeEnabled();
  await page.getByLabel('לשחק בלי אתגר זמן').check();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('button',{name:'משחק לבד',exact:true}).tap();
  await page.evaluate(()=>{
    window.sawAnimatedCatch=false;
    new MutationObserver(records=>{if(records.some(r=>r.attributeName==='data-solo-caught'))window.sawAnimatedCatch=true;}).observe(document.querySelector('#app'),{subtree:true,attributes:true});
  });
  await page.getByRole('button',{name:await readClue(page),exact:true}).tap();
  expect(await page.evaluate(()=>window.sawAnimatedCatch)).toBe(false);
  await page.getByRole('button',{name:'מעבר לסבב הבא'}).tap();
  await expect(page.locator('#clock')).toHaveText('בלי שעון');
  expect(requests).toEqual([]);expect(errors).toEqual([]);
  await context.close();
});

test('team relay indicator is visible on the compact radar and respects reduced motion',async({browser})=>{
  const profiles={viewport:{width:320,height:640},hasTouch:true};
  const a=await browser.newContext(profiles),b=await browser.newContext({...profiles,reducedMotion:'reduce'});
  const host=await a.newPage(),guest=await b.newPage();
  await host.goto(game);await host.getByRole('button',{name:'פתיחת חדר חדש'}).click();
  await guest.goto(`${game}?room=${await codeOf(host)}`);
  await guest.getByRole('button',{name:'הצטרפות',exact:true}).click();
  await host.getByRole('button',{name:'מתחילות באימון'}).click();
  await expect(guest.getByRole('heading',{name:'איתות ראשון'})).toBeVisible();
  const hostPulse=host.locator('#team-signal'),guestPulse=guest.locator('#team-signal');
  await expect(hostPulse).toBeHidden();await expect(guestPulse).toBeHidden();
  const forA=await readClue(guest),forB=await readClue(host);
  await pick(guest,forB);
  await expect(hostPulse).toHaveText('✦ אות משחקנית 2');await expect(hostPulse).toBeVisible();
  await expect(guestPulse).toBeHidden();
  expect(await hostPulse.locator('span').evaluate(e=>getComputedStyle(e).animationName)).toBe('team-signal-arrive');
  await withinViewport(host);
  const keys=await host.locator('.key').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().bottom));
  expect(Math.max(...keys)).toBeLessThanOrEqual(640);
  await capture(host,'15-teammate-radar-pulse');
  await expect(hostPulse).toBeHidden();await expect(host.locator('#stage-pill')).toHaveText('אימון');
  await pick(host,forA);
  await expect(guest.getByRole('heading',{name:'האות התקבל!'})).toBeVisible();
  await host.getByRole('button',{name:'מעבר לסבב הבא'}).click();
  await expect(guest.locator('#stage-pill')).toHaveText('סבב 1 מתוך 3');
  await pick(host,await readClue(guest));
  await expect(guestPulse).toHaveText('✦ אות משחקנית 1');await expect(guestPulse).toBeVisible();
  expect(await guestPulse.locator('span').evaluate(e=>getComputedStyle(e).animationName)).toBe('none');
  await expect(guest.locator('#clock')).toContainText('לאתגר הזמן');
  await capture(guest,'16-teammate-radar-reduced');
  await guest.evaluate(()=>{
    window.sawRoomCatch=false;
    new MutationObserver(records=>{if(records.some(r=>r.attributeName==='data-room-caught'))window.sawRoomCatch=true;}).observe(document.querySelector('#app'),{subtree:true,attributes:true});
  });
  await pick(guest,await readClue(host));
  await expect(guest.getByRole('heading',{name:'האות התקבל!'})).toBeVisible();
  expect(await guest.evaluate(()=>window.sawRoomCatch)).toBe(false);
  await a.close();await b.close();
});

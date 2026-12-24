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
    if(stage<3){await expect(host.getByRole('heading',{name:'האות התקבל!'})).toBeVisible();await expect(guest.getByRole('heading',{name:'האות התקבל!'})).toBeVisible();}
    else {
      await Promise.all([host.getByRole('button',{name:'נעילת החיבור'}).click(),guest.getByRole('button',{name:'נעילת החיבור'}).click()]);
      for(const p of [host,guest]){await expect(p.getByRole('heading',{name:'הרשת חזרה!'})).toBeVisible();await expect(p.getByText('אותות בזמן: 3 מתוך 3.')).toBeVisible();}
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
  for(const v of views){expect(v.me).not.toBe(v.target);}
  await Promise.all(views.map(v=>pick(v.p,views.find(other=>other.target===v.me).symbol)));
  await expect(host.getByRole('heading',{name:'האות התקבל!'})).toBeVisible();
  await host.getByRole('button',{name:'מעבר לסבב הבא'}).click();
  await expect(host.locator('#clock')).toHaveText('בלי שעון');
  for(const ctx of contexts)await ctx.close();
});

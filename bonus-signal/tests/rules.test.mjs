import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
const pool=new pg.Pool();
after(()=>pool.end());
async function call(action,token,code=null,rev=null,symbol=null,run=null,timed=false){
  const con=await pool.connect();
  try{
    await con.query('BEGIN');await con.query('SET LOCAL ROLE anon');
    const res=await con.query('select public.signal_room($1,$2,$3,$4,$5,$6,$7) data',[action,token,code,rev,symbol,timed,run]);
    await con.query('COMMIT');return res.rows[0].data;
  }catch(e){await con.query('ROLLBACK');throw e;}finally{con.release();}
}
test('2–6 seats; isolated state; host powers; expiry; idempotent concurrent requests', async()=>{
  const host=randomUUID(), players=Array.from({length:6},randomUUID);
  const initial=await Promise.all([call('create',host),call('create',host)]);
  const {code}=initial[0];assert.match(code,/^[ACDEFHJKMNPRTUVWXY3479]{5}$/);assert.equal(initial[1].code,code);
  assert.deepEqual(await call('read',players[0],code),{error:'seat'});
  assert.deepEqual(await call('start',host,code),{error:'few'});
  const results=await Promise.all(players.map(p=>call('join',p,code)));
  assert.equal(results.filter(s=>!s.error).length,5);
  assert.equal(results.filter(s=>s.error==='full').length,1);
  const other=players[results.findIndex(s=>s.me===2)];
  assert.deepEqual(await call('start',other,code),{error:'host'});
  const oldRev=(await call('read',host,code)).rev;
  assert.deepEqual(await call('leave',other,code),{left:true});
  assert.equal((await call('read',host,code)).rev,oldRev+1);
  const fresh=await call('create',randomUUID());assert.notEqual(fresh.code,code);
  await pool.query('update signal_private.rooms set expires_at=now() where code=$1',[fresh.code]);
  assert.deepEqual(await call('join',randomUUID(),fresh.code),{error:'missing'});
  const client=await pool.connect();
  try{await client.query('SET ROLE anon');await assert.rejects(client.query('select * from signal_private.seats'),e=>e.code==='42501');}
  finally{await client.query('RESET ROLE');client.release();}
});
test('each phone sees the other clue, late join blocked, server verifies moves, rematch fully reset',async()=>{
  const a=randomUUID(),b=randomUUID(); const {code}=await call('create',a);
  await call('join',b,code);let av=await call('start',a,code),bv=await call('read',b,code);
  const p=(token,state,symbol)=>call('pick',token,code,state.stage*10+state.step,symbol,state.run);
  assert.equal(av.clueFor,2);assert.equal(bv.clueFor,1);
  assert.deepEqual(await call('join',randomUUID(),code),{error:'in_play'});
  assert.equal((await p(a,av,(bv.clue+1)%6)).feedback,'wrong');
  const oldRun=av.run;
  for(let stage=0;stage<=3;stage++){
    for(let step=0;step<Math.max(stage,1);step++){
      [av,bv]=await Promise.all([call('read',a,code),call('read',b,code)]);
      const [moveA,moveB]=await Promise.all([p(a,av,bv.clue),p(b,bv,av.clue)]);
      assert.equal(moveA.feedback,'correct');assert.equal(moveB.feedback,'correct');
      assert.equal((await p(a,av,bv.clue)).step,step+1,'old click must not score twice');
    }
    av=await call('read',a,code);
    if(stage<3){assert.equal(av.phase,'clear');av=await call('next',a,code,stage,null,av.run);assert.equal(av.stage,stage+1);}
    else {
      assert.equal(av.phase,'play');
      await Promise.all([call('lock',a,code,33,null,av.run),call('lock',b,code,33,null,av.run)]);
      av=await call('read',a,code);assert.equal(av.phase,'win');assert.equal(av.medals,3);
    }
  }
  let same=await call('again',a,code);assert.equal(same.phase,'lobby');assert.equal(same.code,code);assert.equal(same.players.length,2);
  same=await call('start',a,code);assert.equal(same.phase,'play');assert.notEqual(same.run,oldRun);
  assert.equal((await call('pick',a,code,0,0,oldRun)).step,0);
});

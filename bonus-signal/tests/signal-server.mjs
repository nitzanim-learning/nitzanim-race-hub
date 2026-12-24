import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import pg from 'pg';
const pool=new pg.Pool();
const listener=await pool.connect();
await listener.query('LISTEN signal_change');
const eventsByTopic=new Map();
listener.on('notification',notice=>{
  const {topic}=JSON.parse(notice.payload);
  for(const stream of eventsByTopic.get(topic)||[]) stream.write('data: {}\n\n');
});
const root=resolve('..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'};
const server=http.createServer(async(req,res)=>{
  const path = new URL(req.url,'http://localhost').pathname;
  try{
    if(req.method==='POST'&&path==='/api/signal'){
      let body='';for await(const chunk of req){body+=chunk;if(body.length>2048){res.writeHead(413).end();return;}}
      const value=JSON.parse(body);
      const client=await pool.connect();
      try{
        await client.query('BEGIN');await client.query('SET LOCAL ROLE anon');
        const result=await client.query('select public.signal_room($1,$2,$3,$4,$5,$6,$7) as data',[value.p_action,value.p_token,value.p_code,value.p_rev,value.p_symbol,value.p_timed,value.p_run]);
        await client.query('COMMIT');
        res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(result.rows[0].data));
      }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
      return;
    }
    if(req.method==='GET'&&path.startsWith('/api/signal/events/')){
      const topic=`signal:${path.split('/').at(-1)}`;
      if(!/^signal:[a-f0-9-]{36}$/.test(topic)){res.writeHead(404).end();return;}
      const clients=eventsByTopic.get(topic)||new Set();
      clients.add(res);eventsByTopic.set(topic,clients);
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'}).write(': open\n\n');
      const beat=setInterval(()=>res.write(': heartbeat\n\n'),10_000);
      res.on('close',()=>{clearInterval(beat);clients.delete(res);if(!clients.size)eventsByTopic.delete(topic);});
      return;
    }
    if(req.method==='GET'&&path==='/bonus-signal/game-config.js'){
      res.writeHead(200,{'content-type':mime['.js'],'cache-control':'no-store'}).end("export default { mode: 'local' };");return;
    }
    const resolved=resolve(root,'.'+path+(path.endsWith('/')?'index.html':''));
    if(req.method!=='GET'||!resolved.startsWith(root+sep)||!mime[extname(resolved)]||resolved.includes(`${sep}node_modules${sep}`)){res.writeHead(404).end();return;}
    const bytes=await readFile(resolved);
    res.writeHead(200,{'content-type':mime[extname(resolved)],'cache-control':'no-store'}).end(bytes);
  }catch(error){
    if(error.code==='ENOENT'){res.writeHead(404).end();return;}
    console.error(error.message);res.writeHead(400).end();
  }
});
server.listen(Number(process.env.PORT||4337),'127.0.0.1',()=>console.log('Game preview ready on local loopback.'));

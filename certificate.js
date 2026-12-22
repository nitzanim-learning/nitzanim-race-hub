'use strict';
(async () => {
  const byId = id => document.getElementById(id);
  const canvas = byId('certificate-art'), form = byId('certificate-name-form');
  const meta = byId('certificate-meta'), input = byId('certificate-input'), error = byId('certificate-error');
  const prefix = 'nitzanim_v1_';
  const read = key => { try { return localStorage.getItem(prefix + key); } catch { return null; } };
  const save = (key, value) => { try { localStorage.setItem(prefix + key,value); } catch { /* The current page can still render. */ } };
  const done = Array.from({length:6},(_,i) => ['true','1'].includes(read(`station0${i+1}_complete`))).every(Boolean);
  if (!done) {
    meta.textContent = 'התעודה תיפתח אחרי שתשלימו את כל שש התחנות באותו מכשיר ובאותו דפדפן.';
    return;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) { meta.textContent = 'לא הצלחנו לפתוח את התעודה בדפדפן הזה.'; return; }
  const saved = Number(read('hub_finished_at'));
  const stamp = saved > 0 && Number.isFinite(saved) ? saved : Date.now();
  if (!saved) save('hub_finished_at',String(stamp));
  const date = new Intl.DateTimeFormat('he-IL',{dateStyle:'long',timeZone:'Asia/Jerusalem'}).format(stamp);
  let nickname = (read('team_name') || read('hub_certificate_name') || '').trim().slice(0,40);
  const display = '"Secular One",Arial,sans-serif', body = 'Assistant,Arial,sans-serif';
  if (document.fonts) {
    try {
      await Promise.all([document.fonts.load(`105px ${display}`,'תעודת סיום'),document.fonts.load(`82px ${display}`,'אבג ABC 123'),document.fonts.load(`800 40px ${body}`,'ניצנים אבג ABC 123')]);
    } catch { /* System fonts stay available. */ }
  }
  const rect = (x,y,w,h,fill) => { ctx.fillStyle=fill; ctx.fillRect(x,y,w,h); };
  const stroke = (x,y,w,h,color) => { ctx.lineWidth=2;ctx.strokeStyle=color;ctx.strokeRect(x,y,w,h); };
  const text = (label,y,font,color,x=700,align='center') => {
    ctx.font=font;ctx.textAlign=align;ctx.textBaseline='middle';ctx.direction='rtl';ctx.fillStyle=color;ctx.fillText(label,x,y);
  };
  const path = (points,color,width) => {
    ctx.beginPath();points.forEach(([x,y],i) => i === 0 ? ctx.moveTo(x,y) : ctx.lineTo(x,y));
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke();
  };
  const diamond = (x,y,size,color) => {
    ctx.save();ctx.translate(x,y);ctx.rotate(Math.PI/4);rect(-size/2,-size/2,size,size,color);ctx.restore();
  };
  const wrapName = (value,maxWidth) => {
    const words = value.split(/\s+/);
    let row='', rows=[];
    for (const word of words) {
      const combined = row ? `${row} ${word}` : word;
      if (ctx.measureText(combined).width <= maxWidth) { row=combined; continue; }
      if (row) rows.push(row);
      row='';
      for (const char of Array.from(word)) {
        if (row && ctx.measureText(row+char).width > maxWidth) { rows.push(row);row=''; }
        row+=char;
      }
    }
    if (row) rows.push(row);
    return rows;
  };
  const draw = () => {
    if (!nickname) {
      meta.textContent = 'סיימתן את כל התחנות! הוסיפו כינוי קבוצתי לתעודה.';
      form.hidden = false;
      return;
    }
    rect(0,0,1400,870,'#f6f0ff');
    const grad = ctx.createLinearGradient(0,870,1400,0);
    grad.addColorStop(0,'#362275');grad.addColorStop(1,'#7851cc');
    rect(22,22,1356,826,grad);
    stroke(43,43,1314,784,'#ddc8ff');
    rect(1093,42,220,6,'#a5e5ff');
    rect(87,822,175,6,'#a5e5ff');
    rect(116,83,1168,701,'#fbf8ff');
    stroke(129,96,1142,675,'#c8b4ee');
    path([[70,224],[127,167],[177,206],[234,149]],'#a98aeb',8);
    path([[1166,730],[1225,667],[1275,710],[1326,655]],'#70c9f4',8);
    diamond(234,149,15,'#6f48c5');diamond(1166,730,16,'#4e2d9f');
    for (let i=0;i<6;i++) diamond(628+i*29,733,10,i%2 ? '#4f9ed5' : '#8f68ec');
    ctx.beginPath();ctx.arc(700,167,42,0,Math.PI*2);ctx.fillStyle='#40228a';ctx.fill();
    path([[682,165],[696,179],[719,153]],'#a5e5ff',8);
    text('ניצנים  ·  מרוץ יום הנערה',246,`800 42px ${body}`,'#422080');
    text('תעודת סיום',331,`104px ${display}`,'#26124b');
    text('לקבוצה',410,`800 37px ${body}`,'#56447b');
    let size=82, lines;
    do {
      ctx.font=`${size}px ${display}`;
      lines=wrapName(nickname,940);
      if (lines.length <= 2) break;
      size-=4;
    } while (size>=38);
    rect(220,449,960,138,'#ede4ff');
    stroke(220,449,960,138,'#c7b2eb');
    lines.forEach((line,i) => text(line,519+(i-(lines.length-1)/2)*Math.min(66,size),`${lines.length>1 ? Math.min(65,size) : size}px ${display}`,'#301a63'));
    text('השלמתן את כל שש התחנות!',630,`800 47px ${body}`,'#2d1955');
    text(date,688,`800 39px ${body}`,'#52388a');
    canvas.setAttribute('aria-label',`תעודת סיום למרוץ יום הנערה של ניצנים, לקבוצה ${nickname}, ${date}. השלמתן את כל שש התחנות.`);
    const bdi=document.createElement('bdi'); bdi.textContent=nickname;
    meta.replaceChildren(bdi,` · ${date}`);
    form.hidden=true;
    byId('certificate-actions').hidden=false;
    canvas.hidden=false;
  };
  form.addEventListener('submit',event => {
    event.preventDefault();
    const text=input.value.normalize('NFC').trim().replace(/\s+/gu,' ');
    if (text.length<2 || text.length>40 || /[\p{Cc}\p{Cf}]/u.test(text)) {
      error.textContent='כתבו כינוי קבוצתי באורך 2 עד 40 תווים.';
      return;
    }
    error.textContent='';nickname=text;save('hub_certificate_name',nickname);draw();byId('save-image').focus();
  });
  byId('print-certificate').addEventListener('click',() => window.print());
  byId('save-image').addEventListener('click',() => canvas.toBlob(blob => {
    if (!blob) { error.textContent='לא הצלחנו לשמור את התמונה. נסו להדפיס במקום.';return; }
    const url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url;a.download='nitzanim-certificate.png';document.body.append(a);a.click();a.remove();
    setTimeout(() => URL.revokeObjectURL(url),60000);
  },'image/png'));
  draw();
})();

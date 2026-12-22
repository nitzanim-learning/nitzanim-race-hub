'use strict';
(() => {
  const form = document.querySelector('#feedback-form');
  const submit = document.querySelector('#feedback-submit');
  const error = document.querySelector('#feedback-error');
  const ok = document.querySelector('#feedback-ok');
  const {projectUrl, key} = window.raceData || {};
  let busy = false, request = null;
  form.hidden = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !form.reportValidity()) return;
    if (!projectUrl || !key || !crypto.randomUUID) {
      error.textContent = 'לא הצלחנו לפתוח את הטופס. רעננו את העמוד ונסו שוב.';
      error.hidden = false;
      return;
    }
    const values = new FormData(form);
    const answer = {
      enjoyment: Number(values.get('enjoyment')),
      teamwork: Number(values.get('teamwork')),
      favorite_station: Number(values.get('favorite_station'))
    };
    const signature = JSON.stringify(answer);
    // Reuse the same submission ID on a retry after an interrupted response.
    if (request?.signature !== signature) request = {id: crypto.randomUUID(), signature};
    busy = true;
    for (const field of form.elements) field.disabled = true;
    submit.textContent = 'שולחות…';
    error.hidden = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const url = new URL('rest/v1/race_feedback', projectUrl);
      const response = await fetch(url, {
        method: 'POST', signal: controller.signal, cache: 'no-store',
        headers: {'apikey': key, 'Content-Type': 'application/json', Prefer: 'return=minimal'},
        body: JSON.stringify({submission_id: request.id, ...answer})
      });
      if (!response.ok && !(response.status === 409 && (await response.json()).code === '23505')) {
        throw new Error('Submission not confirmed');
      }
      form.hidden = true;
      ok.hidden = false;
      ok.focus();
    } catch {
      error.textContent = 'לא קיבלנו אישור שהמשוב נשמר. התשובות שלכן עדיין כאן, נסו לשלוח שוב.';
      error.hidden = false;
    } finally {
      clearTimeout(timeout);
      busy = false;
      for (const field of form.elements) field.disabled = false;
      submit.textContent = 'שלחו משוב';
    }
  });
})();

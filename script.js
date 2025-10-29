
// Elements
const tagInput = document.getElementById('tagInput');
const pasteArea = document.getElementById('pasteArea');
const parseBtn  = document.getElementById('parseBtn');
const clearBtn  = document.getElementById('clearBtn');
const statusEl  = document.getElementById('status');
const formArea  = document.getElementById('formArea');
const previewEl = document.getElementById('preview');
const tabs = Array.from(document.querySelectorAll('.tab'));

// Tab state
let activeType = 'single'; // 'single' | 'fib' | 'reading'
tabs.forEach(t=>t.addEventListener('click',()=>{
  tabs.forEach(x=>x.classList.remove('active'));
  t.classList.add('active');
  activeType = t.dataset.type;
  renderPreview();
}));

// Clear
clearBtn.addEventListener('click', ()=>{
  pasteArea.value='';
  statusEl.textContent='';
  formArea.innerHTML='';
  previewEl.innerHTML='';
});

// Parse
parseBtn.addEventListener('click', ()=>{
  const raw = pasteArea.value.trim();
  if(!raw){ statusEl.innerHTML='<span class="bad">Nothing to parse.</span>'; return; }
  try{
    const parsed = parseBlock(raw, activeType);
    buildForm(parsed);
    renderPreview();
    statusEl.textContent = 'Parsed OK.';
    if(parsed.tag && !tagInput.value) tagInput.value = parsed.tag;
    if(parsed.type && parsed.type !== activeType){
      const target = tabs.find(t=>t.dataset.type === parsed.type);
      if(target){ target.click(); }
    }
  }catch(e){
    statusEl.innerHTML = `<span class="bad">${e.message}</span>`;
  }
});

function normText(s){
  return s.replace(/\r/g,'').replace(/[“”]/g,'"').replace(/[’]/g,"'");
}

// Main parser
function parseBlock(raw, fallbackType){
  const txt = normText(raw);
  const lines = txt.split('\n').map(l=>l.trim());
  const nonEmpty = lines.filter(Boolean);
  let tag=null, type=null, q=null, options=[], correct=null, source=null, extract=null;

  const qRegex = /^Q\d+[a-z]?(?:\s*\(variation\))?\.\s*(.+)$/i;

  // Meta
  for(const l of nonEmpty){
    if(/^tag:/i.test(l)){ tag = l.replace(/^tag:\s*/i,''); continue; }
    if(/^type:/i.test(l)){ 
      const t = l.replace(/^type:\s*/i,'').toLowerCase();
      type = /fill|fib/.test(t) ? 'fib' : /reading|rc/.test(t) ? 'reading' : /multi/.test(t) ? 'multi' : 'single';
      continue; 
    }
    if(/^source:/i.test(l)){ source = l.replace(/^source:\s*/i,''); continue; }
  }

  // Reading-specific capture
  if((type||fallbackType)==='reading'){
    const idxExtract = lines.findIndex(l=>/^reading extract:|^extract:/i.test(l));
    if(idxExtract !== -1){
      const idxQuestion = lines.findIndex((l,ix)=>ix>idxExtract && /^question:/i.test(l));
      const extractLines = lines.slice(idxExtract+1, idxQuestion===-1 ? undefined : idxQuestion);
      extract = extractLines.join('\n').trim();
      if(idxQuestion !== -1){
        q = lines.slice(idxQuestion+1).find(l=>l && !/^[A-D][\.\)]\s+/.test(l) && !/^correct:/i.test(l));
      }
    }
  }

  // Generic question capture
  if(!q){
    const qLine = nonEmpty.find(l=>qRegex.test(l));
    if(qLine){ q = qLine.match(qRegex)[1]; }
  }
  if(!q){
    // Fallback: first content line that's not meta, not options, not correct, not source blocks
    q = nonEmpty.find(l=>!/^tag:|^type:|^options:|^correct:|^source:|^reading extract:|^extract:|^question:/i.test(l) && !/^[A-D][\.\)]\s+/.test(l));
  }
  if(!q) throw new Error('No question text found');

  // FIB blanks
  let blanksFound = [];
  if((type||fallbackType)==='fib'){
    q = q.replace(/\{(\d)\}/g, (_,n)=>{ blanksFound.push(n); return `{${n}}`; });
    q = q.replace(/\((\d)\)/g, (_,n)=>{ if(!blanksFound.includes(n)) blanksFound.push(n); return `{${n}}`; });
  }

  // Options
  const optLine = nonEmpty.find(l=>/^options:/i.test(l));
  if(optLine){
    options = optLine.replace(/^options:\s*/i,'')
                     .split(/[\/|]/).map(s=>s.trim()).filter(Boolean);
  }else{
    const opts = nonEmpty.filter(l=>/^[A-D][\.\)]\s+/.test(l));
    if(opts.length){ options = opts.map(l=>l.replace(/^[A-D][\.\)]\s+/,'').trim()); }
  }

  // Correct
  const corrLine = nonEmpty.find(l=>/^correct:/i.test(l));
  if(corrLine){ correct = corrLine.replace(/^correct:\s*/i,'').trim(); }

  const result = { tag, type: type||fallbackType, question:q, options, correctRaw:correct, blanks: blanksFound, source, extract };
  return postValidate(result);
}

// Validation
function postValidate(obj){
  if(obj.type==='single' || obj.type==='reading'){
    if(obj.options.length < 2) throw new Error('Need at least 2 options.');
    if(!obj.correctRaw) throw new Error('Missing Correct line.');
    const letter = obj.correctRaw.replace(/[^A-D]/gi,'').toUpperCase();
    if(!letter || letter.length!==1) throw new Error('Correct must be one letter (A-D).');
    const idx = letter.charCodeAt(0)-65;
    if(idx<0 || idx>=obj.options.length) throw new Error('Correct letter out of range.');
    obj.correctIndex = idx;
  }else if(obj.type==='fib'){
    if(obj.blanks.length===0) throw new Error('No blanks found. Use (1)(2)(3) or {1}{2}{3}.');
    if(obj.blanks.length!==3) throw new Error('Exactly 3 blanks required.');
    if(obj.options.length!==9) throw new Error('Exactly 9 options required.');
    if(!obj.correctRaw) throw new Error('Missing Correct mapping line.');
    const map = {};
    const tokens = obj.correctRaw.split(/[ ,]+/).filter(Boolean);
    tokens.forEach(tok=>{
      const m = tok.match(/^\(?([123])\)?\s*=\s*(.+)$/);
      if(m){ map[m[1]] = m[2].trim(); }
    });
    if(Object.keys(map).length!==3) throw new Error('Map all three blanks in Correct.');
    for(const k of ['1','2','3']){
      const v = map[k];
      if(!obj.options.includes(v)) throw new Error(`Correct value "${v}" not in options.`);
    }
    obj.correctMap = map;
  }
  return obj;
}

// Forms
function buildForm(obj){
  formArea.innerHTML='';
  if(obj.type==='single'){
    formArea.appendChild(singleForm(obj));
  }else if(obj.type==='fib'){
    formArea.appendChild(fibForm(obj));
  }else if(obj.type==='reading'){
    formArea.appendChild(readingForm(obj));
  }else{
    formArea.innerHTML='<p>Multi-choice not implemented in this demo.</p>';
  }
}

function singleForm(obj){
  const fs = document.createElement('fieldset');
  fs.innerHTML = `<legend>Single Choice</legend>
    <div class="kv">
      <div>Tag</div><div>${(tagInput.value||obj.tag||'—')}</div>
      <div>Question</div><div><textarea id="qText" rows="3">${obj.question}</textarea></div>
    </div>
    <hr>
    <div id="opts"></div>
  `;
  const optsEl = fs.querySelector('#opts');
  obj.options.forEach((text,i)=>{
    const row = document.createElement('div');
    row.className='option-row';
    row.innerHTML = \`
      <input type="radio" name="correct" \${i===obj.correctIndex?'checked':''} />
      <span class="small">\${String.fromCharCode(65+i)}.</span>
      <input type="text" value="\${text}"/>
    \`;
    optsEl.appendChild(row);
  });
  fs.addEventListener('input', renderPreview);
  return fs;
}

function fibForm(obj){
  const fs = document.createElement('fieldset');
  fs.innerHTML = `<legend>Fill in the Blank</legend>
    <div class="kv">
      <div>Tag</div><div>${(tagInput.value||obj.tag||'—')}</div>
      <div>Template</div><div><textarea id="qText" rows="4">${obj.question}</textarea></div>
    </div>
    <hr>
    <div class="kv">
      <div>Options (9)</div>
      <div id="fibOpts"></div>
      <div>Map blanks</div>
      <div id="fibMap"></div>
    </div>
  `;
  const optWrap = fs.querySelector('#fibOpts');
  obj.options.forEach((t,i)=>{
    const row = document.createElement('div');
    row.className='option-row';
    row.innerHTML = \`
      <span class="small">\${i+1}.</span>
      <input type="text" value="\${t}" />
    \`;
    optWrap.appendChild(row);
  });
  const mapWrap = fs.querySelector('#fibMap');
  ['1','2','3'].forEach(n=>{
    const sel = document.createElement('select');
    sel.dataset.blank=n;
    obj.options.forEach(o=>{
      const opt = document.createElement('option');
      opt.value=o; opt.textContent=o;
      if(obj.correctMap && obj.correctMap[n]===o) opt.selected = true;
      sel.appendChild(opt);
    });
    mapWrap.appendChild(document.createTextNode(`Blank (${n}) `));
    mapWrap.appendChild(sel);
    mapWrap.appendChild(document.createElement('br'));
  });
  fs.addEventListener('input', renderPreview);
  return fs;
}

function readingForm(obj){
  const fs = document.createElement('fieldset');
  fs.innerHTML = `<legend>Reading Comprehension</legend>
    <div class="kv">
      <div>Tag</div><div>${(tagInput.value||obj.tag||'—')}</div>
      <div>Source</div><div><input id="qSource" value="${obj.source||''}" placeholder="TfL Driver Handbook – Section …" /></div>
      <div>Reading extract</div><div><textarea id="qExtract" rows="6">${obj.extract||''}</textarea></div>
      <div>Question</div><div><textarea id="qText" rows="3">${obj.question}</textarea></div>
    </div>
    <hr>
    <div id="opts"></div>
  `;
  const optsEl = fs.querySelector('#opts');
  obj.options.forEach((text,i)=>{
    const row = document.createElement('div');
    row.className='option-row';
    row.innerHTML = \`
      <input type="radio" name="rc_correct" \${i===obj.correctIndex?'checked':''} />
      <span class="small">\${String.fromCharCode(65+i)}.</span>
      <input type="text" value="\${text}"/>
    \`;
    optsEl.appendChild(row);
  });
  fs.addEventListener('input', renderPreview);
  return fs;
}

// Preview
function renderPreview(){
  previewEl.innerHTML='';
  if(activeType==='single'){
    const qTextEl = document.getElementById('qText'); if(!qTextEl) return;
    const rows = Array.from(document.querySelectorAll('#opts .option-row'));
    const opts = rows.map(r=>r.querySelector('input[type=text]').value);
    const idx = rows.findIndex(r=>r.querySelector('input[type=radio]').checked);
    const list = document.createElement('div');
    list.innerHTML = `<p>${qTextEl.value}</p>` + opts.map((t,i)=>`<div>${String.fromCharCode(65+i)}. ${t}${i===idx?' <em>(correct)</em>':''}</div>`).join('');
    previewEl.appendChild(list);
  }else if(activeType==='fib'){
    const qTextEl = document.getElementById('qText'); if(!qTextEl) return;
    const selMap = {};
    Array.from(document.querySelectorAll('#fibMap select')).forEach(s=>selMap[s.dataset.blank]=s.value);
    let shown = qTextEl.value.replace(/\{(\d)\}/g, (_,n)=>`<strong>(${n}) ______</strong>`);
    const list = document.createElement('div');
    list.innerHTML = `<p>${shown}</p><div class="small">Mapped: (1)=${selMap['1']} (2)=${selMap['2']} (3)=${selMap['3']}</div>`;
    const opts = Array.from(document.querySelectorAll('#fibOpts input[type=text]')).map(i=>i.value);
    list.innerHTML += '<hr>' + opts.map((t,i)=>`<span class="small">${i+1}.</span> ${t}<br>`).join('');
    previewEl.appendChild(list);
  }else if(activeType==='reading'){
    const qTextEl = document.getElementById('qText'); if(!qTextEl) return;
    const srcEl = document.getElementById('qSource');
    const exEl  = document.getElementById('qExtract');
    const rows = Array.from(document.querySelectorAll('#opts .option-row'));
    const opts = rows.map(r=>r.querySelector('input[type=text]').value);
    const idx = rows.findIndex(r=>r.querySelector('input[type=radio]').checked);
    const html = `
      <p><strong>Source:</strong> ${srcEl ? srcEl.value : ''}</p>
      <p><em>Reading extract</em>: ${exEl ? exEl.value : ''}</p>
      <p><strong>Question:</strong> ${qTextEl.value}</p>
      ${opts.map((t,i)=>`<div>${String.fromCharCode(65+i)}. ${t}${i===idx?' <em>(correct)</em>':''}</div>`).join('')}
    `;
    const wrap = document.createElement('div'); wrap.innerHTML = html;
    previewEl.appendChild(wrap);
  }
}

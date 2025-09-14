// app.js — arranged visuals by type + landing page + company theme
// State
let rawData = [];           // original normalized array-of-objects
let filteredData = [];      // after slicers applied
let charts = [];            // Chart.js instances to destroy
let theme = { primary: '#2E8B57', accent: '#f0b429' };

// ---------- COMPANY THEME SUPPORT ----------
/*
 Company colours from MLK Community Healthcare logo:
  - orange: #F7941E
  - teal:   #00AFC1
  - green:  #7CC243
*/
let companyPalette = null;

function setCompanyTheme(){
  const primary = '#00AFC1'; // teal as primary
  const accent = '#F7941E';  // orange as accent
  const third = '#7CC243';   // green
  companyPalette = [primary, accent, third];
  setTheme(primary, accent);
  try { updateAllVisuals(); } catch(e){}
}

// ---------- THEME ----------
function setTheme(primary, accent){
  theme.primary = primary;
  theme.accent = accent;
  document.documentElement.style.setProperty('--accent', primary);
  document.documentElement.style.setProperty('--accent-2', accent);
  // re-render visuals to apply colors
  try { updateAllVisuals(); } catch(e) {}
}

// ---------- LANDING ----------
document.getElementById('enterBtn').addEventListener('click', ()=> {
  document.getElementById('landing').style.display = 'none';
  document.getElementById('app').classList.remove('hidden');
});
// allow landing upload to open dashboard and parse file immediately
document.getElementById('fileInputLanding').addEventListener('change', (e)=>{
  const f = e.target.files && e.target.files[0];
  if(!f) return;
  // hide landing and show app
  document.getElementById('landing').style.display = 'none';
  document.getElementById('app').classList.remove('hidden');
  handleFile(f);
});

// ---------- UTIL: Chart lifecycle ----------
function destroyAllCharts(){
  charts.forEach(c => { try { c.destroy(); } catch(e){} });
  charts = [];
}

// ---------- PARSING & NORMALIZATION ----------
function normalizeParsedInput(input){
  if(!input || !input.length) return [];
  let out = [];
  if(Array.isArray(input[0])){ // array-of-arrays - first row is header
    const headers = input[0].map(h => (h||'').toString().trim());
    for(let i=1;i<input.length;i++){
      const row = input[i];
      if(!row || row.every(c=>c===undefined||c==='')) continue;
      const obj = {};
      for(let j=0;j<headers.length;j++) obj[headers[j] || `col${j}`] = row[j];
      out.push(obj);
    }
  } else {
    out = input.map(r=>{
      const o = {};
      Object.keys(r).forEach(k => o[(k||'').toString().trim()] = r[k]);
      return o;
    });
  }
  // convert numeric-ish strings into numbers
  return out.map(row=>{
    const o = {};
    Object.entries(row).forEach(([k,v])=>{
      if(typeof v === 'string'){
        const cleaned = v.replace(/,/g,'').trim();
        if(cleaned !== '' && !isNaN(cleaned)) { o[k]=parseFloat(cleaned); return; }
      }
      o[k]=v;
    });
    return o;
  });
}

// small helper: find key by candidate list (case-insensitive contains)
function findKey(sample, targets){
  if(!sample) return null;
  const keys = Object.keys(sample);
  for(const t of targets){
    const lt = t.toLowerCase();
    const exact = keys.find(k => k.toLowerCase() === lt);
    if(exact) return exact;
    const contains = keys.find(k => k.toLowerCase().includes(lt));
    if(contains) return contains;
  }
  return null;
}

// analyze columns: numeric / categorical / date-like
function analyzeColumns(data){
  if(!data.length) return { numeric:[], categorical:[], dateLike:[] };
  const sample = data[0];
  const keys = Object.keys(sample);
  const numeric = [], cat = [], dateLike = [];
  keys.forEach(k=>{
    const values = data.map(r => r[k]);
    const allNumbers = values.every(v => v === null || v === '' || v === undefined || typeof v === 'number' || (!isNaN(Number(v)) && v !== ''));
    const headerDate = /date|month|day|year|period|timestamp/i.test(k);
    const parseable = values.some(v => {
      if(!v && v !== 0) return false;
      if(typeof v === 'string') { const d = Date.parse(v); return !isNaN(d); }
      return false;
    });
    if(headerDate || parseable) dateLike.push(k);
    else if(allNumbers) numeric.push(k);
    else cat.push(k);
  });
  return { numeric, categorical: cat, dateLike };
}

// ---------- SLICERS ----------
function renderSlicers(data){
  const slicerDiv = document.getElementById('slicers');
  slicerDiv.innerHTML = '';
  const analysis = analyzeColumns(data);
  const categories = analysis.categorical;
  if(!categories.length){ slicerDiv.innerHTML = `<div style="color:var(--muted)">No categorical columns for slicers</div>`; return; }

  categories.forEach(col=>{
    const wrapper = document.createElement('div'); wrapper.className='slicer';
    const label = document.createElement('label'); label.innerText = col;
    const sel = document.createElement('select'); sel.dataset.col = col;
    const vals = Array.from(new Set(data.map(r=>r[col]).filter(v=>v !== undefined && v !== ''))).sort((a,b)=>String(a).localeCompare(String(b)));
    const optAll = document.createElement('option'); optAll.value='__all__'; optAll.innerText = 'All'; sel.appendChild(optAll);
    vals.forEach(v => { const o = document.createElement('option'); o.value = String(v); o.innerText = String(v); sel.appendChild(o); });
    sel.addEventListener('change', applySlicers); // global update
    wrapper.appendChild(label); wrapper.appendChild(sel);
    slicerDiv.appendChild(wrapper);
  });
}

function applySlicers(){
  const slicerDiv = document.getElementById('slicers');
  const selects = slicerDiv.querySelectorAll('select');
  const activeFilters = [];
  selects.forEach(s => {
    const col = s.dataset.col;
    const val = s.value;
    if(val !== '__all__') activeFilters.push({ col, val });
  });
  // filter rawData
  filteredData = rawData.filter(row => {
    return activeFilters.every(f => {
      const cell = row[f.col];
      return String(cell) === f.val;
    });
  });
  if(activeFilters.length === 0) filteredData = rawData.slice();
  updateAllVisuals();
}

// ---------- KPIs ----------
function buildKPIs(data){
  const kpiArea = document.getElementById('kpiArea');
  kpiArea.innerHTML = '';
  if(!data || !data.length) return;
  const columns = analyzeColumns(data);
  const headers = Object.keys(data[0]).map(h=>h.toLowerCase());
  const financeKW = ['sales','revenue','profit','income','price','amount'];
  const healthcareKW = ['admission','admit','birth','lengthofstay','los','visit','emergency','patient'];
  const hasFinance = financeKW.some(k=>headers.some(h=>h.includes(k)));
  const hasHealthcare = healthcareKW.some(k=>headers.some(h=>h.includes(k)));

  const createCard = (title, value, subtitle) => {
    const c = document.createElement('div'); c.className='kpi-card';
    const h = document.createElement('h4'); h.innerText = title;
    const p = document.createElement('p'); p.innerText = value;
    c.appendChild(h); c.appendChild(p);
    if(subtitle){ const s = document.createElement('small'); s.style.color='var(--muted)'; s.innerText=subtitle; c.appendChild(s); }
    kpiArea.appendChild(c);
  };

  if(hasFinance){
    const salesK = findKey(data[0], ['sales','amount','units','quantity']);
    const revK = findKey(data[0], ['revenue','income']);
    const profitK = findKey(data[0], ['profit','net profit']);
    const custK = findKey(data[0], ['customer','client']);
    if(salesK) createCard(`Total ${salesK}`, Number(sumColumn(data, salesK)).toLocaleString());
    if(revK) createCard(`Total ${revK}`, '$' + Number(sumColumn(data, revK)).toLocaleString());
    if(profitK) createCard(`Avg ${profitK}`, '$' + (sumColumn(data, profitK)/data.length).toFixed(2));
    if(custK) createCard(`Unique ${custK}`, uniqueCount(data, custK));
  }

  if(hasHealthcare){
    const admitK = findKey(data[0], ['admission','admit','admissions']);
    const losK = findKey(data[0], ['lengthofstay','los','length']);
    const erK = findKey(data[0], ['emergency','er','er visits','emergency visits']);
    const birthK = findKey(data[0], ['birth','births','deliveries']);
    if(admitK) createCard(`${admitK}`, sumColumn(data, admitK));
    if(losK) createCard(`Avg ${losK}`, (sumColumn(data, losK)/data.length).toFixed(2));
    if(erK) createCard(`${erK}`, sumColumn(data, erK));
    if(birthK) createCard(`${birthK}`, sumColumn(data, birthK));
  }

  const existing = kpiArea.children.length;
  if(existing < 4){
    const numeric = columns.numeric;
    const totals = numeric.map(k=>({k, tot: Math.abs(sumColumn(data, k))})).sort((a,b)=>b.tot - a.tot);
    const needed = Math.max(0, 4 - existing);
    totals.slice(0, needed).forEach(t => createCard(t.k, sumColumn(data, t.k).toLocaleString(), 'sum'));
  }

  if(kpiArea.children.length === 0){
    Object.keys(data[0]).slice(0,3).forEach(k => {
      const sample = data[0][k];
      createCard(k, typeof sample === 'number' ? sample : String(sample || '—'));
    });
  }
}

// ---------- CHART PLACEMENT: NOW ARRANGED BY TYPE ----------
function clearChartSections(){
  ['timeSeries','barCharts','donutCharts','tableCharts'].forEach(id => {
    const el = document.getElementById(id);
    if(el) el.innerHTML = '';
  });
}

function createChartCardInSection(title, parentId){
  const parent = document.getElementById(parentId);
  const card = document.createElement('div'); card.className='chart-card';
  const h = document.createElement('h4'); h.innerText = title; h.style.margin='0 0 8px 0';
  const canvas = document.createElement('canvas'); canvas.style.width='100%'; canvas.style.height='260px';
  card.appendChild(h); card.appendChild(canvas);
  parent.appendChild(card);
  return canvas;
}

// ---------- CHART BUILDING (uses sections) ----------
function buildCharts(data){
  destroyAllCharts();
  clearChartSections();
  if(!data || !data.length) return;
  const analysis = analyzeColumns(data);
  const dateKey = analysis.dateLike.length ? analysis.dateLike[0] : null;
  const numeric = analysis.numeric;
  const categorical = analysis.categorical;

  // Time series section (lines/areas)
  if(dateKey && numeric.length){
    const labels = aggregateLabelsByKey(data, dateKey, true);
    numeric.slice(0,3).forEach((k,i)=>{
      const canvas = createChartCardInSection(`Time Series — ${k}`, 'timeSeries');
      const ds = labels.map(l => sumByGroup(data, dateKey, l, k));
      charts.push(new Chart(canvas.getContext('2d'), {
        type:'line', data:{ labels, datasets:[{ label:k, data:ds, borderColor: i===0?theme.primary:theme.accent, backgroundColor:'rgba(255,255,255,0.02)', fill:true }]},
        options:{ responsive:true, maintainAspectRatio:false }
      }));
    });
  }

  // Bars section
  numeric.slice(0,4).forEach((k,i)=>{
    // if categorical exists, show by category else row-based
    if(categorical.length){
      const groupBy = categorical[0];
      const labels = Array.from(new Set(data.map(r => r[groupBy]).filter(Boolean)));
      const ds = labels.map(l => sumByGroup(data, groupBy, l, k));
      const canvas = createChartCardInSection(`${k} by ${groupBy}`, 'barCharts');
      charts.push(new Chart(canvas.getContext('2d'), { type:'bar', data:{ labels, datasets:[{ label:k, data:ds, backgroundColor: theme.primary }]}, options:{responsive:true, maintainAspectRatio:false} }));
    } else {
      const labels = data.slice(0,20).map((_,i)=>`R${i+1}`);
      const ds = data.slice(0,20).map(r => Number(r[k]||0));
      const canvas = createChartCardInSection(`${k} (first 20 rows)`, 'barCharts');
      charts.push(new Chart(canvas.getContext('2d'), { type:'bar', data:{ labels, datasets:[{ label:k, data:ds, backgroundColor: theme.primary }]}, options:{responsive:true, maintainAspectRatio:false} }));
    }
  });

  // Donut / Pie section
  if(numeric.length && categorical.length){
    const cat = categorical[0];
    const labels = Array.from(new Set(data.map(r => r[cat]).filter(Boolean)));
    numeric.slice(0,3).forEach((k,i)=>{
      const ds = labels.map(l => sumByGroup(data, cat, l, k));
      const canvas = createChartCardInSection(`Donut: ${k} by ${cat}`, 'donutCharts');
      charts.push(new Chart(canvas.getContext('2d'), { type:'doughnut', data:{ labels, datasets:[{ data:ds, backgroundColor: generatePalette(labels.length) }]}, options:{responsive:true, maintainAspectRatio:false} }));
    });
  } else if(categorical.length){
    const cat = categorical[0];
    const labels = Array.from(new Set(data.map(r => r[cat]).filter(Boolean)));
    const ds = labels.map(l => data.filter(r => r[cat] === l).length);
    const canvas = createChartCardInSection(`Distribution — ${cat}`, 'donutCharts');
    charts.push(new Chart(canvas.getContext('2d'), { type:'doughnut', data:{ labels, datasets:[{ data:ds, backgroundColor: generatePalette(labels.length) }]}, options:{responsive:true, maintainAspectRatio:false} }));
  }

  // Stacked bars: if at least two numeric & a category
  if(numeric.length >= 2 && categorical.length){
    const cat = categorical[0];
    const labels = Array.from(new Set(data.map(r => r[cat]).filter(Boolean)));
    const ds1 = labels.map(l => sumByGroup(data, cat, l, numeric[0]));
    const ds2 = labels.map(l => sumByGroup(data, cat, l, numeric[1]));
    const canvas = createChartCardInSection(`Stacked: ${numeric[0]} & ${numeric[1]} by ${cat}`, 'barCharts');
    charts.push(new Chart(canvas.getContext('2d'), { type:'bar', data:{ labels, datasets:[{ label:numeric[0], data:ds1, backgroundColor:'#4A90E2' },{ label:numeric[1], data:ds2, backgroundColor:'#50E3C2' }]}, options:{responsive:true, maintainAspectRatio:false, scales:{x:{stacked:true}, y:{stacked:true}}} }));
  }

  // Table section: small tables (for example top numeric breakdowns)
  if(numeric.length && categorical.length){
    const cat = categorical[0];
    numeric.slice(0,2).forEach(k=>{
      const labels = Array.from(new Set(data.map(r => r[cat]).filter(Boolean)));
      const rows = labels.map(l => ({ cat: l, val: sumByGroup(data, cat, l, k) }))
        .sort((a,b)=>b.val - a.val).slice(0,10);
      const container = document.getElementById('tableCharts');
      const card = document.createElement('div'); card.className='chart-card';
      const h = document.createElement('h4'); h.innerText = `Top ${k} by ${cat}`; card.appendChild(h);
      const table = document.createElement('table'); table.style.width='100%';
      const thead = document.createElement('thead'); const thr = document.createElement('tr'); ['Category', 'Value'].forEach(t=>{ const th=document.createElement('th'); th.innerText=t; thr.appendChild(th); }); thead.appendChild(thr);
      const tbody = document.createElement('tbody');
      rows.forEach(r => { const tr=document.createElement('tr'); const td1=document.createElement('td'); td1.innerText=r.cat; const td2=document.createElement('td'); td2.innerText = r.val; tr.appendChild(td1); tr.appendChild(td2); tbody.appendChild(tr); });
      table.appendChild(thead); table.appendChild(tbody); card.appendChild(table);
      container.appendChild(card);
    });
  }

  // final table preview below
  renderTablePreview(data);
}

// ---------- helper utilities ----------
function createChartCard(title, type, parentId){
  // kept in case older code uses it - but prefer createChartCardInSection
  return createChartCardInSection(title, parentId);
}

function sumColumn(data, col){
  return data.reduce((s,r)=>s + (isNaN(Number(r[col])) ? 0 : Number(r[col]||0)), 0);
}
function uniqueCount(data, col){ return new Set(data.map(r=>r[col]).filter(v=>v !== undefined && v !== '')).size; }
function sumByGroup(data, groupCol, groupValue, valueCol){
  return data.filter(r => String(r[groupCol]) === String(groupValue)).reduce((s,r)=>s + (isNaN(Number(r[valueCol]))?0:Number(r[valueCol]||0)), 0);
}
function aggregateLabelsByKey(data, key, trySortDates=false){
  let labels = Array.from(new Set(data.map(r => r[key]).filter(Boolean)));
  if(trySortDates){
    const withDates = labels.map(l => ({ raw:l, parsed: Date.parse(l) })).filter(x=>!isNaN(x.parsed));
    if(withDates.length === labels.length){
      labels = withDates.sort((a,b)=>a.parsed - b.parsed).map(x=>x.raw);
    }
  }
  return labels;
}

// ---------- PALETTE: prefer companyPalette when set ----------
function generatePalette(n){
  const base = ['#2E8B57','#f0b429','#4caf50','#2196f3','#ff9800','#f44336','#9c27b0','#009688','#8e44ad','#e67e22'];
  if(Array.isArray(companyPalette) && companyPalette.length){
    const result = [];
    for(let i=0;i<n;i++){
      if(i < companyPalette.length) result.push(companyPalette[i]);
      else result.push(base[(i - companyPalette.length) % base.length]);
    }
    return result;
  }
  return Array.from({length:n}, (_,i)=>base[i % base.length]);
}

// Table preview for first 100 rows
function renderTablePreview(data){
  const tableDiv = document.getElementById('tablePreview');
  tableDiv.innerHTML = '';
  if(!data.length){ tableDiv.innerHTML='<div style="color:var(--muted)">No data</div>'; return; }
  const table = document.createElement('table');
  const thead = document.createElement('thead'), tbody = document.createElement('tbody');
  const keys = Object.keys(data[0]);
  const trh = document.createElement('tr'); keys.forEach(k => { const th = document.createElement('th'); th.innerText = k; trh.appendChild(th); }); thead.appendChild(trh);
  data.slice(0,100).forEach(row => {
    const tr = document.createElement('tr');
    keys.forEach(k => {
      const td = document.createElement('td'); td.innerText = row[k] === undefined || row[k] === null ? '' : String(row[k]); tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(thead); table.appendChild(tbody); tableDiv.appendChild(table);
}

// ---------- top-level update ----------
function updateAllVisuals(){
  buildKPIs(filteredData);
  buildCharts(filteredData);
  // update slicer summary (if present)
  try {
    const selects = Array.from(document.querySelectorAll('#slicers select'));
    const active = selects.filter(s=>s.value && s.value !== '__all__').map(s => `${s.dataset.col}: ${s.value}`);
    const ssum = document.getElementById('slicerSummary');
    if(ssum) ssum.innerText = active.length ? active.join(' • ') : 'No filters';
  } catch(e){}
}

// ---------- file handling ----------
function handleFile(f){
  const name = f.name.toLowerCase();
  if(name.endsWith('.csv') || name.endsWith('.txt')){
    Papa.parse(f, { header:true, dynamicTyping:true, skipEmptyLines:true, complete(results){
      rawData = normalizeParsedInput(results.data);
      filteredData = rawData.slice();
      renderSlicers(rawData);
      updateAllVisuals();
    }, error(err){ console.error(err); alert('CSV parse failed'); }});
  } else {
    const reader = new FileReader();
    reader.onload = e => {
      try{
        const data = new Uint8Array(e.target.result);
        const wb = XLSX.read(data, { type:'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const aoa = XLSX.utils.sheet_to_json(ws, { header:1, raw:false, defval:'' });
        rawData = normalizeParsedInput(aoa);
        filteredData = rawData.slice();
        renderSlicers(rawData);
        updateAllVisuals();
      } catch(err){
        console.error(err);
        alert('Excel parse failed');
      }
    };
    reader.readAsArrayBuffer(f);
  }
}

// main input listeners
document.getElementById('fileInput').addEventListener('change', (ev)=>{
  const f = ev.target.files && ev.target.files[0];
  if(!f) return;
  handleFile(f);
});
document.getElementById('fileInputLanding').addEventListener('change', (ev)=>{
  const f = ev.target.files && ev.target.files[0];
  if(!f) return;
  handleFile(f);
});

// ---------- small helper findKey duplicate-free ----------
function findKey(sample, targets){
  if(!sample) return null;
  const keys = Object.keys(sample);
  for(const t of targets){
    const lt = t.toLowerCase();
    const exact = keys.find(k => k.toLowerCase() === lt);
    if(exact) return exact;
    const contains = keys.find(k=> k.toLowerCase().includes(lt));
    if(contains) return contains;
  }
  return null;
}
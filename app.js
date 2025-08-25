// Ensure libraries (JSZip/FileSaver)
function loadScript(src){
  return new Promise((resolve, reject)=>{
    const s = document.createElement('script');
    s.src = src; s.async = true; s.crossOrigin = 'anonymous'; s.referrerPolicy = 'no-referrer';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Failed to load '+src));
    document.head.appendChild(s);
  });
}
async function ensureDeps(){
  if(typeof window.JSZip === 'undefined'){
    const cdn = [
      'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
      'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
      'https://unpkg.com/jszip@3.10.1/dist/jszip.min.js'
    ];
    for(const u of cdn){ try{ await loadScript(u); if(window.JSZip) break; }catch{} }
  }
  if(typeof window.saveAs === 'undefined'){
    const cdn = [
      'https://cdnjs.cloudflare.com/ajax/libs/FileSaver.js/2.0.5/FileSaver.min.js',
      'https://cdn.jsdelivr.net/npm/file-saver@2.0.5/dist/FileSaver.min.js',
      'https://unpkg.com/file-saver@2.0.5/dist/FileSaver.min.js'
    ];
    for(const u of cdn){ try{ await loadScript(u); if(window.saveAs) break; }catch{} }
  }
  return { hasZip: !!window.JSZip, hasSaver: !!window.saveAs };
}

// Format support (AVIF/WebP)
function testFormat(dataURI){
  return new Promise(res=>{ const i=new Image(); i.onload=()=>res(true); i.onerror=()=>res(false); i.src=dataURI; });
}
const support = { avif:false, webp:false };
(async function detectSupport(){
  support.webp = await testFormat('data:image/webp;base64,UklGRiIAAABXRUJQVlA4ICAAAADwAQCdASoEAAQAAVAfCWkA');
  support.avif = await testFormat('data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAG1pZjFhdmlmAAACAG1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAAAAAAAAA=');
})();

const $ = (sel) => document.querySelector(sel);

const photosInput = $('#photos');
const logoInput   = $('#logo');
const wmTextInput = $('#wmText');
const wmSizeInput = $('#wmSize');
const wmColorInput= $('#wmColor');

const logoPosition = $('#logoPosition');
const logoScale    = $('#logoScale');
const logoOpacity  = $('#logoOpacity');
const logoMargin   = $('#logoMargin');

const textPosition = $('#textPosition');
const textOpacity  = $('#textOpacity');
const textMargin   = $('#textMargin');
const strokeToggle = $('#strokeToggle');
const strokeAlpha  = $('#strokeAlpha');

const cropTop     = $('#cropTop');
const cropRight   = $('#cropRight');
const cropBottom  = $('#cropBottom');
const cropLeft    = $('#cropLeft');

const countInfo   = $('#countInfo');
const processBtn  = $('#processBtn');
const refreshBtn  = $('#refreshBtn');
const clearBtn    = $('#clearBtn');
const previewWrap = $('#wmPreview');
const bar         = $('#bar');
const statusEl    = $('#status');

const depsStatus  = $('#depsStatus');
const selfTestBtn = $('#selfTestBtn');
const testLog     = $('#testLog');

const dlModeSel   = $('#dlMode');
const jpgQInput   = $('#jpgQ');

const errorBox    = $('#errorBox');

const state = { files: [], logoBlobUrl: null, logoImg: null, canvases: [] };

function logError(msg){
  const line = document.createElement('div'); line.textContent = msg; line.className='mono';
  errorBox.appendChild(line);
}

// init deps
(async function initDeps(){
  const { hasZip, hasSaver } = await ensureDeps();
  depsStatus.textContent = `JSZip: ${hasZip? 'OK':'Missing'} | FileSaver: ${hasSaver? 'OK':'Missing'}`;
  depsStatus.className = hasZip && hasSaver ? 'ok' : 'warn';
})();

// Default logo
(function preloadDefaultLogo(){
  const img = new Image();
  img.onload = () => { state.logoImg = img; };
  img.onerror = () => {};
  img.src = 'logo.png';
})();

// Sniff type
async function sniffType(file){
  const buf = await file.slice(0, 16).arrayBuffer();
  const b = new Uint8Array(buf);
  const startsWith = (...seq)=> seq.every((v,i)=> b[i]===v );
  if(b.length>=3 && startsWith(0xFF,0xD8,0xFF)) return 'image/jpeg';
  if(b.length>=8 && startsWith(0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A)) return 'image/png';
  if(b.length>=4 && startsWith(0x47,0x49,0x46,0x38)) return 'image/gif';
  if(b.length>=12 && b[0]===0x52&&b[1]===0x49&&b[2]===0x46&&b[3]===0x46 && b[8]===0x57&&b[9]===0x45&&b[10]===0x42&&b[11]===0x50) return 'image/webp';
  if(b.length>=12 && (String.fromCharCode(...b.slice(4,8))==='ftyp') && (String.fromCharCode(...b.slice(8,12)).startsWith('avif') || String.fromCharCode(...b.slice(8,12)).startsWith('avis'))) return 'image/avif';
  return 'unknown';
}

logoInput.addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if(!f) return;
  const type = (f.type||'').toLowerCase();
  if(type==='image/svg+xml' || f.name.toLowerCase().endsWith('.svg')){
    logError('SVG logo is not supported (please use PNG with transparency).');
    state.logoImg = null;
    logoInput.value='';
    return;
  }
  if(state.logoBlobUrl) URL.revokeObjectURL(state.logoBlobUrl);
  state.logoBlobUrl = URL.createObjectURL(f);
  const img = new Image();
  img.onload = () => { state.logoImg = img; };
  img.onerror = () => { logError('Logo could not be decoded. Convert it to PNG and try again.'); state.logoImg=null; };
  img.src = state.logoBlobUrl;
});

photosInput.addEventListener('change', async (e)=>{
  errorBox.textContent='';
  const all = Array.from(e.target.files || []);
  const ok = []; const skipped=[];
  for(const f of all){
    const sniffed = await sniffType(f);
    let supported = false;
    if(['image/jpeg','image/png','image/gif'].includes(sniffed)) supported = true;
    else if(sniffed==='image/webp' && support.webp) supported = true;
    else if(sniffed==='image/avif' && support.avif) supported = true;
    if(!supported){ skipped.push({file:f, reason:`Unsupported or mislabeled format`}); continue; }
    ok.push(f);
  }
  state.files = ok;
  countInfo.textContent = `${state.files.length} files selected` + (skipped.length? `, ${skipped.length} skipped` : '');
  if(skipped.length){ logError(`Skipped: ${skipped.map(x=>x.file.name+ ' ['+x.reason+']').join(', ')}`); }
  await buildPreviews();
});

clearBtn.addEventListener('click', () => {
  photosInput.value = '';
  logoInput.value = '';
  state.files = [];
  state.canvases = [];
  countInfo.textContent = '0 files selected';
  previewWrap.innerHTML = '';
  bar.style.width = '0%';
  statusEl.textContent = '';
  errorBox.textContent = '';
});

function clamp(v,min,max){ return Math.max(min, Math.min(max, v)); }

function drawWithCrop(photoImg, crop){
  const srcW = photoImg.naturalWidth || photoImg.width;
  const srcH = photoImg.naturalHeight || photoImg.height;
  const left   = clamp(crop.left||0, 0, srcW);
  const top    = clamp(crop.top||0, 0, srcH);
  const right  = clamp(crop.right||0, 0, srcW);
  const bottom = clamp(crop.bottom||0, 0, srcH);
  const sx = left;
  const sy = top;
  const sw = clamp(srcW - left - right, 1, srcW - sx);
  const sh = clamp(srcH - top - bottom, 1, srcH - sy);
  const c = document.createElement('canvas');
  c.width = sw; c.height = sh;
  const ctx = c.getContext('2d');
  ctx.drawImage(photoImg, sx, sy, sw, sh, 0, 0, sw, sh);
  return { canvas: c, ctx, w: sw, h: sh };
}

function placeRect(cw, ch, w, h, pos, m){
  let x=0,y=0;
  switch(pos){
    case 'br': x = cw - w - m; y = ch - h - m; break;
    case 'bl': x = m; y = ch - h - m; break;
    case 'tr': x = cw - w - m; y = m; break;
    case 'tl': x = m; y = m; break;
    case 'c':  x = (cw - w)/2; y = (ch - h)/2; break;
  }
  return {x,y};
}

function drawOverlays(baseCanvas, logoImg, opts){
  const { canvas: c, ctx } = baseCanvas;
  const cw = c.width, ch = c.height;

  // Logo
  if(logoImg){
    try{
      const scaleRatio = clamp((opts.logo.scalePct/100), 0.01, 1);
      const lw = Math.round(cw * scaleRatio);
      const lh = Math.round(lw * (logoImg.naturalHeight || logoImg.height) / (logoImg.naturalWidth || logoImg.width));
      const {x,y} = placeRect(cw, ch, lw, lh, opts.logo.position, opts.logo.margin);
      ctx.globalAlpha = clamp(opts.logo.opacity/100, 0, 1);
      ctx.drawImage(logoImg, x, y, lw, lh);
      ctx.globalAlpha = 1;
    }catch(e){ logError('Logo draw failed: '+(e.message||e)); }
  }

  // Text
  if(opts.text.content && opts.text.content.trim().length){
    try{
      const fontPx = clamp(opts.text.size||48, 8, 400);
      ctx.font = `bold ${fontPx}px sans-serif`;
      ctx.fillStyle = opts.text.color || '#FFFFFF';
      ctx.textBaseline = 'top';
      const metrics = ctx.measureText(opts.text.content);
      const tw = metrics.width; const th = fontPx;
      const {x,y} = placeRect(cw, ch, tw, th, opts.text.position, opts.text.margin);
      ctx.globalAlpha = clamp(opts.text.opacity/100, 0, 1);
      if(opts.text.stroke){
        ctx.lineWidth = Math.max(1, Math.round(fontPx/14));
        ctx.strokeStyle = `rgba(0,0,0,${clamp((opts.text.strokeAlpha??35)/100,0,1)})`;
        ctx.strokeText(opts.text.content, x, y);
      }
      ctx.fillText(opts.text.content, x, y);
      ctx.globalAlpha = 1;
    }catch(e){ logError('Text draw failed: '+(e.message||e)); }
  }

  return c;
}

function loadImageFromFile(file){
  return new Promise((resolve, reject)=>{
    if(file.size < 32){ reject(new Error('File is too small / invalid')); return; }
    try{
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('File could not be decoded as an image.')); };
      img.src = url;
    }catch(e){ reject(e); }
  });
}

async function toJpgBlob(canvas, quality){
  return new Promise(res => {
    if(canvas.toBlob){ canvas.toBlob(res, 'image/jpeg', quality); }
    else { const data = canvas.toDataURL('image/jpeg', quality); fetch(data).then(r=>r.blob()).then(res); }
  });
}

function ts(){
  const d=new Date();
  const pad=n=>String(n).padStart(2,'0');
  return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

// Build full-size previews
async function buildPreviews(){
  previewWrap.innerHTML='';
  state.canvases = [];
  if(!state.files.length){ return; }

  const opts = {
    logo: {
      position: logoPosition.value,
      scalePct: parseInt(logoScale.value, 10),
      opacity: parseInt(logoOpacity.value, 10),
      margin: parseInt(logoMargin.value, 10)
    },
    text: {
      content: wmTextInput.value || '',
      size: parseInt(wmSizeInput.value, 10),
      color: wmColorInput.value,
      position: textPosition.value,
      opacity: parseInt(textOpacity.value, 10),
      margin: parseInt(textMargin.value, 10),
      stroke: strokeToggle.value === 'on',
      strokeAlpha: parseInt(strokeAlpha.value, 10)
    }
  };
  const crop = {
    top: parseInt(cropTop.value, 10) || 0,
    right: parseInt(cropRight.value, 10) || 0,
    bottom: parseInt(cropBottom.value, 10) || 0,
    left: parseInt(cropLeft.value, 10) || 0
  };

  bar.style.width = '0%';
  statusEl.textContent = 'Building full‑size previews…';

  let processed = 0; let failed = 0;
  for(const file of state.files){
    try{
      const photoImg = await loadImageFromFile(file);
      const base = drawWithCrop(photoImg, crop);
      const canvas = drawOverlays(base, state.logoImg || null, opts);
      const currentIndex = state.canvases.length;
      state.canvases.push(canvas);

      const card = document.createElement('div');
      card.className='card';
      card.dataset.index = String(currentIndex); // mark index
      const img = document.createElement('img');
      img.style.width='100%';
      img.loading='lazy';
      img.src = canvas.toDataURL('image/jpeg', 0.85);
      card.appendChild(img);
      previewWrap.appendChild(card);
    }catch(err){ failed++; logError(`Preview failed for ${file.name}: ${err.message||err}`); }
    processed++;
    bar.style.width = Math.round((processed/state.files.length)*100) + '%';
    await new Promise(r=>setTimeout(r));
  }

  statusEl.textContent = `Preview ready (${state.canvases.length} ok, ${failed} failed)`;
}

// Event delegation for opening modal reliably
previewWrap.addEventListener('click', (e)=>{
  const card = e.target.closest && e.target.closest('.card');
  if(!card) return;
  const idx = Number(card.dataset.index || 0);
  openModal(idx);
});

async function downloadFromCanvases(){
  if(!state.canvases.length){ alert('Create preview first (upload photos or click Refresh Preview).'); return; }
  const quality = Math.max(0.5, Math.min(1, parseFloat(jpgQInput.value)||0.92));
  const stamp = ts();
  const blobs = [];
  let i=0;
  for(const c of state.canvases){
    const b = await toJpgBlob(c, quality); blobs.push(b);
    bar.style.width = Math.round(((++i)/state.canvases.length)*100) + '%';
    await new Promise(r=>setTimeout(r));
  }

  const { hasZip } = await ensureDeps();
  const mode = dlModeSel.value === 'auto' ? (hasZip ? 'zip' : 'files') : dlModeSel.value;
  statusEl.textContent = mode==='zip' ? 'Creating ZIP…' : 'Preparing downloads…';

  if(mode==='zip'){
    try{
      const zip = new JSZip();
      let idx=1; for(const b of blobs){ zip.file(`${stamp}-image-${String(idx++).padStart(2,'0')}.jpg`, b); }
      const content = await zip.generateAsync({type:'blob'});
      if(window.saveAs){ saveAs(content, `watermarked_${stamp}.zip`); }
      else { const a=document.createElement('a'); a.download=`watermarked_${stamp}.zip`; a.href=URL.createObjectURL(content); document.body.appendChild(a); a.click(); URL.revokeObjectURL(a.href); a.remove(); }
    }catch(e){ logError('ZIP failed: '+(e.message||e)); await downloadIndividually(blobs, stamp); }
  } else {
    await downloadIndividually(blobs, stamp);
  }

  statusEl.textContent = 'Download complete.';
}

async function downloadIndividually(blobs, stamp){
  let i=1;
  for(const b of blobs){
    const a=document.createElement('a');
    a.download = `${stamp}-image-${String(i++).padStart(2,'0')}.jpg`;
    a.href = URL.createObjectURL(b);
    document.body.appendChild(a); a.click();
    URL.revokeObjectURL(a.href); a.remove();
    await new Promise(r=>setTimeout(r));
  }
}

// Modal
const wmModal    = document.getElementById('wmModal');
const wmModalImg = document.getElementById('wmModalImg');
const wmPrevBtn  = document.getElementById('wmPrev');
const wmNextBtn  = document.getElementById('wmNext');
const wmCloseBtn = document.getElementById('wmClose');
const wmDlBtn    = document.getElementById('wmDownload');

let modalIndex = 0;
function openModal(index){
  if(!state.canvases.length) return;
  modalIndex = Math.max(0, Math.min(state.canvases.length-1, index|0));
  try{
    wmModalImg.src = state.canvases[modalIndex].toDataURL('image/jpeg', 0.96);
  }catch(e){ wmModalImg.removeAttribute('src'); }
  wmModal.classList.add('open');
  wmModal.setAttribute('aria-hidden','false');
  document.body.style.overflow='hidden';
}
function closeModal(){
  wmModal.classList.remove('open');
  wmModal.setAttribute('aria-hidden','true');
  document.body.style.overflow='';
}
function modalPrev(){ openModal((modalIndex-1+state.canvases.length)%state.canvases.length); }
function modalNext(){ openModal((modalIndex+1)%state.canvases.length); }
function modalDownload(){
  const d = new Date(); const pad=n=>String(n).padStart(2,'0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  state.canvases[modalIndex].toBlob((blob)=>{
    const a=document.createElement('a');
    a.download = `${stamp}-image-${String(modalIndex+1).padStart(2,'0')}.jpg`;
    a.href = URL.createObjectURL(blob); document.body.appendChild(a); a.click(); URL.revokeObjectURL(a.href); a.remove();
  }, 'image/jpeg', Math.max(0.5, Math.min(1, parseFloat(jpgQInput.value)||0.92)));
}

wmPrevBtn.addEventListener('click', modalPrev);
wmNextBtn.addEventListener('click', modalNext);
wmCloseBtn.addEventListener('click', closeModal);
wmDlBtn.addEventListener('click', modalDownload);
// close when clicking backdrop
wmModal.addEventListener('click', (e)=>{ if(e.target && e.target.classList && e.target.classList.contains('wm-modal__backdrop')) closeModal(); });
window.addEventListener('keydown', (e)=>{
  if(!wmModal.classList.contains('open')) return;
  if(e.key==='Escape') closeModal();
  if(e.key==='ArrowLeft') modalPrev();
  if(e.key==='ArrowRight') modalNext();
});

// Events
refreshBtn.addEventListener('click', buildPreviews);
processBtn.addEventListener('click', downloadFromCanvases);

// Auto-refresh on option changes
;['logoPosition','logoScale','logoOpacity','logoMargin','textPosition','textOpacity','textMargin','strokeToggle','strokeAlpha','wmText','wmSize','wmColor','cropTop','cropRight','cropBottom','cropLeft']
  .forEach(id=>{
    const el = document.getElementById(id);
    if(!el) return;
    let t; el.addEventListener('input', ()=>{ clearTimeout(t); t=setTimeout(buildPreviews, 350); });
    el.addEventListener('change', ()=>{ clearTimeout(t); t=setTimeout(buildPreviews, 350); });
  });

// Self‑tests
selfTestBtn.addEventListener('click', async () => {
  testLog.textContent = '';
  const out = [];
  const dep = await ensureDeps();
  out.push(`Deps → JSZip: ${dep.hasZip? 'OK':'FAIL'}, FileSaver: ${dep.hasSaver? 'OK':'WARN (optional)'}`);

  const c1=document.createElement('canvas'); c1.width=400; c1.height=300; const ctx1=c1.getContext('2d');
  ctx1.fillStyle='#224'; ctx1.fillRect(0,0,400,300); ctx1.fillStyle='#fff'; ctx1.font='bold 24px sans-serif'; ctx1.fillText('TEST-2', 150, 140);
  const blob1 = await toJpgBlob(c1, 0.9);
  out.push(`Canvas→JPEG: ${blob1 ? 'OK':'FAIL'}`);

  if(dep.hasZip){
    try{ const zip=new JSZip(); zip.file('t.jpg', blob1); const z=await zip.generateAsync({type:'blob'}); out.push(`ZIP build: ${z ? 'OK':'FAIL'}`); }
    catch(e){ out.push('ZIP build: FAIL ('+e.message+')'); }
  } else { out.push('ZIP build: SKIPPED (JSZip missing)'); }

  const c2=document.createElement('canvas'); c2.width=320; c2.height=240; const ctx2=c2.getContext('2d'); ctx2.fillStyle='#933'; ctx2.fillRect(0,0,320,240);
  const img2=new Image(); img2.src=c2.toDataURL('image/png'); await new Promise(r=>img2.onload=r);
  let ok4=false; try{ const base=drawWithCrop(img2,{top:500,right:500,bottom:500,left:500}); const b=await toJpgBlob(base.canvas,0.9); ok4=!!b; }catch(e){ ok4=false; }
  out.push(`Crop OOB: ${ok4?'OK':'FAIL'}`);

  let ok5=false; try{ const bad = new File([new Blob(['NOTIMG'])], 'bad.jpg', {type:'image/jpeg'}); await loadImageFromFile(bad); ok5=false; }catch{ ok5=true; }
  out.push(`Invalid image reject: ${ok5?'OK':'FAIL'}`);

  testLog.innerHTML = out.map(line=>`<div>${line}</div>`).join('');
});

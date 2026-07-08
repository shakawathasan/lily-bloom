import { FILTERS, getFilter } from './filters.js';
import { HandTracker } from './hands.js';
import { audio } from './audio.js';
import { renderStrip, downloadCanvas } from './strip.js';

/* ---------------------------------------------------------------- */
/* DOM refs                                                          */
/* ---------------------------------------------------------------- */
const $ = sel => document.querySelector(sel);

const videoEl = $('#webcam');
const previewCanvas = $('#preview');
const previewCtx = previewCanvas.getContext('2d');
const grainCanvas = $('#grainOverlay');
const grainCtx = grainCanvas.getContext('2d');
const vignetteEl = $('#vignette');
const lightLeaksEl = $('#lightLeaks');
const captureBuffer = $('#captureBuffer');

const idleHint = $('#idleHint');
const idleStatus = $('#idleStatus');
const cameraRig = $('#cameraRig');
const filterPanel = $('#filterPanel');
const filterStripEl = $('#filterStrip');
const layoutChoicesEl = $('#layoutChoices');
const timerChoicesEl = $('#timerChoices');
const startCaptureBtn = $('#startCaptureBtn');
const cancelBtn = $('#cancelBtn');

const countdownLayer = $('#countdownLayer');
const countdownNumber = $('#countdownNumber');
const shotProgress = $('#shotProgress');
const flashEl = $('#flash');

const printerDock = $('#printerDock');
const stripWrap = $('#stripWrap');
const stripCanvas = $('#stripCanvas');

const resultActions = $('#resultActions');
const captionInput = $('#captionInput');
const downloadBtn = $('#downloadBtn');
const downloadHiResBtn = $('#downloadHiResBtn');
const printBtn = $('#printBtn');
const shareBtn = $('#shareBtn');
const anotherBtn = $('#anotherBtn');

const permissionNotice = $('#permissionNotice');
const enableCamBtn = $('#enableCamBtn');
const soundToggle = $('#soundToggle');
const statusLamp = $('#statusLamp');

/* ---------------------------------------------------------------- */
/* App state                                                         */
/* ---------------------------------------------------------------- */
const state = {
  phase: 'boot', // boot | idle | active | countdown | developing | result
  filterIndex: 0,
  layout: 4,
  timerSeconds: 7,
  shots: [],
  shotIndex: 0,
  pinchZoom: false,
  soundOn: true,
};

let tracker = null;
let lastFrameTime = 0;
let grainTick = 0;
let scratchSeeds = [];

/* ---------------------------------------------------------------- */
/* Camera bootstrap                                                  */
/* ---------------------------------------------------------------- */
async function startCamera(){
  try{
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 960 }, facingMode: 'user' },
      audio: false
    });
    videoEl.srcObject = stream;
    await videoEl.play();
    permissionNotice.setAttribute('aria-hidden', 'true');
    setPhase('idle');
    resizeCanvases();
    requestAnimationFrame(renderLoop);

    tracker = new HandTracker(videoEl, onHandUpdate);
    await tracker.init();
    tracker.start();
  }catch(err){
    permissionNotice.setAttribute('aria-hidden', 'false');
    idleStatus.textContent = 'Camera permission needed';
    console.error('Camera error', err);
  }
}

enableCamBtn.addEventListener('click', startCamera);
window.addEventListener('resize', resizeCanvases);

function resizeCanvases(){
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  [previewCanvas, grainCanvas].forEach(c => {
    c.width = window.innerWidth * dpr;
    c.height = window.innerHeight * dpr;
  });
}

/* ---------------------------------------------------------------- */
/* Render loop — draws video + all filter FX onto previewCanvas      */
/* ---------------------------------------------------------------- */
function renderLoop(t){
  requestAnimationFrame(renderLoop);
  if(videoEl.readyState < 2) return;

  const filter = getFilter(FILTERS[state.filterIndex].id);
  const w = previewCanvas.width, h = previewCanvas.height;

  previewCtx.save();
  previewCtx.filter = filter.css;
  drawCover(previewCtx, videoEl, w, h);
  previewCtx.restore();

  // color tint
  if(filter.tint){
    previewCtx.fillStyle = filter.tint;
    previewCtx.fillRect(0,0,w,h);
  }

  // cheap chromatic aberration: offset red/blue screen passes
  if(filter.aberration > 0.15){
    const off = filter.aberration * (w/1000);
    previewCtx.save();
    previewCtx.globalCompositeOperation = 'screen';
    previewCtx.globalAlpha = 0.16;
    previewCtx.filter = 'brightness(1.4) saturate(2) sepia(1) hue-rotate(-50deg)'; // reddish
    drawCover(previewCtx, videoEl, w, h, off, 0);
    previewCtx.filter = 'brightness(1.4) saturate(2) sepia(1) hue-rotate(150deg)'; // bluish
    drawCover(previewCtx, videoEl, w, h, -off, 0);
    previewCtx.restore();
  }

  // dreamy fade
  if(filter.fade > 0){
    previewCtx.fillStyle = `rgba(255,255,255,${filter.fade})`;
    previewCtx.fillRect(0,0,w,h);
  }

  // film burn edge glow
  if(filter.burn){
    const t2 = (t/4000) % 1;
    const grad = previewCtx.createRadialGradient(w*(0.1+t2*0.1), h*0.85, 0, w*(0.1+t2*0.1), h*0.85, h*0.9);
    grad.addColorStop(0, 'rgba(255,140,20,0.55)');
    grad.addColorStop(0.4, 'rgba(255,60,0,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    previewCtx.fillStyle = grad;
    previewCtx.fillRect(0,0,w,h);
  }

  // VHS scanlines
  if(filter.scanlines){
    previewCtx.save();
    previewCtx.globalAlpha = 0.12;
    previewCtx.fillStyle = '#000';
    for(let y=0;y<h;y+=3) previewCtx.fillRect(0,y,w,1);
    previewCtx.restore();
    if(Math.random() < 0.03){
      previewCtx.fillStyle = 'rgba(255,255,255,0.08)';
      const jy = Math.random()*h;
      previewCtx.fillRect(0, jy, w, 4);
    }
  }

  // old magazine halftone dots
  if(filter.halftone){
    previewCtx.save();
    previewCtx.globalAlpha = 0.06;
    previewCtx.fillStyle = '#000';
    const step = Math.max(4, w/220);
    for(let y=0;y<h;y+=step){
      for(let x=(y/step)%2===0?0:step/2; x<w; x+=step){
        previewCtx.beginPath();
        previewCtx.arc(x,y, step*0.28, 0, Math.PI*2);
        previewCtx.fill();
      }
    }
    previewCtx.restore();
  }

  // analog flicker
  const flicker = 1 + (Math.random()-0.5) * 0.02;
  previewCtx.save();
  previewCtx.globalAlpha = Math.abs(flicker-1);
  previewCtx.fillStyle = flicker > 1 ? '#fff' : '#000';
  previewCtx.fillRect(0,0,w,h);
  previewCtx.restore();

  // ambient DOM overlays reflect current filter strength
  vignetteEl.style.opacity = 0.4 + filter.vignette*0.6;
  lightLeaksEl.style.opacity = filter.leak;

  // grain overlay (redrawn every 3rd frame for perf) + occasional scratch
  grainTick++;
  if(grainTick % 3 === 0){
    drawGrain(filter.grain);
  }
  if(filter.scratches > 0 && Math.random() < filter.scratches*0.06){
    drawScratch();
  }
}

function drawCover(ctx, source, w, h, offX=0, offY=0){
  const sw = source.videoWidth || source.width;
  const sh = source.videoHeight || source.height;
  if(!sw || !sh) return;
  const sr = sw/sh, dr = w/h;
  let dw, dh, dx, dy;
  if(sr > dr){ dh = h; dw = h*sr; dy = 0; dx = (w-dw)/2; }
  else{ dw = w; dh = w/sr; dx = 0; dy = (h-dh)/2; }
  ctx.drawImage(source, dx+offX, dy+offY, dw, dh);
}

function drawGrain(intensity){
  const w = grainCanvas.width, h = grainCanvas.height;
  const imgData = grainCtx.createImageData(w, h);
  const d = imgData.data;
  const alpha = Math.floor(intensity * 90);
  for(let i=0;i<d.length;i+=4){
    const v = Math.random()*255;
    d[i]=v; d[i+1]=v; d[i+2]=v; d[i+3]=alpha;
  }
  grainCtx.putImageData(imgData, 0, 0);
}

function drawScratch(){
  const w = grainCanvas.width, h = grainCanvas.height;
  const x = Math.random()*w;
  grainCtx.save();
  grainCtx.globalAlpha = 0.25 + Math.random()*0.3;
  grainCtx.strokeStyle = Math.random() > 0.5 ? '#fff' : '#111';
  grainCtx.lineWidth = 1 + Math.random();
  grainCtx.beginPath();
  grainCtx.moveTo(x, 0);
  grainCtx.lineTo(x + (Math.random()-0.5)*40, h);
  grainCtx.stroke();
  grainCtx.restore();
}

/* ---------------------------------------------------------------- */
/* Phase / state machine                                             */
/* ---------------------------------------------------------------- */
function setPhase(next){
  state.phase = next;
  idleHint.setAttribute('aria-hidden', String(next !== 'idle'));
  cameraRig.setAttribute('aria-hidden', String(!['active','countdown'].includes(next)));
  filterPanel.setAttribute('aria-hidden', String(next !== 'active'));
  countdownLayer.setAttribute('aria-hidden', String(next !== 'countdown'));
  resultActions.setAttribute('aria-hidden', String(next !== 'result'));
  statusLamp.style.background = next === 'idle' ? '#8a5a3a' : '#e0483c';

  if(next === 'idle'){
    idleStatus.textContent = 'Looking for you…';
    state.shots = [];
    state.shotIndex = 0;
    audio.stopAmbience();
  }
  if(next === 'active'){
    audio.startAmbience();
  }
}

/* ---------------------------------------------------------------- */
/* Filter panel UI                                                   */
/* ---------------------------------------------------------------- */
function buildFilterStrip(){
  filterStripEl.innerHTML = '';
  FILTERS.forEach((f, i) => {
    const btn = document.createElement('button');
    btn.className = 'filter-thumb' + (i === state.filterIndex ? ' active' : '');
    btn.dataset.index = i;
    btn.innerHTML = `<span class="swatch" style="background:linear-gradient(135deg,#8a6a42,#3a2a1a); filter:${f.css}"></span><span class="fname">${f.name}</span>`;
    btn.addEventListener('click', () => selectFilter(i));
    filterStripEl.appendChild(btn);
  });
}

function selectFilter(i){
  state.filterIndex = (i + FILTERS.length) % FILTERS.length;
  [...filterStripEl.children].forEach((el, idx) => el.classList.toggle('active', idx === state.filterIndex));
  filterStripEl.children[state.filterIndex]?.scrollIntoView({behavior:'smooth', inline:'center', block:'nearest'});
}

layoutChoicesEl.addEventListener('click', e => {
  const btn = e.target.closest('.chip'); if(!btn) return;
  state.layout = parseInt(btn.dataset.layout, 10);
  [...layoutChoicesEl.children].forEach(c => c.classList.toggle('active', c === btn));
});
timerChoicesEl.addEventListener('click', e => {
  const btn = e.target.closest('.chip'); if(!btn) return;
  state.timerSeconds = parseInt(btn.dataset.timer, 10);
  [...timerChoicesEl.children].forEach(c => c.classList.toggle('active', c === btn));
});

startCaptureBtn.addEventListener('click', beginCaptureSequence);
cancelBtn.addEventListener('click', () => setPhase('idle'));

/* ---------------------------------------------------------------- */
/* Hand gesture wiring                                                */
/* ---------------------------------------------------------------- */
function onHandUpdate(res){
  if(state.phase === 'idle'){
    idleStatus.textContent = res.count === 0 ? 'Looking for you…' : res.count === 1 ? 'Raise your other hand too' : 'Hands detected!';
    if(res.twoHandsStable){
      activateBooth();
    }
  } else if(state.phase === 'active'){
    if(res.openPalmStable){
      setPhase('idle');
      return;
    }
    if(res.thumbsUpStable){
      beginCaptureSequence();
      return;
    }
    if(res.swipe){
      selectFilter(state.filterIndex + (res.swipe === 'left' ? 1 : -1));
    }
    setPinchZoom(res.pinch);
  } else {
    setPinchZoom(false);
  }
}

function setPinchZoom(active){
  if(active === state.pinchZoom) return;
  state.pinchZoom = active;
  previewCanvas.style.transform = active ? 'scaleX(-1) scale(1.035)' : 'scaleX(-1) scale(1)';
  previewCanvas.style.transition = 'transform .25s ease-out';
}

function activateBooth(){
  setPhase('active');
  audio.focusClick();
}

/* ---------------------------------------------------------------- */
/* Capture sequence                                                  */
/* ---------------------------------------------------------------- */
async function beginCaptureSequence(){
  if(state.phase === 'countdown' || state.phase === 'developing') return;
  state.shots = [];
  state.shotIndex = 0;
  setPhase('countdown');
  runNextShot();
}

function runNextShot(){
  shotProgress.textContent = `Shot ${state.shotIndex+1} of ${state.layout}`;
  countdownLayer.setAttribute('aria-hidden', 'false');
  let remaining = state.timerSeconds;
  countdownNumber.textContent = remaining;
  restartCountAnim();
  audio.beep(660);

  const tick = setInterval(() => {
    remaining--;
    if(remaining <= 0){
      clearInterval(tick);
      capturePhoto();
      return;
    }
    countdownNumber.textContent = remaining;
    restartCountAnim();
    audio.beep(remaining <= 2 ? 990 : 660);
    if(remaining <= 3) pulseZoomIn();
  }, 1000);
}

function restartCountAnim(){
  countdownNumber.classList.remove('shotDone-pulse');
  void countdownNumber.offsetWidth; // reflow to restart animation
  countdownNumber.style.animation = 'none';
  void countdownNumber.offsetWidth;
  countdownNumber.style.animation = '';
}

function pulseZoomIn(){
  previewCanvas.style.transition = 'transform .9s ease-out';
  previewCanvas.style.transform = 'scaleX(-1) scale(1.06)';
}

function capturePhoto(){
  audio.shutter();
  flashEl.classList.remove('flash-fire'); void flashEl.offsetWidth;
  flashEl.classList.add('flash-fire');

  // grab the currently rendered (filtered) preview frame
  const bctx = captureBuffer.getContext('2d');
  captureBuffer.width = previewCanvas.width;
  captureBuffer.height = previewCanvas.height;
  bctx.save();
  bctx.translate(captureBuffer.width, 0);
  bctx.scale(-1, 1); // un-mirror isn't desired; keep mirrored like what user sees
  bctx.drawImage(previewCanvas, 0, 0);
  bctx.restore();
  const dataUrl = captureBuffer.toDataURL('image/jpeg', 0.92);
  state.shots.push(dataUrl);

  previewCanvas.style.transform = 'scaleX(-1) scale(1)';
  countdownLayer.setAttribute('aria-hidden', 'true');

  state.shotIndex++;
  if(state.shotIndex < state.layout){
    setTimeout(() => {
      countdownLayer.setAttribute('aria-hidden', 'false');
      runNextShot();
    }, 1200);
  } else {
    setTimeout(developStrip, 700);
  }
}

/* ---------------------------------------------------------------- */
/* Develop + print                                                   */
/* ---------------------------------------------------------------- */
async function developStrip(){
  setPhase('developing');
  audio.filmRoll(1.0);
  await renderStrip(stripCanvas, state.shots, { caption: captionInput.value.trim(), scale: 1.4 });

  printerDock.setAttribute('aria-hidden', 'false');
  stripWrap.classList.remove('eject');
  void stripWrap.offsetWidth;
  audio.printerHum(1.5);

  setTimeout(() => {
    stripWrap.classList.add('eject');
    audio.polaroidEject();
  }, 350);

  setTimeout(() => {
    setPhase('result');
    resultActions.setAttribute('aria-hidden', 'false');
  }, 2100);
}

/* ---------------------------------------------------------------- */
/* Result actions                                                    */
/* ---------------------------------------------------------------- */
downloadBtn.addEventListener('click', () => downloadCanvas(stripCanvas, `lumiere-strip-${Date.now()}.png`));

downloadHiResBtn.addEventListener('click', async () => {
  const hiRes = document.createElement('canvas');
  await renderStrip(hiRes, state.shots, { caption: captionInput.value.trim(), scale: 3.2 });
  downloadCanvas(hiRes, `lumiere-strip-hires-${Date.now()}.png`);
});

printBtn.addEventListener('click', () => window.print());

shareBtn.addEventListener('click', async () => {
  try{
    const blob = await new Promise(res => stripCanvas.toBlob(res, 'image/png'));
    const file = new File([blob], 'lumiere-strip.png', {type:'image/png'});
    if(navigator.canShare && navigator.canShare({files:[file]})){
      await navigator.share({files:[file], title:'My Lumière Booth strip'});
    } else {
      downloadCanvas(stripCanvas, `lumiere-strip-${Date.now()}.png`);
      alert('Sharing isn\'t supported on this browser — downloaded the strip instead.');
    }
  }catch(e){ /* user cancelled share sheet */ }
});

anotherBtn.addEventListener('click', () => {
  printerDock.setAttribute('aria-hidden', 'true');
  stripWrap.classList.remove('eject');
  captionInput.value = '';
  setPhase('active');
});

/* ---------------------------------------------------------------- */
/* Sound toggle                                                      */
/* ---------------------------------------------------------------- */
soundToggle.addEventListener('click', () => {
  state.soundOn = !state.soundOn;
  audio.setEnabled(state.soundOn);
  soundToggle.textContent = state.soundOn ? '🔊' : '🔇';
});

/* ---------------------------------------------------------------- */
/* Boot                                                               */
/* ---------------------------------------------------------------- */
buildFilterStrip();
permissionNotice.setAttribute('aria-hidden', 'false');
idleHint.setAttribute('aria-hidden', 'true');

// Autoplay policies require a user gesture before AudioContext / camera
// can start smoothly — the Enable Camera button doubles as that gesture.

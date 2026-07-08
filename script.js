(function(){
  const sceneCanvas = document.getElementById('scene');
  const ctx = sceneCanvas.getContext('2d');
  const pipCanvas = document.getElementById('pipCanvas');
  const pctx = pipCanvas.getContext('2d');
  const video = document.getElementById('cam');
  const overlay = document.getElementById('overlay');
  const startBtn = document.getElementById('startBtn');
  const statusEl = document.getElementById('status');
  const statusText = document.getElementById('statusText');
  const bgUpload = document.getElementById('bgUpload');
  const bgReset = document.getElementById('bgReset');

  let W=0, H=0;
  function resize(){
    W = sceneCanvas.width = window.innerWidth;
    H = sceneCanvas.height = window.innerHeight;
    pipCanvas.width = 300; pipCanvas.height = 224;
  }
  window.addEventListener('resize', resize);
  resize();

  // ---- background image upload ----
  let customBg = null; // HTMLImageElement or null
  bgUpload.addEventListener('change', (e)=>{
    const file = e.target.files && e.target.files[0];
    if(!file) return;
    const reader = new FileReader();
    reader.onload = (ev)=>{
      const img = new Image();
      img.onload = ()=>{ customBg = img; bgReset.classList.add('show'); };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
  bgReset.addEventListener('click', ()=>{
    customBg = null;
    bgUpload.value = '';
    bgReset.classList.remove('show');
  });

  function drawCoverImage(img){
    const canvasRatio = W/H;
    const imgRatio = img.width/img.height;
    let sx,sy,sw,sh;
    if(imgRatio > canvasRatio){
      sh = img.height; sw = sh*canvasRatio;
      sx = (img.width - sw)/2; sy = 0;
    } else {
      sw = img.width; sh = sw/canvasRatio;
      sx = 0; sy = (img.height - sh)/2;
    }
    ctx.drawImage(img, sx,sy,sw,sh, 0,0,W,H);
    // soft warm vignette so the flower & UI stay legible on any photo
    const vg = ctx.createRadialGradient(W*0.5,H*0.55,H*0.15,W*0.5,H*0.55,H*0.85);
    vg.addColorStop(0,'rgba(20,12,18,0)');
    vg.addColorStop(1,'rgba(20,12,18,0.45)');
    ctx.fillStyle = vg;
    ctx.fillRect(0,0,W,H);
    ctx.fillStyle = 'rgba(20,12,18,0.12)';
    ctx.fillRect(0,0,W,H);
  }

  // ---- bloom state ----
  let bloomTarget = 0;      // 0 closed bud, 1 fully open
  let bloom = 0;            // smoothed
  let handPresent = false;
  let lastSeen = 0;
  let handLandmarks = null;

  function dist(a,b){
    return Math.hypot(a.x-b.x, a.y-b.y, (a.z||0)-(b.z||0));
  }

  // ---- MediaPipe setup ----
  const hands = new Hands({
    locateFile:(f)=>`https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}`
  });
  hands.setOptions({
    maxNumHands:1,
    modelComplexity:1,
    minDetectionConfidence:0.6,
    minTrackingConfidence:0.6
  });
  hands.onResults(onResults);

  function onResults(results){
    if(results.multiHandLandmarks && results.multiHandLandmarks.length>0){
      const lm = results.multiHandLandmarks[0];
      handLandmarks = lm;
      handPresent = true;
      lastSeen = performance.now();

      const thumbTip = lm[4], indexTip = lm[8];
      const wrist = lm[0], middleMcp = lm[9];
      const handScale = Math.max(dist(wrist, middleMcp), 0.001);
      const pinchDist = dist(thumbTip, indexTip) / handScale;

      // pinchDist roughly ranges ~0.15 (touching) to ~1.6 (spread wide)
      const openAt = 1.1, closedAt = 0.35;
      let t = (openAt - pinchDist) / (openAt - closedAt);
      t = Math.min(1, Math.max(0, t));
      bloomTarget = t;
    } else {
      handPresent = false;
    }
  }

  let camera = null;
  startBtn.addEventListener('click', async ()=>{
    startBtn.disabled = true;
    startBtn.textContent = 'Starting…';
    try{
      camera = new Camera(video, {
        onFrame: async ()=>{ await hands.send({image:video}); },
        width:640, height:480
      });
      await camera.start();
      overlay.classList.add('hidden');
    }catch(e){
      startBtn.disabled = false;
      startBtn.textContent = 'Camera blocked — try again';
    }
  });

  // ---- drawing helpers ----
  function lerp(a,b,t){ return a+(b-a)*t; }

  function drawBackground(t){
    if(customBg){ drawCoverImage(customBg); return; }
    // t: 0..1 subtle day cycle drift based on bloom, purely decorative
    const g = ctx.createLinearGradient(0,0,0,H);
    g.addColorStop(0, '#5B4A7C');
    g.addColorStop(0.35, '#B4607A');
    g.addColorStop(0.62, '#FF9E6D');
    g.addColorStop(1, '#FFD79A');
    ctx.fillStyle = g;
    ctx.fillRect(0,0,W,H);

    // sun
    const sunY = H*0.62 - bloom*H*0.06;
    const sunX = W*0.5;
    const sunR = Math.min(W,H)*0.09;
    const glow = ctx.createRadialGradient(sunX,sunY,0,sunX,sunY,sunR*3.2);
    glow.addColorStop(0,'rgba(255,224,170,0.9)');
    glow.addColorStop(1,'rgba(255,224,170,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(sunX,sunY,sunR*3.2,0,Math.PI*2); ctx.fill();
    ctx.fillStyle = '#FFEFD2';
    ctx.beginPath(); ctx.arc(sunX,sunY,sunR,0,Math.PI*2); ctx.fill();

    // soft hill silhouette
    ctx.fillStyle = 'rgba(58,30,45,0.55)';
    ctx.beginPath();
    ctx.moveTo(0,H*0.82);
    ctx.quadraticCurveTo(W*0.25,H*0.74,W*0.5,H*0.8);
    ctx.quadraticCurveTo(W*0.75,H*0.86,W,H*0.78);
    ctx.lineTo(W,H); ctx.lineTo(0,H); ctx.closePath(); ctx.fill();

    // stars fading in as evening deepens toward top
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for(let i=0;i<40;i++){
      const sx = (i*197)%W;
      const sy = (i*83)%(H*0.4);
      const flick = 0.3 + 0.4*Math.abs(Math.sin(i*12.9 + performance.now()*0.0006));
      ctx.globalAlpha = flick*(1 - sy/(H*0.4));
      ctx.beginPath(); ctx.arc(sx,sy,1.3,0,Math.PI*2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawStem(baseX,baseY,height,sway){
    ctx.strokeStyle = '#4F7A5B';
    ctx.lineWidth = Math.max(4, H*0.006);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(baseX, baseY);
    ctx.quadraticCurveTo(baseX + sway, baseY - height*0.55, baseX, baseY - height);
    ctx.stroke();

    // a couple of leaves
    ctx.fillStyle = '#4F7A5B';
    [0.35, 0.62].forEach((f,i)=>{
      const lx = baseX + sway*f*0.7 + (i===0?-1:1)*10;
      const ly = baseY - height*f;
      ctx.save();
      ctx.translate(lx,ly);
      ctx.rotate((i===0?-0.9:0.9));
      ctx.beginPath();
      ctx.ellipse(0,0, height*0.09, height*0.03, 0, 0, Math.PI*2);
      ctx.fill();
      ctx.restore();
    });
  }

  // draws one lily petal, elongated & pointed, curling back at the tip when open
  function drawPetal(len, wide, curl, colorInner, colorOuter){
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.bezierCurveTo(
      wide, len*0.28,
      wide*0.55, len*(0.85 - curl*0.25),
      0, len*(1 + curl*0.18)
    );
    ctx.bezierCurveTo(
      -wide*0.55, len*(0.85 - curl*0.25),
      -wide, len*0.28,
      0, 0
    );
    ctx.closePath();
    const g = ctx.createLinearGradient(0,0,0,len);
    g.addColorStop(0, colorInner);
    g.addColorStop(1, colorOuter);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(231,182,92,0.25)';
    ctx.stroke();
  }

  function drawLily(cx, cy, scale, b){
    // b: bloom 0..1
    const petalCount = 6;
    const closedLen = scale*0.55;
    const openLen = scale*1.15;
    const len = lerp(closedLen, openLen, b);
    const wide = lerp(scale*0.16, scale*0.42, b);
    const curl = b; // reflex outward as it opens
    const spread = lerp(0.06, 1, b); // how far petals fan from vertical bud

    ctx.save();
    ctx.translate(cx, cy);

    // outer ring of petals (drawn first, behind)
    for(let i=0;i<petalCount;i++){
      const angle = (i/petalCount)*Math.PI*2;
      const fan = angle * spread + Math.PI; // pointing outward/up when open
      ctx.save();
      ctx.rotate(fan*0.5 + Math.PI); // orient bud upward
      ctx.rotate((i - (petalCount-1)/2) * lerp(0.25, 0.95, b));
      drawPetal(len, wide, curl, '#FFFBF4', b>0.15?'#F3AFC0':'#EDEAE0');
      ctx.restore();
    }

    // center / stamens appear as it opens
    if(b>0.2){
      ctx.globalAlpha = Math.min(1,(b-0.2)/0.5);
      ctx.fillStyle = '#E7B65C';
      ctx.beginPath(); ctx.arc(0, -len*0.12, scale*0.05, 0, Math.PI*2); ctx.fill();
      for(let s=0;s<6;s++){
        const a = (s/6)*Math.PI*2;
        const sx = Math.cos(a)*scale*0.09;
        const sy = -len*0.12 + Math.sin(a)*scale*0.09;
        ctx.strokeStyle = '#C98A3B';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0,-len*0.12); ctx.lineTo(sx,sy); ctx.stroke();
        ctx.fillStyle = '#B5461E';
        ctx.beginPath(); ctx.ellipse(sx,sy,2.5,4,a,0,Math.PI*2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();

    // gentle glow when fully open
    if(b>0.6){
      ctx.save();
      const glowAlpha = (b-0.6)/0.4*0.35;
      const glow = ctx.createRadialGradient(cx,cy-len*0.3,0,cx,cy-len*0.3,scale*1.6);
      glow.addColorStop(0, `rgba(255,236,200,${glowAlpha})`);
      glow.addColorStop(1, 'rgba(255,236,200,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(cx,cy-len*0.3,scale*1.6,0,Math.PI*2); ctx.fill();
      ctx.restore();
    }
  }

  function drawPip(){
    pctx.save();
    pctx.clearRect(0,0,pipCanvas.width,pipCanvas.height);
    if(video.readyState>=2){
      pctx.drawImage(video,0,0,pipCanvas.width,pipCanvas.height);
    }
    if(handLandmarks){
      pctx.fillStyle = '#7fd396';
      handLandmarks.forEach(p=>{
        pctx.beginPath();
        pctx.arc(p.x*pipCanvas.width, p.y*pipCanvas.height, 3, 0, Math.PI*2);
        pctx.fill();
      });
    }
    pctx.restore();
  }

  function loop(){
    const now = performance.now();
    const recentlySeen = handPresent && (now - lastSeen < 400);
    statusEl.classList.toggle('live', recentlySeen);
    statusText.textContent = recentlySeen ? 'hand tracked' : 'no hand';
    if(!recentlySeen){ bloomTarget = lerp(bloomTarget, 0, 0.02); }

    bloom = lerp(bloom, bloomTarget, 0.12);

    drawBackground(bloom);

    const baseX = W*0.5;
    const baseY = H*0.88;
    const stemHeight = H*0.42;
    const sway = Math.sin(performance.now()*0.0007)*8;
    drawStem(baseX, baseY, stemHeight, sway);
    drawLily(baseX + sway, baseY - stemHeight, Math.min(W,H)*0.16, bloom);

    drawPip();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();

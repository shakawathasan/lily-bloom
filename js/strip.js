// Composes captured frames into a realistic photo-booth strip: white
// border, rounded corners, paper grain, timestamp, caption & logo.

function roundRectPath(ctx, x, y, w, h, r){
  ctx.beginPath();
  ctx.moveTo(x+r, y);
  ctx.arcTo(x+w, y, x+w, y+h, r);
  ctx.arcTo(x+w, y+h, x, y+h, r);
  ctx.arcTo(x, y+h, x, y, r);
  ctx.arcTo(x, y, x+w, y, r);
  ctx.closePath();
}

function paperNoise(ctx, w, h, alpha=0.05){
  const imgData = ctx.getImageData(0,0,w,h);
  const d = imgData.data;
  for(let i=0;i<d.length;i+=4){
    const n = (Math.random()-0.5) * 255 * alpha;
    d[i] += n; d[i+1] += n; d[i+2] += n;
  }
  ctx.putImageData(imgData, 0, 0);
}

function formatTimestamp(date){
  const pad = n => String(n).padStart(2,'0');
  const dateStr = `${pad(date.getMonth()+1)}/${pad(date.getDate())}/${String(date.getFullYear()).slice(2)}`;
  let h = date.getHours();
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  const timeStr = `${pad(h)}:${pad(date.getMinutes())} ${ampm}`;
  return `${dateStr}  ${timeStr}`;
}

/**
 * @param {HTMLCanvasElement} outCanvas target canvas to draw onto
 * @param {string[]} photoDataUrls array of dataURLs (already filtered) in order
 * @param {object} opts { caption, scale }
 */
export async function renderStrip(outCanvas, photoDataUrls, opts={}){
  const scale = opts.scale || 1;
  const n = photoDataUrls.length;

  const photoW = 480 * scale;
  const photoH = 320 * scale;
  const border = 26 * scale;
  const gap = 14 * scale;
  const footerH = 100 * scale;
  const cornerR = 10 * scale;

  const stripW = photoW + border*2;
  const stripH = border + n*photoH + (n-1)*gap + footerH;

  outCanvas.width = stripW;
  outCanvas.height = stripH;
  const ctx = outCanvas.getContext('2d');

  // paper base
  ctx.save();
  roundRectPath(ctx, 0, 0, stripW, stripH, 18*scale);
  ctx.clip();
  const paperGrad = ctx.createLinearGradient(0,0,stripW,stripH);
  paperGrad.addColorStop(0, '#fbf7ee');
  paperGrad.addColorStop(1, '#f2ead9');
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0,0,stripW,stripH);

  // load images then draw
  const images = await Promise.all(photoDataUrls.map(src => new Promise((res, rej)=>{
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = src;
  })));

  images.forEach((img, i) => {
    const y = border + i*(photoH+gap);
    roundRectPath(ctx, border, y, photoW, photoH, cornerR);
    ctx.save();
    ctx.clip();
    // cover-fit draw
    const ir = img.width/img.height, pr = photoW/photoH;
    let sw, sh, sx, sy;
    if(ir > pr){ sh = img.height; sw = sh*pr; sy = 0; sx = (img.width-sw)/2; }
    else{ sw = img.width; sh = sw/pr; sx = 0; sy = (img.height-sh)/2; }
    ctx.drawImage(img, sx, sy, sw, sh, border, y, photoW, photoH);
    // subtle inner vignette per frame for cohesion
    const vg = ctx.createRadialGradient(border+photoW/2, y+photoH/2, photoH*0.2, border+photoW/2, y+photoH/2, photoH*0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(20,10,5,0.28)');
    ctx.fillStyle = vg;
    ctx.fillRect(border, y, photoW, photoH);
    ctx.restore();

    // thin frame line
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 1*scale;
    roundRectPath(ctx, border+0.5, y+0.5, photoW-1, photoH-1, cornerR);
    ctx.stroke();
  });

  // footer: timestamp, caption, logo
  const footerY = border + n*photoH + (n-1)*gap;
  ctx.fillStyle = '#3a2c1c';
  ctx.textAlign = 'center';

  ctx.font = `${13*scale}px 'Space Mono', monospace`;
  ctx.globalAlpha = 0.75;
  ctx.fillText(formatTimestamp(new Date()), stripW/2, footerY + 26*scale);
  ctx.globalAlpha = 1;

  if(opts.caption){
    ctx.font = `italic ${18*scale}px 'Fraunces', serif`;
    ctx.fillStyle = '#4a3420';
    wrapCenteredText(ctx, opts.caption, stripW/2, footerY + 54*scale, stripW - border*2, 22*scale);
  }

  ctx.font = `700 ${12*scale}px 'Work Sans', sans-serif`;
  ctx.fillStyle = '#9b7a45';
  ctx.globalAlpha = 0.9;
  ctx.fillText('L U M I È R E   B O O T H', stripW/2, stripH - 14*scale);
  ctx.globalAlpha = 1;

  // paper grain + tiny imperfections
  paperNoise(ctx, stripW, stripH, 0.035);

  // a couple of soft dust specks / scratches for authenticity
  ctx.globalAlpha = 0.12;
  for(let i=0;i<14;i++){
    ctx.fillStyle = Math.random()>0.5 ? '#000' : '#fff';
    ctx.beginPath();
    ctx.arc(Math.random()*stripW, Math.random()*stripH, Math.random()*1.4*scale, 0, Math.PI*2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  // outer soft shadow ring already handled via CSS drop-shadow on wrapper
  return outCanvas;
}

function wrapCenteredText(ctx, text, cx, y, maxWidth, lineHeight){
  const words = text.split(' ');
  let line = '';
  const lines = [];
  for(const w of words){
    const test = line ? line + ' ' + w : w;
    if(ctx.measureText(test).width > maxWidth && line){
      lines.push(line); line = w;
    } else line = test;
  }
  if(line) lines.push(line);
  const startY = y - (lines.length-1)*lineHeight/2;
  lines.forEach((l, i) => ctx.fillText(l, cx, startY + i*lineHeight));
}

export function downloadCanvas(canvas, filename){
  const a = document.createElement('a');
  a.download = filename;
  a.href = canvas.toDataURL('image/png');
  document.body.appendChild(a);
  a.click();
  a.remove();
}

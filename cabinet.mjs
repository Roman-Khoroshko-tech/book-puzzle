// Малюнок під ігровими елементами. Усі розміри, крім обрамлення, беруться з рівня.
export function drawCabinet(canvas,level,cols,rows,step) {
  const ratio = Math.min(3,Math.max(2,window.devicePixelRatio));
  const W = cols*step, H = rows*step;
  const margin = 17;
  canvas.width = Math.ceil((W+margin*2)*ratio);
  canvas.height = Math.ceil((H+margin*2)*ratio);
  canvas.style.inset = -margin+'px';
  canvas.style.width = W+margin*2+'px';
  canvas.style.height = H+margin*2+'px';
  const pen = canvas.getContext('2d');
  pen.scale(canvas.width/(W+2*margin),canvas.height/(H+2*margin));
  pen.translate(margin,margin);
  const ink = '#432136', brass = '#ffdb87';
  function box(x,y,w,h,color,r=0) {
    pen.fillStyle = color;
    pen.beginPath();
    pen.roundRect(x,y,w,h,r);
    pen.fill();
  }
  function blend(x,y,dx,dy,...colors) {
    const g = pen.createLinearGradient(x,y,x+dx,y+dy);
    colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));
    return g;
  }
  function stud(x,y,r) {
    box(x-r,y-r+.6,2*r,2*r,ink,r);
    box(x-r,y-r,2*r,2*r,blend(x,y-r,0,2*r,'#fff6ac','#ffbc57','#a95035'),r);
  }
  function star(x,y,r) {
    pen.fillStyle = brass;
    pen.beginPath();
    for (let i=0;i<8;i++) {
      const a = i*Math.PI/4, size = i%2 ? r*.35 : r;
      pen.lineTo(x+size*Math.cos(a),y+size*Math.sin(a));
    }
    pen.fill();
  }

  // Маска всіх ніш. Спільний контур не залишає швів на складених полицях.
  const open = Array.from({length:rows},()=>Array(cols).fill(false));
  const holes = new Path2D();
  for (const c of level.cells) {
    for (const p of c.parts ?? [{x:0,y:0,w:c.w,h:c.h}]) {
      const x = c.x+p.x, y = c.y+p.y;
      holes.rect(x*step,y*step,p.w*step,p.h*step);
      for (let j=y;j<y+p.h;j++) open[j].fill(true,x,x+p.w);
    }
  }

  // Шпон. Довгі волокна огинають сучки, кожна дошка має свій відтінок.
  pen.save();
  pen.clip(holes);
  const plank = W/Math.max(1,Math.round(W/Math.max(24,step*2)));
  for (let i=0;i*plank<W-.01;i++) {
    const x=i*plank, knot=H*((i*0.618+.32)%1);
    box(x,0,plank+1,H,['#894952','#914f51','#88444a','#83404b','#924d4b'][i%5]);
    box(x,0,1,H,'#371e345c');
    box(x+1,0,1,H,'#f1a3643d');
    for (let j=1;j<7;j++) {
      const u = x+plank*j/7.6, bend = (j<4?-1:1)*plank*.16;
      pen.beginPath();
      pen.moveTo(u,0);
      pen.bezierCurveTo(u+4,knot*.6,u+bend,knot-16,u+bend,knot);
      pen.bezierCurveTo(u+bend,knot+22,u-5,H*.94,u,H);
      pen.strokeStyle = j%2 ? '#ffc58413' : '#431b391e';
      pen.lineWidth = j%3 ? .65 : 1.3;
      pen.stroke();
    }
    pen.beginPath();
    pen.ellipse(x+plank*.45,knot,plank*.085,plank*.33,0,0,2*Math.PI);
    pen.stroke();
  }
  box(0,0,W,H,blend(0,0,W,0,'#30132955','#ffbe6326','#3c102c44'));

  // Зсуви зворотної маски дають внутрішні грані й тінь під кожною дошкою.
  const wall = new Path2D(holes);
  wall.rect(-W,-H,3*W,3*H);
  const depth = Math.min(step*.58,13);
  function face(dx,dy,color,blur=0) {
    pen.save();
    pen.translate(dx,dy);
    pen.shadowColor = '#220d23';
    pen.shadowBlur = blur*ratio;
    pen.fillStyle = color;
    pen.fill(wall,'evenodd');
    pen.restore();
  }
  face(0,depth,'#421e30',depth*1.6);
  face(depth,0,'#542739');
  face(-depth,0,'#6c303c');
  face(0,-depth*.7,'#bd6950');
  face(0,-depth*.7+1,'#a35242');
  face(0,-1,'#ffae68');
  face(0,1,'#291526');
  pen.restore();

  // Об’єднуємо проміжки однакової ширини в дошки або фасади шухляд.
  function panel(x,y,w,h) {
    box(x,y,w,h,ink);
    const upright = h>w;
    const wood = blend(x,y,upright?w:0,upright?0:h,'#ffc17a','#d27c4c','#b65c3b','#863738');
    box(x+.6,y+.6,w-1.2,h-1.2,wood,1);
    if (w>=3*step && h>=2*step && w>36 && h>20) {
      box(x+3,y+3,w-6,h-6,'#813738',3);
      box(x+4,y+4,w-8,h-8,blend(x,y,0,h,'#ad503c','#dd8454'),3);
      box(x+w/2-10,y+h/2-3,20,7,ink,4);
      box(x+w/2-9,y+h/2-2.5,18,5,'#ae633c',3);
      stud(x+w/2,y+h/2,3.7);
    } else if (Math.max(w,h)>22 && Math.min(w,h)>5) {
      for (const t of [4,Math.max(w,h)-4]) stud(x+(upright?w/2:t),y+(upright?t:h/2),1.2);
      if (upright) box(x+w*.4,y+8,w*.2,h-16,'#6e2c3180',2);
      else box(x+8,y+h*.58,w-16,1,'#75303188',1);
    }
  }
  for (let y=0;y<rows;y++) for (let x=0;x<cols;) {
    if (open[y][x]) { x++; continue; }
    let end=x+1, bottom=y+1;
    while (end<cols && !open[y][end]) end++;
    while (bottom<rows && !open[bottom].slice(x,end).some(Boolean) &&
      (x===0 || open[bottom][x-1]) && (end===cols || open[bottom][end])) bottom++;
    panel(x*step,y*step,(end-x)*step,(bottom-y)*step);
    for (let j=y;j<bottom;j++) open[j].fill(true,x,end);
    x=end;
  }

  // Профільовані стійки, опори, цоколь і карниз із латунною зіркою.
  for (const x of [-9,W]) {
    box(x,-2,9,H+4,ink);
    box(x+1,0,7,H,blend(x,0,8,0,'#8f3934','#f69d60','#b05a41','#713036'));
    box(x+4,6,1,H-12,'#753538');
    for (const y of [0,H-5]) box(x,y,9,5,'#dd8450',1);
    box(x-1,H+5,12,9,ink,4);
    box(x,H+6,10,6,'#b65940',3);
  }
  for (const y of [-11,H]) {
    box(-12,y, W+24,11,ink,3);
    box(-10,y+1,W+20,8,blend(0,y,0,9,'#ffb260','#b2583c','#743035'),2);
    box(-13,y-1,W+26,6,ink,3);
    box(-12,y,W+24,4,blend(0,y,0,4,'#ffdd91','#f79659','#c06345'),2);
    for (const x of [-5,W+5]) stud(x,y+6.5,1.5);
  }
  const mid = W/2;
  box(mid-13,-13,26,12,ink,6);
  box(mid-12,-12,24,10,'#813745',5);
  star(mid,-7,5);
  for (const k of [-1,1]) stud(mid+k*8,-7,1.25);
}

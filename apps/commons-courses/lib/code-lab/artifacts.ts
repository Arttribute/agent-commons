import { pieces, worldMatrix } from "./assembly.ts";
import type { Model3D } from "./model.ts";

// Both previews and the standalone Arcade document receive this same small
// scene. Store local geometry and its complete world transform, never prompts,
// classroom metadata, other code drafts or private image URLs.
export function gameGeometry(model?: Model3D) {
  if (!model) return [];
  const shapes = model.items.flatMap((p, i) => {
    if (p.opened) return [];
    const matrix = worldMatrix(model, i);
    const children = pieces(p);
    return (children.length ? children : [p]).map((child) => {
      const transform = children.length
        ? matrix.clone().multiply(worldMatrix({ items: [child], name: "" }, 0))
        : matrix;
      return {
        shape: child.shape,
        size: child.size,
        color: child.color,
        m: transform.elements.map((n) => Math.round(n * 1000) / 1000),
      };
    });
  });
  return shapes;
}

export const gameStarter = `<style>
*{box-sizing:border-box}body{margin:0;background:#102634;color:white;font:15px system-ui;display:grid;place-items:center;height:100svh}
main{width:min(98%,900px)}header{display:flex;justify-content:space-between;align-items:center;padding:10px 16px}
strong{letter-spacing:.12em}button{background:#cbff80;border:0;border-radius:20px;padding:9px 16px;font:inherit;cursor:pointer}
canvas{display:block;touch-action:none;width:100%;border-radius:20px;background:linear-gradient(#224f6b,#406f83 60%,#18384d)}
small{display:block;text-align:center;padding:12px;color:#c5e3eb}</style>
<main><header><strong>ORBIT RUN</strong><b id="points"></b><button id="restart">Restart</button></header>
<canvas id="stage" width="800" height="480"></canvas>
<small>Move with the arrow keys or drag. Catch the golden stars before they fall.</small></main>
<script>
const stage=document.getElementById("stage"),ctx=stage.getContext("2d"),keys=new Set();
let x,y,goal,score,missed,last=0;
function spawn(){goal={x:40+720*Math.random(),y:25}}
function reset(){x=400;y=375;score=missed=0;spawn()}
reset();document.getElementById("restart").onclick=reset;
onkeydown=e=>{keys.add(e.key);if(e.key.startsWith("Arrow"))e.preventDefault()};
onkeyup=e=>keys.delete(e.key);onblur=()=>keys.clear();
function steer(e){const r=stage.getBoundingClientRect();x=(e.clientX-r.x)*800/r.width;y=(e.clientY-r.y)*480/r.height}
stage.onpointerdown=e=>{stage.setPointerCapture(e.pointerId);steer(e)};
stage.onpointermove=e=>{if(e.buttons)steer(e)};
function tick(t){
 const dt=Math.min(.05,(t-last)/1000);last=t;
 x+=dt*300*(keys.has("ArrowRight")-keys.has("ArrowLeft"));
 y+=dt*300*(keys.has("ArrowDown")-keys.has("ArrowUp"));
 x=Math.max(38,Math.min(762,x));y=Math.max(45,Math.min(435,y));
 goal.y+=dt*(70+score*7);
 if(Math.hypot(goal.x-x,goal.y-y)<54){score++;spawn()}
 if(goal.y>495){missed++;spawn()}
 ctx.clearRect(0,0,800,480);ctx.fillStyle="#b2dbf0";
 for(let i=0;i<66;i++){ctx.globalAlpha=.12+(i%9)/16;ctx.fillRect((i*193)%800,(i*47+t*.017)%480,2,2)}
 ctx.globalAlpha=1;ctx.save();ctx.translate(goal.x,goal.y);ctx.rotate(t/700);
 ctx.fillStyle="#ffd36a";ctx.shadowColor="#ffb440";ctx.shadowBlur=20;ctx.beginPath();
 for(let i=0;i<10;i++){const r=i%2?9:21;ctx.lineTo(r*Math.sin(i*Math.PI/5),r*Math.cos(i*Math.PI/5))}
 ctx.fill();ctx.restore();
 lab.draw(ctx,x,y,94,.5*Math.sin(t/650));
 document.getElementById("points").textContent=score+" stars  ·  "+missed+" missed";
 requestAnimationFrame(tick)
}requestAnimationFrame(tick)
</script>`;

export const webStarter = `<style>
*{box-sizing:border-box}body{margin:0;background:#f9f6ec;color:#172e29;font:16px system-ui}
main{max-width:1000px;margin:auto;padding:6%}nav{display:flex;align-items:center;gap:10px;font-weight:bold}
nav:before{content:"";background:#16856e;width:16px;height:16px;border-radius:50%}
section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(255px,100%),1fr));gap:36px;align-items:center;padding:7% 0}
h1{font-size:clamp(40px,6vw,80px);letter-spacing:-.055em;margin:0;line-height:1}
p{line-height:1.6}canvas{width:100%;border-radius:32px;background:#d3ebd9;touch-action:none}
button{border:0;border-radius:32px;color:white;background:#123e35;font:inherit;padding:12px 19px;cursor:pointer}
</style>
<main><nav>Studio journal</nav><section><div><h1 id="title"></h1>
<p>From the first line to a working prototype. Drag across the illustration to explore it.</p>
<button id="color">Change the backdrop</button></div><canvas width="600" height="620"></canvas></section></main>
<script>
document.getElementById("title").textContent=lab.title;
const art=document.querySelector("canvas"),ctx=art.getContext("2d");
let angle=.28,index=0;
art.onpointermove=e=>{angle=(e.clientX-art.getBoundingClientRect().x)/art.clientWidth*3-1.5};
document.getElementById("color").onclick=()=>art.style.background=["#ffdaac","#bddcf4","#d3ebd9"][index++%3];
function show(){
  ctx.clearRect(0,0,600,620);
  lab.draw(ctx,300,310,470,angle);
  requestAnimationFrame(show)
}
show()
</script>`;

// A dependency-free renderer for offline game files. Rotate authoring geometry
// in 3D, depth-sort faces, and shade with a fixed directional light.
const renderer = `(function(){
const object=window.lab, sprite=new Image();
if(object.art)sprite.src=object.art;
const solids=object.parts.map(({size,m,shape,color})=>{
 const points=[];
 for(let j=0;j<8;j++){
  const [a,b,c]=size.map((n,i)=>n*((j>>i)&1?0.5:-0.5));
  points.push([0,1,2].map(i=>m[i]*a+m[i+4]*b+m[i+8]*c+m[i+12]))
 }
 return {color,shape,points};
});
const all=solids.flatMap(s=>s.points);
const min=[0,1,2].map(i=>Math.min(...all.map(p=>p[i]))),max=min.map((_,i)=>Math.max(...all.map(p=>p[i])));
const mid=min.map((n,i)=>(n+max[i])/2),extent=Math.max(1,...min.map((n,i)=>max[i]-n));
object.draw=function(ctx,x,y,size,angle=0){
 ctx.save();ctx.translate(x,y);
 if(!solids.length){
  if(sprite.naturalWidth){let scale=size/Math.max(sprite.width,sprite.height);ctx.drawImage(sprite,-sprite.width*scale/2,-sprite.height*scale/2,sprite.width*scale,sprite.height*scale)}
  else{ctx.fillStyle="#32c1a4";ctx.beginPath();ctx.arc(0,0,size*.39,0,Math.PI*2);ctx.fill();ctx.fillStyle="white";for(let a of [-.17,.17]){ctx.beginPath();ctx.arc(a*size,-.05*size,.08*size,0,Math.PI*2);ctx.fill()}}
  ctx.restore();return
 }
 const ca=Math.cos(angle),sa=Math.sin(angle),k=size/extent,faces=[];
 for(const block of solids){
  const v=block.points.map(p=>{const [a,b,c]=p.map((n,i)=>n-mid[i]);const z=c*ca-a*sa;return [(a*ca+c*sa)*k,(-b*.97+z*.24)*k,z*.97+b*.24]});
  const round=["ball","lens"].includes(block.shape);
  if(round){
   const cx=v.reduce((s,p)=>s+p[0]/8,0),cy=v.reduce((s,p)=>s+p[1]/8,0);
   const radius=(axis,mid)=>Math.max(.5,Math.sqrt(v.reduce((sum,p)=>sum+(p[axis]-mid)**2,0)/8));
   faces.push({round:true,cx,cy,rx:radius(0,cx),ry:radius(1,cy),z:v.reduce((s,p)=>s+p[2]/8,0),color:block.color});
   continue;
  }
  for(const side of [[0,1,3,2],[5,4,6,7],[4,0,2,6],[1,5,7,3],[4,5,1,0],[2,3,7,6]]){
   const pts=side.map(i=>v[i]),[a,b,c]=pts;
   if((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])<0)continue;
   faces.push({pts,color:block.color,z:pts.reduce((s,p)=>s+p[2]/4,0),shade:side[0]===2?0:side[0]===5?.07:.22});
  }
 }
 for(const f of faces.sort((a,b)=>a.z-b.z)){
  ctx.fillStyle=f.color;ctx.beginPath();
  if(f.round){ctx.ellipse(f.cx,f.cy,f.rx,f.ry,0,0,Math.PI*2);ctx.fill();continue}
  f.pts.forEach(p=>ctx.lineTo(p[0],p[1]));ctx.closePath();ctx.fill();ctx.fillStyle="rgba(0,16,34,"+f.shade+")";ctx.fill()
 }
 ctx.restore()
}
})();`;

export function artifactDocument(
  source: string,
  title: string,
  art: string,
  model?: Model3D,
) {
  const data = JSON.stringify({
    title,
    art,
    parts: gameGeometry(model),
  }).replaceAll("<", "\\u003c");
  const policy =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
  return (
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><script>window.lab=' +
    data +
    ";" +
    renderer +
    "</script>" +
    source
  );
}

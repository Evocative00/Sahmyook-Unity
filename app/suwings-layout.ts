// SU-WINGs 학적기본 uses the same seven-row grid on desktop and in the
// mobile webview. Locate the grid by its cells, not the viewport or toolbar.
type Row={start:number;end:number}
const retry=()=>new Error('수윙스 학적정보조회 → 학적기본에서 학번부터 학적상태까지 왼쪽 표가 모두 보이도록 캡처하세요.')
export function extractSuwings(data:Uint8ClampedArray,w:number,h:number){
 if(w<360||h<250||w*h>24000000||data.length!==w*h*4)throw retry()
 // Lossy codecs tint the grey separators blue and desaturate the top rule.
 // Bound the red channel so those separators don't join adjacent rows.
 function blue(x:number,y:number,contrast=21){
  const i=(y*w+x)*4,r=data[i],g=data[i+1],b=data[i+2]
  return r>=175&&r<=215&&b>=218&&b-r>=contrast&&b-r<56&&g-r>=5&&b>g
 }
 function rule(x:number,y:number){
  const i=(y*w+x)*4
  return data[i]<115&&data[i+2]-data[i]>36&&data[i+1]>data[i]+14
 }
 function rows(x:number,y:number,width:number,contrast:number,tightRight:boolean){
  const col=x+Math.round(width*.82),rowHeight=width/7.94
  const out:Row[]=[]
  for(let i=y;i<Math.min(h,y+rowHeight*7.2);i++){
   if(!blue(col,i,contrast))continue
   const prev=out.at(-1)
   if(!prev||prev.end<i)out.push({start:i,end:i+1})
   else prev.end=i+1
  }
  if(out.length!==7||out.some((row,k)=>row.end-row.start<rowHeight*.68||row.end-row.start>rowHeight*1.12||
    Math.abs(row.start-y-k*rowHeight)>rowHeight*.25))return null
  // Never read the neighboring value. Require its blue label background
  // unless the image ends immediately after the complete first column.
  for(const row of [out[0],out[6]]){
   const cy=Math.floor((row.start+row.end)/2)
   if((!tightRight&&!blue(x+Math.floor(width*1.56),row.start+2))||blue(x+Math.floor(width*1.04),cy))return null
  }
  return out
 }
 // When a border is missing, check BOTH label widths on the source
 // before sampling. A long 학적변동상태 must not be clipped to four letters.
 function completeLabel(row:Row,x:number,width:number,short:boolean){
  let left=width,right=-1
  for(let y=row.start+1;y<row.end-1;y++){
   for(let dx=Math.floor(width*.02);dx<width*.8;dx++){
    const i=((y*w)+x+dx)*4
    if(data[i+1]<150){left=Math.min(left,dx);right=Math.max(right,dx)}
   }
  }
  const span=(right-left+1)/width
  return left>=.035*width&&right<.415*width&&
   (short ? span>=.07&&span<=.16 : span>=.17&&span<=.29)
 }
 let fallback:Uint8Array|undefined
 function crop(x:number,y:number,width:number){
  if(width<126||width>1000||x+width*1.5>w||y+width*.87>=h)return
  const tightRight=x+width*1.59>=w
  if(tightRight&&fallback)return
  let top=y
  while(top>0&&blue(x+Math.floor(width*.82),top-1)&&top>y-width*.04)top--
  let found=false
  for(let i=Math.max(0,top-Math.ceil(width*.04));i<top;i++)
   if(rule(x+Math.floor(width*.6),i)&&rule(x+Math.floor(width*1.18),i)){found=true;break}
  // Only relax the top rule if the very top of the image cuts it off.
  if(!found&&(fallback||top>Math.ceil(width*.02)))return
  // Retry only the separator search. Both passes must satisfy the same
  // seven-row geometry and the same OCR tests.
  const grid=rows(x,top,width,21,tightRight)??rows(x,top,width,24,tightRight)
  if(!grid)return
  const clipped=tightRight||!found
  if(clipped&&(!completeLabel(grid[0],x,width,true)||!completeLabel(grid[6],x,width,false)))return
  const pixels=new Uint8Array(320*224).fill(255)
  function field(row:Row,label:boolean,cy:number){
   const left=Math.round(x+width*(label ? .035:1.026))
   const right=Math.round(x+width*(label ? .415:1.483))
   const pad=Math.max(1,Math.round((row.end-row.start)*.065))
   const start=row.start+pad,bottom=row.end-pad
   const tw=label ? 160:288,th=label ? 42:56
   // Keep all strokes in a cell, including prefixes/suffixes. Never isolate
   // a convenient match inside a longer value such as '재학예정'.
   // Bilinear sampling preserves fine strokes between source pixels.
   // Clamp to the interior of this cell, including at large zoom levels.
   const tone=(pos:number)=>(3*data[pos]+6*data[pos+1]+data[pos+2])/10
   for(let j=0;j<th;j++){
    const y=Math.min(bottom-1,Math.max(start,start+(j+.5)*(bottom-start)/th-.5))
    const sy=Math.floor(y),dy=y-sy,step=sy+1<bottom?w*4:0
    for(let i=0;i<tw;i++){
     const x=Math.min(right-1,Math.max(left,left+(i+.5)*(right-left)/tw-.5))
     const sx=Math.floor(x),dx=x-sx,next=sx+1<right?4:0,pos=(sy*w+sx)*4
     const v=(1-dy)*((1-dx)*tone(pos)+dx*tone(pos+next))+
      dy*((1-dx)*tone(pos+step)+dx*tone(pos+step+next))
     const value=label ? (v-65)*1.88:(v-15)*1.12
     pixels[(cy-th/2+j)*320+160-tw/2+i]=Math.round(Math.max(0,Math.min(255,value)))
    }
   }
  }
  field(grid[0],true,24);field(grid[0],false,80)
  field(grid[6],true,136);field(grid[6],false,192)
  // An existing fully anchored match always wins, even if it appears later.
  if(clipped){fallback=pixels;return}
  return pixels
 }
 for(let y=1;y<h-100;y++){
  let x=0
  while(x<w-125){
   if(!blue(x,y)){x++;continue}
   const left=x++
   while(x<w&&blue(x,y))x++
   if(x-left<126)continue
   const result=crop(left,y,x-left)
   if(result)return result
  }
 }
 if(fallback)return fallback
 throw retry()
}

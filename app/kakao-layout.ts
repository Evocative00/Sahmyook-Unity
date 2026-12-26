// Work from ink bands instead of absolute offsets. The status bar, call type,
// discounts and payment method can all shift the final total vertically.
type Band={top:number;bottom:number;left:number;right:number;gap:number;blue:boolean}
type Surface=CanvasRenderingContext2D
export type Layout={paper:Surface;rows:Band[]}

function surface(width:number,height:number){
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)throw Error('이 기기에서 이미지를 읽을 수 없어요.')
  ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height)
  ctx.imageSmoothingQuality='high'
  return ctx
}

export const wrongScreen='카카오 T 이용기록에서 택시 한 건을 눌러 ‘택시 이용 상세’ 또는 ‘Taxi Usage Details’ 화면을 캡처해 주세요.'
export async function locateRows(file:File):Promise<Layout>{
  if(!/^image\/(png|jpeg|webp)$/.test(file.type)||!file.size||file.size>16*1024*1024)
    throw Error('16MB 이하 PNG, JPG 또는 WebP 캡처를 선택해 주세요.')
  const url=URL.createObjectURL(file)
  const img=new Image()
  let paper:Surface
  try{
    img.src=url
    await img.decode().catch(()=>{throw Error('캡처 파일을 열 수 없어요. 다른 이미지를 선택해 주세요.')})
    if(img.width<300||img.height<img.width||img.height>5*img.width||img.width*img.height>24_000_000)throw Error(wrongScreen)
    const width=Math.min(1440,img.width),height=Math.round(img.height*width/img.width)
    paper=surface(width,height)
    paper.drawImage(img,0,0,width,height)
  }finally{URL.revokeObjectURL(url)}
  const {width:w,height:h}=paper.canvas
  const image=paper.getImageData(0,0,w,h),pixels=image.data
  // Normalize dark mode before segmenting, preserving blue as a separate signal.
  let dark=0
  for(let i=0;i<pixels.length;i+=124)if(pixels[i+1]<96)dark++
  const invert=dark>pixels.length/248
  const margin=Math.floor(w*.025),column=new Uint16Array(w),colors=new Uint16Array(w)
  const rows:Band[]=[]
  let top=-1,bottom=0
  for(let y=0;y<h;y++){
    let ink=0
    for(let x=margin;x<w-margin;x++){
      const i=(y*w+x)*4,r=pixels[i],g=pixels[i+1],b=pixels[i+2]
      const blue=b-r>70&&b-g>38&&b>145
      const value=blue?255-Math.min(255,(b-r)*1.32):invert?255-g:g
      pixels[i]=pixels[i+1]=pixels[i+2]=value
      if(value<176){ink++;column[x]++;if(blue)colors[x]++}
    }
    if(ink>=Math.max(2,w*.002)){
      if(top<0)top=y
      bottom=y+1
    }
    if(top<0||(y<h-1&&y-bottom<w*.005))continue
    if(bottom-top>w*.008&&bottom-top<w*.084){
      let left=w,right=0,prev=0,gap=0,widest=0,blueLeft=0,blueRight=0
      for(let x=margin;x<w-margin;x++){
        if(colors[x]>1){
          if(x<w*.4)blueLeft++
          if(x>w*.6)blueRight++
        }
        if(column[x]<Math.max(1,(bottom-top)*.035))continue
        if(prev&&x-prev>widest){gap=(prev+x)>>1;widest=x-prev}
        left=Math.min(left,x);right=x+1;prev=x
      }
      if(right-left>w*.018)rows.push({top,bottom,left,right,gap:widest>w*.045?gap:0,blue:blueLeft>w*.034&&blueRight>w*.03})
    }
    top=-1;column.fill(0);colors.fill(0)
  }
  paper.putImageData(image,0,0)
  return {paper,rows}
}

// The width of 원 varies by font and pixel density. A fixed crop can clip the
// last zero or leave a fragment of 원 that the numeric pass reads as a six.
// Prefer an actual whitespace gutter near the expected character boundary.
export function wonWidth(ink:ArrayLike<number>,height:number){
  const estimate=Math.round(height*.95)
  for(let d=0;d<=Math.ceil(height*.28);d++){
    for(const cut of [estimate+d,estimate-d]){
      const x=ink.length-cut
      if(x>0&&ink[x]===0)return cut
    }
  }
  return estimate
}

// Enlarge a single line with quiet margins. Never copy full screenshots into
// the worker: each field is decoded separately and cannot borrow a nearby fare.
export function cropLine({paper,rows}:Layout,index:number,side:'left'|'right'|'all',size=44,cutUnit=false){
  const {left,right,top,bottom,gap}=rows[index]
  const height=bottom-top
  const l=side==='right'&&gap?gap:left
  const r=side==='left'&&gap?gap:right
  const width=Math.max(1,r-l),pad=Math.ceil(size*.42)
  const data=paper.getImageData(l,top,width,height)
  const ink=cutUnit?new Uint8Array(width):undefined
  let a=width,b=0
  for(let i=0;i<data.data.length;i+=4){
    const v=Math.max(0,Math.min(255,(data.data[i]-95)*1.8))
    data.data[i]=data.data[i+1]=data.data[i+2]=v
    if(v<175){
      const x=(i>>2)%width
      if(ink)ink[x]=1
      a=Math.min(a,x);b=Math.max(b,x+1)
    }
  }
  if(ink)b-=wonWidth(ink.subarray(0,b),height)
  if(a>=b)throw Error(wrongScreen)
  const src=surface(width,height)
  src.putImageData(data,0,0)
  const scaled=Math.round((b-a)*size/height)
  const out=surface(scaled+pad*2,size+pad*2)
  out.drawImage(src.canvas,a,0,b-a,height,pad,pad,scaled,size)
  return out.canvas
}

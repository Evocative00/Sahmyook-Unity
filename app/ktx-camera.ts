// Only pixels from a live frame leave the camera. No source file, EXIF or audio.
export function missionFrame(video:HTMLVideoElement){
 const {videoWidth:w,videoHeight:h}=video
 if(!w||!h||video.readyState<2)throw Error('frame unavailable')
 const canvas=document.createElement('canvas')
 const scale=Math.min(1,1280/Math.max(w,h))
 canvas.width=Math.round(w*scale)
 canvas.height=Math.round(h*scale)
 const ctx=canvas.getContext('2d')
 if(!ctx)throw Error('canvas unavailable')
 ctx.drawImage(video,0,0,canvas.width,canvas.height)
 for(const quality of [.85,.7,.5]){
  const photo=canvas.toDataURL('image/jpeg',quality)
  if(photo.startsWith('data:image/jpeg;base64,')&&photo.length<1_300_000)
   return {photo,hash:frameHash(canvas)}
 }
 throw Error('photo too large')
}

// 64 horizontal brightness differences. A hint for human review, not proof of identity.
function frameHash(frame:HTMLCanvasElement){
 const tile=document.createElement('canvas')
 tile.width=9
 tile.height=8
 const ctx=tile.getContext('2d')
 if(!ctx)throw Error('canvas unavailable')
 ctx.imageSmoothingQuality='high'
 ctx.drawImage(frame,0,0,9,8)
 const pixels=ctx.getImageData(0,0,9,8).data
 const gray=(i:number)=>299*pixels[i*4]+587*pixels[i*4+1]+114*pixels[i*4+2]
 let hash=''
 for(let y=0;y<8;y++){
  let row=0
  for(let x=0;x<8;x++){
   const i=y*9+x
   row=row*2+Number(gray(i)>gray(i+1))
  }
  hash+=row.toString(16).padStart(2,'0')
 }
 return hash
}

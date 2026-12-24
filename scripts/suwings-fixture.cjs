// Simulated cropped fields from generic glyphs. No real student data.
const {marks,digitSets,inactive}=require('../app/suwings-model.js')
function fixture(number='2023987654',mode='clear',negative=0,{labels=marks[0],digits=digitSets[9],others=inactive}={}){
 const p=Buffer.alloc(320*224,255)
 function stamp(data,cols,rows,x,y,w,h){
  const bytes=Buffer.from(data,'base64')
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
   const idx=Math.floor(j*rows/h)*cols+Math.floor(i*cols/w)
   const density=(idx%2?bytes[idx>>1]&15:bytes[idx>>1]>>4)
   p[(y+j)*320+x+i]=255-density*17
  }
 }
 if(mode!=='portal'){
  stamp(labels[0],24,14,104,10,48,28)
  stamp(labels[1],48,14,104,122,96,28)
 }
 stamp(mode==='inactive'?others[negative]:labels[2],28,16,132,176,56,32)
 if(mode==='unclear')for(let y=181;y<203;y++)p.fill(255,y*320+141,y*320+173)
 for(let i=0;i<number.length;i++){
  const digit=Number(number[i]),w=digit===1?10:18
  stamp(digits[digit],12,18,52+22*i+(digit===1?4:0),64,w,32)
 }
 return p
}
module.exports={fixture}

export type PayoutInput={bank:string;holder:string;account:string;collect:true}&(
 {version:'next-v1'|'split-v1';share:true}|{version:'confirm-v2';share:false}
)
export const payoutWindow=24*60*60*1000
export const splitPayoutLimit=3

function validName(v:string,max:number){
 const name=v.trim()
 return name.length>0&&name.length<=max&&/[가-힣a-z]/i.test(name)&&
  !/[^가-힣a-z0-9 .()&·'-]/i.test(v)&&!/\d{7}/.test(name)
}
export const validBank=(v:string)=>validName(v,24)
export const validHolder=(v:string)=>validName(v,32)
export const validAccount=(v:string)=>v.length<=40&&/^\d{7,20}$/.test(v.replace(/[- ]/g,''))

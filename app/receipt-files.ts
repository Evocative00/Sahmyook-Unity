/** Limits already applied by the form and the server. Change them together with `photo()` and the apply handler. */
export const receiptTypes=['image/jpeg','image/png','image/webp']
export const receiptTypeNames='JPG·PNG·WEBP'
export const maxPhotoMB=14
export const receiptLimit=(group:boolean)=>group?1:2

export function fileSize(bytes:number){
 if(bytes<1024*1024)return Math.max(1,Math.round(bytes/1024)).toLocaleString('ko-KR')+'KB'
 return (bytes/1024/1024).toFixed(1).replace(/\.0$/,'')+'MB'
}
export type PhotoProblem='empty'|'large'|'open'|'result'
/** `result` means the picture opened but is still too big after the usual resizing. */
export function photoProblem(kind:PhotoProblem,file:{name:string;type:string;size:number}){
 if(kind==='empty')return '내용이 없는 파일이에요. 다른 사진을 선택해 주세요.'
 if(kind==='large')return '선택한 이미지의 용량이 허용 범위를 초과했어요. 이미지 크기를 줄인 후 다시 선택해 주세요. (선택한 사진 '+fileSize(file.size)+', 한 장당 최대 '+maxPhotoMB+'MB)'
 if(kind==='result')return '사진을 줄여도 용량이 커서 첨부하지 못했어요. 영수증 부분만 잘라 다시 선택해 주세요.'
 const known=file.type?receiptTypes.includes(file.type):/\.(jpe?g|png|webp)$/i.test(file.name)
 return known?'사진 파일을 열지 못했어요. 파일이 손상되지 않았는지 확인하고 다시 선택해 주세요.'
  :'이 이미지 형식은 현재 지원하지 않아요. JPG 또는 PNG 이미지로 다시 선택해 주세요.'
}

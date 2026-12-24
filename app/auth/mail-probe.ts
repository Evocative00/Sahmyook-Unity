// Only for the deployment probe. A privacy-preserving response is never
// sufficient for actual password reset or verification, which require an OOB code.
export function isEmptyProbe(status:number,data:unknown,email:string){
 if(!/^[a-f0-9-]{36}@example\.invalid$/.test(email)||!data||typeof data!=='object')return false
 const result=data as {kind?:string;email?:string;error?:{message?:string}}
 if('oobCode' in result||'oobLink' in result)return false
 if(status===400)return ['EMAIL_NOT_FOUND','USER_NOT_FOUND'].includes(result.error?.message||'')
 return status===200&&Object.keys(result).length===2&&result.email===email&&
   result.kind==='identitytoolkit#GetOobConfirmationCodeResponse'
}

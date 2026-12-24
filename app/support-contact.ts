type SupportContact={
 kind:'chat'|'email'|'phone'|'text'|'empty'|'invalid'
 href?:string
 value:string
}

export function supportContact(input:string):SupportContact{
 const value=input.trim()
 if(input.length>100||/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/.test(input))
  return {kind:'invalid',value}
 if(!value)return {kind:'empty',value}

 // Match the original link before any URL parser can normalize credentials, paths or ports.
 if(/^https:\/\/open\.kakao\.com\/o\/s[A-Za-z0-9]+$/.test(value))
  return {kind:'chat',value,href:value}
 if(/^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(value))
  return {kind:'email',value,href:'mailto:'+value}
 const phone=value.replace(/[ ().-]/g,'')
 if(/^\+?\d{7,15}$/.test(phone))return {kind:'phone',value,href:'tel:'+phone}

 // Preserve plain directions such as a desk location. Never turn them into links.
 const compact=value.normalize('NFKC').replace(/\s/g,'')
 if(/^[a-z][a-z\d+.-]*:|https?[:/%\\]|[\\/]{2}|open\.kakao\.com|^www\.|^[a-z\d.-]+\.[a-z]{2,}(?:$|[/:?#])/i.test(compact))
  return {kind:'invalid',value}
 return {kind:'text',value}
}

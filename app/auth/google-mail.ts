import {importPKCS8,SignJWT} from 'jose'

// Only this service identity and endpoint may receive the signed assertion.
// Never accept a token URL, OAuth scope or user delegation from configuration.
const endpoint='https://oauth2.googleapis.com/token'
const scope='https://www.googleapis.com/auth/identitytoolkit'
type Credential={client_email:string;private_key:string;private_key_id:string;project_id:string}
let cached:{key:string;token:string;until:number}|undefined

export function mailCredential(project:string,secret?:string):Credential|null{
 if(!secret||!project)return null
 try{
  const input=JSON.parse(secret)
  return input.project_id===project&&input.client_email==='sudonghaeng-auth-mail@'+project+'.iam.gserviceaccount.com'&&
   /^[0-9a-f]{40}$/.test(input.private_key_id)&&input.private_key?.startsWith('-----BEGIN PRIVATE KEY-----')?input:null
 }catch{return null}
}

export async function googleMailToken(credential:Credential,staleToken?:string){
 const now=Math.floor(Date.now()/1000)
 const key=credential.client_email+'/'+credential.private_key_id
 if(cached?.key===key&&cached.until>now+90&&cached.token!==staleToken)return cached.token
 const signer=await importPKCS8(credential.private_key,'RS256')
 const assertion=await new SignJWT({scope}).setProtectedHeader({alg:'RS256',typ:'JWT',kid:credential.private_key_id})
   .setIssuer(credential.client_email).setAudience(endpoint).setIssuedAt(now).setExpirationTime(now+300).sign(signer)
 const reply=await fetch(endpoint,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(5000),
  body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})})
 if(!reply.ok)throw Error('Firebase authorization unavailable')
 const data=await reply.json() as {access_token:string;expires_in:number;token_type:string}
 if(!data.access_token||data.token_type!=='Bearer'||!Number.isSafeInteger(data.expires_in)||data.expires_in<=90)
  throw Error('Firebase authorization unavailable')
 cached={key,token:data.access_token,until:now+Math.min(data.expires_in,3600)}
 return cached.token
}

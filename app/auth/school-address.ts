import {schoolAddress} from './mail-choice.ts'

// Accept a single copied Outlook contact or mailto link. Never pick one
// recipient out of a list, guess a correction or import link parameters.
export function copiedSchoolAddress(value:string){
 const raw=value.trim()
 const single=raw.match(/^(?:mailto:([^\s<>]+)|[^<>@,;\r\n]*<([^\s<>]+)>)$/i)
 const address=(single?.[1]??single?.[2]??raw).toLowerCase()
 return schoolAddress(address)?address:null
}

export function missingSchoolAt(typed:string){
 return !typed.includes('@')&&typed.endsWith('syuin.ac.kr')
}

// A second entry must include the school domain. Never auto-complete it here.
export function numericAddressCheck(address:string,entry:string){
 const full=copiedSchoolAddress(entry)
 if(!full)return 'incomplete'
 return full===address?'match':'different'
}

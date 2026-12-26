import {marks,digitSets,inactive} from './suwings-model.js'
import {marksExtra,inactiveExtra,digitsExtra,oldStyleDigits} from './suwings-prototypes.js'
import {decodeGrid,describe,statusWord,unit} from './suwings-grid.ts'

// Used by the browser and the build. The server uses the identical Float32
// descriptors prepared by scripts/suwings-plugin.ts.
export function buildModel(){
 const templates=[...marks,...marksExtra].map(([id,status,yes])=>({
  id:describe(decodeGrid(id),24),status:describe(decodeGrid(status),48),yes:statusWord(decodeGrid(yes))
 }))
 const otherStatus=[...inactive,...inactiveExtra].map(s=>describe(decodeGrid(s),28))
 const fonts=[...digitSets,...digitsExtra].map(font=>font.map(s=>unit(decodeGrid(s))))
 const oldStyle=oldStyleDigits.map(font=>font.map(s=>unit(decodeGrid(s))))
 return {templates,otherStatus,fonts,oldStyle}
}

import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'

// Check the deployment ID as well as the version to avoid undoing a later release.
export async function promote({previous,candidate,current,activate,probe,wait=sleep}){
  assert.deepEqual(current(),previous,'다른 배포가 먼저 진행되었습니다.')
  let failure
  try {
    activate(candidate)
  } catch(error){
    // The API might have accepted the change before the CLI lost its connection.
    failure=error
  }
  let deployment
  for(let attempt=0;attempt<8;attempt++){
    await wait(5000)
    try {
      const state=current()
      if(state.version!==candidate){
        if(state.deployment!==previous.deployment) break
        continue
      }
      deployment??=state.deployment
      if(deployment!==state.deployment) break
      await probe()
      console.log('홈, 새 JS/CSS 및 접근 권한 확인 완료',candidate)
      return
    } catch(error){ failure=error }
  }
  const latest=current()
  if(deployment && latest.deployment===deployment && latest.version===candidate){
    activate(previous.version)
    assert.equal(current().version,previous.version,'수동 복구를 확인하세요.')
    console.log('배포 후 점검 실패로 이전 버전 복원',previous.version)
  }
  throw failure || Error('배포가 바뀌었거나 현재 상태를 확인할 수 없습니다.')
}

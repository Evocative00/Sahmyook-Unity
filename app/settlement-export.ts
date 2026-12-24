import {states,type Dashboard} from './data'
import {claimKind,claimKinds,koreaStamp,statusFilters,totals,type LedgerFilter,type LedgerRow} from './ledger'
import {writeWorkbook} from './excel-writer'

// Explicit column allowlist. Never serialize a raw record, an operator note, or a search string.
export function settlementWorkbook(data:Dashboard,rows:LedgerRow[],filter:LedgerFilter){
  if(!data.admin || !data.reconciliationLog)throw Error('운영자 전용입니다.')
  const s=totals(rows),ids=new Set(rows.map(row=>row.request.id))
  const scope=[claimKinds[filter.kind as keyof typeof claimKinds]||'전체 유형',statusFilters[filter.status],
    filter.from||'처음','~',filter.to||'최근',filter.term.trim()?'번호 검색 적용':''].join(' ').trim()
  const logs=data.reconciliationLog.filter(e=>ids.has(e.id))
  return writeWorkbook([{
    name:'정산 요약',headers:['항목','값','기준'],widths:[25,38,78],money:[1],
    rows:[
      ['행사명',data.config.name,data.config.date||'행사일 미정'],
      ['조회 시각',koreaStamp(data.serverNow),'모든 시각은 한국 시각입니다. 금액 단위는 원입니다.'],
      ['조회 조건','접수일 기준',scope],
      ['신청 건수',s.count,'조회 조건에 해당하는 신청 전체입니다. 반려·취소도 포함할 수 있습니다.'],
      ['개인 신청',rows.filter(v=>!v.request.settlement).length,'편도 두 번은 2건, 왕복 일괄 신청은 1건입니다.'],
      ['택시 신청',rows.filter(v=>v.request.settlement).length,'조 대표의 신청 건수입니다.'],
      ['승인 금액',s.approved,'수령 확인액 + 연결 진행액 + 후원 대기액 + 배정 보류액 + 입금 미확인액 + 마감 잔액'],
      ['수령 확인액',s.received,'학생이 수령을 확인한 금액입니다. 진행 중인 신청의 일부 수령액도 포함합니다.'],
      ['연결 진행액',s.active,'미종결 신고를 포함해 아직 진행 중인 연결 금액입니다.'],
      ['후원 대기액',s.waiting,'추가로 배정할 수 있는 금액입니다.'],
      ['배정 보류액',s.blocked,'신고로 추가 배정을 보류한 잔액입니다.'],
      ['입금 미확인액',s.unconfirmed,'입금 확인 없이 종결한 금액으로 수령액과 정산 대조에서 제외합니다.'],
      ['마감 잔액',s.shortfall,'신청 마감 시 후원자에게 배정되지 않은 금액입니다.'],
      ['정산 대조 대상',s.eligible,'마감한 신청 중 수령 확인액이 있고 연결별 수령액의 합과 일치하는 건수입니다.'],
      ['대조 완료',s.checked,'건'],
      ['대조 완료액',s.checkedAmount,'운영자가 대조한 수령액입니다. 실제 송금을 실행하지 않습니다.'],
      ['미대조',s.unchecked,'건'],
      ['미대조액',s.uncheckedAmount,'마감 후 운영자 대조가 남은 수령액입니다.'],
      ['금액 불일치',s.mismatch,'건. 불일치 내역은 정산 관리에서 확인하세요.'],
      ['집계 주의','신청별 정산 기준','후원 연결과 대조 이력은 참고용입니다. 신청별 정산에 다시 더하지 마세요.']
    ]
  },{
    name:'신청별 정산',
    headers:['신청 번호','유형','택시 정산 번호','접수 시각','신청 상태','신청액','승인 금액','수령 확인액','연결 진행액','후원 대기액','배정 보류액','입금 미확인액','마감 잔액','정산 대조','최종 대조 변경','신청 변경 시각'],
    widths:[20,19,21,24,24,16,16,16,16,16,16,18,16,19,24,24],money:[5,6,7,8,9,10,11,12],
    rows:rows.map(({request:r,label,approved,received,active,waiting,blocked,unconfirmed,shortfall,review})=>[
      r.id,claimKinds[claimKind(r)],r.settlement||'',koreaStamp(r.created),label,
      r.amount,approved,received,active,waiting,blocked,unconfirmed,shortfall,review,koreaStamp(r.reconciliation?.at||0),koreaStamp(r.changed)
    ])
  },{
    name:'후원 연결',headers:['신청 번호','연결 번호','상태','연결 금액','수령 확인액','입금 미확인액','최종 변경 시각'],
    widths:[20,20,20,17,17,18,24],money:[3,4,5],
    rows:rows.flatMap(({request:r,connections})=>connections.map(p=>[
      r.id,p.id,states[p.state],p.amount,p.state==='done'?p.amount:0,p.state==='unconfirmed'?p.amount:0,koreaStamp(p.changed)
    ]))
  },{
    name:'대조 이력',headers:['신청 번호','변경 순번','처리','대조 수령액','처리 시각'],
    widths:[20,16,18,18,24],money:[3],
    rows:logs.map(e=>[e.id,e.version,e.checked?'대조 완료':'대조 취소',e.amount,koreaStamp(e.at)])
  }])
}

export function downloadSettlement(data:Dashboard,rows:LedgerRow[],filter:LedgerFilter){
  const bytes=settlementWorkbook(data,rows,filter)
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}))
  const link=document.createElement('a')
  link.href=url
  link.download='삼육동행_정산_'+koreaStamp(data.serverNow).replace(/[-:]/g,'').replace(' ','_')+'_'+rows.length+'건.xlsx'
  document.body.appendChild(link)
  try{link.click()}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
}

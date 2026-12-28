// All recipient queries use this same rule, including conditional writes.
// Both alumni and students can have a verified Firebase session.
// Approvals issued before the SU-WINGs check are not proof of enrollment.
export const wingsHints="('suwings','suwings-auto')"
export const eligibleAccountWhere=`sm.account IS NOT NULL AND sm.school=1 AND en.kind='student'
 AND en.state='approved' AND en.hint IN ${wingsHints}`
export const eligibleAccounts=`SELECT sm.student,sm.code FROM student_mail sm
 JOIN enrollments en ON en.student=sm.student WHERE ${eligibleAccountWhere}`

// Only internal SQL identifiers or placeholders are interpolated here.
export const eligibleStudent=(field:'?'|'r.student'|'requests.student'|'m.student'|'tp.student')=>
 `EXISTS(SELECT 1 FROM (${eligibleAccounts}) eligible WHERE eligible.student=${field})`

// Scoped to new funding. Never stop existing transfer reports or login.
export const unrestricted=(student:'?'|'r.student'|'requests.student')=>
 `NOT EXISTS(SELECT 1 FROM requests blocked WHERE blocked.student=${student}
   AND json_extract(blocked.scan,'$[0].restriction.active')=1)`

// A legacy departure may still include students who have yet to reverify.
export const eligibleSettlement=(settlement:'?'|'r.settlement'|'requests.settlement',leader:'?'|'r.student'|'requests.student',direction?:'?')=>
 `EXISTS(SELECT 1 FROM taxi_settlements s JOIN taxi_passengers leader
   ON leader.settlement=s.id AND leader.student=s.leader
   WHERE s.id=${settlement} AND s.leader=${leader} AND s.confirmed=1
    ${direction?'AND EXISTS(SELECT 1 FROM trips t WHERE t.id=s.trip AND t.direction=? AND t.direction=leader.direction)':''}
    AND NOT EXISTS(SELECT 1 FROM taxi_passengers tp WHERE tp.settlement=s.id AND NOT ${eligibleStudent('tp.student')}))`

export const eligibleClaim=(table:'requests'|'r')=>
 `(${eligibleStudent(`${table}.student`)} AND (${table}.settlement IS NULL OR ${eligibleSettlement(`${table}.settlement`,`${table}.student`)}))`

import { text, integer, sqliteTable, uniqueIndex, index, blob, primaryKey, check } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

// Short-lived quotas only. No plain email addresses, tokens or action URLs.
export const mailQuota=sqliteTable('auth_mail_quota',{
  bucket:text().primaryKey().notNull(), hits:integer().notNull(), expires:integer().notNull()
},t=>[index('auth_mail_expiry').on(t.expires)])

// Per-send result only. Keep provider IDs and challenge IDs as distinct keyed digests.
export const mailDeliveries=sqliteTable('mail_deliveries',{
 message:text().primaryKey().notNull(), challenge:text(), created:integer().notNull(),
 outcome:integer().notNull()
},t=>[index('delivery_time').on(t.created),index('delivery_challenge').on(t.challenge)])

export const settings = sqliteTable("settings", {
  id: integer().primaryKey(), name: text().notNull(), date: text().notNull(), place: text().notNull(),
  cap: integer().notNull(), contact: text().notNull(), accepting: integer().notNull(),
  funding: integer().notNull(), rev: integer().notNull(), notice:text().notNull().default(''),
  urgent:text().notNull().default(''),urgentId:text().notNull().default(''),
  // Keep legacy builds disabled, even during a rollback.
  ktxPolicy:text().notNull().default(''),
  ktxMode:text().notNull().default(''),
  responseMinutes:integer().notNull().default(30),
  requireCode:integer().notNull().default(0), kakao:text().notNull().default(''),stage:text().notNull().default('pre')
});
export const tickets=sqliteTable("tickets",{
  code:text().primaryKey().notNull(), issued:integer().notNull()
});
export const requests=sqliteTable("requests",{
  // A separate, encrypted account with no permission to disclose at match.
  heldAccount:text(),
  // One opt-in account for the very next match, independent of legacy direct payments.
  payout:text(),payoutUntil:integer(),
  accountOpenedAt:integer(),
  riskCheckedAt:integer(),
  id:text().primaryKey().notNull(), student:text().notNull(), code:text().notNull().unique(),
  inbound:integer().notNull(), outbound:integer().notNull(), amount:integer().notNull(),
  state:text().notNull(), created:integer().notNull(), changed:integer().notNull(),
  expiresAt:integer(), donor:text(), email:text(), payment:text(), proof:text(), note:text(), rev:integer().notNull(), sender:text(), cheer:text(),settlement:text(),scan:text(),received:integer().notNull().default(0)
},t=>[
  // A legacy personal claim without a known direction reserves both directions.
  uniqueIndex("one_personal_inbound").on(t.student).where(sql`settlement IS NULL AND state NOT IN ('rejected','cancelled') AND (inbound>0 OR outbound=0)`),
  uniqueIndex("one_personal_outbound").on(t.student).where(sql`settlement IS NULL AND state NOT IN ('rejected','cancelled') AND (outbound>0 OR inbound=0)`),
  uniqueIndex("one_taxi_claim").on(t.settlement).where(sql`settlement IS NOT NULL AND state NOT IN ('rejected','cancelled')`),
  uniqueIndex("one_direct_payment").on(t.donor).where(sql`state IN ('offered','authorized')`),
  index('request_expiry').on(t.expiresAt).where(sql`state='offered'`),
  index("queue").on(t.state,t.created),
  index("requests_student").on(t.student),
  index("requests_donor").on(t.donor),
  index('payout_registration_expiry').on(t.payoutUntil).where(sql`payoutUntil IS NOT NULL`)
]);
export const trips=sqliteTable("trips",{
 direction:text().notNull().default('outbound'), selfService:integer().notNull().default(0),
 lastTeam:integer().notNull().default(0),
 id:text().primaryKey().notNull(), destination:text().notNull(), meeting:text().notNull(),
 region:text().notNull().default(''), opensAt:integer(), closesAt:integer(),
 departure:integer().notNull(), state:text().notNull(), sign:text().notNull()
},t=>[uniqueIndex('one_departure').on(t.direction,t.destination,t.departure).where(sql`state<>'ended'`)]);
export const members=sqliteTable("members",{
 student:text().notNull(), code:text().notNull(), direction:text().notNull().default('outbound'),
 signal:text(), ready:integer().notNull().default(0), approved:text(), attempts:integer().notNull().default(0), marker:text(), seat:integer(),
 trip:text(), team:integer().notNull(), arrived:integer().notNull(), stamp:text().notNull()
},t=>[primaryKey({columns:[t.student,t.direction]}),uniqueIndex('members_code_unique').on(t.code,t.direction),index('team_members').on(t.trip,t.team)]);
export const mailService=sqliteTable("mail_service",{
 id:integer().primaryKey(), secret:text().notNull(), enabled:integer().notNull(), rev:integer().notNull()
});
export const studentMail=sqliteTable("student_mail",{
 student:text().primaryKey().notNull(), address:text().notNull().unique(), code:text().notNull().unique(), account:text(),
 // 1: verified @syuin.ac.kr address. 0: personal address of an alumni account.
 school:integer().notNull().default(1)
},t=>[uniqueIndex('student_account').on(t.account)]);
export const studentSessions=sqliteTable("student_sessions",{
 digest:text().primaryKey().notNull(), student:text().notNull(), expires:integer().notNull()
},t=>[index("session_expiry").on(t.expires),index("session_student").on(t.student)]);
// Legacy table retained for rollback only. It cannot qualify a photo-based claim.
export const ktxCheckins=sqliteTable('ktx_checkins',{
 event:text().notNull(),student:text().notNull(),at:integer().notNull()
},t=>[primaryKey({columns:[t.event,t.student]})])
export const ktxMissions=sqliteTable('ktx_missions',{
 id:text().primaryKey().notNull(),event:text().notNull(),student:text().notNull(),
 gesture:integer().notNull(),issued:integer().notNull(),attempts:integer().notNull(),
 state:text().notNull(),submitted:integer(),rev:integer().notNull(),note:text().notNull().default(''),
 image:text(),digest:text(),hash:text()
},t=>[
 uniqueIndex('mission_student').on(t.event,t.student),
 uniqueIndex('mission_photo').on(t.event,t.digest),
 index('mission_queue').on(t.state,t.submitted)
])
export const challenges=sqliteTable("mail_challenges",{
 id:text().primaryKey().notNull(), student:text().notNull(), address:text().notNull(), digest:text().notNull(),
 created:integer().notNull(), attempts:integer().notNull(), sent:integer().notNull()
},t=>[index('mail_time').on(t.created),index('mail_recipient').on(t.address,t.created),index('mail_owner').on(t.student,t.created)]);
export const taxiSettlements=sqliteTable("taxi_settlements",{
 round:text(), pin:text(), pinUntil:integer(),
 id:text().primaryKey().notNull(),trip:text().notNull(),team:integer().notNull(),leader:text().notNull(),confirmed:integer().notNull().default(0)
},t=>[uniqueIndex('trip_team').on(t.trip,t.team)])
export const taxiPassengers=sqliteTable("taxi_passengers",{student:text().notNull(),settlement:text().notNull(),direction:text().notNull().default('outbound')},t=>[primaryKey({columns:[t.student,t.direction]}),index('taxi_party').on(t.settlement)])
export const taxiAlerts=sqliteTable("taxi_alerts",{id:text().primaryKey().notNull(),trip:text().notNull(),team:integer().notNull(),reason:text().notNull(),at:integer().notNull(),seen:integer().notNull().default(0)},t=>[uniqueIndex('taxi_alert_once').on(t.trip,t.team,t.reason).where(sql`seen=0`)])
export const enrollments=sqliteTable("enrollments",{
 id:text().primaryKey().notNull(),student:text().notNull().unique(),numberKey:text().notNull(),state:text().notNull(),image:text(),note:text().notNull(),hint:text().notNull(),updated:integer().notNull(),kind:text().notNull().default('student')
},t=>[uniqueIndex("one_enrollment").on(t.numberKey).where(sql`state='approved'`),
 // Alumni use their own state, so checks for an approved student never match them.
 uniqueIndex('one_alumni').on(t.numberKey).where(sql`state='alumni'`),
 index('alumni_queue').on(t.kind).where(sql`state='pending'`)])
export const parts=sqliteTable("parts",{
 // Only until the student accepts or declines this particular offer.
 heldAccount:text(),
 // Only for prepaid details not yet opened by the assigned donor.
 payoutUntil:integer(),
 accountOpenedAt:integer(),
 // Set together with the first account disclosure. NULL is exempt (older or unopened).
 transferExpiresAt:integer(),
 // When the donor said the transfer was made, on time or late.
 reportedAt:integer(),
 expiresAt:integer(),id:text().primaryKey().notNull(),parent:text().notNull(),donor:text().notNull(),amount:integer().notNull(),
 state:text().notNull(),created:integer().notNull(),changed:integer().notNull(),sender:text(),payment:text(),note:text(),cheer:text(),rev:integer().notNull()
},t=>[
  index('part_expiry').on(t.expiresAt).where(sql`state='offered'`),
  index('part_transfer').on(t.transferExpiresAt).where(sql`state='authorized'`),
  uniqueIndex("one_part_payment").on(t.donor).where(sql`state IN ('offered','authorized')`),
  index("parent_parts").on(t.parent,t.state),
  index("parts_donor").on(t.donor),
  index('payout_unopened_expiry').on(t.payoutUntil).where(sql`payoutUntil IS NOT NULL`)
])
// One permanent row per connection that passed its transfer deadline. A released
// share is deleted from parts, so the answers and the release are kept here.
export const transferTimeouts=sqliteTable('transfer_timeouts',{
 id:text().primaryKey().notNull(),parent:text().notNull(),student:text().notNull(),donor:text().notNull(),
 amount:integer().notNull(),openedAt:integer().notNull(),deadline:integer().notNull(),expiredAt:integer().notNull(),
 studentAnswer:text().notNull().default(''),studentAt:integer().notNull().default(0),
 donorAnswer:text().notNull().default(''),donorAt:integer().notNull().default(0),
 releasedAt:integer().notNull().default(0),releasedBy:text().notNull().default(''),note:text().notNull().default(''),
 // A transfer that surfaced only after the share had been offered to others.
 lateAt:integer().notNull().default(0),lateRole:text().notNull().default(''),lateAnswer:text().notNull().default(''),
 lateClosedAt:integer().notNull().default(0),lateResult:text().notNull().default(''),lateNote:text().notNull().default('')
},t=>[
 index('timeout_parent').on(t.parent),index('timeout_student').on(t.student),index('timeout_donor').on(t.donor),
 index('timeout_late').on(t.parent).where(sql`lateAt>0 AND lateClosedAt=0`)
])
export const matchEvents=sqliteTable('match_events',{
 // Only set on a 'matched' event that used both next-v1 consents.
 payoutConsentAt:integer(),
 id:text().primaryKey().notNull(),ref:text().notNull(),kind:text().notNull(),amount:integer().notNull(),at:integer().notNull(),
 student:text().notNull(),donor:text(),studentRead:integer().notNull().default(0),donorRead:integer().notNull().default(0)
},t=>[
 index('student_inbox').on(t.student,t.at),index('donor_inbox').on(t.donor,t.at),
 uniqueIndex('one_warning').on(t.ref,t.kind).where(sql`kind='reminder'`),
 index('match_event_kind').on(t.kind)
])
export const alerts=sqliteTable("alerts",{id:integer().primaryKey(),hook:text().notNull()})

// Internal review history. The student's receipt and the donor's transfer are independent of it.
export const reconciliationLog=sqliteTable('reconciliation_log',{
  id:text().notNull(), version:integer().notNull(), checked:integer().notNull(),
  amount:integer().notNull(), at:integer().notNull()
},t=>[uniqueIndex('reconciliation_version').on(t.id,t.version)])

export const disputes=sqliteTable('disputes',{
 id:text().primaryKey().notNull(),ref:text().notNull(),parent:text().notNull(),
 amount:integer().notNull(),student:text().notNull(),donor:text().notNull(),
 role:text().notNull(),category:text().notNull(),detail:text().notNull(),
 state:text().notNull().default('open'),version:integer().notNull().default(1),
 opened:integer().notNull(),reviewed:integer().notNull().default(0),closed:integer().notNull().default(0),
 studentAnswer:text().notNull().default(''),donorAnswer:text().notNull().default(''),
 studentAt:integer().notNull().default(0),donorAt:integer().notNull().default(0),
 resolution:text().notNull().default(''),pendingLimitWaivedAt:integer()
},t=>[
 uniqueIndex('one_live_dispute').on(t.ref).where(sql`state IN ('open','review')`),
 index('student_disputes').on(t.student,t.opened),index('donor_disputes').on(t.donor,t.opened)
])

// Temporary JPEGs on D1. Only the first chunk carries the total byte count.
// The quota trigger in 0012 must be retained if this table is rebuilt.
export const proofChunks=sqliteTable('proof_chunks',{
 path:text().notNull(), seq:integer().notNull(), bytes:integer().notNull(), content:blob().notNull()
},t=>[
 primaryKey({columns:[t.path,t.seq]}),
 index('proof_sizes').on(t.bytes).where(sql`seq=0`)
])

// Only a digest bound to the current deployment key is persisted.
export const ownerSessions=sqliteTable('owner_sessions',{
 id:text().primaryKey().notNull(), expires:integer().notNull()
},t=>[index('owner_expiry').on(t.expires)])

// Anonymous event totals only. No session, account, submission ID or timestamp.
export const suwingsReviewCounts=sqliteTable('suwings_review_counts',{
 reason:text().primaryKey().notNull(), hits:integer().notNull()
},t=>[
 check('suwings_reason',sql`${t.reason} IN ('labels','digits','status','position')`),
 check('suwings_hits',sql`${t.hits} > 0`)
])

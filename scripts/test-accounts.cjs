const { Miniflare, Response: Resp } = require('miniflare'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
// Test only the compiled worker against in-memory D1 and R2.
// No customer credentials are read. The outbound handler below intercepts every fetch.
const root = path.resolve("dist/server"), cfg = require('../dist/server/wrangler.json'), outbox = [];
const sessions = {}, seconds = () => Math.floor(Date.now() / 1000);
const addr = uid => (uid === 'duplicate' ? 'u1' : uid) + (['outsider', 'grad', 'grad2'].includes(uid) ? '@example.test' : '@syuin.ac.kr');
const makeToken = (uid = 'u1', extra = {}) => 'test.' + Buffer.from(JSON.stringify({ aud: 'demo-school', iss: 'https://securetoken.google.com/demo-school', sub: uid, email: addr(uid), exp: seconds() + 3600, auth_time: seconds(), firebase: { sign_in_provider: 'password' }, ...extra })).toString('base64url') + '.signature';
let isVerified = true;
const mf = new Miniflare({ compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
    d1Databases: ['DB'], r2Buckets: ['BUCKET'], bindings: { TRUST_SITES_AUTH: '1', FIREBASE_PROJECT_ID: 'demo-school', FIREBASE_WEB_KEY: ['AI', 'za', 'f'.repeat(35)].join(''), MAIL_KEY: 'd'.repeat(64), PAYMENT_KEY: 'c'.repeat(64), ADMIN_EMAIL: 'organizer@example.test' },
    modulesRoot: root, modules: ['index.js', ...fs.readdirSync(root, { recursive: true }).filter(x => x !== 'index.js' && x.endsWith('.js'))].map(file => ({ type: 'ESModule', path: path.join(root, file) })),
    outboundService: async (r) => {
        const u = new URL(r.url);
        if (u.origin === 'https://discord.com') {
            outbox.push(await r.json());
            return new Resp(null, { status: 204 });
        }
        assert.equal(u.origin, 'https://identitytoolkit.googleapis.com');
        if (u.pathname.endsWith('/projects'))
            return Resp.json({ projectId: '123456789', authorizedDomains: ['demo-school.firebaseapp.com'] });
        if (u.pathname.endsWith('accounts:lookup')) {
            const { idToken } = await r.json();
            const uid = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url')).sub;
            return Resp.json({ users: [{ localId: uid, email: addr(uid), emailVerified: isVerified }] });
        }
        throw Error('unexpected request');
    } });
const base = "http://test.local";
const keys = {};
const randomKey = () => require('node:crypto').randomBytes(20).toString('hex');
const identity = id => id === 'organizer' ? { "oai-authenticated-user-id": id, "oai-authenticated-user-email": id + "@example.test", "x-ride-console": "1" } : sessions[id] ? { "x-ride-session": sessions[id] } : id ? { "x-ride-receipt": keys[id] ||= randomKey() } : {};
const send = async (id, a, b = {}, status = 200) => {
    const res = await mf.dispatchFetch(base + '/api', { headers: { ...identity(id), "content-type": "application/json", "x-ride": "1" }, ...(a ? { method: "POST", body: JSON.stringify({ ...b, action: a }) } : {}) });
    const j = await res.json();
    assert.equal(res.status, status, id + ":" + a + " " + res.status + " " + (j.error || ''));
    if (res.ok && a === 'mailConfirm')
        sessions[id] = j.session;
    return j;
};
const admin = 'organizer';
(async () => {
    const db = await mf.getD1Database("DB");
    for (const f of fs.readdirSync("drizzle").filter(x => x.endsWith('.sql')).sort()) {
        for (const s of fs.readFileSync('drizzle/' + f, 'utf8').split('--> statement-breakpoint'))
            if (s.trim())
                await db.prepare(s.trim()).run();
    }
    assert((await send(admin)).admin);
    console.log('Local worker with isolated D1, R2 and mail mock ready');
    const cfg = { name: '삼육대학교 학생총회', date: '2090-03-13', cap: 30000, contact: 'help@example.test', notice: '', place: '가상 장소', accepting: 1, funding: 1, requireCode: 1, rev: 0, stage: 'event' };
    const ref = r => ({ id: r.id, rev: r.rev });
    const jpeg = n => 'data:image/jpeg;base64,' + Buffer.from([255, 216, n, 67, 255, 217]).toString('base64');
    const fakePhoto = jpeg(52);
    const bill = { photos: [fakePhoto], inbound: 2500, outbound: 1500, configRev: 1, consent: true, scan: [{ hash: 'abc1234567891234', flags: ['estimate'] }] };
    const auth = (uid) => ({ idToken: makeToken(uid), consent: true });
    const proof = { number: '20300001', image: fakePhoto, consent: true, hint: 'match' };
    const org = () => send(admin), mine = async () => (await send('stu')).mine;
    // The public board has no application IDs, payment details or per-donor records.
    async function checkBoard(waiting = [], progress = [], done = []) {
        const { fundingBoard } = await send('');
        assert.deepEqual(Object.keys(fundingBoard).sort(), ['done', 'progress', 'waiting']);
        for (const [key, amounts] of Object.entries({ waiting, progress, done })) {
            const expected = new Map();
            for (const amount of amounts) {
                const range = amount < 5000 ? 'under5' : amount < 10000 ? '5to10' : amount < 20000 ? '10to20' : 'over20';
                const row = expected.get(range) || { range, count: 0, amount: 0 };
                row.count++;
                row.amount += amount;
                expected.set(range, row);
            }
            assert(Array.isArray(fundingBoard[key]));
            for (const row of fundingBoard[key]) {
                assert(['under5', '5to10', '10to20', 'over20'].includes(row.range));
                assert.deepEqual(row, expected.get(row.range) || { range: row.range, count: 0, amount: 0 });
                expected.delete(row.range);
            }
            assert.equal(expected.size, 0, 'Missing public amount group in ' + key);
        }
    }
    assert((await org()).mail.open);
    assert.equal((await org()).config.responseMinutes, 30);
    for (const responseMinutes of [4, 181, 5.5])
        await send(admin, 'save', { ...cfg, responseMinutes }, 400);
    await send(admin, 'save', cfg);
    assert.equal((await org()).config.responseMinutes, 30);
    await send('stu', 'alertSave', { url: '', consent: true }, 403);
    await send(admin, 'alertSave', { url: 'https://discord.com/api/webhooks/' + '1'.repeat(18) + '/' + 'x'.repeat(50), consent: true });
    await send('stu', 'enroll', proof, 403);
    isVerified = false;
    await send('stu', 'mailConfirm', auth(), 403);
    isVerified = true;
    await send('stu', 'mailConfirm', auth('outsider'), 403);
    await send('stu', 'mailConfirm', auth());
    await send('phone', 'mailConfirm', auth());
    assert.notEqual(sessions.stu, sessions.phone);
    assert((await send('phone')).mail.verified);
    assert(!(await send('stranger')).mail.verified);
    await send('wrong', 'mailConfirm', auth('duplicate'), 409);
    await send('expired', 'mailConfirm', { idToken: makeToken('u1', { exp: seconds() - 100 }), consent: true }, 401);
    await send('other', 'mailConfirm', { idToken: makeToken('u1', { aud: 'bad-project' }), consent: true }, 403);
    await send('stu', 'apply', bill, 409);
    await send(admin, 'mailToggle', { open: false, rev: (await org()).mail.manager.rev });
    await send('stu', 'enroll', proof, 403);
    assert.equal((await org()).enrollment.queue.length, 0);
    assert.equal((await (await mf.getR2Bucket('BUCKET')).list({ prefix: 'enrollment/' })).objects.length, 0);
    await send(admin, 'mailToggle', { open: true, rev: (await org()).mail.manager.rev });
    await send('stu', 'enroll', proof);
    const id = (await org()).enrollment.queue[0].id;
    const evidence = async (who, proofId = id) => (await mf.dispatchFetch(base + '/api?evidence=' + proofId, { headers: identity(who) })).status;
    assert.equal(await evidence('stu'), 403);
    assert.equal(await evidence(admin), 200);
    await send('stu', 'enrollApprove', { id, number: proof.number }, 403);
    await send(admin, 'enrollApprove', { id, number: '1234567' }, 400);
    await send(admin, 'enrollApprove', { id, number: proof.number });
    assert.equal(await evidence(admin), 404);
    await send('alt', 'mailConfirm', auth('u2'));
    await send('alt', 'enroll', proof);
    const id2 = (await org()).enrollment.queue[0].id;
    await send(admin, 'enrollApprove', { id: id2, number: proof.number }, 409);
    await send(admin, 'enrollReject', { id: id2, note: '다시 확인하세요' });
    console.log('Firebase auth, owner evidence access, number duplicate and erasure passed');
    async function checkAlumni() {
        const personal = uid => ({ ...auth(uid), kind: 'alumni' });
        const diploma = { number: '20150001', image: jpeg(61), consent: true, hint: 'match', kind: 'alumni' };
        const queue = async () => (await org()).enrollment.queue.filter(r => r.state === 'pending');
        // A personal address needs the alumni path. School membership comes from the address, not the client.
        await send('grad', 'mailConfirm', auth('grad'), 403);
        await send('grad', 'mailConfirm', personal('grad'));
        const joined = await send('grad');
        assert(joined.mail.verified);
        assert.equal(joined.mail.school, false);
        assert.equal((await send('stu')).mail.school, true);
        await send('grad', 'enroll', { ...diploma, kind: 'student' }, 403);
        await send('grad', 'enroll', { ...diploma, kind: undefined }, 403);
        await send('grad', 'enroll', { ...diploma, kind: 'owner' }, 400);
        assert.equal((await queue()).length, 0);
        await send('grad', 'enroll', diploma);
        const [row] = await queue();
        assert.equal(row.kind, 'alumni');
        await send('grad', 'enrollApprove', { id: row.id, number: diploma.number }, 403);
        await send(admin, 'enrollApprove', { id: row.id, number: '20150002' }, 400);
        await send(admin, 'enrollApprove', { id: row.id, number: diploma.number });
        const graduate = await send('grad');
        assert.equal(graduate.enrollment.state, 'alumni');
        assert(!graduate.taxi.verified);
        // Alumni never gain student benefits, even with a valid field code.
        const [code] = (await send(admin, 'issue', { count: 1 })).codes;
        await send('grad', 'apply', { ...bill, photos: [jpeg(62)] }, 403);
        await send('grad', 'apply', { ...bill, photos: [jpeg(62)], code }, 403);
        await send('grad', 'taxiJoin', { trip: 'NONE', consent: true, code }, 403);
        await send(admin, 'revoke', { code });
        // One diploma verifies one account.
        await send('grad2', 'mailConfirm', personal('grad2'));
        await send('grad2', 'apply', { ...bill, photos: [jpeg(63)] }, 403);
        await send('grad2', 'enroll', diploma);
        const [copy] = await queue();
        await send(admin, 'enrollApprove', { id: copy.id, number: diploma.number }, 409);
        await send(admin, 'enrollReject', { id: copy.id, note: '이미 인증된 번호입니다' });
        assert.equal((await send('grad2')).enrollment.state, 'rejected');
        // A graduate who still has a school mailbox may choose the alumni path.
        await send('oldboy', 'mailConfirm', { ...auth('u9'), kind: 'alumni' });
        assert.equal((await send('oldboy')).mail.school, true);
        await send('oldboy', 'enroll', { ...diploma, number: '20160001' });
        const [school] = await queue();
        await send(admin, 'enrollApprove', { id: school.id, number: '20160001' });
        assert.equal((await send('oldboy')).enrollment.state, 'alumni');
        await send('oldboy', 'apply', { ...bill, photos: [jpeg(64)] }, 403);
        // Signing in again does not need the kind.
        await send('gradPhone', 'mailConfirm', auth('grad'));
        assert.equal((await send('gradPhone')).enrollment.state, 'alumni');
        // Pending diplomas are capped so open signup cannot fill the shared proof storage.
        await db.prepare("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<100) INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated,kind) SELECT 'cap'||i,'cap'||i,'cap'||i,'pending','cap'||i,'','',1,'alumni' FROM n").run();
        await send('grad2', 'enroll', { ...diploma, number: '20170001' }, 409);
        await db.prepare("DELETE FROM enrollments WHERE id LIKE 'cap%'").run();
        console.log('Alumni signup, diploma review, duplicate number, queue cap and student-only benefits passed');
    }
    await checkAlumni();
    const tripForm = { departure: '2090-03-13T21:00', destination: '화랑대역', meeting: '안내소', checked: true };
    async function checkTaxiSchedule() {
        const scheduled = { ...tripForm, destination: '태릉입구역', region: '서울 동북권',
            opensAt: '2090-03-13T20:00', closesAt: '2090-03-13T20:45' };
        await send('stu', 'taxiCreate', scheduled, 403);
        for (const bad of [
            { region: '가'.repeat(21) }, { opensAt: '2090-02-31T09:00' },
            { opensAt: scheduled.closesAt }, { closesAt: '2090-03-13T19:59' },
            { closesAt: '2090-03-13T21:01' }
        ]) await send(admin, 'taxiCreate', { ...scheduled, ...bad }, 400);
        await send(admin, 'taxiCreate', scheduled);
        const slot = (await org()).taxi.slots[0], trip = slot.id;
        const publicSlot = async () => (await send('')).taxi.slots.find(s => s.id === trip);
        assert.equal(slot.state, 'paused');
        assert.equal(await publicSlot(), undefined);
        await send(admin, 'taxiState', { trip, previous: 'paused', state: 'open' });
        const visible = await publicSlot();
        assert.equal(visible.region, scheduled.region);
        assert.equal(visible.opensAt, Date.parse(scheduled.opensAt + ':00+09:00'));
        assert.equal(visible.closesAt, Date.parse(scheduled.closesAt + ':00+09:00'));
        assert.equal(visible.meeting, undefined);
        assert.equal(visible.sign, undefined);
        assert.equal(visible.occupancy, 0);
        const codes = (await send(admin, 'issue', { count: 6 })).codes;
        const joinSeat = (index, status = 200) => send('seat' + index, 'taxiJoin', { trip, consent: true, code: codes[index] }, status);
        await joinSeat(0, 409);
        // Advance the isolated trip only. Avoid waiting for a real clock boundary.
        const now = (await org()).serverNow;
        await db.prepare('UPDATE trips SET opensAt=? WHERE id=?').bind(now - 60000, trip).run();
        for (let i = 0; i < 4; i++) await joinSeat(i);
        const full = await publicSlot();
        assert.equal(full.fullTeams, 1);
        assert.equal(full.occupancy, 0);
        await joinSeat(4);
        assert.equal((await publicSlot()).occupancy, 1);
        const ticket = async index => (await send('seat' + index)).taxi.current;
        const lead = await ticket(0), last = await ticket(4);
        assert.notEqual(last.team, lead.team);
        assert.equal(lead.meeting, scheduled.meeting);
        assert.equal(lead.sign, slot.sign);
        await send('seat3', 'taxiLeave', { trip, stamp: (await ticket(3)).stamp });
        const reopened = await publicSlot();
        assert.equal(reopened.occupancy, 3);
        assert.equal(reopened.fullTeams, 0);
        assert.deepEqual((await send('outsider')).taxi.groups, []);
        await send('seat0', 'taxiLead', { trip, stamp: lead.stamp, leader: true });
        await db.prepare('UPDATE trips SET closesAt=? WHERE id=?').bind(now - 1000, trip).run();
        assert.equal((await publicSlot()).closesAt, now - 1000);
        await joinSeat(5, 409);
        await send('seat0', 'taxiMove', { trip, stamp: lead.stamp, team: last.team, consent: true }, 409);
        assert(!(await ticket(0)).waitingTeam);
        for (let i = 0; i < 3; i++)
            await send('seat' + i, 'taxiArrive', { trip, stamp: (await ticket(i)).stamp, arrived: true });
        const group = await ticket(0);
        await send('seat0', 'taxiConfirm', { trip, stamp: group.stamp, team: group.team, size: 3, consent: true, settlementId: group.settlementId });
        assert.equal((await publicSlot()).confirmedTeams, 1);
        assert.equal((await publicSlot()).occupancy, 1);
        await send(admin, 'taxiState', { trip, previous: 'open', state: 'ended' });
        assert.equal(await publicSlot(), undefined);
        console.log('Regional schedules, admission windows, next team seats, privacy and departure after intake closed passed');
    }
    await checkTaxiSchedule();
    async function checkAlumniLeader(destination, payout, offset) {
        const queued = async () => (await org()).enrollment.queue.find(r => r.state === 'pending');
        const status = async who => (await send(who)).enrollment.state;
        const current = async who => (await send(who)).taxi.current;
        const people = ['lead', 'mate', 'late'].map(role => role + offset);
        const [lead, mate, late] = people;
        const studentNumber = who => String(20140001 + offset + people.indexOf(who));
        for (const [i, who] of people.entries()) await send(who, 'mailConfirm', { ...auth('u' + (20 + offset + i)), kind: 'alumni' });
        const submit = (who, n) => send(who, 'enroll', { number: studentNumber(who), image: jpeg(n + offset), consent: true, hint: 'match', kind: 'alumni' });
        const approve = async (who, code = 200) => send(admin, 'enrollApprove', { id: (await queued()).id, number: studentNumber(who) }, code);
        await send(admin, 'taxiCreate', { ...tripForm, destination });
        const trip = (await org()).taxi.slots.find(t => t.destination === destination).id;
        await send(admin, 'taxiState', { trip, previous: 'paused', state: 'open' });
        const { codes } = await send(admin, 'issue', { count: 3 });
        for (const [i, who] of people.entries()) await send(who, 'taxiJoin', { trip, consent: true, code: codes[i] });
        // Someone approved as alumni after joining cannot take the role and strand the team.
        await submit(late, 71);
        await approve(late);
        await send(late, 'taxiLead', { trip, stamp: (await current(late)).stamp, leader: true }, 409);
        await send(late, 'taxiLeave', { trip, stamp: (await current(late)).stamp });
        // A representative keeps student status until the shared fare is handled.
        await send(lead, 'taxiLead', { trip, stamp: (await current(lead)).stamp, leader: true });
        await submit(lead, 72);
        const held = await approve(lead, 409);
        assert.match(held.error, /대표/);
        const proofId = (await queued()).id;
        assert.equal(await evidence(admin, proofId), 200);
        for (const who of [lead, mate]) await send(who, 'taxiArrive', { trip, stamp: (await current(who)).stamp, arrived: true });
        const group = await current(lead);
        await send(lead, 'taxiConfirm', { trip, stamp: group.stamp, team: group.team, size: 2, consent: true, settlementId: group.settlementId });
        await send(admin, 'taxiState', { trip, previous: 'open', state: 'ended' });
        await approve(lead, 409);
        const settlement = (await send(lead)).taxi.settlement.id;
        const configRev = (await org()).config.rev;
        const fare = n => ({ ...bill, configRev, photos: [jpeg(n + offset)], settlement, inbound: 0, outbound: 9000 });
        const first = await send(lead, 'apply', fare(73));
        await approve(lead, 409);
        await send(admin, 'reject', { id: first.id, rev: 1, note: '영수증 재확인' });
        await approve(lead, 409);
        const second = await send(lead, 'apply', fare(74));
        const entry = (await org()).queue.find(r => r.id === second.id);
        await send(admin, 'approve', { ...ref(entry), riskConfirmed: true });
        // A reviewed request can still be cancelled. The representative must be able to reapply.
        const reviewed = (await org()).queue.find(r => r.id === second.id);
        assert.equal(reviewed.state, 'ready');
        await approve(lead, 409);
        await send(lead, 'cancel', ref(reviewed));
        await approve(lead, 409);
        assert.equal(await evidence(admin, proofId), 200);
        await send(mate, 'apply', fare(74), 403);
        const retry = await send(lead, 'apply', fare(74));
        await send(admin, 'approve', { id: retry.id, rev: 1, riskConfirmed: true });
        const claim = async () => (await send(lead)).mine.find(r => r.id === retry.id);
        const donor = 'taxi-donor' + offset;
        const contribution = await send(donor, 'match', { ...match, max: payout });
        const share = async () => (await claim()).parts.find(p => p.id === contribution.id);
        await send(lead, 'accept', { ...ref(await share()), ...creds });
        await send(donor, 'send', ref(await share()));
        await approve(lead, 409);
        await send(lead, 'receive', ref(await share()));
        if (payout < 9000) {
            await approve(lead, 409);
            await send(admin, 'closePartial', ref(await claim()));
        }
        assert.equal((await claim()).state, payout < 9000 ? 'partial' : 'done');
        await approve(lead);
        assert.equal(await evidence(admin, proofId), 404);
        assert.equal(await status(lead), 'alumni');
        // A passenger who is not the representative is not held.
        await submit(mate, 75);
        await approve(mate);
        assert.equal(await status(mate), 'alumni');
        await send(lead, 'apply', { ...bill, photos: [jpeg(76)] }, 403);
        console.log('Taxi cancellation, retry and alumni approval after final settlement passed:', (await claim()).state);
    }
    await send(admin, 'taxiCreate', tripForm);
    const trip = (await org()).taxi.slots[0].id;
    await send(admin, 'taxiState', { trip, previous: 'paused', state: 'open' });
    const join = { trip, consent: true };
    await send('stu', 'taxiJoin', join);
    await send('alt', 'taxiJoin', join, 400);
    const tix = (await send(admin, 'issue', { count: 3 })).codes;
    await send('friend', 'taxiJoin', { ...join, code: tix[0] });
    const taxi = async (w) => (await send(w)).taxi;
    const lead = (await taxi('phone')).current, mate = (await taxi('friend')).current;
    await send('stu', 'taxiLead', { trip, stamp: lead.stamp, leader: true });
    for (const [w, stamp] of [['stu', lead.stamp], ['friend', mate.stamp]])
        await send(w, 'taxiArrive', { trip, stamp, arrived: true });
    const chosen = (await taxi('stu')).current;
    await send('stu', 'taxiConfirm', { trip, stamp: chosen.stamp, team: chosen.team, size: 2, consent: true, settlementId: chosen.settlementId });
    await send(admin, 'taxiState', { trip, previous: 'open', state: 'ended' });
    const settlement = (await taxi('stu')).settlement.id;
    assert((await taxi('phone')).settlement.leader);
    assert.equal((await taxi('phone')).settlement.size, 2);
    assert.equal((await taxi('phone')).settlement.team, lead.team);
    assert.equal((await taxi('alt')).settlement, null);
    assert(!(await taxi('friend')).settlement.leader);
    async function checkReceiptReuse() {
        const bucket = await mf.getR2Bucket("BUCKET");
        const countProofs = async () => (await bucket.list({ prefix: 'proof/' })).objects.length;
        const before = await countProofs();
        const codes = (await send(admin, 'issue', { count: 4 })).codes;
        const testBill = { ...bill, photos: [jpeg(21), jpeg(22)] };
        await send('alias', 'apply', { ...testBill, code: codes[0], photos: [jpeg(21), jpeg(21)] }, 409);
        assert.equal(await countProofs(), before);
        // Two independent applicants, each with a valid, different ticket. Only one
        // may claim the same photo, even when its position and client scan differ.
        const contenders = await Promise.all([0, 1].map(async (i) => {
            const payload = { ...testBill, code: codes[i], action: 'apply', photos: i ? [jpeg(22)] : testBill.photos,
                scan: i ? [{ hash: '0000000000000000', flags: [] }] : [] };
            const res = await mf.dispatchFetch(base + '/api', { method: 'POST', headers: {
                ...identity('alias' + i), 'content-type': 'application/json', 'x-ride': '1'
            }, body: JSON.stringify(payload) });
            return { status: res.status, index: i, payload: await res.json() };
        }));
        assert.deepEqual(contenders.map(c => c.status).sort(), [200, 409]);
        const win = contenders.find(c => c.status === 200), loser = contenders.find(c => c.status === 409);
        assert(!JSON.stringify(loser.payload).includes(win.payload.id));
        assert.equal(await countProofs(), before + (win.index ? 1 : 2));
        assert.equal((await org()).queue.filter(r => r.state === 'pending').length, 1);
        await send(admin, 'reject', { id: win.payload.id, rev: 1, note: '제출 자료 재확인' });
        const replacement = await send('resubmit', 'apply', { ...testBill, code: codes[2] });
        await send('resubmit', 'cancel', { id: replacement.id, rev: 1 });
        const retry = await send('retry', 'apply', { ...testBill, code: codes[3] });
        await send('retry', 'cancel', { id: retry.id, rev: 1 });
        assert.equal(await countProofs(), before);
        console.log('Receipt reuse checks, concurrent claims, proof cleanup and rejected/cancelled retries passed');
    }
    await checkReceiptReuse();
    const taxiReq = { ...bill, photos: [jpeg(53)], settlement, inbound: 0, outbound: 29000 };
    await send('friend', 'apply', taxiReq, 403);
    const personal = await send('stu', 'apply', bill);
    await send('phone', 'apply', { ...taxiReq, photos: bill.photos, scan: [] }, 409);
    const group = await send('stu', 'apply', taxiReq);
    await send('stu', 'apply', taxiReq, 409);
    assert.equal((await mine()).find(x => x.id === group.id).amount, 26000);
    const q0 = (await org()).queue;
    await checkBoard();
    const pending = q0.find(x => x.id === personal.id);
    assert(pending.warnings.some(x => x.includes('비슷한 사진')));
    assert(pending.warnings.some(x => x.includes('예상')));
    assert(Array.isArray(pending.risk) && pending.risk.length > 0);
    assert.equal((await mine()).find(x => x.id === personal.id).risk, undefined);
    await send(admin, 'approve', ref(pending), 409);
    assert.equal((await mine()).find(x => x.id === personal.id).state, 'pending');
    console.log('Team settlement after closure, no passenger or duplicate, cap, OCR flags and digest comparison passed');
    await send(admin, 'approve', { ...ref(pending), riskConfirmed: true });
    await send(admin, 'reject', { id: group.id, rev: 1, note: '테스트 종료' });
    await checkBoard([4000]);
    const match = { max: 3000, sender: '동문', cheer: '잘 들어가세요', consent: true, split: true };
    const hits = await Promise.all([1, 2, 3].map(async (i) => { const w = 'd' + i; let r = await mf.dispatchFetch(base + '/api', { method: 'POST', headers: { ...identity(w), 'content-type': 'application/json', 'x-ride': '1' }, body: JSON.stringify({ ...match, action: 'match' }) }); return { w, status: r.status, ...await r.json() }; }));
    assert.deepEqual(hits.map(x => x.status).sort(), [200, 200, 409]);
    const list = hits.filter(x => x.status === 200);
    const snapshot = await send('phone');
    assert.equal(snapshot.mine.length, 2);
    assert.equal(snapshot.mine.find(r => r.id === personal.id).parts.length, 2);
    await checkBoard([], [4000]);
    const notice = (dashboard, ref, kind, role) => {
        const found = dashboard.inbox.filter(n => n.ref === ref && n.kind === kind);
        assert.equal(found.length, 1, 'Expected exactly one ' + kind + ' for ' + ref);
        const n = found[0];
        assert.match(n.id, /^[0-9a-f]{32}$/);
        assert.equal(n.role, role);
        assert(Number.isSafeInteger(n.at) && n.at > 0);
        assert.equal(typeof n.read, 'boolean');
        return n;
    };
    assert.equal(notice(snapshot, personal.id, 'approved', 'student').amount, 4000);
    assert.equal(notice(snapshot, group.id, 'rejected', 'student').amount, 26000);
    for (const x of list) {
        const p = snapshot.mine.find(r => r.id === personal.id).parts.find(p => p.id === x.id);
        assert.equal(x.expiresAt, p.created + 30 * 60000);
        assert.equal(p.expiresAt, x.expiresAt);
    }
    assert.equal(snapshot.enrollment.state, 'approved');
    assert.equal((await send('alt')).mine.length, 0);
    assert.equal((await send('alt')).giving.length, 0);
    console.log('Second device restored student claims, incoming contributions, taxi and approval');
    assert.deepEqual(list.map(x => x.amount).sort(), [1000, 3000]);
    const parent = async () => (await mine()).find(x => x.id === personal.id);
    const get = async (id) => (await parent()).parts.find(p => p.id === id);
    await send(admin, 'cancel', ref(await parent()), 409);
    const creds = { bank: '은행', holder: '테스트', account: '0000000000', consent: true };
    for (const x of list) {
        await send('stu', 'accept', { ...ref(await get(x.id)), ...creds });
        await send('outsider', 'reveal', ref(await get(x.id)), 403);
        assert.equal((await send(x.w, 'reveal', ref(await get(x.id)))).account, creds.account);
        await send(x.w, 'send', ref(await get(x.id)));
        await send('stu', 'receive', ref(await get(x.id)));
        if (x === list[0]) await checkBoard([], [list[1].amount], [x.amount]);
    }
    assert.equal((await parent()).state, 'done');
    await checkBoard([], [], [4000]);
    const paid = await send('phone');
    for (const x of list) {
        assert.equal(notice(paid, x.id, 'sent', 'student').amount, x.amount);
        const donor = await send(x.w);
        assert.equal(notice(donor, x.id, 'accepted', 'donor').amount, x.amount);
        assert.equal(notice(donor, x.id, 'received', 'donor').amount, x.amount);
    }
    assert.equal((await org()).stats.total, 4000);
    assert(!JSON.stringify(await send('')).includes('잘 들어가세요'));
    console.log('Parallel shares, account access and consent per share, student total passed');
    // The approved image has been deleted, but its digest still guards paid claims.
    await send('friend', 'apply', { ...bill, code: tix[0], scan: [] }, 409);
    await send('friend', 'apply', { ...bill, photos: [jpeg(54)], code: tix[0] });
    const another = (await org()).queue.find(x => x.state === 'pending');
    await send(admin, 'approve', { ...ref(another), riskConfirmed: true });
    const alum = await send('grad', 'match', { ...match, max: 1000 });
    assert.equal((await send('friend')).mine[0].parts.find(p => p.id === alum.id).alumni, true);
    assert.equal((await send('grad')).giving[0].alumni, true);
    assert(!JSON.stringify((await send('friend')).mine).includes('@example.test'));
    await send('grad', 'release', ref((await send('grad')).giving[0]));
    let sub = await send('w', 'match', match);
    assert(!(await send('friend')).mine[0].parts.some(p => p.alumni));
    await checkBoard([1000], [3000], [4000]);
    const part = async () => (await send('w')).giving[0];
    await send('friend', 'accept', { ...ref(await part()), ...creds });
    const disputeRef = c => ({ id: c.id, version: c.version });
    const findCase = async (id, who = admin) => (await send(who)).disputes?.find(c => c.ref === id);
    async function advanceCase(previous, who, action, payload = {}) {
        const request = { ...disputeRef(previous), ...payload };
        await send(who, action, request);
        await send(who, action, request, 409);
        const updated = await findCase(previous.ref);
        assert.equal(updated.id, previous.id);
        assert.equal(updated.version, previous.version + 1);
        return updated;
    }
    const answer = (c, who, value) => advanceCase(c, who, 'answerDispute', { answer: value, confirm: true });
    const start = c => advanceCase(c, admin, 'startDispute');
    const decision = result => ({ result, resolution: '양쪽 응답과 처리 내용 확인', confirm: true });
    const finish = (c, result) => advanceCase(c, admin, 'finishDispute', decision(result));
    const report = { ...ref(await part()), note: '가상의 미입금 확인 요청', category: 'missing', confirm: true };
    await send('stranger', 'report', report, 403);
    for (const bad of [{ category: 'invalid' }, { confirm: false }, { note: '' }, { note: '문의 https://example.test' }])
        await send('friend', 'report', { ...report, ...bad }, 400);
    assert.equal(await findCase(sub.id), undefined);
    await send('sibling', 'match', match);
    const sibling = (await send('sibling')).giving[0];
    assert.equal(sibling.amount, 1000);
    await send('friend', 'report', report);
    assert.equal((await send('sibling')).giving[0].paused, true);
    await send('friend', 'accept', { ...ref(sibling), ...creds }, 409);
    await send('sibling', 'release', ref(sibling));
    await send('friend', 'report', report, 409);
    await checkBoard([], [3000], [4000]);
    await send('w2', 'match', match, 409);
    const held = await part();
    assert.equal(held.state, 'hold');
    assert.equal(await db.prepare('SELECT payment FROM parts WHERE id=?').bind(sub.id).first('payment'), null);
    await send('friend', 'receive', ref(held), 409);
    await send('w', 'send', ref(held), 409);
    await send(admin, 'resolve', { ...ref(held), confirm: true, result: 'ready', note: '양측 취소 확인' }, 409);
    const opened = await findCase(sub.id);
    assert.equal(opened.parent, another.id);
    assert.equal(opened.state, 'open');
    assert.equal(opened.category, 'missing');
    assert.equal(opened.detail, report.note);
    assert.equal(opened.amount, 3000);
    assert.equal(opened.version, 1);
    assert(opened.opened > 0);
    for (const [who, role] of [['friend', 'student'], ['w', 'donor']]) {
        const view = await send(who);
        const own = view.disputes.find(c => c.id === opened.id);
        assert.equal(own.mine, role);
        assert.equal(own.detail, undefined);
        assert.equal(own.student, undefined);
        assert.equal(own.donor, undefined);
        assert(!JSON.stringify(view).includes(report.note), 'Private report detail leaked in ' + role + ' response');
    }
    for (const who of ['', 'stu', 'stranger']) {
        const view = JSON.stringify(await send(who));
        assert(!view.includes(opened.id) && !view.includes(report.note));
    }
    await send('w', 'startDispute', disputeRef(opened), 403);
    await send('stranger', 'answerDispute', { ...disputeRef(opened), confirm: true, answer: 'none' }, 403);
    const reviewing = await start(opened);
    assert.equal(reviewing.state, 'review');
    assert(reviewing.reviewed >= opened.opened);
    const blocked = (c, result = 'released') =>
        send(admin, 'finishDispute', { ...disputeRef(c), ...decision(result) }, 409);
    await blocked(reviewing);
    const studentOnly = await answer(reviewing, 'friend', 'none');
    assert.equal(studentOnly.studentAnswer, 'none');
    assert.equal(studentOnly.donorAnswer, '');
    await blocked(studentOnly);
    const uncertain = await answer(studentOnly, 'w', 'issue');
    await blocked(uncertain);
    const mismatch = await answer(uncertain, 'w', 'paid');
    await blocked(mismatch);
    await blocked(mismatch, 'paid');
    await send('w2', 'match', match, 409);
    const agreed = await answer(mismatch, 'w', 'none');
    assert(agreed.studentAt >= opened.opened && agreed.donorAt >= opened.opened);
    assert.equal(agreed.donorAnswer, 'none');
    await blocked(agreed, 'paid');
    await send('w', 'finishDispute', { ...disputeRef(agreed), ...decision('released') }, 403);
    await send(admin, 'finishDispute', { ...disputeRef(agreed), ...decision('released'), resolution: '' }, 400);
    const released = await finish(agreed, 'released');
    assert.equal(released.state, 'released');
    assert(released.closed >= released.reviewed);
    await send('w', 'answerDispute', { ...disputeRef(released), answer: 'issue', confirm: true }, 409);
    assert.equal((await findCase(sub.id, 'w')).resolution, released.resolution);
    assert.equal((await findCase(sub.id, 'friend')).state, 'released');
    assert(!(await send('w')).giving.some(p => p.id === sub.id));
    const dispute = await send('w');
    notice(dispute, sub.id, 'reported', 'donor');
    notice(dispute, sub.id, 'resolved', 'donor');
    assert.equal((await org()).stats.waiting, 1);
    await checkBoard([4000], [], [4000]);
    await send('stu', 'match', match);
    const signedPart = (await send('phone')).giving[0];
    assert.equal(signedPart.amount, 3000);
    await send('friend', 'accept', { ...ref(signedPart), ...creds });
    const authorized = (await send('phone')).giving[0];
    assert.equal((await send('phone', 'reveal', ref(authorized))).account, creds.account);
    await send('alt', 'reveal', ref(authorized), 403);
    // Paid resolution after a donor's report must count the payment only once.
    await send('phone', 'send', ref(authorized));
    const sent = (await send('phone')).giving.find(p => p.id === authorized.id);
    await send('phone', 'report', { ...ref(sent), confirm: true, category: 'amount', note: '금액 대조 요청' });
    const paidIssue = await findCase(authorized.id);
    assert.equal((await findCase(authorized.id, 'stu')).mine, 'donor');
    assert.equal(await findCase(authorized.id, 'w'), undefined);
    const confirmedDonor = await answer(paidIssue, 'stu', 'paid');
    const confirmedBoth = await answer(confirmedDonor, 'friend', 'paid');
    await blocked(confirmedBoth, 'paid');
    const finalReview = await start(confirmedBoth);
    await blocked(finalReview);
    assert.equal((await org()).stats.total, 4000);
    const paidCase = await finish(finalReview, 'paid');
    assert.equal(paidCase.state, 'paid');
    assert.equal((await findCase(authorized.id, 'phone')).state, 'paid');
    assert.equal((await send('phone')).giving.find(p => p.id === authorized.id).state, 'done');
    assert.equal(notice(await send('phone'), authorized.id, 'received', 'donor').amount, 3000);
    assert.equal((await org()).stats.total, 7000);
    console.log('Private disputes, dual confirmation, contested claims, repeat requests, release and paid resolution passed');
    await checkBoard([1000], [], [4000, 3000]);
    const openPartial = (await send('friend')).mine[0];
    const reconcile = row => ({ ...ref(row), amount: row.received, version: 0, checked: true });
    await send(admin, 'reconcile', reconcile(openPartial), 409);
    await send(admin, 'closePartial', ref(openPartial));
    await checkBoard([], [], [4000, 3000]);

    async function checkReconciliation() {
        const before = await org();
        const full = before.queue.find(r => r.id === personal.id);
        const partial = before.queue.find(r => r.id === openPartial.id);
        assert.equal(full.state, 'done');
        assert.equal(full.received, 4000);
        assert.equal(partial.state, 'partial');
        assert.equal(partial.received, 3000);
        assert.equal(partial.amount, 4000);
        assert.deepEqual(before.reconciliationLog, []);
        const check = reconcile(full), checkPartial = reconcile(partial);
        for (const who of ['stu', list[0].w, 'stranger'])
            await send(who, 'reconcile', check, 403);
        for (const bad of [{ checked: 1 }, { version: -1 }, { amount: 1500.5 }])
            await send(admin, 'reconcile', { ...check, ...bad }, 400);
        for (const bad of [{ rev: check.rev - 1 }, { amount: 3999 }, { version: 1 }])
            await send(admin, 'reconcile', { ...check, ...bad }, 409);
        await send(admin, 'reconcile', { ...checkPartial, amount: partial.amount }, 409);
        assert.deepEqual((await org()).reconciliationLog, []);

        async function verifyChange(row, version, checked) {
            const reload = await org();
            const current = reload.queue.find(r => r.id === row.id);
            const history = reload.reconciliationLog.filter(entry => entry.id === row.id);
            assert.equal(history.length, version);
            const { at } = history[0];
            assert(Number.isSafeInteger(at) && at > 0);
            assert.deepEqual(history[0], { id: row.id, version, checked, amount: row.received, at });
            assert.deepEqual(current.reconciliation, { version, checked, at });
            assert.equal(current.state, row.state);
            assert.equal(current.received, row.received);
            assert.equal(current.amount, row.amount);
            assert.equal(reload.stats.total, 7000);
            return current;
        }
        await send(admin, 'reconcile', check);
        await send(admin, 'reconcile', check, 409);
        const checked = await verifyChange(full, 1, true);
        const undo = { ...reconcile(checked), checked: false, version: 1 };
        await send(admin, 'reconcile', { ...undo, checked: true }, 409);
        await send(admin, 'reconcile', undo);
        await send(admin, 'reconcile', undo, 409);
        const reopened = await verifyChange(full, 2, false);
        await send(admin, 'reconcile', reconcile(reopened), 409);
        await send(admin, 'reconcile', { ...reconcile(reopened), version: 2 });
        await verifyChange(full, 3, true);
        await send(admin, 'reconcile', checkPartial);
        await verifyChange(partial, 1, true);
        const history = (await org()).reconciliationLog;
        assert.equal(history.length, 4);
        assert.deepEqual(history.filter(v => v.id === full.id).map(v => v.checked), [true, false, true]);
        for (const who of ['', 'stu', 'friend', list[0].w, 'stranger']) {
            const view = await send(who);
            assert.equal(view.reconciliationLog, undefined);
            assert.deepEqual(view.queue, []);
            assert(!JSON.stringify(view).includes('"reconciliation"'));
        }
        await checkBoard([], [], [4000, 3000]);
        console.log('Owner-only reconciliation, reversal, stale writes, final partial amounts and private audit log passed');
    }
    await checkReconciliation();

    // Separate claim and unspent field ticket. No additional payments enter the archive totals.
    async function checkOfferDeadlines() {
        const guest = 'deadline-student', sibling = 'other-sponsor', protectedDonor = 'account-shared';
        const initial = await org();
        assert.equal(initial.matchOps.expired, 0);
        const request = await send(guest, 'apply', { ...bill, photos: [jpeg(55)], configRev: initial.config.rev, code: tix[1] });
        await send(admin, 'approve', { id: request.id, rev: 1, riskConfirmed: true });
        const claim = async () => (await send(guest)).mine.find(r => r.id === request.id);
        const share = async id => (await claim()).parts.find(p => p.id === id);
        const changeWindow = async responseMinutes => {
            await send(admin, 'save', { ...cfg, rev: (await org()).config.rev, responseMinutes });
            const { config } = await org();
            assert.equal(config.responseMinutes, responseMinutes);
            return config.rev;
        };
        const minutes = 60000;
        const setDeadline = async (id, time) => {
            const result = await db.prepare("UPDATE parts SET expiresAt=? WHERE id=?").bind(time, id).run();
            assert.equal(result.meta.changes, 1);
        };
        const longRev = await changeWindow(180);
        await send('stu', 'match', { ...match, configRev: initial.config.rev }, 409);
        assert.equal((await claim()).remaining, 4000);
        const offer = { ...match, max: 1000, configRev: longRev };
        const expiring = await send('stu', 'match', offer);
        const other = await send(sibling, 'match', offer);
        const consented = await send(protectedDonor, 'match', { ...offer, max: 2000 });
        const stale = ref(await share(expiring.id));
        const shortRev = await changeWindow(5);
        const before = await claim();
        assert.equal(before.remaining, 0);
        for (const row of [expiring, other, consented]) {
            const item = before.parts.find(p => p.id === row.id);
            assert.equal(row.expiresAt, item.created + 180 * minutes);
            assert.equal(item.expiresAt, row.expiresAt);
        }
        await send(guest, 'accept', { ...ref(await share(consented.id)), ...creds });

        // Shared event, independent per-role read markers, synchronized across student devices.
        const studentView = await send(guest), donorView = await send('phone');
        assert(Number.isSafeInteger(studentView.serverNow) && studentView.serverNow > 0);
        assert.equal(studentView.matchOps, undefined);
        assert.equal(donorView.matchOps, undefined);
        const incoming = notice(studentView, expiring.id, 'matched', 'student');
        const outgoing = notice(donorView, expiring.id, 'matched', 'donor');
        assert.equal(incoming.amount, 1000);
        assert(!incoming.read && !outgoing.read);
        assert(!(await send('stranger')).inbox.some(n => n.ref === expiring.id));
        await send('stranger', 'readNotices', { ids: [outgoing.id] });
        assert(!notice(await send('stu'), expiring.id, 'matched', 'donor').read);
        await send('stu', 'readNotices', { ids: [outgoing.id] });
        assert(notice(await send('phone'), expiring.id, 'matched', 'donor').read);
        assert(!notice(await send(guest), expiring.id, 'matched', 'student').read);
        await send(guest, 'readNotices', { ids: [incoming.id] });
        assert(notice(await send(guest), expiring.id, 'matched', 'student').read);
        for (const ids of [[], ['not-an-id'], Array(41).fill(incoming.id)])
            await send(guest, 'readNotices', { ids }, 400);

        // Advance only the selected D1 deadlines, never the machine clock.
        assert(!studentView.inbox.some(n => n.ref === expiring.id && n.kind === 'reminder'));
        await setDeadline(expiring.id, studentView.serverNow + 4 * minutes);
        await Promise.all([send(guest), send('phone'), org()]);
        const warning = notice(await send(guest), expiring.id, 'reminder', 'student');
        assert.equal(notice(await send(guest), expiring.id, 'reminder', 'student').id, warning.id);
        notice(await send('stu'), expiring.id, 'reminder', 'donor');
        assert.equal((await claim()).remaining, 0);
        const past = (await org()).serverNow - 1000;
        await setDeadline(expiring.id, past);
        // Even a stale deadline cannot clear an account the student already shared.
        await setDeadline(consented.id, past);
        await Promise.all([send(guest), send('phone'), org()]);
        const after = await claim();
        assert.equal(after.remaining, 1000);
        assert.equal(after.parts.length, 2);
        await checkBoard([1000], [3000], [4000, 3000]);
        assert.equal((await share(other.id)).state, 'offered');
        assert.equal((await share(consented.id)).state, 'authorized');
        assert.equal((await send(protectedDonor, 'reveal', ref(await share(consented.id)))).account, creds.account);
        assert.equal((await org()).matchOps.expired, 1);
        const expiredView = await send(guest), expiredDonor = await send('phone');
        assert.equal(notice(expiredView, expiring.id, 'expired', 'student').amount, 1000);
        notice(expiredDonor, expiring.id, 'expired', 'donor');
        assert(!expiredView.inbox.some(n => n.ref === expiring.id && n.kind === 'reminder'));
        assert(!expiredDonor.giving.some(p => p.id === expiring.id || p.state === 'offered'));
        await send(guest, 'accept', { ...stale, ...creds }, 409);
        await send('stu', 'release', stale, 409);
        assert.equal((await org()).matchOps.expired, 1);

        const retry = await send('phone', 'match', { ...match, configRev: shortRev });
        assert.notEqual(retry.id, expiring.id);
        assert.equal(retry.amount, 1000);
        assert.equal(retry.expiresAt, (await share(retry.id)).created + 5 * minutes);
        assert.equal((await claim()).remaining, 0);
        await send('stu', 'release', ref(await share(retry.id)));
        notice(await send(guest), retry.id, 'released', 'student');
        await send(sibling, 'release', ref(await share(other.id)));
        await send(admin, 'report', { ...ref(await share(consented.id)), note: '미송금 확인', category: 'other', confirm: true });
        const review = await start(await findCase(consented.id));
        const first = await answer(review, protectedDonor, 'none');
        await finish(await answer(first, guest, 'none'), 'released');
        assert.equal((await claim()).remaining, 4000);
        await send(admin, 'cancel', ref(await claim()));
        console.log('Offer deadlines, per-role inbox, idempotent reminders, expiry, preserved consent and retry passed');
    }
    await checkOfferDeadlines();
    async function checkPublicRanges() {
        const amounts = [4999, 5000, 9999, 10000, 19999, 20000, 30000];
        const codes = (await send(admin, 'issue', { count: amounts.length })).codes;
        const configRev = (await org()).config.rev;
        const created = [];
        for (const [i, inbound] of amounts.entries()) {
            const { id } = await send('band' + i, 'apply', { ...bill, photos: [jpeg(60 + i)], code: codes[i], configRev, inbound, outbound: 0 });
            await send(admin, 'approve', { id, rev: 1, riskConfirmed: true });
            created.push(id);
        }
        await checkBoard(amounts, [], [4000, 3000]);
        const rows = (await org()).queue.filter(r => created.includes(r.id));
        for (const row of rows) await send(admin, 'cancel', ref(row));
        await checkBoard([], [], [4000, 3000]);
        console.log('Public board amount boundaries, split progress, disputed balance and partial receipts passed');
    }
    await checkPublicRanges();
    async function checkUrgentNotice() {
        const save = async (urgent, notice = '', status = 200) =>
            send(admin, 'save', { ...cfg, rev: (await org()).config.rev, urgent, notice }, status);
        await send('stu', 'save', { ...cfg, rev: (await org()).config.rev, urgent: '권한 검사' }, 403);
        await save('가'.repeat(241), '', 400);
        const message = '가'.repeat(240);
        await save(message);
        const first = (await send('')).config;
        assert.equal(first.urgent, message);
        assert(first.urgentId);
        await save(message, '일반 공지만 변경');
        assert.equal((await send('')).config.urgentId, first.urgentId);
        await save('집결지 변경');
        const revised = (await send('')).config;
        assert.equal(revised.urgent, '집결지 변경');
        assert(revised.urgentId && revised.urgentId !== first.urgentId);
        await save('');
        assert.equal((await send('')).config.urgent, '');
        console.log('Urgent notice permissions, text limit, revision and clearing passed');
    }
    await checkUrgentNotice();
    await checkAlumniLeader('별내역', 9000, 0);
    await checkAlumniLeader('갈매역', 3000, 10);
    await send(admin, 'save', { ...cfg, stage: 'closed', accepting: 0, funding: 0, rev: (await org()).config.rev });
    await send(admin, 'mailToggle', { open: false, rev: (await org()).mail.manager.rev });
    await send('closedNew', 'mailConfirm', auth('u3'), 403);
    assert((await send('')).mail.apiKey);
    await send('desk', 'mailConfirm', auth());
    const desk = await send('desk');
    assert.equal(desk.giving[0].state, 'done');
    assert.equal(desk.mine.length, 2);
    await send('phone', 'studentLogout');
    await send('phone', null, {}, 401);
    assert.equal((await send('desk')).mine.length, 2);
    await db.prepare("UPDATE student_sessions SET expires=0").run();
    await send('desk', null, {}, 401);
    await send('desk', 'mailConfirm', auth());
    console.log('Sent support, session expiry, logout, independent device and login during closed enrollment passed');
    // Simulate a previously verified browser-only member without Firebase UID binding.
    const crypto = require('node:crypto');
    const prior = 'guest:' + crypto.createHash('sha256').update('ride:v1:' + identity('oldPhone')['x-ride-receipt']).digest('base64');
    const fingerprintKey = crypto.hkdfSync('sha256', Buffer.from('d'.repeat(64), 'hex'), 'samyook-mail-v1', 'digest', 32);
    const address = crypto.createHmac('sha256', fingerprintKey).update('address:' + addr('prior')).digest('base64');
    await db.prepare("INSERT INTO student_mail(student,address,code) VALUES (?,?,?)").bind(prior, address, 'mail:prior').run();
    await db.prepare("INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated) VALUES('prior',?,'fake','approved',NULL,'','',1)").bind(prior).run();
    await db.prepare("INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,proof,rev) VALUES('ABCDABCDEF01',?,'mail:test',1450,0,1450,'rejected',1,1,NULL,1)").bind(prior).run();
    const old = await send('oldPhone');
    assert(old.mail.legacyKey);
    assert(!old.mail.verified && !old.mine.length && old.enrollment.state === 'none' && !old.taxi.verified);
    const legacyAuth = { idToken: makeToken('prior'), consent: true };
    await Promise.all([send('tablet', 'mailConfirm', legacyAuth), send('laptop', 'mailConfirm', legacyAuth)]);
    assert.equal((await send('tablet')).mine[0].amount, 1450);
    assert.equal((await send('laptop')).enrollment.state, 'approved');
    assert.equal((await send('oldPhone')).mine.length, 0);
    assert.equal(await db.prepare("SELECT COUNT(*) n FROM student_mail WHERE student=? AND account IS NOT NULL").bind(prior).first('n'), 1);
    console.log('Legacy upgrade, two concurrent sign-ins and retired receipt passed');
    await send(admin, 'archive', { confirm: '마감 후 삭제' });
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM student_sessions").first('n'), 0);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM match_events").first('n'), 0);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM reconciliation_log").first('n'), 0);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM disputes").first('n'), 0);
    assert.equal((await org()).disputes?.length ?? 0, 0);
    assert.equal((await send('friend')).disputes?.length ?? 0, 0);
    assert.deepEqual((await org()).reconciliationLog, []);
    assert.deepEqual((await send('deadline-student')).inbox, []);
    assert.equal((await org()).matchOps.expired, 0);
    await send('desk', null, {}, 401);
    await send('desk', 'mailConfirm', auth(), 403);
    assert.equal((await org()).stats.total, 7000 + 9000 + 3000);
    assert.equal((await org()).queue.length, 0);
    assert(!JSON.stringify(outbox).includes('student@') && !JSON.stringify(outbox).includes('테스트'));
    assert(outbox.length >= 5);
    console.log('Dispute, reassignment, partial close, archive, Discord mock passed');
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => mf.dispose());

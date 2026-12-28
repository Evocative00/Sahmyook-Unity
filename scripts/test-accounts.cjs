const { Miniflare, Response: Resp } = require('miniflare'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
// Test only the compiled worker against in-memory D1 and R2.
// No customer credentials are read. The outbound handler below intercepts every fetch.
const root = path.resolve("dist/server"), cfg = require('../dist/server/wrangler.json'), outbox = [];
const sessions = {}, seconds = () => Math.floor(Date.now() / 1000);
const mailKey = 'd'.repeat(64);
const addr = uid => (uid === 'duplicate' ? 'u1' : uid) + (['outsider', 'grad', 'grad2'].includes(uid) ? '@example.test' : '@syuin.ac.kr');
const makeToken = (uid = 'u1', extra = {}) => 'test.' + Buffer.from(JSON.stringify({ aud: 'demo-school', iss: 'https://securetoken.google.com/demo-school', sub: uid, email: addr(uid), exp: seconds() + 3600, auth_time: seconds(), firebase: { sign_in_provider: 'password' }, ...extra })).toString('base64url') + '.signature';
let isVerified = true;
const mf = new Miniflare({ compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
    d1Databases: ['DB'], r2Buckets: ['BUCKET'], bindings: { TRUST_SITES_AUTH: '1', FIREBASE_PROJECT_ID: 'demo-school', FIREBASE_WEB_KEY: ['AI', 'za', 'f'.repeat(35)].join(''), MAIL_KEY: mailKey, PAYMENT_KEY: 'c'.repeat(64), ADMIN_EMAIL: 'organizer@example.test' },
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
const dispatch = (id, a, b) => mf.dispatchFetch(base + '/api', {
    headers: { ...identity(id), "content-type": "application/json", "x-ride": "1" },
    ...(a ? { method: "POST", body: JSON.stringify({ ...b, action: a }) } : {})
});
const send = async (id, a, b = {}, status = 200) => {
    const res = await dispatch(id, a, b);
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
    const other = { kind: 'other' };
    const manualTaxi = { kind: 'kakao', direction: 'outbound', manual: true };
    const bill = { photos: [fakePhoto], receipts: [other], inbound: 2500, outbound: 1500, configRev: 1, consent: true, payout: require('./payout-fixture.cjs'), scan: [{ hash: 'abc1234567891234', flags: ['estimate'] }] };
    const auth = (uid) => ({ idToken: makeToken(uid), consent: true });
    const { fixture } = require('./suwings-fixture.cjs');
    const proof = { number: '2023987654', suwings: fixture(undefined, 'unclear').toString('base64'), consent: true, hint: 'match' };
    const org = () => send(admin), mine = async () => (await send('stu')).mine;
    // Synthetic bills intentionally share a perceptual hash. A flagged claim must
    // still reject the old one-click approval before a separate review succeeds.
    async function approveReviewed(fields) {
        const pending = (await org()).queue.find(r => r.id === fields.id);
        assert.equal(pending.rev, fields.rev);
        if (!pending.safetyHold) return send(admin, 'approve', fields);
        assert(pending.reviewToken);
        await send(admin, 'approve', fields, 409);
        return send(admin, 'approve', { ...fields, fraudReview: {
            token: pending.reviewToken, independent: true, reason: '서로 다른 모의 결제 내역 확인',
        } });
    }
    async function checkMemberCounts({ alumni = 0, statusReviews = 0, ...states } = {}) {
        const { enrollment, mail } = await org();
        const breakdown = { automatic: 0, manual: 0, unsubmitted: 0, studentPending: 0, alumniPending: 0, rejected: 0, legacy: 0, ...states };
        assert.deepEqual(enrollment.breakdown, breakdown);
        assert.equal(enrollment.approvedStudents, breakdown.automatic + breakdown.manual);
        assert.equal(enrollment.approvedAlumni, alumni);
        assert.equal(mail.manager.total, Object.values(breakdown).reduce((total, n) => total + n, alumni));
        assert.deepEqual(enrollment.reviewReasons, statusReviews ? { status: statusReviews } : {});
        return enrollment;
    }
    function checkMemberPrivacy(enrollment) {
        for (const field of ['approvedStudents', 'approvedAlumni', 'queue', 'breakdown', 'reviewReasons', 'reason', 'feedback']) {
            assert.equal(Object.hasOwn(enrollment, field), false, 'Operator-only enrollment field: ' + field);
        }
    }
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
    const initial = await org();
    const publicSummary = async id => {
        const res=await mf.dispatchFetch(base+'/api',{headers:{...identity(id),'x-ride-summary':'public'}});
        assert.equal(res.status,200);
        assert.match(res.headers.get('cache-control'),/private, no-store/);
        return res.json();
    };
    const contact='https://open.kakao.com/o/sDemo123';
    await send('stranger','save',{...cfg,contact},403);
    for(const invalid of [contact+'?next=other',contact.replace('/sD','/gD'),'https://example.test/o/sDemo123']){
        await send(admin,'save',{...cfg,contact:invalid},400);
    }
    assert(initial.mail.open);
    assert.equal(initial.config.accepting, 0);
    assert.equal(initial.config.funding, 0);
    assert.equal(initial.config.responseMinutes, 30);
    for (const responseMinutes of [4, 181, 5.5])
        await send(admin, 'save', { ...cfg, responseMinutes }, 400);
    await send(admin, 'save', {...cfg,contact});
    assert.equal((await publicSummary('')).config.contact,contact);
    assert.equal((await org()).config.responseMinutes, 30);
    await send('stu', 'alertSave', { url: '', consent: true }, 403);
    await send(admin, 'alertSave', { url: 'https://discord.com/api/webhooks/' + '1'.repeat(18) + '/' + 'x'.repeat(50), consent: true });
    await send('stu', 'enroll', proof, 403);
    isVerified = false;
    await send('stu', 'mailConfirm', auth(), 403);
    assert.equal((await publicSummary('')).verifiedMembers, 0);
    isVerified = true;
    await send('stu', 'mailConfirm', auth('outsider'), 403);
    await send('stu', 'mailConfirm', auth());
    await send('phone', 'mailConfirm', auth());
    assert.notEqual(sessions.stu, sessions.phone);
    for (const id of ['', 'phone']) {
        const home = await publicSummary(id);
        assert.equal(home.verifiedMembers, 1, 'One verified member across two sessions, before submitting proof');
        assert.equal(home.mail.manager, undefined);
        checkMemberPrivacy(home.enrollment);
    }
    assert((await send('phone')).mail.verified);
    assert(!(await send('stranger')).mail.verified);
    await send('wrong', 'mailConfirm', auth('duplicate'), 409);
    await send('expired', 'mailConfirm', { idToken: makeToken('u1', { exp: seconds() - 100 }), consent: true }, 401);
    await send('other', 'mailConfirm', { idToken: makeToken('u1', { aud: 'bad-project' }), consent: true }, 403);
    await send('stu', 'apply', bill, 403);
    await send(admin, 'mailToggle', { open: false, rev: (await org()).mail.manager.rev });
    await send('stu', 'enroll', proof, 403);
    assert.equal((await checkMemberCounts({ unsubmitted: 1 })).queue.length, 0);
    assert.equal((await (await mf.getR2Bucket('BUCKET')).list({ prefix: 'enrollment/' })).objects.length, 0);
    await send(admin, 'mailToggle', { open: true, rev: (await org()).mail.manager.rev });
    // A tab left open across the original SU-WINGs deployment can still
    // poll and post the old JPEG. A reload must reuse its school session.
    const refreshed = async id => (await mf.dispatchFetch(base + '/api', {
        headers: { ...identity(id), 'x-ride-enrollment': 'suwings-v1' }
    })).json();
    const before = await send('stu');
    assert.match(before.config.urgent, /학적 증빙 제출.*브라우저.*새로고침.*수윙스 캡처 선택/);
    assert.equal((await send('')).config.urgent, '');
    assert.equal((await org()).config.urgent, '');
    await db.prepare("UPDATE settings SET urgent='행사 공지',urgentId='keep' WHERE id=1").run();
    assert.equal((await send('stu')).config.urgent, '행사 공지');
    assert.equal((await send('stu')).config.urgentId, 'keep');
    await db.prepare("UPDATE settings SET urgent='',urgentId='' WHERE id=1").run();
    const legacy = await send('stu', 'enroll', { number: proof.number, image: fakePhoto, consent: true, hint: 'match' }, 400);
    assert.match(legacy.error, /브라우저.*새로고침.*수윙스 캡처 선택/);
    const updated = await refreshed('stu');
    assert.equal(updated.mail.verified, true);
    assert.equal(updated.enrollment.state, 'none');
    assert.equal(updated.enrollment.format, 'suwings-v1');
    assert.equal(updated.config.urgent, '');
    const clear = { ...proof, suwings: fixture().toString('base64') };
    const feedback = { reason: 'layout', report: false };
    await send('stranger', 'enrollmentFeedback', feedback, 403);
    await send('stu', 'enrollmentFeedback', { ...feedback, number: proof.number }, 400);
    await send('stu', 'enrollmentFeedback', { ...feedback, reason: 'unknown' }, 400);
    await send('stu', 'enrollmentFeedback', { ...feedback, report: 'false' }, 400);
    await send('stu', 'enrollmentFeedback', feedback);
    await send('phone', 'enrollmentFeedback', { ...feedback, report: true });
    const feedbackRows = async () => (await org()).enrollment.feedback;
    const rowsToday = await feedbackRows();
    assert.equal(rowsToday.length, 6);
    assert.deepEqual(rowsToday.find(row => row.reason === 'layout'), { reason: 'layout', failures: 1, reports: 1 });
    checkMemberPrivacy((await send('stu')).enrollment);
    checkMemberPrivacy((await send('')).enrollment);
    await send('stu', 'enrollmentFeedback', { ...feedback, report: true });
    await send('phone', 'enrollmentFeedback', { ...feedback, report: true }, 429);
    for (let i = 0; i < 5; i++) await send('stu', 'enrollmentFeedback', { reason: 'file', report: false });
    await send('phone', 'enrollmentFeedback', feedback, 429);
    assert.deepEqual((await feedbackRows()).find(row => row.reason === 'layout'), { reason: 'layout', failures: 1, reports: 2 });
    console.log('재학 인증 오류 통계, 관리자만 조회, 계정별 신고 한도 및 세션 유지 통과');
    assert.match((await send('stu','enroll',{ ...clear, format: 'obsolete' },400)).error,/새로고침/);
    assert.equal((await (await mf.getR2Bucket('BUCKET')).list({prefix:'enrollment/'})).objects.length,0);
    await send('stu', 'enroll', { ...clear, consent: false }, 400);
    for (const number of [undefined, '20239876', '20239876540'])
        await send('stu', 'enroll', { ...clear, number }, 400);
    await send('stu', 'enroll', { ...clear, number: '2023987655' }, 400);
    await send('stu', 'enroll', { ...clear, image: fakePhoto }, 400);
    await send('stu', 'enroll', { ...clear, suwings: 'invalid' }, 400);
    await send('stu', 'enroll', { ...clear, suwings: fixture(undefined,'portal').toString('base64'), approved: true }, 400);
    await send('stu', 'enroll', { ...clear, suwings: fixture(undefined,'inactive').toString('base64'), approved: true, academicStatus: '재학' }, 403);
    assert.equal((await checkMemberCounts({ unsubmitted: 1 })).queue.length, 0);
    // Neither the approval flag nor the reason supplied by the browser is authoritative.
    const unclear = { ...proof, approved: true, reason: 'digits' };
    assert.equal((await send('stu', 'enroll', unclear)).state, 'pending');
    await send('phone', 'enroll', unclear, 409);
    const pendingMember = await checkMemberCounts({ studentPending: 1, statusReviews: 1 });
    assert.equal(pendingMember.queue.length, 1);
    assert.equal(pendingMember.queue[0].reason, 'status');
    const id = pendingMember.queue[0].id;
    const waitingMember = await send('stu');
    assert.equal(waitingMember.config.urgent, '');
    assert.equal(waitingMember.enrollment.state, 'pending');
    assert(!waitingMember.enrollment.note);
    checkMemberPrivacy(waitingMember.enrollment);
    await send('phone', 'apply', bill, 403);
    const evidence = async (who, proofId = id) => (await mf.dispatchFetch(base + '/api?evidence=' + proofId, { headers: identity(who) })).status;
    assert.equal(await evidence('stu'), 403);
    assert.equal(await evidence(admin), 200);
    const review = { id, number: proof.number, academicStatus: '재학' };
    const markEligible = enabled => db.prepare('UPDATE enrollments SET hint=? WHERE id=?')
        .bind(enabled ? 'suwings' : 'legacy', id).run();
    await send('stu', 'enrollApprove', review, 403);
    await send(admin, 'enrollApprove', { id }, 400);
    await send(admin, 'enrollApprove', { id, academicStatus: '재학' }, 400);
    await send(admin, 'enrollApprove', { ...review, number: '1234567' }, 400);
    await send(admin, 'enrollApprove', { ...review, number: '2023987655' }, 400);
    for (const academicStatus of [undefined, '휴학', '졸업', '재학중'])
        await send(admin, 'enrollApprove', { ...review, academicStatus }, 400);
    await markEligible(false);
    await send(admin, 'enrollApprove', review, 409);
    await markEligible(true);
    assert.equal(await evidence(admin), 200);
    await send(admin, 'enrollApprove', review);
    assert.deepEqual((await checkMemberCounts({ manual: 1, statusReviews: 1 })).queue, []);
    assert.equal(await db.prepare('SELECT note FROM enrollments WHERE id=?').bind(id).first('note'), '');
    assert(!(await send('stu')).enrollment.note);
    assert.equal(await evidence(admin), 404);
    await send('alt', 'mailConfirm', auth('u2'));
    await send('alt', 'enroll', clear, 409);
    await send('alt', 'enroll', proof);
    const id2 = (await org()).enrollment.queue[0].id;
    await send(admin, 'enrollApprove', { ...review, id: id2 }, 409);
    await send(admin, 'enrollReject', { id: id2, note: '다시 확인하세요' });
    assert.equal((await send('alt')).enrollment.note, '다시 확인하세요');
    await checkMemberCounts({ manual: 1, rejected: 1, statusReviews: 2 });
    // A new submission after a rejection counts once more. Only the latest status counts per member.
    await send('alt', 'enroll', unclear);
    const retry = await checkMemberCounts({ manual: 1, studentPending: 1, statusReviews: 3 });
    assert.equal(retry.queue[0].reason, 'status');
    assert(!(await send('alt')).enrollment.note);
    await send(admin, 'enrollReject', { id: retry.queue[0].id, note: '다시 확인하세요' });
    const fresh = '2024123456';
    const auto = {number: fresh, suwings: fixture(fresh).toString('base64'), consent: true, hint: 'manual'};
    const messages = outbox.length;
    await send('fresh', 'mailConfirm', auth('fresh'));
    const success = await send('fresh', 'enroll', { ...auto, format: (await refreshed('fresh')).enrollment.format });
    assert.equal(success.state, 'approved');
    assert.equal(outbox.length, messages);
    assert.equal((await send('fresh')).enrollment.state,'approved');
    await checkMemberCounts({ automatic: 1, manual: 1, rejected: 1, statusReviews: 3 });
    await markEligible(false);
    await checkMemberCounts({ automatic: 1, legacy: 1, rejected: 1, statusReviews: 3 });
    await markEligible(true);
    assert.equal((await send('fresh')).config.urgent,'');
    assert.equal((await org()).enrollment.queue.length,0);
    assert.equal((await (await mf.getR2Bucket('BUCKET')).list({prefix:'enrollment/'})).objects.length,0);
    assert.equal(await db.prepare("SELECT COUNT(*) n FROM enrollments WHERE hint='suwings-auto' AND image IS NULL AND state='approved'").first('n'),1);
    await send('fresh', 'enroll', auto, 409);
    await send('repeat', 'mailConfirm', auth('repeat'));
    await send('repeat', 'enroll', auto, 409);
    assert.equal((await send('repeat')).enrollment.state,'none');
    await checkMemberCounts({ automatic: 1, manual: 1, rejected: 1, unsubmitted: 1, statusReviews: 3 });
    console.log('SU-WINGs only, independent OCR, manual fallback, approval without storage, duplicates and notifications passed');
    console.log('Firebase auth, owner evidence access, number duplicate and erasure passed');
    let nextNumber = 2025000000;
    async function verifyStudent(actor) {
        const number = String(++nextNumber);
        await send(actor, 'mailConfirm', auth(actor));
        const capture = { number, suwings: fixture(number).toString('base64'), consent: true };
        assert.equal((await send(actor, 'enroll', capture)).state, 'approved');
        return capture;
    }
    async function checkAlumni() {
        const personal = uid => ({ ...auth(uid), kind: 'alumni' });
        const diploma = { image: jpeg(61), consent: true, kind: 'alumni' };
        const hmac = value => require('node:crypto').createHmac('sha256', mailKey).update(value).digest('hex');
        const documentKey = image => 'document:' + hmac(Buffer.from(image.split(',')[1], 'base64'));
        const storedKey = id => db.prepare('SELECT numberKey FROM enrollments WHERE id=?').bind(id).first('numberKey');
        const queue = async () => (await org()).enrollment.queue.filter(r => r.state === 'pending');
        // A personal address needs the alumni path. School membership comes from the address, not the client.
        await send('grad', 'mailConfirm', auth('grad'), 403);
        await send('grad', 'mailConfirm', personal('grad'));
        const joined = await send('grad');
        assert(joined.mail.verified);
        assert.equal(joined.mail.school, false);
        await send('grad', 'enrollmentFeedback', feedback, 403);
        assert.equal((await send('stu')).mail.school, true);
        const number = String(++nextNumber);
        const capture = { number, suwings: fixture(number).toString('base64'), consent: true };
        await send('grad', 'enroll', { ...capture, kind: 'student' }, 403);
        await send('grad', 'enroll', capture, 403);
        await send('grad', 'enroll', { ...diploma, kind: 'owner' }, 400);
        await send('stranger', 'enroll', diploma, 403);
        for (const invalid of [{ consent: false }, { consent: undefined }, { image: undefined }, { image: 'data:image/jpeg;base64,AAAA' }])
            await send('grad', 'enroll', { ...diploma, ...invalid }, 400);
        await send('fresh', 'enroll', diploma, 409);
        assert.equal((await send('fresh')).enrollment.state, 'approved');
        assert.equal((await queue()).length, 0);
        await send('grad', 'enroll', diploma);
        await checkMemberCounts({ automatic: 1, manual: 1, rejected: 1, unsubmitted: 1, alumniPending: 1, statusReviews: 3 });
        const [row] = await queue();
        assert.equal(row.kind, 'alumni');
        assert.equal(row.reason, undefined);
        assert.equal(row.hint, 'manual');
        assert.equal(row.numberKey, undefined);
        assert.equal(row.number, undefined);
        assert.equal(await storedKey(row.id), documentKey(diploma.image));
        const waiting = (await send('grad')).enrollment;
        assert.equal(waiting.state, 'pending');
        checkMemberPrivacy(waiting);
        assert.equal(waiting.numberKey, undefined);
        await send('grad', 'enroll', diploma, 409);
        assert.equal(await evidence('grad', row.id), 403);
        assert.equal(await evidence(admin, row.id), 200);
        await send('grad', 'enrollApprove', { id: row.id }, 403);
        await send('grad', 'enrollReject', { id: row.id, note: '재제출' }, 403);
        await send(admin, 'enrollApprove', { id: row.id });
        assert.equal(await evidence(admin, row.id), 404);
        assert.equal(await storedKey(row.id), documentKey(diploma.image));
        await send(admin, 'enrollApprove', { id: row.id }, 409);
        await send('grad', 'enroll', { ...diploma, image: jpeg(60) }, 409);
        const graduate = await send('grad');
        assert.equal(graduate.enrollment.state, 'alumni');
        assert(!graduate.taxi.verified);
        // Alumni never gain student benefits. Old field codes are tested below.
        await send('grad', 'apply', { ...bill, photos: [jpeg(62)] }, 403);
        // Older clients may still send a number or a positive OCR hint. Neither
        // can bypass manual review or make a duplicate JPEG unique.
        await send('grad2', 'mailConfirm', personal('grad2'));
        await send('grad2', 'apply', { ...bill, photos: [jpeg(63)] }, 403);
        await send('grad2', 'enroll', { ...diploma, number: '20150001', hint: 'match', approved: true });
        const [copy] = await queue();
        assert.equal(copy.hint, 'manual');
        assert.equal(await storedKey(copy.id), await storedKey(row.id));
        await send(admin, 'enrollApprove', { id: copy.id }, 409);
        assert.equal(await evidence(admin, copy.id), 200);
        await send(admin, 'enrollReject', { id: copy.id }, 400);
        const duplicateNote = '이미 인증된 증빙 사진입니다';
        await send(admin, 'enrollReject', { id: copy.id, note: duplicateNote });
        assert.equal((await send('grad2')).enrollment.state, 'rejected');
        assert.equal((await send('grad2')).enrollment.note, duplicateNote);
        assert.equal(await evidence(admin, copy.id), 404);
        // A graduate who still has a school mailbox may choose the alumni path.
        await send('oldboy', 'mailConfirm', { ...auth('u9'), kind: 'alumni' });
        assert.equal((await send('oldboy')).mail.school, true);
        await send('oldboy', 'enroll', { ...diploma, image: jpeg(65), hint: 'status', number: 'obsolete' });
        const [school] = await queue();
        assert.equal(school.hint, 'status');
        assert.equal(await storedKey(school.id), documentKey(jpeg(65)));
        await send(admin, 'enrollApprove', { id: school.id });
        assert.equal((await send('oldboy')).enrollment.state, 'alumni');
        await send('oldboy', 'apply', { ...bill, photos: [jpeg(64)] }, 403);
        await send('oldboy', 'enroll', capture, 409);
        assert.equal((await send('oldboy')).enrollment.state, 'alumni');
        // Signing in again does not need the kind.
        await send('gradPhone', 'mailConfirm', auth('grad'));
        assert.equal((await send('gradPhone')).enrollment.state, 'alumni');
        // Pending diplomas are capped so open signup cannot fill the shared proof storage.
        await db.prepare("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<100) INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated,kind) SELECT 'cap'||i,'cap'||i,'cap'||i,'pending','cap'||i,'','',1,'alumni' FROM n").run();
        await send('grad2', 'enroll', { ...diploma, image: jpeg(66) }, 409);
        await db.prepare("DELETE FROM enrollments WHERE id LIKE 'cap%'").run();
        // Recreate pre-upgrade pending rows with their original HMAC and hints.
        // A duplicate old number must remain blocked even with a different photo.
        async function legacyPending(uid, image, hint, number) {
            await send(uid, 'enroll', { ...diploma, image });
            const [{ id }] = await queue();
            const key = hmac('alumni:' + number);
            await db.prepare("UPDATE enrollments SET numberKey=?,hint=? WHERE id=? AND kind='alumni' AND state='pending'")
                .bind(key, hint, id).run();
            assert.equal(await storedKey(id), key);
            assert.equal(await evidence(admin, id), 200);
            return { id, key };
        }
        for (const [i, hint] of ['match', 'manual', 'status'].entries()) {
            const uid = 'legacy-' + hint;
            await send(uid, 'mailConfirm', personal(uid));
            const { id, key } = await legacyPending(uid, jpeg(91 + i), hint, String(20170001 + i));
            await send(admin, 'enrollApprove', { id });
            assert.equal((await send(uid)).enrollment.state, 'alumni');
            assert.equal(await storedKey(id), key);
            assert.equal(await evidence(admin, id), 404);
        }
        const retry = await legacyPending('grad2', jpeg(66), 'manual', '20170001');
        assert.notEqual(retry.id, copy.id);
        assert(!(await send('grad2')).enrollment.note);
        await send(admin, 'enrollApprove', { id: retry.id }, 409);
        assert.equal(await evidence(admin, retry.id), 200);
        await send(admin, 'enrollReject', { id: retry.id, note: '기존 인증과 중복됩니다' });
        assert.equal(await evidence(admin, retry.id), 404);
        assert.deepEqual(await queue(), []);
        assert.equal((await (await mf.getR2Bucket('BUCKET')).list({ prefix: 'enrollment/' })).objects.length, 0);
        console.log('Alumni photo review, document and legacy number duplicates, queue cap and student-only benefits passed');
    }
    await checkAlumni();
    await checkMemberCounts({ automatic: 1, manual: 1, rejected: 2, unsubmitted: 1, alumni: 5, statusReviews: 3 });
    assert.equal((await publicSummary('')).verifiedMembers, (await org()).mail.manager.total);
    for (const who of ['', 'stranger', 'fresh', 'grad', 'alt']) checkMemberPrivacy((await send(who)).enrollment);
    const tripForm = { departure: '2090-03-13T21:00', destination: '화랑대역', meeting: '안내소', checked: true };
    // Preserve pre-upgrade groups in these legacy settlement regression cases.
    // New slots always require the individual confirmation flow tested below.
    async function legacyTrip(form) {
        await send(admin,'taxiCreate',form);
        await db.prepare("UPDATE trips SET selfService=0 WHERE destination=? AND state='paused'").bind(form.destination).run();
    }
    async function checkTaxiSchedule() {
        const scheduled = { ...tripForm, destination: '태릉입구역', region: '서울 동북권',
            opensAt: '2090-03-13T20:00', closesAt: '2090-03-13T20:45' };
        await send('stu', 'taxiCreate', scheduled, 403);
        for (const bad of [
            { region: '가'.repeat(21) }, { opensAt: '2090-02-31T09:00' },
            { opensAt: scheduled.closesAt }, { closesAt: '2090-03-13T19:59' },
            { closesAt: '2090-03-13T21:01' }
        ]) await send(admin, 'taxiCreate', { ...scheduled, ...bad }, 400);
        await legacyTrip(scheduled);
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
        for (let i = 0; i < 6; i++) await verifyStudent('seat' + i);
        const ticket = async index => (await send('seat' + index)).taxi.current;
        const newRoom = (index, status = 200) => send('seat' + index, 'taxiJoin', { trip, consent: true, mode: 'create' }, status);
        const joinSeat = (index, team, status = 200) => send('seat' + index, 'taxiJoin', { trip, consent: true, mode: 'join', team }, status);
        const listedRooms = async () => (await send('seat5')).taxi.slots.find(s => s.id === trip).rooms;
        assert.equal(await listedRooms(), undefined);
        await newRoom(0, 409);
        // Advance the isolated trip only. Avoid waiting for a real clock boundary.
        const now = (await org()).serverNow;
        await db.prepare('UPDATE trips SET opensAt=? WHERE id=?').bind(now - 60000, trip).run();
        await send('seat0', 'taxiJoin', { trip, consent: true }, 409);
        await newRoom(0);
        const lead = await ticket(0);
        for (let i = 1; i < 4; i++) await joinSeat(i, lead.team);
        const full = await publicSlot();
        assert.equal(full.fullTeams, 1);
        assert.equal(full.occupancy, 0);
        await joinSeat(4, lead.team, 409);
        await newRoom(4);
        assert.equal((await publicSlot()).occupancy, 1);
        const last = await ticket(4);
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
        assert.equal(await listedRooms(), undefined);
        await joinSeat(5, lead.team, 409);
        await newRoom(5, 409);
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
        console.log('Regional schedules, explicit room choice on legacy trips, admission windows, privacy and departure after intake closed passed');
    }
    await checkTaxiSchedule();
    await require('./test-taxi-fares.cjs')({ db, send, org, jpeg });
    await require('./test-taxi-meet.cjs')({ db, send, dispatch, org, admin });
    async function checkAlumniLeader(destination, payout, offset) {
        const current = async who => (await send(who)).taxi.current;
        const lead = 'lead' + offset, mate = 'mate' + offset;
        await legacyTrip({ ...tripForm, destination });
        const trip = (await org()).taxi.slots.find(t => t.destination === destination).id;
        await send(admin, 'taxiState', { trip, previous: 'paused', state: 'open' });
        const crew = {};
        for (const [i, who] of [lead, mate].entries()) {
            const capture = await verifyStudent(who);
            const choice = who === lead ? { mode: 'create' } : { mode: 'join', team: (await current(lead)).team };
            await send(who, 'taxiJoin', { trip, consent: true, ...choice });
            const { stamp } = await current(who);
            const student = await db.prepare('SELECT student FROM members WHERE trip=? AND stamp=?').bind(trip, stamp).first('student');
            const diploma = { image: jpeg(71 + offset + i), consent: true, kind: 'alumni' };
            crew[who] = { student, capture, diploma };
        }
        // Prior releases admitted riders by code before they submitted a diploma.
        // Recreate that pending review only in the fixture. Current student
        // approvals cannot be replaced by an alumni application through the API.
        async function reviewLegacyDiploma(who, settled = false) {
            const { student, capture, diploma } = crew[who];
            await send(who, 'enroll', diploma, 409);
            const changed = await db.prepare("UPDATE enrollments SET state='rejected' WHERE student=? AND state='approved' AND kind='student'").bind(student).run();
            assert.equal(changed.meta.changes, 1);
            await send(who, 'enroll', diploma);
            const { id } = (await org()).enrollment.queue.find(r => r.state === 'pending' && r.kind === 'alumni');
            const result = await send(admin, 'enrollApprove', { id }, settled ? 200 : 409);
            if (settled) {
                assert.equal((await send(who)).enrollment.state, 'alumni');
            } else {
                assert.match(result.error, /택시/);
                assert.equal(await evidence(admin, id), 200);
                await send(admin, 'enrollReject', { id, note: '공동 정산 전 재학 인증 필요' });
                assert.equal((await send(who, 'enroll', capture)).state, 'approved');
            }
            assert.equal(await evidence(admin, id), 404);
        }
        await send(lead, 'taxiLead', { trip, stamp: (await current(lead)).stamp, leader: true });
        await reviewLegacyDiploma(lead);
        for (const who of [lead, mate]) await send(who, 'taxiArrive', { trip, stamp: (await current(who)).stamp, arrived: true });
        const group = await current(lead);
        await send(lead, 'taxiConfirm', { trip, stamp: group.stamp, team: group.team, size: 2, consent: true, settlementId: group.settlementId });
        await send(admin, 'taxiState', { trip, previous: 'open', state: 'ended' });
        await reviewLegacyDiploma(mate);
        const settlement = (await send(lead)).taxi.settlement.id;
        const configRev = (await org()).config.rev;
        const fare = n => ({ ...bill, configRev, photos: [jpeg(n + offset)], receipts: [manualTaxi], settlement, inbound: 0, outbound: 9000 });
        const first = await send(lead, 'apply', fare(73));
        await reviewLegacyDiploma(lead);
        await send(admin, 'reject', { id: first.id, rev: 1, note: '영수증 재확인' });
        await reviewLegacyDiploma(lead);
        const second = await send(lead, 'apply', fare(74));
        const entry = (await org()).queue.find(r => r.id === second.id);
        await approveReviewed({ ...ref(entry), riskConfirmed: true });
        // A reviewed request can still be cancelled. The representative must be able to reapply.
        const reviewed = (await org()).queue.find(r => r.id === second.id);
        assert.equal(reviewed.state, 'ready');
        await reviewLegacyDiploma(lead);
        await send(lead, 'cancel', ref(reviewed));
        await reviewLegacyDiploma(lead);
        await send(mate, 'apply', fare(74), 403);
        const retry = await send(lead, 'apply', fare(74));
        await approveReviewed({ id: retry.id, rev: 1, riskConfirmed: true });
        const claim = async () => (await send(lead)).mine.find(r => r.id === retry.id);
        const donor = 'taxi-donor' + offset;
        const contribution = await send(donor, 'match', { ...match, max: payout });
        const share = async () => (await claim()).parts.find(p => p.id === contribution.id);
        await send(lead, 'accept', { ...ref(await share()), ...creds });
        await send(donor, 'send', ref(await share()));
        await reviewLegacyDiploma(lead);
        await send(lead, 'receive', ref(await share()));
        if (payout < 9000) {
            await reviewLegacyDiploma(lead);
            await send(admin, 'closePartial', ref(await claim()));
        }
        assert.equal((await claim()).state, payout < 9000 ? 'partial' : 'done');
        await reviewLegacyDiploma(lead, true);
        await reviewLegacyDiploma(mate, true);
        await send(lead, 'apply', { ...bill, photos: [jpeg(76)] }, 403);
        console.log('Taxi cancellation, retry and alumni approval after final settlement passed:', (await claim()).state);
    }
    await legacyTrip(tripForm);
    const trip = (await org()).taxi.slots[0].id;
    await send(admin, 'taxiState', { trip, previous: 'paused', state: 'open' });
    await send('stu', 'taxiJoin', { trip, consent: true, mode: 'create' });
    const join = { trip, consent: true, mode: 'join', team: (await send('stu')).taxi.current.team };
    await send('alt', 'taxiJoin', join, 403);
    await send(admin, 'issue', { count: 1 }, 403);
    const code = randomKey().slice(0, 12).toUpperCase();
    await db.prepare('INSERT INTO tickets(code,issued) VALUES(?,?)').bind(code, Date.now()).run();
    await send('friend', 'taxiJoin', { ...join, code }, 403);
    await send('alt', 'taxiJoin', { ...join, code }, 403);
    await send('grad', 'apply', { ...bill, code }, 403);
    await send('grad', 'taxiJoin', { ...join, code }, 403);
    await send('oldboy', 'taxiJoin', { ...join, code }, 403);
    await send('oldboy', 'taxiLead', { trip, leader: true }, 403);
    await verifyStudent('friend');
    await send('friend', 'taxiJoin', join);
    const taxi = async (w) => (await send(w)).taxi;
    const lead = (await taxi('phone')).current, mate = (await taxi('friend')).current;
    await send('stu', 'taxiLead', { trip, stamp: lead.stamp, leader: true });
    for (const [w, stamp] of [['stu', lead.stamp], ['friend', mate.stamp]])
        await send(w, 'taxiArrive', { trip, stamp, arrived: true });
    const chosen = (await taxi('stu')).current;
    const confirmTrip = { trip, stamp: chosen.stamp, team: chosen.team, size: 2, consent: true, settlementId: chosen.settlementId };
    const passenger = await db.prepare('SELECT student FROM members WHERE trip=? AND stamp=?').bind(trip, mate.stamp).first('student');
    const markPassenger = enabled => db.prepare('UPDATE enrollments SET hint=? WHERE student=?')
        .bind(enabled ? 'suwings-auto' : 'legacy', passenger).run();
    await markPassenger(false);
    await send('stu', 'taxiConfirm', confirmTrip, 409);
    await send(admin, 'taxiConfirm', confirmTrip, 409);
    await markPassenger(true);
    await send('stu', 'taxiConfirm', confirmTrip);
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
        for (const actor of ['alias', 'alias0', 'alias1', 'resubmit', 'retry']) await verifyStudent(actor);
        const testBill = { ...bill, photos: [jpeg(21), jpeg(22)], receipts: [other, other] };
        await send('alias', 'apply', { ...testBill, photos: [jpeg(21), jpeg(21)] }, 409);
        assert.equal(await countProofs(), before);
        // Two independently verified students submit the same photo. Only one
        // may claim the same photo, even when its position and client scan differ.
        const contenders = await Promise.all([0, 1].map(async (i) => {
            const payload = { ...testBill, action: 'apply', photos: i ? [jpeg(22)] : testBill.photos, receipts: i ? [other] : testBill.receipts,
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
        const replacement = await send('resubmit', 'apply', testBill);
        await send('resubmit', 'cancel', { id: replacement.id, rev: 1 });
        const retry = await send('retry', 'apply', testBill);
        await send('retry', 'cancel', { id: retry.id, rev: 1 });
        assert.equal(await countProofs(), before);
        console.log('Receipt reuse checks, concurrent claims, proof cleanup and rejected/cancelled retries passed');
    }
    await checkReceiptReuse();
    const taxiReq = { ...bill, photos: [jpeg(53)], receipts: [manualTaxi], settlement, inbound: 0, outbound: 29000 };
    await send('friend', 'apply', taxiReq, 403);
    await markPassenger(false);
    await send('stu', 'apply', taxiReq, 403);
    await markPassenger(true);
    await markEligible(false);
    assert.equal((await send('phone')).enrollment.state, 'none');
    await send('stu', 'apply', taxiReq, 403);
    await send('phone', 'apply', bill, 403);
    await markEligible(true);
    // The confirmed representative must provide a single outbound taxi receipt.
    for (const receipts of [undefined, [], [other], [{ ...manualTaxi, direction: 'inbound' }], [manualTaxi, manualTaxi]]) {
        await send('stu', 'apply', { ...taxiReq, receipts }, 400);
    }
    await send('stu', 'apply', { ...taxiReq, photos: [jpeg(53), jpeg(54)], receipts: [manualTaxi, other] }, 400);
    const personal = await send('stu', 'apply', { ...bill, receiptRefs: ['TX390175'] });
    const priorReview = (await org()).queue.find(row => row.id === personal.id);
    assert.equal(priorReview.taxiOverlap, false);
    await send('phone', 'apply', { ...taxiReq, photos: bill.photos, scan: [] }, 409);
    // A new group photo cannot reuse the approval reference from the individual request.
    await send('phone', 'apply', { ...taxiReq, receiptRefs: ['TX390175'] }, 409);
    const group = await send('stu', 'apply', taxiReq);
    await send('stu', 'apply', taxiReq, 409);
    assert.equal((await mine()).find(x => x.id === group.id).amount, 26000);
    const q0 = (await org()).queue;
    await checkBoard();
    const pending = q0.find(x => x.id === personal.id);
    const pendingTaxi = q0.find(x => x.id === group.id);
    assert.equal(pendingTaxi.receipts.length, 1);
    assert.equal(pendingTaxi.receipts[0].kind, 'kakao');
    assert.equal(pendingTaxi.receipts[0].direction, 'outbound');
    assert.match(pendingTaxi.receipts[0].reasons.join(' '), /판독 불가/);
    for (const request of [pending, pendingTaxi]) {
        assert.equal(request.taxiOverlap, true);
        assert(request.risk.some(warning => warning.includes('합승') && warning.includes('중복')));
    }
    // A new shared claim changed the review even though the personal revision stayed put.
    assert.equal(pending.rev, priorReview.rev);
    await send(admin, 'approve', { ...ref(priorReview), taxiOverlap: priorReview.taxiOverlap, riskConfirmed: true }, 409);
    await send(admin, 'approve', { ...ref(priorReview), riskConfirmed: true }, 409);
    await send(admin, 'approve', ref(pendingTaxi), 409);
    await send(admin, 'approve', { ...ref(pendingTaxi), taxiOverlap: true }, 409);
    assert(pending.warnings.some(x => x.includes('비슷한 사진')));
    assert(pending.warnings.some(x => x.includes('예상')));
    assert(Array.isArray(pending.risk) && pending.risk.length > 0);
    assert.equal((await mine()).find(x => x.id === personal.id).risk, undefined);
    assert.equal((await mine()).find(x => x.id === personal.id).taxiOverlap, undefined);
    await send(admin, 'approve', ref(pending), 409);
    assert.equal((await mine()).find(x => x.id === personal.id).state, 'pending');
    console.log('Team settlement after closure, no passenger or duplicate, cap, OCR flags and digest comparison passed');
    await markEligible(false);
    await send(admin, 'approve', { ...ref(pending), riskConfirmed: true }, 403);
    await markEligible(true);
    assert.equal((await publicSummary('')).stats.waiting,0);
    await approveReviewed({ ...ref(pending), riskConfirmed: true, taxiOverlap: pending.taxiOverlap });
    assert.equal((await publicSummary('')).stats.waiting,1);
    await send(admin, 'reject', { id: group.id, rev: 1, note: '테스트 종료' });
    await checkBoard([4000]);
    const match = { max: 3000, sender: '동문', cheer: '잘 들어가세요', consent: true, split: true };
    await markEligible(false);
    await send('guest-donor', 'match', match, 409);
    await markEligible(true);
    const hits = await Promise.all([1, 2, 3].map(async (i) => { const w = 'd' + i; let r = await mf.dispatchFetch(base + '/api', { method: 'POST', headers: { ...identity(w), 'content-type': 'application/json', 'x-ride': '1' }, body: JSON.stringify({ ...match, action: 'match' }) }); return { w, status: r.status, ...await r.json() }; }));
    assert.deepEqual(hits.map(x => x.status).sort(), [200, 200, 409]);
    const list = hits.filter(x => x.status === 200);
    const snapshot = await send('phone');
    assert.equal(snapshot.mine.length, 2);
    assert.equal(snapshot.mine.find(r => r.id === personal.id).parts.length, 2);
    const memberHome = await publicSummary('phone'), guestHome=await publicSummary('');
    assert.equal(memberHome.mine.length,2);
    assert.equal(memberHome.stats.progress,1);
    assert.equal(guestHome.mine.length,0);
    assert.equal(guestHome.inbox.length,0);
    assert.equal(guestHome.mail.verified,false);
    assert.deepEqual(guestHome.fundingBoard,memberHome.fundingBoard);
    assert.equal((await publicSummary(admin)).admin,true);
    assert.equal((await publicSummary('')).admin,false);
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
        await markEligible(false);
        await send('stu', 'accept', { ...ref(await get(x.id)), ...creds }, 403);
        await markEligible(true);
        await send('stu', 'accept', { ...ref(await get(x.id)), ...creds });
        await markEligible(false);
        await send(x.w, 'reveal', ref(await get(x.id)), 403);
        await markEligible(true);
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
    await send('friend', 'apply', { ...bill, scan: [] }, 409);
    await send('friend', 'apply', { ...bill, photos: [jpeg(54)] });
    const another = (await org()).queue.find(x => x.state === 'pending');
    await approveReviewed({ ...ref(another), riskConfirmed: true });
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
        assert(!Object.hasOwn(view, 'disputeHistory'));
        assert(!JSON.stringify(view).includes(report.note), 'Private report detail leaked in ' + role + ' response');
    }
    for (const who of ['', 'stu', 'stranger']) {
        const view = await send(who);
        assert(!Object.hasOwn(view, 'disputeHistory'));
        const body = JSON.stringify(view);
        assert(!body.includes(opened.id) && !body.includes(report.note));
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
    const afterRelease = await org();
    assert.equal(afterRelease.stats.waiting, 1);
    // Releasing the disputed share does not itself create a new match.
    assert.deepEqual(afterRelease.disputeHistory, {
        student: [{ ids: [released.id], rematches: [] }],
        donor: [{ ids: [released.id], rematches: [] }]
    });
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
    // Only the applicant is shared across these cases. Never expose the identity keys used to group them.
    const { disputes, disputeHistory } = await org();
    assert.deepEqual(Object.keys(disputeHistory).sort(), ['donor', 'student']);
    for (const row of disputes) assert(!Object.hasOwn(row, 'student') && !Object.hasOwn(row, 'donor'));
    const caseIds = [released.id, paidIssue.id].sort();
    assert.equal(disputeHistory.student.length, 1);
    const [studentHistory] = disputeHistory.student;
    assert.deepEqual({ ...studentHistory, ids: [...studentHistory.ids].sort() }, {
        ids: caseIds,
        rematches: [{ caseId: released.id, ref: signedPart.id, at: signedPart.created }]
    });
    assert.deepEqual(disputeHistory.donor.map(group => group.ids[0]).sort(), caseIds);
    for (const group of disputeHistory.donor)
        assert.deepEqual(group, { ids: [group.ids[0]], rematches: [] });
    for (const who of ['friend', 'phone', 'w', 'stranger', ''])
        assert(!Object.hasOwn(await send(who), 'disputeHistory'));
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

    // A separate verified student. No additional payments enter the archive totals.
    async function checkOfferDeadlines() {
        // Reuse the original guest donor on a different student's application.
        const student = 'deadline-student', sibling = 'other-sponsor', protectedDonor = 'w';
        await verifyStudent(student);
        const initial = await org();
        assert.equal(initial.matchOps.expired, 0);
        const request = await send(student, 'apply', { ...bill, photos: [jpeg(55)], configRev: initial.config.rev });
        await approveReviewed({ id: request.id, rev: 1, riskConfirmed: true });
        const claim = async () => (await send(student)).mine.find(r => r.id === request.id);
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
        await send(student, 'accept', { ...ref(await share(consented.id)), ...creds });

        // Shared event, independent per-role read markers, synchronized across student devices.
        const studentView = await send(student), donorView = await send('phone');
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
        assert(!notice(await send(student), expiring.id, 'matched', 'student').read);
        await send(student, 'readNotices', { ids: [incoming.id] });
        assert(notice(await send(student), expiring.id, 'matched', 'student').read);
        for (const ids of [[], ['not-an-id'], Array(41).fill(incoming.id)])
            await send(student, 'readNotices', { ids }, 400);

        // Advance only the selected D1 deadlines, never the machine clock.
        assert(!studentView.inbox.some(n => n.ref === expiring.id && n.kind === 'reminder'));
        await setDeadline(expiring.id, studentView.serverNow + 4 * minutes);
        await Promise.all([send(student), send('phone'), org()]);
        const warning = notice(await send(student), expiring.id, 'reminder', 'student');
        assert.equal(notice(await send(student), expiring.id, 'reminder', 'student').id, warning.id);
        notice(await send('stu'), expiring.id, 'reminder', 'donor');
        assert.equal((await claim()).remaining, 0);
        const past = (await org()).serverNow - 1000;
        await setDeadline(expiring.id, past);
        // Even a stale deadline cannot clear an account the student already shared.
        await setDeadline(consented.id, past);
        await Promise.all([send(student), send('phone'), org()]);
        const after = await claim();
        assert.equal(after.remaining, 1000);
        assert.equal(after.parts.length, 2);
        await checkBoard([1000], [3000], [4000, 3000]);
        assert.equal((await share(other.id)).state, 'offered');
        assert.equal((await share(consented.id)).state, 'authorized');
        assert.equal((await send(protectedDonor, 'reveal', ref(await share(consented.id)))).account, creds.account);
        assert.equal((await org()).matchOps.expired, 1);
        const expiredView = await send(student), expiredDonor = await send('phone');
        assert.equal(notice(expiredView, expiring.id, 'expired', 'student').amount, 1000);
        notice(expiredDonor, expiring.id, 'expired', 'donor');
        assert(!expiredView.inbox.some(n => n.ref === expiring.id && n.kind === 'reminder'));
        assert(!expiredDonor.giving.some(p => p.id === expiring.id || p.state === 'offered'));
        await send(student, 'accept', { ...stale, ...creds }, 409);
        await send('stu', 'release', stale, 409);
        assert.equal((await org()).matchOps.expired, 1);

        const retry = await send('phone', 'match', { ...match, configRev: shortRev });
        assert.notEqual(retry.id, expiring.id);
        assert.equal(retry.amount, 1000);
        assert.equal(retry.expiresAt, (await share(retry.id)).created + 5 * minutes);
        assert.equal((await claim()).remaining, 0);
        await send('stu', 'release', ref(await share(retry.id)));
        notice(await send(student), retry.id, 'released', 'student');
        await send(sibling, 'release', ref(await share(other.id)));
        await send(admin, 'report', { ...ref(await share(consented.id)), note: '미송금 확인', category: 'other', confirm: true });
        const review = await start(await findCase(consented.id));
        const history = (await org()).disputeHistory;
        const donorHistory = history.donor.find(group => group.ids.includes(review.id));
        assert.deepEqual({ ...donorHistory, ids: [...donorHistory.ids].sort() }, {
            ids: [released.id, review.id].sort(),
            rematches: [{ caseId: released.id, ref: consented.id, at: (await share(consented.id)).created }]
        });
        // Expired, retried and split shares are not dispute rematches for this student.
        assert.deepEqual(history.student.find(group => group.ids.includes(review.id)), { ids: [review.id], rematches: [] });
        const first = await answer(review, protectedDonor, 'none');
        await finish(await answer(first, student, 'none'), 'released');
        assert.equal((await claim()).remaining, 4000);
        await send(admin, 'cancel', ref(await claim()));
        console.log('Offer deadlines, per-role inbox, idempotent reminders, expiry, preserved consent and retry passed');
    }
    await checkOfferDeadlines();
    async function checkPublicRanges() {
        const amounts = [4999, 5000, 9999, 10000, 19999, 20000, 30000];
        const configRev = (await org()).config.rev;
        const created = [];
        for (const [i, inbound] of amounts.entries()) {
            await verifyStudent('band' + i);
            const { id } = await send('band' + i, 'apply', { ...bill, photos: [jpeg(60 + i)], configRev, inbound, outbound: 0 });
            await approveReviewed({ id, rev: 1, riskConfirmed: true });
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
    // The student auto-approved above needs no manual enrollment review. A clean
    // fare receipt still requires approval, even when the two gates open separately.
    async function checkPhasedIntake() {
        const gates = async (accepting, funding, stage) => {
            await send(admin, 'save', { ...cfg, accepting, funding, stage, rev: (await org()).config.rev });
            const { config } = await send('');
            assert.deepEqual([config.accepting, config.funding], [accepting, funding]);
            return config.rev;
        };
        const donor = 'guest-full';
        const fare = { ...bill, photos: [jpeg(91)], scan: [{ hash: 'ff0ff00ff00ff00f', flags: [] }] };
        const gift = { max: 5000, sender: '동행', split: false, consent: true };
        const closed = await gates(0, 0, 'pre');
        await send('fresh', 'apply', { ...fare, configRev: closed }, 409);
        const intake = await gates(1, 0, 'event');
        const { id } = await send('fresh', 'apply', { ...fare, configRev: intake });
        const claim = async () => (await org()).queue.find(row => row.id === id);
        const pending = await claim();
        assert.equal(pending.state, 'pending');
        assert.deepEqual(pending.receipts, [other]);
        assert.deepEqual(pending.risk, []);
        await send(admin, 'approve', ref(pending));
        assert.equal((await claim()).state, 'ready');
        await send(donor, 'match', { ...gift, configRev: intake }, 400);
        const funding = await gates(0, 1, 'settle');
        const late = await send('seat5', 'apply', { ...fare, photos: [jpeg(92)], configRev: funding }, 409);
        assert.match(late.error, /신청이 닫혔/);
        await send(donor, 'match', { ...gift, configRev: intake }, 409);
        const offer = await send(donor, 'match', { ...gift, configRev: funding });
        assert.equal(offer.amount, fare.inbound + fare.outbound);
        const share = async () => (await send(donor)).giving.find(row => row.id === offer.id);
        const incoming = async () => (await send('fresh')).mine.find(row => row.id === id).parts.find(p => p.id === offer.id);
        assert.equal((await share()).parent, id);
        await gates(0, 0, 'closed');
        await send(donor, 'reveal', ref(await share()), 403);
        await send('fresh', 'accept', { ...ref(await incoming()), ...creds });
        assert.equal((await send(donor, 'reveal', ref(await share()))).account, creds.account);
        await send(donor, 'send', ref(await share()));
        await send(donor, 'reveal', ref(await share()), 403);
        assert.equal((await claim()).received, 0);
        await send('fresh', 'receive', ref(await incoming()));
        const done = await claim();
        assert.equal(done.received, offer.amount);
        await send(admin, 'reconcile', reconcile(done));
        assert((await claim()).reconciliation.checked);
        console.log('자동 인증 학생 신청, 영수증 승인, 비회원 전액 후원, 마감 후 동의·송금 표시·수령·대조 통과');
        return done.received;
    }
    const fullGift = await checkPhasedIntake();
    // A user-selected pair must never grant student privileges on submission.
    await send('select', 'mailConfirm', auth('select'));
    const pickedNumber = '2024999933';
    const picked = { number: pickedNumber, format: 'suwings-selected-v1', kind: 'student', consent: true,
        manualSelection: true, cellsOnly: true, suwings: fixture(pickedNumber).toString('base64') };
    await send('select','enroll',{ ...picked, format: 'suwings-v1' },400);
    await send('select','enroll',{ ...picked, manualSelection: false },400);
    await send('select','enroll',{ ...picked, cellsOnly: false },400);
    await send('select','enroll',{ ...picked, number: '2024999931' },400);
    await send('select','enroll',{ ...picked, suwings: fixture(pickedNumber,'portal').toString('base64') },400);
    await send('select','enroll',{ ...picked, suwings: fixture(pickedNumber,'inactive').toString('base64') },403);
    // Unrecognized but visible cells are reviewable only with the explicit pathway.
    const shifted = fixture(pickedNumber);
    for(let y=10;y<38;y++)shifted.fill(30,y*320+153,y*320+178);
    const shiftedCells = shifted.toString('base64');
    await send('select','enroll',{ ...picked, manualSelection:false, format:'suwings-v1', suwings:shiftedCells },400);
    assert.equal((await send('select','enroll',{ ...picked, suwings:shiftedCells })).state,'pending');
    const retrySelected = (await org()).enrollment.queue.find(r => r.reason === 'position');
    await send(admin, 'enrollReject', { id:retrySelected.id, note:'숫자가 잘려 다시 보내 주세요.' });
    assert.equal((await send('select','enroll',{ ...picked, approved: true })).state,'pending');
    const selectedRow = (await org()).enrollment.queue.find(r => r.reason === 'position');
    assert(selectedRow && selectedRow.state === 'pending');
    await send('select','enroll',picked,409);
    assert.equal(await evidence('select',selectedRow.id),403);
    assert.equal(await evidence(admin,selectedRow.id),200);
    const direct = { id:selectedRow.id, number:pickedNumber, academicStatus:'재학' };
    await send('select','enrollApprove',direct,403);
    await send(admin,'enrollApprove',{ ...direct, academicStatus:'휴학' },400);
    await send(admin,'enrollApprove',{ ...direct, number:'2024999931' },400);
    await send(admin,'enrollApprove',direct);
    assert.equal((await send('select')).enrollment.state,'approved');
    assert(!(await org()).enrollment.queue.some(r=>r.id===selectedRow.id));
    console.log('직접 선택은 검토 대기, 학번과 재학 대조, 중복 신청 방지 및 검토 후 삭제 통과');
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
    const fingerprintKey = crypto.hkdfSync('sha256', Buffer.from(mailKey, 'hex'), 'samyook-mail-v1', 'digest', 32);
    const address = crypto.createHmac('sha256', fingerprintKey).update('address:' + addr('prior')).digest('base64');
    const priorCounts = (await org()).enrollment.breakdown;
    await db.prepare("INSERT INTO student_mail(student,address,code) VALUES (?,?,?)").bind(prior, address, 'mail:prior').run();
    // A verified email predating Firebase account binding also counts while no enrollment exists.
    assert.deepEqual((await org()).enrollment.breakdown, { ...priorCounts, unsubmitted: priorCounts.unsubmitted + 1 });
    await db.prepare("INSERT INTO enrollments(id,student,numberKey,state,image,note,hint,updated) VALUES('prior',?,'fake','approved',NULL,'','',1)").bind(prior).run();
    assert.deepEqual((await org()).enrollment.breakdown, { ...priorCounts, legacy: priorCounts.legacy + 1 });
    await db.prepare("INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,proof,rev) VALUES('ABCDABCDEF01',?,'mail:test',1450,0,1450,'rejected',1,1,NULL,1)").bind(prior).run();
    const old = await send('oldPhone');
    assert(old.mail.legacyKey);
    assert(!old.mail.verified && !old.mine.length && old.enrollment.state === 'none' && !old.taxi.verified);
    const legacyAuth = { idToken: makeToken('prior'), consent: true };
    await Promise.all([send('tablet', 'mailConfirm', legacyAuth), send('laptop', 'mailConfirm', legacyAuth)]);
    assert.equal((await send('tablet')).mine[0].amount, 1450);
    assert.equal((await send('laptop')).enrollment.state, 'none');
    assert.equal((await send('oldPhone')).mine.length, 0);
    assert.equal(await db.prepare("SELECT COUNT(*) n FROM student_mail WHERE student=? AND account IS NOT NULL").bind(prior).first('n'), 1);
    console.log('Legacy upgrade, two concurrent sign-ins and retired receipt passed');
    await send(admin, 'archive', { confirm: '마감 후 삭제' });
    await checkMemberCounts();
    assert.equal((await publicSummary('')).verifiedMembers, 0);
    assert.equal(await db.prepare("SELECT COUNT(*) n FROM suwings_review_counts").first('n'), 0);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM student_sessions").first('n'), 0);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM match_events").first('n'), 0);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM reconciliation_log").first('n'), 0);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM disputes").first('n'), 0);
    assert.equal((await org()).disputes?.length ?? 0, 0);
    await send('friend', null, {}, 401);
    await send('deadline-student', null, {}, 401);
    delete sessions.friend;
    delete sessions['deadline-student'];
    assert.equal((await send('friend')).disputes?.length ?? 0, 0);
    assert.deepEqual((await org()).reconciliationLog, []);
    assert.deepEqual((await send('deadline-student')).inbox, []);
    assert.equal((await org()).matchOps.expired, 0);
    await send('desk', null, {}, 401);
    await send('desk', 'mailConfirm', auth(), 403);
    assert.equal((await org()).stats.total, 7000 + 9000 + 3000 + fullGift);
    assert.equal((await org()).queue.length, 0);
    assert(!JSON.stringify(outbox).includes('student@') && !JSON.stringify(outbox).includes('테스트'));
    assert(outbox.length >= 5);
    console.log('Dispute, reassignment, partial close, archive, Discord mock passed');

    // Start a new event after the archive. Only backdate the selected synthetic records.
    async function openEvent(responseMinutes) {
        const baseline = await org();
        await send(admin, 'mailToggle', { open: true, rev: baseline.mail.manager.rev });
        await send(admin, 'save', { ...cfg, responseMinutes, rev: baseline.config.rev });
        return baseline;
    }
    const minute = 60000, day = 24 * 60 * minute;
    async function approvedClaim(who, photo, amount = 4000, settlement) {
        if (!settlement) await verifyStudent(who);
        const configRev = (await org()).config.rev;
        const { id } = await send(who, 'apply', { ...bill, settlement, inbound: settlement ? 0 : amount,
            outbound: settlement ? amount : 0, photos: [jpeg(photo)], receipts: [settlement ? manualTaxi : other], configRev });
        await approveReviewed({ id, rev: 1, riskConfirmed: true });
        return async () => (await org()).queue.find(r => r.id === id);
    }
    const unconfirmed = c => ({ ...disputeRef(c), result: 'unconfirmed', contacted: true, confirm: true,
        resolution: '학생과 후원자 연락 시도 후 입금 미확인' });
    const reportMissing = row => ({ ...ref(row), note: '입금 내역 확인 요청', category: 'missing', confirm: true });
    const ageReview = (c, elapsed = day) => db.prepare('UPDATE disputes SET opened=?,reviewed=? WHERE id=?')
        .bind(Date.now() - 2 * day, Date.now() - elapsed, c.id).run();
    async function checkUnresponsiveDonations() {
        const baseline = await openEvent(5), previous = [4000, 3000, 9000, 3000, fullGift];
        const student = 'missing-student', donor = 'missing-donor';
        // An unconfirmed fare reserves its full amount, even during a dispute.
        // Once it closes as partial, only the actual receipt counts toward the cap.
        async function checkReturnBudget(who, used) {
            const { cap, rev: configRev } = (await org()).config;
            const fare = { ...bill, photos: [jpeg(97)], configRev, inbound: 0, outbound: cap };
            await send(who, 'apply', { ...fare, inbound: 1000, outbound: 0 }, 409);
            const { id } = await send(who, 'apply', fare);
            const row = (await send(who)).mine.find(r => r.id === id);
            assert.equal(row.amount, cap - used);
            await send(who, 'cancel', ref(row));
        }
        const claim = await approvedClaim(student, 93);
        const share = async id => (await claim()).parts.find(p => p.id === id);
        const release = row => ({ ...ref(row), confirm: true, note: '후원자 연락 후 미열람 확인' });
        async function authorize(who, max) {
            const { id } = await send(who, 'match', { ...match, max });
            await send(student, 'accept', { ...ref(await share(id)), ...creds });
            const row = await share(id);
            assert.equal(row.accountOpenedAt, 0);
            return row;
        }
        async function agePart(row, minutes = 30) {
            await db.prepare('UPDATE parts SET created=?,changed=? WHERE id=?')
                .bind(Date.now() - day, Date.now() - minutes * minute, row.id).run();
        }
        const first = await authorize('paid-sibling', 1000);
        await send('paid-sibling', 'send', ref(first));
        await agePart(first);
        await send(admin, 'releaseUnopened', release(await share(first.id)), 409);
        await send(student, 'receive', ref(await share(first.id)));
        const paid = await share(first.id);
        const unopened = await authorize('inactive', 2000);
        const request = release(unopened);
        await agePart(unopened, 29);
        await send(admin, 'releaseUnopened', request, 409);
        await agePart(unopened);
        for (const who of [student, 'inactive', 'stranger'])
            await send(who, 'releaseUnopened', request, 403);
        for (const note of [' 가 ', '가'.repeat(161), '연락 https://example.test', '계좌 000-000-0000'])
            await send(admin, 'releaseUnopened', { ...request, note }, 400);
        await send(admin, 'releaseUnopened', { ...request, confirm: false }, 400);
        await send(admin, 'releaseUnopened', { ...request, rev: request.rev - 1 }, 409);
        await send('stranger', 'reveal', ref(unopened), 403);
        assert.equal((await share(unopened.id)).accountOpenedAt, 0);
        await db.prepare('UPDATE parts SET accountOpenedAt=NULL WHERE id=?').bind(unopened.id).run();
        await send(admin, 'releaseUnopened', { ...request, accountOpenedAt: 0 }, 409);
        await db.prepare('UPDATE parts SET accountOpenedAt=0 WHERE id=?').bind(unopened.id).run();
        await send(admin, 'releaseUnopened', request);
        await send(admin, 'releaseUnopened', request, 409);
        await send('inactive', 'reveal', ref(unopened), 409);
        const afterRelease = await claim();
        assert.deepEqual(afterRelease.parts, [paid]);
        assert.deepEqual([afterRelease.received, afterRelease.remaining], [1000, 3000]);
        const log = await findCase(unopened.id);
        assert.equal(log.role, 'operator');
        assert.equal(log.state, 'released');
        assert(log.closed);
        assert.equal(log.detail, request.note);
        for (const who of [student, 'inactive']) assert(!JSON.stringify(await send(who)).includes(request.note));
        notice(await send(student), unopened.id, 'released', 'student');
        notice(await send('inactive'), unopened.id, 'released', 'donor');

        // A successful release and a disclosure must never both win the same race.
        let target = await authorize(donor, 1000);
        await agePart(target);
        const [opened, freed] = await Promise.all([
            dispatch(donor, 'reveal', ref(target)), dispatch(admin, 'releaseUnopened', release(target))
        ]);
        const payment = await opened.json();
        await freed.json();
        assert.deepEqual([opened.status, freed.status].sort(), [200, 409]);
        if (freed.ok) {
            assert.equal(payment.account, undefined);
            assert.equal(await share(target.id), undefined);
            target = await authorize(donor, 1000);
            await agePart(target);
            assert.equal((await send(donor, 'reveal', ref(target))).account, creds.account);
        } else {
            assert.equal(payment.account, creds.account);
            assert.equal(await findCase(target.id), undefined);
        }
        const firstView = (await share(target.id)).accountOpenedAt;
        assert(Number.isSafeInteger(firstView) && firstView > 0);
        assert.equal((await send(donor, 'reveal', ref(target))).account, creds.account);
        assert.equal((await share(target.id)).accountOpenedAt, firstView);
        for (const who of ['', student, donor]) assert(!JSON.stringify(await send(who)).includes('accountOpenedAt'));
        await send(admin, 'releaseUnopened', release(target), 409);

        await send(student, 'report', reportMissing(target));
        await agePart(target);
        await send(admin, 'releaseUnopened', release(await share(target.id)), 409);
        const reported = await findCase(target.id);
        await send(admin, 'finishDispute', unconfirmed(reported), 409);
        const review = await start(reported);
        const issue = await answer(review, student, 'issue');
        await ageReview(issue);
        await send(admin, 'finishDispute', unconfirmed(issue), 409);
        const oneAnswer = await answer(issue, student, 'none');
        const close = unconfirmed(oneAnswer);
        await ageReview(oneAnswer, day - minute);
        await send(admin, 'finishDispute', close, 409);
        await ageReview(oneAnswer);
        await send(student, 'finishDispute', close, 403);
        await send(admin, 'finishDispute', { ...close, contacted: false }, 409);
        for (const bad of [{ confirm: false }, { resolution: '문의 test@example.test' }])
            await send(admin, 'finishDispute', { ...close, ...bad }, 400);
        await send(admin, 'finishDispute', unconfirmed(review), 409);
        await send(admin, 'finishDispute', close);
        await send(admin, 'finishDispute', close, 409);
        const closed = await findCase(target.id);
        assert.equal(closed.state, 'unconfirmed');
        assert(closed.closed >= closed.reviewed + day);
        notice(await send(student), target.id, 'unconfirmed', 'student');
        const donorView = await send(donor);
        notice(donorView, target.id, 'unconfirmed', 'donor');
        assert(!donorView.inbox.some(n => n.ref === target.id && n.kind === 'received'));
        const outstanding = await claim();
        assert.deepEqual([outstanding.state, outstanding.received, outstanding.remaining], ['ready', 1000, 2000]);
        assert.equal((await share(target.id)).state, 'unconfirmed');
        await send(admin, 'reconcile', reconcile(outstanding), 409);
        await send(student, 'receive', ref(await share(target.id)), 409);
        await checkBoard([2000], [], [...previous, 1000]);
        await send(donor, 'match', match, 409);
        const balance = await authorize('balance', 4000);
        assert.equal(balance.amount, 2000);
        await send(student, 'receive', ref(balance));
        await send('another', 'match', match, 409);
        const terminal = await claim();
        assert.deepEqual([terminal.state, terminal.received, terminal.remaining], ['unconfirmed', 3000, 0]);
        await checkReturnBudget(student, 4000);
        assert.equal((await org()).stats.total, baseline.stats.total + 3000);
        await checkBoard([], [], [...previous, 3000]);
        const check = reconcile(terminal);
        await send(admin, 'reconcile', { ...check, amount: terminal.amount }, 409);
        await send(admin, 'reconcile', check);
        const reopen = { ...disputeRef(closed), note: '추가 입금 내역 도착', confirm: true };
        await send(admin, 'reopenDispute', reopen, 409);
        await send(admin, 'reconcile', { ...check, version: 1, checked: false });
        await send(donor, 'reopenDispute', reopen, 403);
        await send(admin, 'reopenDispute', { ...reopen, confirm: false }, 400);
        await send(admin, 'reopenDispute', { ...reopen, note: '' }, 400);
        await send(admin, 'reopenDispute', { ...reopen, version: closed.version - 1 }, 409);
        await send(admin, 'reopenDispute', reopen);
        await send(admin, 'reopenDispute', reopen, 409);
        const reopened = await findCase(target.id);
        assert.notEqual(reopened.id, closed.id);
        assert.deepEqual([reopened.state, reopened.studentAnswer, reopened.donorAnswer], ['review', '', '']);
        notice(await send(student), target.id, 'reopened', 'student');
        notice(await send(donor), target.id, 'reopened', 'donor');
        assert.equal((await share(target.id)).state, 'hold');
        await send('another', 'match', match, 409);
        const replied = await answer(await answer(reopened, student, 'paid'), donor, 'paid');
        await ageReview(replied);
        await send(admin, 'finishDispute', unconfirmed(replied), 409);
        await finish(replied, 'paid');
        const complete = await claim();
        assert.deepEqual([complete.state, complete.received], ['done', 4000]);
        assert.equal(notice(await send(donor), target.id, 'received', 'donor').amount, 1000);
        assert.deepEqual((await org()).disputes.find(c => c.id === closed.id), closed);
        await send(admin, 'reconcile', { ...reconcile(complete), version: 2 });
        assert.equal((await org()).stats.total, baseline.stats.total + 4000);
        console.log('Unopened release, concurrent reveal, reserved shares, reconciliation and late confirmation passed');

        // A late correction must not return a manually closed shortfall to the matching pool.
        const shortfall = await approvedClaim('manual-close', 95, 3000);
        const small = await send('late-donor', 'match', { ...match, max: 1000 });
        const smallShare = async () => (await shortfall()).parts.find(p => p.id === small.id);
        await send('manual-close', 'accept', { ...ref(await smallShare()), ...creds });
        await send('late-donor', 'report', reportMissing(await smallShare()));
        await agePart(small);
        await send(admin, 'releaseUnopened', release(await smallShare()), 409);
        const timeout = await start(await findCase(small.id));
        await ageReview(timeout);
        await send(admin, 'finishDispute', unconfirmed(timeout));
        const left = await shortfall();
        assert.deepEqual([left.amount, left.received, left.remaining], [3000, 0, 2000]);
        await send(admin, 'closePartial', ref(left));
        const manual = await shortfall();
        assert.deepEqual([manual.state, manual.received, manual.remaining], ['unconfirmed', 0, 0]);
        await send(admin, 'reconcile', { ...reconcile(manual), amount: small.amount }, 409);
        await send('another', 'match', match, 409);
        const correction = await findCase(small.id);
        await send(admin, 'reopenDispute', { ...disputeRef(correction), note: '뒤늦은 입금 확인', confirm: true });
        for (const row of [await shortfall(), (await send('manual-close')).mine[0]]) {
            assert.deepEqual([row.state, row.remaining, row.parts[0].state], ['ready', 0, 'hold']);
        }
        await checkReturnBudget('manual-close', 3000);
        await checkBoard([], [1000], [...previous, 4000]);
        await send('another', 'match', match, 409);
        const late = await answer(await findCase(small.id), 'late-donor', 'paid');
        await finish(await answer(late, 'manual-close', 'paid'), 'paid');
        const corrected = await shortfall();
        assert.deepEqual([corrected.state, corrected.received, corrected.remaining], ['partial', 1000, 0]);
        await checkReturnBudget('manual-close', 1000);
        await send(admin, 'reconcile', reconcile(corrected));
        await send('another', 'match', match, 409);
        console.log('Manual closure preserved the shortfall after a late partial receipt');

        const closedEmpty = await approvedClaim('closed-empty', 96, 3000);
        const emptyPart = await send('closed-empty-donor', 'match', { ...match, max: 1000 });
        await send('closed-empty', 'accept', { ...ref((await closedEmpty()).parts[0]), ...creds });
        await send(admin, 'report', reportMissing((await closedEmpty()).parts[0]));
        const missingPayment = await start(await findCase(emptyPart.id));
        await ageReview(missingPayment);
        await send(admin, 'finishDispute', unconfirmed(missingPayment));
        await send(admin, 'closePartial', ref(await closedEmpty()));
        await send(admin, 'reopenDispute', { ...disputeRef(await findCase(emptyPart.id)), note: '미입금 제보 확인', confirm: true });
        const unpaid = await answer(await findCase(emptyPart.id), 'closed-empty-donor', 'none');
        const neither = await answer(unpaid, 'closed-empty', 'none');
        await send(admin, 'finishDispute', { ...disputeRef(neither), ...decision('released') }, 409);
        await finish(neither, 'cancelled');
        assert.equal((await closedEmpty()).state, 'cancelled');
        await send('another', 'match', match, 409);
        console.log('Late non-payment cannot revive a manually closed shortfall');

        // Recreate a pre-split direct offer using the synthetic donor of the completed share.
        const direct = await approvedClaim('direct-student', 94);
        const directId = (await direct()).id;
        async function consentDirect() {
            await db.prepare("UPDATE requests SET state='offered',donor=(SELECT donor FROM parts WHERE id=?),expiresAt=?,rev=rev+1 WHERE id=?")
                .bind(first.id, Date.now() + 5 * minute, directId).run();
            await send('direct-student', 'accept', { ...ref(await direct()), ...creds });
            await db.prepare('UPDATE requests SET changed=? WHERE id=?').bind(Date.now() - 30 * minute, directId).run();
            const row = await direct();
            assert.equal(row.accountOpenedAt, 0);
            return row;
        }
        await send(admin, 'releaseUnopened', release(await consentDirect()));
        assert.equal((await direct()).state, 'ready');
        assert.deepEqual(await db.prepare('SELECT donor,payment FROM requests WHERE id=?').bind(directId).first(),
            { donor: null, payment: null });
        const consented = await consentDirect();
        await db.prepare('UPDATE requests SET accountOpenedAt=NULL WHERE id=?').bind(directId).run();
        await send(admin, 'releaseUnopened', release(consented), 409);
        await db.prepare('UPDATE requests SET accountOpenedAt=0 WHERE id=?').bind(directId).run();
        assert.equal((await send('paid-sibling', 'reveal', ref(consented))).account, creds.account);
        assert((await direct()).accountOpenedAt > 0);
        for (const who of ['direct-student', 'paid-sibling']) assert(!JSON.stringify(await send(who)).includes('accountOpenedAt'));
        await send(admin, 'releaseUnopened', release(consented), 409);
        await send('direct-student', 'report', reportMissing(consented));
        const missing = await start(await findCase(directId));
        await ageReview(missing);
        await send(admin, 'mailToggle', { open: false, rev: (await org()).mail.manager.rev });
        await send(admin, 'save', { ...cfg, accepting: 0, funding: 0, stage: 'closed', rev: (await org()).config.rev });
        const archive = { confirm: '마감 후 삭제' };
        await send(admin, 'archive', archive, 400);
        await send(admin, 'finishDispute', unconfirmed(missing));
        const noReceipt = await direct();
        assert.deepEqual([noReceipt.state, noReceipt.received], ['unconfirmed', 0]);
        await send(admin, 'reconcile', { ...reconcile(noReceipt), amount: noReceipt.amount }, 409);
        await send(admin, 'archive', archive);
        for (const table of ['disputes', 'match_events', 'parts', 'reconciliation_log'])
            assert.equal(await db.prepare('SELECT COUNT(*) n FROM ' + table).first('n'), 0);
        assert.equal(await db.prepare('SELECT COUNT(accountOpenedAt) n FROM requests').first('n'), 0);
        assert.equal((await org()).stats.total, baseline.stats.total + 5000);
        await checkBoard([], [], [...previous, 4000, 1000]);
        console.log('Legacy direct consent, unknown disclosure history and unconfirmed archival passed');
    }
    await checkUnresponsiveDonations();

    async function checkDirectionalClaims() {
        const baseline = await openEvent(30);
        const student = 'directions', phone = 'directions-phone', donor = 'directions-donor';
        await verifyStudent(student);
        await send(phone, 'mailConfirm', auth(student));
        assert.notEqual(sessions[student], sessions[phone]);
        const { cap, rev: configRev } = (await org()).config;
        const fare = (photo, inbound, outbound, expectedUsed) =>
            ({ ...bill, photos: [jpeg(photo)], inbound, outbound, expectedUsed, configRev });
        const claim = async id => (await org()).queue.find(row => row.id === id);
        const cancel = async id => send(phone, 'cancel', ref(await claim(id)));
        const approve = async id => approveReviewed({ ...ref(await claim(id)), riskConfirmed: true });
        const bucket = await mf.getR2Bucket('BUCKET');
        const proofs = async () => (await bucket.list({ prefix: 'proof/' })).objects.length;
        const initialProofs = await proofs();
        async function race(first, second) {
            const results = await Promise.all([first, second].map(async (form, i) => {
                const res = await dispatch(i ? phone : student, 'apply', form);
                return { status: res.status, form, ...await res.json() };
            }));
            assert.deepEqual(results.map(row => row.status).sort(), [200, 409]);
            assert.equal(await proofs(), initialProofs + 1);
            return results.sort((a, b) => a.status - b.status);
        }

        for (const form of [fare(120, 0, 0), fare(120, -1, 1), fare(120, 0, 1.5), fare(120, 1, 0, -1)])
            await send(student, 'apply', form, 400);
        const roundTrip = fare(120, 2500, 1500);
        const [both] = await race(roundTrip, roundTrip);
        assert.equal((await claim(both.id)).amount, 4000);
        for (const form of [fare(121, 2000, 0), fare(122, 0, 2000)])
            await send(phone, 'apply', form, 409);
        await cancel(both.id);
        const [overlap] = await race(roundTrip, fare(121, 2000, 0));
        await cancel(overlap.id);
        const [sharedPhoto] = await race(fare(122, 2000, 0), fare(122, 0, 2000));
        await cancel(sharedPhoto.id);

        // Older clients omit expectedUsed. Both directions can commit in either
        // order, preserving the actual fares and capping the second reservation.
        const inbound = fare(123, 21000, 0), outbound = fare(124, 0, 22000);
        const [to, from] = await Promise.all([send(student, 'apply', inbound), send(phone, 'apply', outbound)]);
        const incoming = await claim(to.id), outgoing = await claim(from.id);
        assert.deepEqual([incoming.inbound, incoming.outbound, outgoing.inbound, outgoing.outbound], [21000, 0, 0, 22000]);
        assert.equal(incoming.amount + outgoing.amount, cap);
        assert(incoming.amount === 21000 || outgoing.amount === 22000);
        await send(admin, 'save', { ...cfg, cap: cap - 1, rev: configRev }, 409);
        const unchanged = (await org()).config;
        assert.deepEqual([unchanged.cap, unchanged.rev], [cap, configRev]);
        await cancel(to.id);
        await cancel(from.id);

        // A newer client must reconfirm a changed balance before resubmitting.
        const [winner, stale] = await race({ ...inbound, expectedUsed: 0 }, { ...outbound, expectedUsed: 0 });
        const reserved = (await claim(winner.id)).amount;
        assert.equal(reserved, winner.form.inbound + winner.form.outbound);
        await send(phone, 'apply', stale.form, 409);
        const retried = await send(phone, 'apply', { ...stale.form, expectedUsed: reserved });
        assert.equal((await claim(retried.id)).amount, cap - reserved);
        await cancel(winner.id);
        await cancel(retried.id);
        const exhausted = await send(student, 'apply', fare(125, cap + 1000, 0));
        assert.equal((await claim(exhausted.id)).amount, cap);
        await send(phone, 'apply', outbound, 409);
        // A stale Worker writing the opposite direction cannot exceed the budget either.
        const oldWorker = await db.prepare(`INSERT INTO requests(id,student,code,inbound,outbound,amount,state,created,changed,rev)
            SELECT 'ABCDABCDEF02',student,'mail:stale',0,1000,1000,'pending',1,1,1 FROM requests WHERE id=?`)
            .bind(exhausted.id).run();
        assert.equal(oldWorker.meta.changes, 0);
        await cancel(exhausted.id);

        // Different photos cannot bypass the direction lock. The winning
        // receipt also cannot be reused for the opposite direction after cleanup.
        const [first] = await race(fare(126, 0, 11000), fare(127, 0, 11000));
        const reused = { ...inbound, photos: first.form.photos, scan: [] };
        await send(phone, 'apply', reused, 409);
        await send(student, 'apply', roundTrip, 409);
        await approve(first.id);
        assert.equal(await proofs(), initialProofs);
        await send(student, 'apply', reused, 409);
        const rejected = await send(phone, 'apply', inbound);
        await send(admin, 'reject', { ...ref(await claim(rejected.id)), note: '영수증 재확인' });
        await send(phone, 'apply', outbound, 409);
        const cancelled = await send(student, 'apply', inbound);
        await cancel(cancelled.id);
        await send(student, 'apply', outbound, 409);
        const second = await send(phone, 'apply', { ...inbound, expectedUsed: 11000 });
        assert.equal((await claim(second.id)).amount, 19000);
        const active = (await send(student)).mine.filter(row => ['ready', 'pending'].includes(row.state));
        assert.deepEqual(active.map(row => row.id).sort(), [first.id, second.id].sort());
        assert.equal(await proofs(), initialProofs + 1);

        // A sent transfer blocks an offer to the same student across both
        // directions. Each claim gets its own receipt and reconciliation.
        async function transfer(id, amount) {
            const { matchVersion } = await send(donor);
            const gift = await send(donor, 'match', { ...match, max: cap, matchVersion });
            const part = async () => (await claim(id)).parts.find(p => p.id === gift.id);
            assert.equal((await part()).amount, amount);
            await send(student, 'accept', { ...ref(await part()), ...creds });
            await send(donor, 'send', ref(await part()));
            return part();
        }
        const sent = await transfer(first.id, 11000);
        assert.equal((await send(donor)).myImpact, undefined);
        await approve(second.id);
        await send(donor, 'match', { ...match, matchVersion: (await send(donor)).matchVersion }, 409);
        await send(phone, 'receive', ref(sent));
        await send(admin, 'reconcile', reconcile(await claim(first.id)));
        assert.equal((await claim(second.id)).reconciliation, undefined);
        await send(student, 'receive', ref(await transfer(second.id, 19000)));
        await send(admin, 'reconcile', reconcile(await claim(second.id)));
        const final = await org();
        assert.deepEqual(final.reconciliationLog.map(row => row.amount).sort(), [11000, 19000]);
        assert.equal(final.stats.total, baseline.stats.total + cap);
        assert.equal(final.stats.done, baseline.stats.done + 2);
        assert.deepEqual((await publicSummary(donor)).myImpact, { confirmed: cap, students: 1 });
        assert.equal((await publicSummary('')).myImpact, undefined);
        assert.equal((await publicSummary(student)).myImpact, undefined);
        assert.equal(await proofs(), initialProofs);
        await send(admin, 'mailToggle', { open: false, rev: final.mail.manager.rev });
        await send(admin, 'save', { ...cfg, rev: configRev, accepting: 0, funding: 0, stage: 'closed' });
        await send(admin, 'archive', { confirm: '마감 후 삭제' });
        console.log('Directional claims, concurrent devices, shared cap, receipt locks, independent payments and reconciliation passed');
    }
    await checkDirectionalClaims();

    async function checkRepeatDonations() {
        const baseline = await openEvent(30);
        const guest = 'repeat-guest', member = 'repeat-member', phone = 'repeat-phone';
        const total = async amount => assert.equal((await org()).stats.total, baseline.stats.total + amount);
        const giving = async (who, id) => (await send(who)).giving.find(row => row.id === id);
        const offer = async (who, max = match.max) => ({ ...match, max, matchVersion: (await send(who)).matchVersion });
        const blocked = async who => send(who, 'match', await offer(who), 409);
        async function race(who, other, payload) {
            const results = await Promise.all([who, other].map(async actor => {
                const res = await dispatch(actor, 'match', payload);
                return { status: res.status, ...await res.json() };
            }));
            assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
            return results.find(r => r.status === 200);
        }
        async function authorize(who, student, row) {
            const offered = await giving(who, row.id);
            assert.equal(offered.state, 'offered');
            const account = String(offered.amount).padStart(10, '0');
            await send(student, 'accept', { ...ref(offered), ...creds, account });
            const consent = await giving(who, row.id);
            assert.equal(consent.state, 'authorized');
            assert.equal((await send(who, 'reveal', ref(consent))).account, account);
            return consent;
        }
        async function transfer(who, consent) {
            await send(who, 'send', ref(consent));
            const sent = await giving(who, consent.id);
            assert.deepEqual([sent.state, sent.amount], ['sent', consent.amount]);
            return sent;
        }
        async function closeMissing(row) {
            const review = await start(await findCase(row.id));
            await ageReview(review);
            await send(admin, 'finishDispute', unconfirmed(review));
            return findCase(row.id);
        }
        async function confirmHeld(who, student, row) {
            let issue = await findCase(row.id);
            if (issue.state === 'open') issue = await start(issue);
            const replies = await answer(await answer(issue, student, 'paid'), who, 'paid');
            await finish(replies, 'paid');
            assert.equal(notice(await send(who), row.id, 'received', 'donor').amount, row.amount);
        }
        // Give the same recipient a second, independently eligible claim.
        async function taxiClaim(lead, mate, photo, amount) {
            const current = async who => (await send(who)).taxi.current;
            await legacyTrip(tripForm);
            const trip = (await org()).taxi.slots[0].id;
            await send(admin, 'taxiState', { trip, previous: 'paused', state: 'open' });
            await send(lead, 'taxiJoin', { trip, consent: true, mode: 'create' });
            await send(mate, 'taxiJoin', { trip, consent: true, mode: 'join', team: (await current(lead)).team });
            await send(lead, 'taxiLead', { trip, stamp: (await current(lead)).stamp, leader: true });
            for (const who of [lead, mate]) await send(who, 'taxiArrive', { trip, stamp: (await current(who)).stamp, arrived: true });
            const { stamp, team, settlementId } = await current(lead);
            await send(lead, 'taxiConfirm', { trip, stamp, team, size: 2, consent: true, settlementId });
            await send(admin, 'taxiState', { trip, previous: 'open', state: 'ended' });
            return approvedClaim(lead, photo, amount, (await send(lead)).taxi.settlement.id);
        }
        const a = await approvedClaim('repeat-a', 101);
        const b = await approvedClaim('repeat-b', 102, 2100);
        const aTaxi = await taxiClaim('repeat-a', 'repeat-b', 103, 1400);
        const c = await approvedClaim('repeat-c', 104, 2200);
        const d = await approvedClaim('repeat-d', 105, 2300);
        const cTaxi = await taxiClaim('repeat-c', 'repeat-d', 106, 1500);
        const e = await approvedClaim('repeat-e', 107, 2400);
        const f = await approvedClaim('repeat-f', 108, 2500);
        const eTaxi = await taxiClaim('repeat-e', 'repeat-f', 109, 1600);
        const g = await approvedClaim('repeat-g', 110, 2600);

        const initial = await offer(guest, 1000);
        assert.equal(initial.matchVersion, 0);
        const first = await send(guest, 'match', initial);
        await blocked(guest);
        const consent = await authorize(guest, 'repeat-a', first);
        await blocked(guest);
        const one = await transfer(guest, consent);
        await send(guest, 'reveal', ref(consent), 409);
        await send(guest, 'reveal', ref(one), 403);
        // Repeating the donor's own report is harmless and changes nothing.
        await send(guest, 'send', ref(consent));
        assert.equal((await giving(guest, one.id)).rev, one.rev);
        await send('repeat-a', 'receive', ref(consent), 409);
        await send(guest, 'match', initial, 409);
        await send(guest, 'match', match, 409);
        const second = await race(guest, guest, await offer(guest));
        const two = await transfer(guest, await authorize(guest, 'repeat-b', second));
        const third = await send(guest, 'match', await offer(guest));
        const three = await transfer(guest, await authorize(guest, 'repeat-c', third));
        assert.deepEqual([one.parent, two.parent, three.parent], [(await a()).id, (await b()).id, (await c()).id]);
        assert.equal((await aTaxi()).remaining, 1400);
        assert.deepEqual((await send(guest)).giving.map(p => p.state), ['sent', 'sent', 'sent']);
        await blocked(guest);
        await total(0);

        // A receipt frees one slot. The paid share's balance stays available to other donors only.
        await send('repeat-a', 'receive', ref(one));
        await send('repeat-a', 'receive', ref(one), 409);
        await send(guest, 'match', initial, 409);
        const fourth = await send(guest, 'match', await offer(guest));
        const next = await authorize(guest, 'repeat-a', fourth);
        assert.equal(next.parent, (await aTaxi()).id);
        assert.equal((await a()).remaining, 3000);
        await send('repeat-b', 'receive', ref(two));
        await send('repeat-b', 'receive', ref(two), 409);
        await send(admin, 'reconcile', reconcile(await b()));
        await total(3100);
        await send('repeat-c', 'report', reportMissing(three));
        const { transferExpiresAt, ...untouched } = await giving(guest, next.id);
        assert.deepEqual(untouched, next);
        assert(transferExpiresAt > Date.now());
        const oldCase = await closeMissing(three);
        const four = await transfer(guest, next);
        const fifth = await send(guest, 'match', await offer(guest));
        const five = await transfer(guest, await authorize(guest, 'repeat-d', fifth));
        assert.equal(five.parent, (await d()).id);
        const skip = await send(guest, 'match', await offer(guest));
        assert.equal((await giving(guest, skip.id)).parent, (await e()).id);
        assert.equal((await cTaxi()).remaining, 1500);
        await send(guest, 'release', ref(await giving(guest, skip.id)));

        // Older transfers can be disputed and reopened while unrelated transfers are sent or held.
        await send(guest, 'report', reportMissing(four));
        await send(admin, 'reopenDispute', { ...disputeRef(oldCase), note: '뒤늦은 입금 확인', confirm: true });
        await send('repeat-d', 'report', reportMissing(five));
        assert.equal((await send(guest)).giving.filter(p => p.state === 'hold').length, 3);
        await blocked(guest);
        await confirmHeld(guest, 'repeat-a', four);
        await confirmHeld(guest, 'repeat-d', five);
        await blocked(guest);
        await confirmHeld(guest, 'repeat-c', three);
        await total(9000);
        const sixth = await send(guest, 'match', await offer(guest));
        const six = await transfer(guest, await authorize(guest, 'repeat-c', sixth));
        assert.equal(six.parent, (await cTaxi()).id);
        await send('repeat-c', 'receive', ref(six));
        const history = (await send(guest)).giving;
        assert.deepEqual(history.map(p => p.id).sort(), [one, two, three, four, five, six].map(p => p.id).sort());
        assert(history.every(p => p.state === 'done'));
        await total(10500);
        console.log('Guest repeat offers, delayed retries, pending limit, independent claims, disputes and history passed');

        // Two signed-in devices share the donor and the cap, including legacy direct transfers.
        await verifyStudent(member);
        await send(phone, 'mailConfirm', auth(member));
        const balance = await send(member, 'match', await offer(member));
        const split = await transfer(phone, await authorize(member, 'repeat-a', balance));
        assert.deepEqual([split.parent, split.amount], [(await a()).id, 3000]);
        const directId = (await e()).id;
        await db.prepare("UPDATE requests SET state='offered',donor=(SELECT donor FROM parts WHERE id=?),expiresAt=?,rev=rev+1 WHERE id=?")
            .bind(split.id, Date.now() + 30 * minute, directId).run();
        await blocked(phone);
        const accepted = await authorize(member, 'repeat-e', await e());
        await blocked(member);
        const direct = await transfer(phone, accepted);
        const shared = await offer(member);
        assert.equal((await send(phone)).matchVersion, shared.matchVersion);
        const another = await race(member, phone, shared);
        const recent = await transfer(member, await authorize(phone, 'repeat-f', another));
        assert.equal(recent.parent, (await f()).id);
        await blocked(phone);
        // A pre-upgrade insert without the Worker's newer checks must also respect the mixed cap.
        const oldWorker = await db.prepare("INSERT INTO parts(id,parent,donor,amount,state,created,changed,rev) VALUES ('P00000000001',?,(SELECT donor FROM parts WHERE id=?),1000,'offered',1,1,1)")
            .bind((await g()).id, split.id).run();
        assert.equal(oldWorker.meta.changes, 0);
        await send('repeat-a', 'receive', ref(split));
        await send(member, 'match', shared, 409);
        const paid = await a();
        assert.deepEqual([paid.state, paid.received, paid.remaining], ['done', 4000, 0]);
        await send(admin, 'reconcile', reconcile(paid));
        await send(admin, 'reconcile', reconcile(paid), 409);
        const other = await send(phone, 'match', await offer(phone));
        assert.equal((await giving(member, other.id)).parent, (await g()).id);
        await send(member, 'release', ref(await giving(phone, other.id)));
        await send('repeat-f', 'report', reportMissing(recent));
        await send('repeat-e', 'report', reportMissing(direct));
        await confirmHeld(member, 'repeat-f', recent);
        await blocked(member);
        const missing = await closeMissing(direct);
        const retry = await send(member, 'match', await offer(member));
        const authorized = await authorize(phone, 'repeat-g', retry);
        assert.equal((await eTaxi()).remaining, 1600);
        await send(admin, 'reopenDispute', { ...disputeRef(missing), note: '입금 추가 확인', confirm: true });
        const { transferExpiresAt: deadline, ...unchanged } = await giving(member, authorized.id);
        assert.deepEqual(unchanged, authorized);
        assert(deadline > Date.now());
        await confirmHeld(phone, 'repeat-e', direct);
        await send(admin, 'reconcile', reconcile(await e()));
        const last = await transfer(member, authorized);
        await send('repeat-g', 'receive', ref(last));
        const restored = (await send(phone)).giving;
        assert.deepEqual(restored, (await send(member)).giving);
        assert.deepEqual(restored.map(p => p.id).sort(), [split, direct, recent, last].map(p => p.id).sort());
        assert(restored.every(p => p.state === 'done'));
        assert.deepEqual((await org()).stats, { waiting: 1, progress: 0, done: baseline.stats.done + 9, total: baseline.stats.total + 21000 });
        console.log('Cross-device repeat offers, mixed direct/share cap, late reports, reopen and reconciliation passed');

        // Both students have a paid inbound fare. Only the leader used part of
        // their cap for the shared taxi, and either return fare merits review.
        const { cap, rev: configRev } = (await org()).config;
        for (const [who, used, photo] of [['repeat-a', 5400, 128], ['repeat-b', 2100, 129]]) {
            const fare = { ...bill, photos: [jpeg(photo)], scan: [{ hash: photo.toString(16).repeat(8), flags: [] }],
                inbound: 0, outbound: cap, expectedUsed: used, configRev };
            await send(who, 'apply', { ...fare, inbound: 1000, outbound: 0 }, 409);
            await send(who, 'apply', { ...fare, inbound: 1000 }, 409);
            const { id } = await send(who, 'apply', fare);
            const row = async () => (await org()).queue.find(r => r.id === id);
            const pending = await row();
            assert.equal(pending.amount, cap - used);
            assert.equal(pending.risk.length, 1);
            assert.match(pending.risk[0], /합승.*중복/);
            await send(admin, 'approve', ref(pending), 409);
            await send(admin, 'approve', { ...ref(pending), riskConfirmed: true }, 409);
            await approveReviewed({ ...ref(pending), riskConfirmed: true, taxiOverlap: pending.taxiOverlap });
            assert((await row()).riskCheckedAt > 0);
            await send(who, 'cancel', ref(await row()));
        }
        console.log('Paid direction lock, taxi leader cap, passenger overlap and explicit review passed');
    }
    await checkRepeatDonations();

    // Exercise the ordinary student API, with no practice identity or practice payload.
    async function checkReceiptTypes() {
        const student = 'receipt-kinds';
        await verifyStudent(student);
        const { date, rev: configRev } = (await org()).config;
        const campus = { state: 'campus', label: '삼육대학교 에덴관' }, outside = { state: 'outside' };
        const ride = { date, start: '18:05', end: '18:31', amount: 12300, confirmed: true, origin: campus, destination: outside };
        const home = { kind: 'kakao', direction: 'outbound', trip: ride };
        const school = { kind: 'kakao', direction: 'inbound',
            trip: { ...ride, start: '09:05', end: '09:25', amount: 7000, origin: outside, destination: campus } };
        const photos = [jpeg(175), jpeg(176)];
        // Use clean, distinct scan hints so an unrelated OCR warning cannot explain a 409.
        const scan = ['1e7f64bc28da9103', '9306fc754b21d8ea'].map(hash => ({ hash, flags: [] }));
        const one = { configRev, inbound: 0, outbound: ride.amount, consent: true, payout: bill.payout, photos: photos.slice(0, 1), scan: scan.slice(0, 1) };
        const both = { ...one, inbound: school.trip.amount, photos, scan };
        const bucket = await mf.getR2Bucket('BUCKET');
        const proofs = async () => (await bucket.list({ prefix: 'proof/' })).objects.length;
        const before = await proofs();
        for (const receipts of [undefined, [], [home, other], [null], [{ kind: 'unknown' }], [school],
            [{ ...manualTaxi, manual: false }], [{ kind: 'kakao', direction: 'outbound' }],
            [{ ...other, trip: ride }], [{ ...home, reasons: [] }]]) {
            await send(student, 'apply', { ...one, receipts }, 400);
        }
        await send(student, 'apply', { ...one, inbound: 7000, receipts: [home] }, 400);
        await send(student, 'apply', { ...both, receipts: [home, home] }, 400);
        await send(student, 'apply', { ...both, receipts: [other] }, 400);
        assert.equal(await proofs(), before);
        assert.deepEqual((await send(student)).mine, []);

        async function review(form, receipts, inspect) {
            const { id } = await send(student, 'apply', { ...form, receipts });
            const row = async () => (await org()).queue.find(r => r.id === id);
            const pending = await row();
            assert.equal(pending.state, 'pending');
            assert.equal(pending.proof, form.photos.length);
            assert.equal(pending.amount, form.inbound + form.outbound);
            assert.equal(pending.taxiOverlap, false);
            assert(pending.risk.some(w => w.includes('카카오 T') && w.includes('원본')));
            assert.equal(pending.receipts.length, receipts.length);
            inspect(pending);
            assert.equal((await send(student)).mine.find(r => r.id === id).receipts, undefined);
            const { scan: stored } = await db.prepare('SELECT scan FROM requests WHERE id=?').bind(id).first();
            assert.doesNotMatch(stored, /에덴관|18:05|09:25|"trip"|"origin"|"destination"/);
            await send(admin, 'approve', ref(pending), 409);
            await send(admin, 'approve', { ...ref(pending), riskConfirmed: 'true' }, 409);
            assert.equal((await row()).state, 'pending');
            assert.equal(await proofs(), before + form.photos.length);
            await approveReviewed({ ...ref(pending), riskConfirmed: true });
            const approved = await row();
            assert.equal(approved.state, 'ready');
            assert(approved.riskCheckedAt > 0);
            assert.equal(await proofs(), before);
            await send(student, 'cancel', ref(approved));
        }
        const outbound = { kind: 'kakao', direction: 'outbound', reasons: [] };
        await review(one, [home], row => {
            assert.deepEqual(row.receipts, [outbound]);
            assert.equal(row.risk.length, 1);
        });
        await review(one, [manualTaxi], row => assert.match(row.receipts[0].reasons.join(' '), /판독 불가/));
        const mismatch = { ...school.trip, date: '2090-03-12' };
        await review(one, [{ ...home, trip: mismatch }], row => {
            const reasons = row.receipts[0].reasons.join(' ');
            assert.match(reasons, /행사일/);
            assert.match(reasons, /출발지/);
            assert.match(reasons, /신청 금액/);
        });
        await review(both, [other, home], row => assert.deepEqual(row.receipts, [other, outbound]));
        await review(both, [home, school], row => assert.deepEqual(row.receipts, [
            outbound, { kind: 'kakao', direction: 'inbound', reasons: [] },
        ]));
        // A changed fare and a one-bit change in each of the four image bands
        // defeat both the exact ride match and the ordinary 3-bit threshold.
        const similar = { ...both, scan: [scan[0], { hash: '0e7f74bc38da8103', flags: [] }] };
        const revised = { ...school, trip: { ...school.trip, start: ride.start, end: ride.end } };
        await review(similar, [home, revised], row => assert(row.risk.some(w => /운행 시각.*사진.*결제 금액/.test(w))));
        await review(similar, [home, school], row => assert.equal(row.risk.length, 1));
        console.log('Receipt kinds, manual and matched taxi review, round trips, mixed transport and mandatory attestation passed');
    }
    await checkReceiptTypes();
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => mf.dispose());

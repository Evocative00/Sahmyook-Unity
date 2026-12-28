const assert = require('node:assert/strict');
const payout = require('./payout-fixture.cjs');

// Run in the in-memory Miniflare account suite just after checkTaxiSchedule.
// Keep the verified, ended outbound group and add its inbound snapshot only.
module.exports = async function checkTaxiFares({ db, send, org, jpeg }) {
    const leader = 'seat0', rider = 'seat1';
    const { config, taxi } = await send(leader);
    const home = taxi.settlements.find(s => s.direction === 'outbound' && s.leader);
    assert(home);
    const school = 'DF0000000FEB', trip = 'taxi-fare-in';
    await db.batch([
        db.prepare(`INSERT INTO trips(id,direction,destination,meeting,departure,state,sign)
            VALUES(?,'inbound',?,'가상 집결지',?,'ended','표식')`).bind(trip, home.destination, home.departure - 3600000),
        db.prepare(`INSERT INTO taxi_settlements(id,trip,team,leader,confirmed)
            SELECT ?,?,team,leader,1 FROM taxi_settlements WHERE id=?`).bind(school, trip, home.id),
        db.prepare(`INSERT INTO taxi_passengers(student,settlement,direction)
            SELECT student,?,'inbound' FROM taxi_passengers WHERE settlement=?`).bind(school, home.id)
    ]);
    for (const who of [leader, rider]) {
        const { settlements } = (await send(who)).taxi;
        assert.deepEqual(settlements.map(s => [s.direction, s.id, s.leader]), [
            ['inbound', school, who === leader], ['outbound', home.id, who === leader]
        ]);
    }
    const fare = (direction, amount, photo, settlement = '') => ({
        settlement, inbound: 0, outbound: 0, [direction]: amount,
        photos: [jpeg(photo)], receipts: [{ kind: 'kakao', direction, manual: true }],
        consent: true, configRev: config.rev, payout
    });
    const inbound = fare('inbound', 12000, 141, school);
    const outbound = fare('outbound', 22000, 142, home.id);
    await send(rider, 'apply', inbound, 403);
    await send(leader, 'apply', { ...inbound, settlement: home.id }, 403);
    await send(leader, 'apply', { ...outbound, settlement: school }, 403);
    await send(leader, 'apply', { ...inbound, outbound: 1 }, 400);
    await send(leader, 'apply', { ...inbound, receipts: outbound.receipts }, 400);
    await send(leader, 'apply', { ...inbound, receipts: [{ kind: 'other' }] }, 400);
    await send(leader, 'apply', { ...inbound, payout: undefined }, 400);
    const incoming = await send(leader, 'apply', inbound);
    await send(leader, 'apply', { ...inbound, photos: [jpeg(143)] }, 409);
    await send(leader, 'apply', { ...outbound, photos: inbound.photos }, 409);
    await send(rider, 'apply', fare('inbound', 12000, 141), 409);
    const personal = await send(leader, 'apply', fare('outbound', 2000, 144));
    const review = async () => {
        const { queue } = await org();
        return claim => queue.find(x => x.id === claim.id);
    };
    const opposite = await review();
    assert.equal(opposite(incoming).taxiOverlap, false);
    assert.equal(opposite(personal).taxiOverlap, false);
    const transfer = await send(rider, 'apply', fare('inbound', 1500, 145));
    const same = await review();
    assert.equal(same(incoming).taxiOverlap, true);
    assert.equal(same(transfer).taxiOverlap, true);
    assert.equal(same(personal).taxiOverlap, false);
    await send(leader, 'apply', { ...outbound, expectedUsed: 12000 }, 409);
    const returning = await send(leader, 'apply', { ...outbound, expectedUsed: 14000 });
    const both = await review();
    assert.equal(both(returning).amount, config.cap - 14000);
    assert.equal(both(returning).taxiOverlap, true);
    assert.equal(both(personal).taxiOverlap, true);
    assert.equal(both(incoming).receipts[0].direction, 'inbound');
    await send(leader, 'apply', fare('inbound', 1000, 146), 409);
    // Exercise the usual proof cleanup and remove only rows created by this test.
    const claims = [transfer, returning, personal, incoming];
    for (const claim of claims) {
        await send(claim === transfer ? rider : leader, 'cancel', { id: claim.id, rev: both(claim).rev });
    }
    await db.batch([
        ...claims.map(({id}) => db.prepare("DELETE FROM requests WHERE id=? AND state='cancelled' AND proof IS NULL").bind(id)),
        db.prepare('DELETE FROM taxi_passengers WHERE settlement=?').bind(school),
        db.prepare('DELETE FROM taxi_settlements WHERE id=?').bind(school),
        db.prepare('DELETE FROM trips WHERE id=?').bind(trip)
    ]);
    assert.deepEqual((await send(leader)).taxi.settlements, [home]);
    console.log('Round-trip taxi claims, direction binding, shared cap, receipt reuse and same-leg overlap passed');
};

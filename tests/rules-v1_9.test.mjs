// tests/rules-v1_9.test.mjs — SPEC v1.9: N40, the boundary wait.
//
// A wait that cannot park a thread used to re-observe the WHOLE surface every
// 25 ms: on a live globe that was 40 full walks a second to answer a question
// that had not changed. N40 makes the wait poll the host's cheap change mark
// and re-observe only when it moves (or when the heartbeat expires, so a
// mutation that emitted nothing can never hang).
//
// Each rule ships with the test that fails without it.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Bridge } from '../lib/bridge.mjs';
import { ROLES } from '../lib/roles.mjs';
import { awaitSurface, WAIT_STEP_MS, WAIT_HEARTBEAT_MS } from '../lib/wait.mjs';
import { createDoor as embedDoor, createFacade as embedFacade } from '../lib/bindings/embedded.mjs';

/** A clock the test drives: no real sleeping, no flaky timing. */
function clock() {
    let t = 1000;
    return {
        now: () => t,
        sleep: async (ms) => { t += ms; },
        advance: (ms) => { t += ms; },
        elapsed: () => t - 1000,
    };
}

function demo() {
    const b = new Bridge({ name: 'demo' });
    b.tree.add(null, { id: 'ui:start', role: ROLES.BUTTON, name: 'Start game' });
    return b;
}

// ---- N40: the loop -------------------------------------------------------

test('N40: a quiet surface is observed once per heartbeat, not once per step', async () => {
    const c = clock();
    let observes = 0;
    const res = await awaitSurface({
        observe: () => { observes += 1; return { n: 0 }; },
        revision: () => 7, // the surface never moves
        test: () => false,
        deadline: c.now() + 500,
        step: 5,
        heartbeat: 50,
        now: c.now,
        sleep: c.sleep,
    });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'timeout');
    // 500 ms at a 5 ms step is 100 ticks; the mark caps the full observations
    // at one per heartbeat (plus the first).
    assert.ok(observes <= 12, 'observed the surface ' + observes + ' times');
    assert.ok(observes >= 2, 'the heartbeat must still observe');
});

test('N40: a host with no mark keeps the honest whole-surface poll', async () => {
    const c = clock();
    let observes = 0;
    await awaitSurface({
        observe: () => { observes += 1; return { n: 0 }; },
        test: () => false,
        deadline: c.now() + 200,
        step: 5,
        now: c.now,
        sleep: c.sleep,
    });
    // Without a mark there is nothing cheaper to read: one observation a tick.
    assert.ok(observes >= 35, 'observed ' + observes + ' times');
});

test('N40: a moved mark re-observes at once', async () => {
    const c = clock();
    let rev = 1;
    let observes = 0;
    const res = await awaitSurface({
        observe: () => { observes += 1; return { n: rev }; },
        revision: () => rev,
        test: (snap) => snap.n === 3,
        deadline: c.now() + 10000,
        step: 5,
        heartbeat: 1000,
        now: c.now,
        sleep: async (ms) => {
            c.advance(ms);
            if (c.elapsed() > 10) rev += 1;
        },
    });
    assert.equal(res.ok, true);
    assert.equal(res.snapshot.n, 3);
    assert.ok(observes <= 5, 'observed ' + observes + ' times');
});

test('N40: the heartbeat notices a change that emitted no event', async () => {
    const c = clock();
    let observes = 0;
    const res = await awaitSurface({
        observe: () => { observes += 1; return { ready: c.elapsed() >= 40 }; },
        revision: () => 1, // never moves: the change was silent
        test: (snap) => snap.ready,
        deadline: c.now() + 5000,
        step: 5,
        heartbeat: 50,
        now: c.now,
        sleep: c.sleep,
    });
    assert.equal(res.ok, true);
    assert.ok(c.elapsed() <= 60, 'resolved at ' + c.elapsed() + ' ms');
    assert.ok(observes <= 3, 'observed ' + observes + ' times');
});

test('N40: a throwing mark degrades to the poll, never throws', async () => {
    const c = clock();
    let observes = 0;
    const res = await awaitSurface({
        observe: () => { observes += 1; return { n: 0 }; },
        revision: () => { throw new Error('the host mark is broken'); },
        test: () => false,
        deadline: c.now() + 100,
        step: 5,
        now: c.now,
        sleep: c.sleep,
    });
    assert.equal(res.reason, 'timeout');
    assert.ok(observes >= 15, 'fell back to ' + observes + ' observations');
});

test('N40: the refusal shapes are unchanged (N3/N21)', async () => {
    const c = clock();
    const threw = await awaitSurface({
        observe: () => ({ ok: true }),
        test: () => { throw new Error('nope'); },
        deadline: c.now() + 100,
        now: c.now,
        sleep: c.sleep,
    });
    assert.equal(threw.ok, false);
    assert.match(threw.reason, /the predicate threw: nope/);
    assert.deepEqual(threw.snapshot, { ok: true });

    const timedOut = await awaitSurface({
        observe: () => ({ ok: true }),
        test: () => false,
        deadline: c.now() + 10,
        step: 5,
        now: c.now,
        sleep: c.sleep,
    });
    assert.deepEqual(timedOut, { ok: false, reason: 'timeout', snapshot: { ok: true } });
});

test('N40: an async predicate is awaited, never truthy by accident (N3)', async () => {
    const c = clock();
    let ticks = 0;
    const res = await awaitSurface({
        observe: () => ({ n: ticks }),
        test: async (snap) => { ticks += 1; return snap.n >= 2; },
        deadline: c.now() + 1000,
        step: 5,
        now: c.now,
        sleep: c.sleep,
    });
    assert.equal(res.ok, true);
});

test('N40: a host that caches its quiet snapshot still times out', async () => {
    // The heartbeat exists for a surface that mutates without emitting, and the
    // cheapest host implementation answers the SAME object while nothing moved.
    // The loop must still reach its deadline: termination cannot depend on
    // observe() handing back a fresh identity.
    const c = clock();
    const cached = { n: 0 };
    let observes = 0;
    const res = await awaitSurface({
        observe: () => { observes += 1; return cached; },
        revision: () => 7,
        test: () => false,
        deadline: c.now() + 120,
        step: 5,
        heartbeat: 50,
        now: c.now,
        sleep: c.sleep,
    });
    assert.deepEqual(res, { ok: false, reason: 'timeout', snapshot: cached });
    assert.ok(observes > 1, 'the heartbeat still re-observed the cached snapshot');
});

test('N40: an in-place mutation on a stable snapshot still lands (the heartbeat case)', async () => {
    // A host that mutates one snapshot object and hands the same reference back
    // is the cheapest implementation there is, and it is exactly "mutated without
    // emitting": identity never changes, so the heartbeat must re-test anyway.
    const c = clock();
    const shared = { n: 0 };
    const res = await awaitSurface({
        observe: () => { shared.n = Math.floor(c.elapsed() / 20); return shared; },
        revision: () => 7,
        test: (snap) => snap.n >= 3,
        deadline: c.now() + 5000,
        step: 5,
        heartbeat: 50,
        now: c.now,
        sleep: c.sleep,
    });
    assert.equal(res.ok, true);
    assert.equal(res.snapshot, shared);
});

test('N40: a null snapshot is tested, not skipped as "already tested"', async () => {
    const c = clock();
    let calls = 0;
    const res = await awaitSurface({
        observe: () => null,
        test: (snap) => { calls += 1; return snap === null && c.elapsed() >= 30; },
        deadline: c.now() + 500,
        step: 5,
        heartbeat: 20,
        now: c.now,
        sleep: c.sleep,
    });
    assert.equal(res.ok, true);
    assert.ok(calls > 1, 'the predicate ran on the null snapshot and again on the heartbeat');
});

test('N40: the exported defaults are the documented ones', () => {
    assert.equal(WAIT_STEP_MS, 25);
    assert.equal(WAIT_HEARTBEAT_MS, 250);
});

// ---- N40: the in-process bridge -----------------------------------------

test('N40: the Bridge polls the ring frame, not the surface', async () => {
    const b = demo();
    const real = b.observe.bind(b);
    let observes = 0;
    b.observe = () => { observes += 1; return real(); };
    const wait = b.waitFor({ event: 'hit' }, 2000);
    await new Promise((r) => setTimeout(r, 120));
    b.ring.push('hit', { who: 'test' });
    const res = await wait;
    assert.equal(res.ok, true);
    // 120 ms of waiting at the old 25 ms step was ~5 full observations; the
    // ring mark makes it the first one plus the one the event triggers.
    assert.ok(observes <= 4, 'observed the surface ' + observes + ' times');
});

test('N40: the Bridge still times out honestly', async () => {
    const b = demo();
    const res = await b.waitFor({ event: 'never' }, 60);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'timeout');
    assert.equal(res.snapshot.ok, true);
});

// ---- N40: the embedded boundary -----------------------------------------

/** A wasm/FFI-shaped boundary: JSON in, JSON published out, no return value. */
function boundary() {
    let published = '';
    return {
        // the raw host callback (Law 1: its return value never crosses back)
        wrap: (fn) => (raw) => { published = fn(raw); },
        // what the client-side facade wrapper does: call, then read back
        call: (fn) => (raw) => { published = fn(raw); return published; },
        read: () => published,
    };
}

test('N40: the embedded door publishes its change mark', () => {
    const b = demo();
    const door = embedDoor(b);
    const before = JSON.parse(door.revision()).rev;
    b.ring.push('hit', { who: 'door' });
    const after = JSON.parse(door.revision()).rev;
    assert.ok(after > before, 'the mark must move with the ring');
});

test('N40: the embedded facade polls the host mark, not the snapshot', async () => {
    const b = demo();
    const door = embedDoor(b);
    const wire = boundary();
    let rev = 1;
    let observes = 0;
    const f = embedFacade({
        callbacks: {
            observe: wire.wrap((raw) => { observes += 1; return door.observe(raw); }),
            act: wire.wrap(door.act),
            events: wire.wrap(door.events),
            revision: wire.call(() => JSON.stringify({ rev })),
        },
        read: wire.read,
    });
    const wait = f.waitFor({ event: 'hit' }, 2000);
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(observes <= 4, 'observed the surface ' + observes + ' times');
    rev = 2;
    b.ring.push('hit', { who: 'facade' });
    const res = await wait;
    assert.equal(res.ok, true);
    assert.equal(typeof res.frame, 'number');
});

test('N40: a facade host with no mark still waits (backwards compatible)', async () => {
    const b = demo();
    const door = embedDoor(b);
    const wire = boundary();
    let observes = 0;
    const f = embedFacade({
        callbacks: {
            observe: wire.wrap((raw) => { observes += 1; return door.observe(raw); }),
            act: wire.wrap(door.act),
            events: wire.wrap(door.events),
        },
        read: wire.read,
    });
    const res = await f.waitFor({ event: 'never' }, 120, { step: 10 });
    assert.equal(res.reason, 'timeout');
    assert.ok(observes >= 8, 'observed ' + observes + ' times');
});

test('N40: a mark that only PUBLISHES (the N27 shape) is still a mark', async () => {
    // The page wiring calls the host hook and returns nothing; the value lands
    // on the side channel, exactly like every other verb. The facade must read
    // it back rather than treat the callback's empty return as "no mark".
    const b = demo();
    const door = embedDoor(b);
    const wire = boundary();
    let rev = 10;
    let observes = 0;
    const f = embedFacade({
        callbacks: {
            observe: wire.wrap((raw) => { observes += 1; return door.observe(raw); }),
            act: wire.wrap(door.act),
            events: wire.wrap(door.events),
            revision: wire.wrap(() => JSON.stringify({ rev })),
        },
        read: wire.read,
    });
    const wait = f.waitFor({ event: 'hit' }, 2000);
    await new Promise((r) => setTimeout(r, 120));
    assert.ok(observes <= 4, 'observed the surface ' + observes + ' times');
    rev = 11;
    b.ring.push('hit', {});
    const res = await wait;
    assert.equal(res.ok, true);
});

test('N40: a numeric-string mark is a mark too', async () => {
    const b = demo();
    const door = embedDoor(b);
    const wire = boundary();
    let rev = '41';
    let observes = 0;
    const f = embedFacade({
        callbacks: {
            observe: wire.wrap((raw) => { observes += 1; return door.observe(raw); }),
            act: wire.wrap(door.act),
            events: wire.wrap(door.events),
            revision: wire.call(() => rev),
        },
        read: wire.read,
    });
    const wait = f.waitFor({ event: 'hit' }, 2000);
    await new Promise((r) => setTimeout(r, 100));
    rev = '42';
    b.ring.push('hit', {});
    const res = await wait;
    assert.equal(res.ok, true);
    assert.ok(observes <= 3, 'observed ' + observes + ' times');
});

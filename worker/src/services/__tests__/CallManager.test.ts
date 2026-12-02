import { describe, it, expect, beforeEach } from 'vitest';
import { CallManager } from '../CallManager';

describe('CallManager', () => {
  let cm: CallManager;

  beforeEach(() => {
    cm = new CallManager();
  });

  it('creates a call with ringing status', () => {
    const call = cm.create({ connectionId: 'pilot-1', cid: '1234567' }, { id: 'ctrl-1', connectionId: 'ctrl-conn-1' });
    expect(call.id).toBeTruthy();
    expect(call.status).toBe('ringing');
    expect(call.pilotConnectionId).toBe('pilot-1');
    expect(call.pilotCid).toBe('1234567');
    expect(call.pilotCallsign).toBe('CID 1234567');
    expect(call.direction).toBe('inbound');
    expect(call.testCid).toBeUndefined();
    expect(call.controllerId).toBe('ctrl-1');
    expect(call.controllerConnectionId).toBe('ctrl-conn-1');
    expect(call.createdAt).toBeTypeOf('number');
  });

  it('finds a call by id', () => {
    const call = cm.create({ connectionId: 'p1', cid: 'cid1' }, { id: 'ctrl1', connectionId: 'c1' });
    expect(cm.findById(call.id)).toBe(call);
    expect(cm.findById('nonexistent')).toBeUndefined();
  });

  it('finds active call by pilot connection', () => {
    const call = cm.create({ connectionId: 'p1', cid: 'cid1' }, { id: 'ctrl1', connectionId: 'c1' });
    expect(cm.findByPilot('p1')).toBe(call);
    expect(cm.findByPilot('unknown')).toBeUndefined();
  });

  it('ignores ended calls when finding by pilot', () => {
    const call = cm.create({ connectionId: 'p1', cid: 'cid1' }, { id: 'ctrl1', connectionId: 'c1' });
    cm.end(call.id);
    expect(cm.findByPilot('p1')).toBeUndefined();
  });

  it('finds active call by controller id', () => {
    const call = cm.create({ connectionId: 'p1', cid: 'cid1' }, { id: 'ctrl1', connectionId: 'c1' });
    expect(cm.findAllByController('ctrl1')).toEqual([call]);
    expect(cm.findAllByController('unknown')).toEqual([]);
  });

  it('ignores ended calls when finding by controller', () => {
    const call = cm.create({ connectionId: 'p1', cid: 'cid1' }, { id: 'ctrl1', connectionId: 'c1' });
    cm.end(call.id);
    expect(cm.findAllByController('ctrl1')).toEqual([]);
  });

  it('updates call status', () => {
    const call = cm.create({ connectionId: 'p1', cid: 'cid1' }, { id: 'ctrl1', connectionId: 'c1' });
    expect(cm.updateStatus(call.id, 'active')?.status).toBe('active');
    expect(cm.updateStatus('nonexistent', 'active')).toBeUndefined();
  });

  it('ends a call and removes it', () => {
    const call = cm.create({ connectionId: 'p1', cid: 'cid1' }, { id: 'ctrl1', connectionId: 'c1' });
    const ended = cm.end(call.id);
    expect(ended?.status).toBe('ended');
    expect(cm.findById(call.id)).toBeUndefined();
  });

  it('getActive returns only non-ended calls', () => {
    const c1 = cm.create({ connectionId: 'p1', cid: 'cid1' }, { id: 'ctrl1', connectionId: 'c1' });
    const c2 = cm.create({ connectionId: 'p2', cid: 'cid2' }, { id: 'ctrl2', connectionId: 'c2' });
    cm.end(c1.id);
    const active = cm.getActive();
    expect(active).toHaveLength(1);
    expect(active[0].id).toBe(c2.id);
  });

  // --- restore tests ---

  it('restores a call from a saved object', () => {
    const call = {
      id: 'restored-call',
      pilotConnectionId: 'p-conn',
      pilotCid: '1234',
      pilotCallsign: 'N999',
      controllerId: 'ctrl-1',
      controllerConnectionId: 'c-conn',
      status: 'active' as const,
      createdAt: Date.now(),
    };
    cm.restore(call);
    expect(cm.findById('restored-call')).toBeDefined();
    expect(cm.findById('restored-call')!.status).toBe('active');
  });

  it('restored call is findable by pilot and controller', () => {
    cm.restore({
      id: 'r-call',
      pilotConnectionId: 'p1',
      pilotCid: '111',
      pilotCallsign: 'N1',
      controllerId: 'ctrl1',
      controllerConnectionId: 'c1',
      status: 'ringing',
      createdAt: Date.now(),
    });
    expect(cm.findByPilot('p1')).toBeDefined();
    expect(cm.findAllByController('ctrl1')).toHaveLength(1);
  });

  it('restored call appears in getActive', () => {
    cm.restore({
      id: 'active-call',
      pilotConnectionId: 'p1',
      pilotCid: '111',
      pilotCallsign: 'N1',
      controllerId: 'ctrl1',
      controllerConnectionId: 'c1',
      status: 'active',
      createdAt: Date.now(),
    });
    expect(cm.getActive()).toHaveLength(1);
  });

  it('restored call can be ended', () => {
    cm.restore({
      id: 'end-me',
      pilotConnectionId: 'p1',
      pilotCid: '111',
      pilotCallsign: 'N1',
      controllerId: 'ctrl1',
      controllerConnectionId: 'c1',
      status: 'active',
      createdAt: Date.now(),
    });
    cm.end('end-me');
    expect(cm.findById('end-me')).toBeUndefined();
    expect(cm.getActive()).toHaveLength(0);
  });

  it('does not restore ended calls into active list', () => {
    cm.restore({
      id: 'ended-call',
      pilotConnectionId: 'p1',
      pilotCid: '111',
      pilotCallsign: 'N1',
      controllerId: 'ctrl1',
      controllerConnectionId: 'c1',
      status: 'ended',
      createdAt: Date.now(),
    });
    // restore puts it in the map regardless — the lobby filters ended calls before restoring
    // but the manager itself should still store it
    expect(cm.findById('ended-call')).toBeDefined();
    expect(cm.getActive()).toHaveLength(0);
  });

  it('uses the login CID when no callsign is sent', () => {
    const call = cm.create({ connectionId: 'p1', cid: '7654321' }, { id: 'ctrl1', connectionId: 'c1' });
    expect(call.pilotCid).toBe('7654321');
    expect(call.pilotCallsign).toBe('CID 7654321');
  });

  it('lists every line a controller has in use, oldest first', () => {
    const ctrl = { id: 'ctrl1', connectionId: 'c1' };
    const first = cm.create({ connectionId: 'p1', cid: '1' }, ctrl);
    const second = cm.create({ connectionId: 'p2', cid: '2' }, ctrl);
    const third = cm.create({ connectionId: 'p3', cid: '3' }, ctrl);
    first.createdAt = 1;
    second.createdAt = 3;
    third.createdAt = 2;
    cm.updateStatus(first.id, 'held');
    cm.create({ connectionId: 'p4', cid: '4' }, { id: 'ctrl2', connectionId: 'c2' });
    expect(cm.findAllByController('ctrl1').map(c => c.id)).toEqual([first.id, third.id, second.id]);
  });

  it('marks a callback and a chosen caller ID', () => {
    const call = cm.create({ connectionId: 'p1', cid: '7', testCid: true }, { id: 'ctrl1', connectionId: 'c1' }, 'outbound');
    expect(call).toMatchObject({ direction: 'outbound', testCid: true, status: 'ringing' });
  });

  it('replaces the typed callsign on older saved calls', () => {
    cm.restore({
      id: 'old', pilotConnectionId: 'p', pilotCid: '42', pilotCallsign: 'Typed Name',
      controllerId: 'c', controllerConnectionId: 'cc', status: 'active', createdAt: 1,
    });
    expect(cm.findById('old')!.pilotCallsign).toBe('CID 42');
  });
});

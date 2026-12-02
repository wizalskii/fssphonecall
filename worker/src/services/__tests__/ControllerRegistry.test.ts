import { describe, it, expect, beforeEach } from 'vitest';
import { ControllerRegistry } from '../ControllerRegistry';

describe('ControllerRegistry', () => {
  let reg: ControllerRegistry;

  beforeEach(() => {
    reg = new ControllerRegistry();
  });

  it('registers a controller with online status', () => {
    const ctrl = reg.register('conn-1', { callsign: 'SLC_DEL' }, '1234567');
    expect(ctrl.id).toBeTruthy();
    expect(ctrl.status).toBe('online');
    expect(ctrl.connectionId).toBe('conn-1');
    expect(ctrl.callsign).toBe('SLC_DEL');
    expect(ctrl.cid).toBe('1234567');
  });

  it('finds controller by id', () => {
    const ctrl = reg.register('conn-1', { callsign: 'SLC_DEL' }, 'cid1');
    expect(reg.findById(ctrl.id)).toBe(ctrl);
    expect(reg.findById('garbage')).toBeUndefined();
  });

  it('finds controller by connection id', () => {
    const ctrl = reg.register('conn-1', { callsign: 'SLC_DEL' }, 'cid1');
    expect(reg.findByConnectionId('conn-1')).toBe(ctrl);
    expect(reg.findByConnectionId('unknown')).toBeUndefined();
  });

  it('unregisters a controller', () => {
    const ctrl = reg.register('conn-1', { callsign: 'SLC_DEL' }, 'cid1');
    reg.unregister(ctrl.id);
    expect(reg.findById(ctrl.id)).toBeUndefined();
  });

  it('updates controller status', () => {
    const ctrl = reg.register('conn-1', { callsign: 'SLC_DEL' }, 'cid1');
    reg.updateStatus(ctrl.id, 'busy');
    expect(ctrl.status).toBe('busy');
    reg.updateStatus(ctrl.id, 'online');
    expect(ctrl.status).toBe('online');
    expect(reg.updateStatus('nonexistent', 'busy')).toBeUndefined();
  });

  it('getAll returns all registered controllers', () => {
    expect(reg.getAll()).toHaveLength(0);
    reg.register('conn-1', { callsign: 'SLC_DEL' }, 'cid1');
    reg.register('conn-2', { callsign: 'BOI_DEL' }, 'cid2');
    expect(reg.getAll()).toHaveLength(2);
  });

  // --- restore tests ---

  it('restores a controller from a saved object', () => {
    reg.restore({
      id: 'restored-id',
      cid: '9999',
      connectionId: 'conn-99',
      callsign: 'SEA_RAD',
      status: 'online',
    });
    const found = reg.findById('restored-id');
    expect(found).toBeDefined();
    expect(found!.callsign).toBe('SEA_RAD');
    expect(found!.connectionId).toBe('conn-99');
  });

  it('keeps chosen sectors and works them out for controllers saved without any', () => {
    const saved = { id: 'a', cid: '1', connectionId: 'c', status: 'online' as const };
    expect(reg.restore({ ...saved, callsign: 'SLC_44_CTR' }).sectors).toEqual(['44']);
    expect(reg.restore({ ...saved, callsign: 'SLC_44_CTR', sectors: ['03', '04'] }).sectors).toEqual(['03', '04']);
    expect(reg.restore({ ...saved, callsign: 'SEA_RAD' }).sectors).toEqual([]);
    expect(reg.register('conn', { callsign: 'SLC_03_CTR' }, '2').sectors).toEqual(['03']);
  });

  it('restore does not duplicate if called twice with same id', () => {
    const controller = {
      id: 'dup-id',
      cid: '1111',
      connectionId: 'conn-dup',
      callsign: 'DUP_CTR',
      status: 'online' as const,
    };
    reg.restore(controller);
    reg.restore(controller);
    expect(reg.getAll()).toHaveLength(1);
  });

  it('restored controller is findable by connectionId', () => {
    reg.restore({
      id: 'r-id',
      cid: '8888',
      connectionId: 'conn-r',
      callsign: 'TST_CTR',
      status: 'busy',
    });
    const found = reg.findByConnectionId('conn-r');
    expect(found).toBeDefined();
    expect(found!.status).toBe('busy');
  });

  it('restored controller can be unregistered', () => {
    reg.restore({
      id: 'del-id',
      cid: '7777',
      connectionId: 'conn-del',
      callsign: 'DEL_CTR',
      status: 'online',
    });
    reg.unregister('del-id');
    expect(reg.findById('del-id')).toBeUndefined();
    expect(reg.getAll()).toHaveLength(0);
  });

  // --- privacy and older clients ---

  it('ignores a frequency sent by an older client', () => {
    const ctrl = reg.register('conn-1', { callsign: 'SEA_RAD', frequency: 'not a frequency' }, 'cid1');
    expect(ctrl).not.toHaveProperty('frequency');
  });

  it('drops names and frequencies from older saved records', () => {
    const saved = {
      id: 'old', cid: '1', connectionId: 'c', callsign: 'BOI_RAD', status: 'busy' as const,
      name: 'Real Name', frequency: '122.200',
    };
    const restored = reg.restore(saved);
    expect(restored).toEqual({ id: 'old', cid: '1', connectionId: 'c', callsign: 'BOI_RAD', status: 'busy', sectors: [] });
    expect(JSON.stringify(reg.getAll())).not.toContain('Real Name');
  });
});

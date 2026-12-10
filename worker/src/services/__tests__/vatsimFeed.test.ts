import { beforeEach, describe, it, expect } from 'vitest';
import { isSupportedPosition, isZlcPosition } from '@fssphone/shared';
import { checkPilot, forgetFeed, loadFeed, positionOf, type Feed } from '../vatsimFeed';

const feed: Feed = {
  pilots: [
    { cid: 1000001, callsign: 'DAL123', latitude: 40.7884, longitude: -111.9778, altitude: 4227 },
    { cid: 1000002, callsign: 'UAL9', latitude: 33.94, longitude: -118.4, altitude: 100 },
    { cid: 1000003, callsign: 'N123AB' },
    { cid: 1000004, callsign: 'BHS202', latitude: 25.04, longitude: -77.47, altitude: 16 },
    { cid: 1000005, callsign: 'AAL65', latitude: 23.5, longitude: -72, altitude: 35000 },
    { cid: 1000006, callsign: 'N9MIA', latitude: 25.79, longitude: -80.29, altitude: 8 },
  ],
  controllers: [
    { cid: 2000001, callsign: 'SLC_44_CTR', facility: 6 },
    { cid: 2000002, callsign: 'LAX_TWR', facility: 4 },
    { cid: 2000003, callsign: 'SLC_OBS', facility: 0 },
    { cid: 2000004, callsign: 'ZMO_58_CTR', facility: 6 },
    { cid: 2000005, callsign: 'MYNN_APP', facility: 5 },
    { cid: 2000006, callsign: 'MIA_CTR', facility: 6 },
    { cid: 2000007, callsign: 'MYNN_TWR', facility: 4 },
  ],
};

describe('ZLC positions', () => {
  it('accepts ZLC center, approach and airport positions', () => {
    for (const callsign of ['SLC_44_CTR', 'slc_ctr', 'SLC_K1_APP', 'BOI_TWR', 'JAC_GND', 'ZLC_FSS', ' SLC_DEL ']) {
      expect(isZlcPosition(callsign)).toBe(true);
    }
  });

  it('refuses other facilities, observers, supervisors and ATIS', () => {
    for (const callsign of ['LAX_TWR', 'DEN_44_CTR', 'SLC_OBS', 'SLC_SUP', 'KSLC_ATIS', 'SLC_ATIS', 'SLC', '', 'SLC_A_B_C', 'SLC CTR', null, 44]) {
      expect(isZlcPosition(callsign)).toBe(false);
    }
  });
});

describe('Nassau Approach and Miami Oceanic positions', () => {
  it('accepts them along with every ZLC position', () => {
    for (const callsign of ['ZMO_58_CTR', 'zmo_ctr', 'MYNN_APP', 'NAS_APP', 'MYNN_N_APP', 'SLC_44_CTR', 'BOI_TWR']) {
      expect(isSupportedPosition(callsign)).toBe(true);
    }
  });

  it('refuses other positions there and the rest of Miami', () => {
    for (const callsign of ['MYNN_TWR', 'MYNN_GND', 'NAS_CTR', 'ZMO_OBS', 'ZMO_58_FSS', 'MIA_CTR', 'MIA_APP', 'ZMA_CTR', 'MYNN', null]) {
      expect(isSupportedPosition(callsign)).toBe(false);
    }
    for (const callsign of ['ZMO_58_CTR', 'MYNN_APP']) expect(isZlcPosition(callsign)).toBe(false);
  });
});

describe('pilot check', () => {
  it('passes a pilot connected inside ZLC airspace', () => {
    expect(checkPilot(feed, '1000001')).toBe('ok');
  });

  it('passes a pilot inside Nassau or Miami Oceanic airspace', () => {
    expect(checkPilot(feed, '1000004')).toBe('ok');
    expect(checkPilot(feed, '1000005')).toBe('ok');
    expect(checkPilot(feed, '1000006')).toBe('outside');
  });

  it('refuses a pilot outside ZLC or without a position', () => {
    expect(checkPilot(feed, '1000002')).toBe('outside');
    expect(checkPilot(feed, '1000003')).toBe('outside');
  });

  it('refuses someone who is not connected as a pilot', () => {
    expect(checkPilot(feed, '9999999')).toBe('offline');
    expect(checkPilot(feed, '2000001')).toBe('offline');
  });
});

describe('controller check', () => {
  it('finds a controller on a ZLC position', () => {
    expect(positionOf(feed, '2000001')).toBe('SLC_44_CTR');
  });

  it('finds Miami Oceanic and Nassau Approach', () => {
    expect(positionOf(feed, '2000004')).toBe('ZMO_58_CTR');
    expect(positionOf(feed, '2000005')).toBe('MYNN_APP');
  });

  it('refuses other facilities, observers, pilots and people who are offline', () => {
    for (const cid of ['2000002', '2000003', '2000006', '2000007', '1000001', '9999999']) expect(positionOf(feed, cid)).toBeNull();
  });
});

describe('loadFeed', () => {
  beforeEach(forgetFeed);
  const reply = (body: unknown, ok = true) => (async () => ({ ok, status: ok ? 200 : 500, json: async () => body })) as unknown as typeof fetch;
  const failing = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;

  it('loads the feed and reuses it for 15 seconds', async () => {
    expect(await loadFeed(1000, reply(feed))).toEqual(feed);
    expect(await loadFeed(1000 + 14_000, failing)).toEqual(feed);
  });

  it('keeps the last copy for two minutes when VATSIM cannot be reached', async () => {
    await loadFeed(1000, reply(feed));
    expect(await loadFeed(1000 + 60_000, failing)).toEqual(feed);
    expect(await loadFeed(1000 + 60_000, reply({}, false))).toEqual(feed);
    expect(await loadFeed(1000 + 121_000, failing)).toBeNull();
  });

  it('returns null when there is nothing usable', async () => {
    expect(await loadFeed(1000, failing)).toBeNull();
    expect(await loadFeed(1000, reply({ pilots: 'nope' }))).toBeNull();
    expect(await loadFeed(1000, reply(null))).toBeNull();
  });
});

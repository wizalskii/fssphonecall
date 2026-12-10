import { describe, it, expect } from 'vitest';
import {
  PARTNER_SECTOR_IDS, SECTOR_IDS, SECTOR_NAMES, SECTOR_OWNERS, ZLC_SECTOR_IDS, cleanSectors, coverage, coveringSector,
  parseSectors, sectorOfPosition,
} from '@fssphone/shared';
import { PARTNER_SECTORS } from '../../data/partnerSectors';
import { ZLC_SECTORS } from '../../data/zlcSectors';
import { sectorsFor } from '../../services/ControllerRegistry';
import { checkRegistration } from '../requests';
import { sectorAt } from '../sectors';

describe('sector data', () => {
  it('has a boundary, a name and an owner list for every sector', () => {
    expect(ZLC_SECTORS.map(s => s.id).sort()).toEqual(ZLC_SECTOR_IDS);
    expect(PARTNER_SECTORS.map(s => s.id).sort()).toEqual(PARTNER_SECTOR_IDS);
    expect(Object.keys(SECTOR_NAMES).sort()).toEqual(SECTOR_IDS);
    expect(ZLC_SECTOR_IDS).toHaveLength(30);
    expect(PARTNER_SECTOR_IDS).toEqual(['58', 'NAS']);
  });

  it('lists each sector first in its own order and ends every order with 44', () => {
    for (const sector of ZLC_SECTOR_IDS) {
      const owners = SECTOR_OWNERS[sector];
      expect(owners[0]).toBe(sector);
      expect(owners[owners.length - 1]).toBe('44');
      expect(owners.every(owner => ZLC_SECTOR_IDS.includes(owner))).toBe(true);
    }
  });
});

describe('sectorOfPosition', () => {
  it('reads the sector from a center position', () => {
    expect(sectorOfPosition('SLC_44_CTR')).toBe('44');
    expect(sectorOfPosition(' slc_03_ctr ')).toBe('03');
    expect(sectorOfPosition('SLC 4 CTR')).toBe('04');
    expect(sectorOfPosition('SLC_44')).toBe('44');
  });

  it('ignores other positions and sectors that do not exist', () => {
    for (const position of ['Seattle Radio', 'SLC_K_APP', 'SLC_99_CTR', 'BOI_TWR', 'SLC_01_TMU', '44', '']) {
      expect(sectorOfPosition(position)).toBeNull();
    }
  });
});

describe('top-down coverage', () => {
  it('gives every sector to 44 when only 44 is on', () => {
    for (const sector of ZLC_SECTOR_IDS) expect(coveringSector(sector, ['44'])).toBe('44');
    expect(coverage(['44'], ['44'])).toEqual(ZLC_SECTOR_IDS);
  });

  it('prefers the closest staffed position', () => {
    expect(coveringSector('07', ['44', '04', '18'])).toBe('18');
    expect(coveringSector('07', ['44', '07'])).toBe('07');
    expect(coveringSector('33', ['04', '44'])).toBe('44');
  });

  it('covers nothing when nobody in the order is on', () => {
    expect(coveringSector('33', ['04'])).toBeNull();
    expect(coveringSector('03', [])).toBeNull();
    expect(coveringSector('99', ['44'])).toBeNull();
  });

  it('splits the sectors between the positions that are on', () => {
    const staffed = ['44', '04'];
    const four = coverage(['04'], staffed);
    const rest = coverage(['44'], staffed);
    expect(four).toContain('03');
    expect(rest).toContain('33');
    expect([...four, ...rest].sort()).toEqual(ZLC_SECTOR_IDS);
    expect(four.filter(sector => rest.includes(sector))).toEqual([]);
  });
});

describe('sectors chosen at sign-on', () => {
  it('uses the position name unless the controller chose sectors', () => {
    expect(sectorsFor({ callsign: 'SLC_44_CTR' })).toEqual(['44']);
    expect(sectorsFor({ callsign: 'Seattle Radio' })).toEqual([]);
    expect(sectorsFor({ callsign: 'SLC_44_CTR', sectors: ['45', '03', '45'] })).toEqual(['03', '45']);
    expect(sectorsFor({ callsign: 'SLC_44_CTR', sectors: [] })).toEqual([]);
  });

  it('refuses sectors that do not exist', () => {
    expect(cleanSectors(['44', '99'])).toBeNull();
    expect(cleanSectors('44')).toBeNull();
    expect(cleanSectors([44])).toBeNull();
    expect(checkRegistration({ callsign: 'SLC_44_CTR', sectors: ['99'] }, 2)?.code).toBe('registration_failed');
    expect(checkRegistration({ callsign: 'SLC_44_CTR', sectors: ['44', '45'] }, 2)).toBeNull();
    expect(checkRegistration({ callsign: 'SLC_44_CTR' }, 2)).toBeNull();
  });

  it('reads typed sectors', () => {
    expect(parseSectors('44, 3 slc_45_ctr')).toEqual({ sectors: ['03', '44', '45'], unknown: [] });
    expect(parseSectors('44 99 abc')).toEqual({ sectors: ['44'], unknown: ['99', 'abc'] });
    expect(parseSectors('  ')).toEqual({ sectors: [], unknown: [] });
  });
});

describe('sectorAt', () => {
  it('finds the sector for aircraft in ZLC', () => {
    expect(sectorAt(40.8, -110.5, 30000)).toBe('03');
    expect(sectorAt(40.8, -110.5, 12000)).toBe('03');
    expect(sectorAt(43.5644, -116.2228, 2871)).toBe('30');
    expect(sectorAt(45.8077, -108.5429, 3652)).toBe('15');
  });

  it('gives an aircraft on the ground under approach airspace the sector above it', () => {
    expect(sectorAt(40.7884, -111.9778, 4227)).toBe('03');
  });

  it('returns null outside ZLC or without a position', () => {
    expect(sectorAt(33.94, -118.4, 100)).toBeNull();
    expect(sectorAt(39.86, -104.67, 5400)).toBeNull();
    expect(sectorAt(undefined, undefined, undefined)).toBeNull();
    expect(sectorAt(NaN, -110, 0)).toBeNull();
  });

  it('treats a missing altitude as the surface', () => {
    expect(sectorAt(40.8, -110.5, undefined)).toBe('03');
  });
});

describe('Nassau Approach and Miami Oceanic', () => {
  it('reads the sector from the position name', () => {
    expect(sectorOfPosition('ZMO_58_CTR')).toBe('58');
    expect(sectorOfPosition('zmo_ctr')).toBe('58');
    expect(sectorOfPosition('MYNN_APP')).toBe('NAS');
    expect(sectorOfPosition('NAS_N_APP')).toBe('NAS');
    expect(sectorsFor({ callsign: 'ZMO_58_CTR' })).toEqual(['58']);
    for (const position of ['SLC_58_CTR', 'ZMO_44_CTR', 'MYNN_TWR', 'NAS_CTR']) expect(sectorOfPosition(position)).toBeNull();
  });

  it('keeps them apart from ZLC coverage', () => {
    expect(coveringSector('58', ['44'])).toBeNull();
    expect(coveringSector('NAS', ['44'])).toBeNull();
    expect(coveringSector('44', ['58', 'NAS'])).toBeNull();
    expect(coveringSector('NAS', ['58'])).toBe('58');
    expect(coveringSector('NAS', ['58', 'NAS'])).toBe('NAS');
    expect(coveringSector('58', ['NAS'])).toBeNull();
    expect(coverage(['58'], ['58', '44'])).toEqual(['58', 'NAS']);
  });

  it('accepts them in the Sectors field', () => {
    expect(parseSectors('nas 58')).toEqual({ sectors: ['58', 'NAS'], unknown: [] });
    expect(cleanSectors(['NAS', '58', '44'])).toEqual(['44', '58', 'NAS']);
    expect(checkRegistration({ callsign: 'MYNN_APP', sectors: ['NAS'] }, 5)).toBeNull();
  });

  it('finds aircraft in their airspace', () => {
    expect(sectorAt(25.04, -77.47, 16)).toBe('NAS');
    expect(sectorAt(25.04, -77.47, 36000)).toBe('NAS');
    expect(sectorAt(23.5, -72, 35000)).toBe('58');
    expect(sectorAt(26.8, -77.5, 0)).toBe('58');
    expect(sectorAt(25.79, -80.29, 8)).toBeNull();
    expect(sectorAt(30, -70, 35000)).toBeNull();
  });
});

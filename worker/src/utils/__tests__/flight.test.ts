import { describe, it, expect } from 'vitest';
import { cruiseText, flightOf } from '../flight';

describe('cruiseText', () => {
  it('reads the forms pilots file', () => {
    expect(cruiseText('35000')).toBe('FL350');
    expect(cruiseText('FL350')).toBe('FL350');
    expect(cruiseText('f90')).toBe('FL090');
    expect(cruiseText('350')).toBe('FL350');
    expect(cruiseText('9500')).toBe('9,500 ft');
    expect(cruiseText(' 17500 ')).toBe('17,500 ft');
    expect(cruiseText('18000')).toBe('FL180');
  });

  it('leaves out anything unclear', () => {
    for (const filed of ['', 'VFR', '99999', '12', 'FL35000', '<b>', null, 35000]) expect(cruiseText(filed)).toBeNull();
  });
});

describe('flightOf', () => {
  const pilot = {
    cid: 1000001,
    callsign: 'dal123',
    latitude: 40.7884,
    longitude: -111.9778,
    altitude: 4227.4,
    transponder: '4521',
    flight_plan: { aircraft_short: 'B738', departure: 'KSLC', arrival: 'KBOI', flight_rules: 'I', altitude: '24000' },
  };

  it('describes a filed IFR flight inside ZLC', () => {
    const flight = flightOf(pilot);
    expect(flight).toMatchObject({
      callsign: 'DAL123', aircraft: 'B738', departure: 'KSLC', arrival: 'KBOI',
      rules: 'IFR', cruise: 'FL240', squawk: '4521', altitude: 4227,
    });
    expect(flight.sector).not.toBeNull();
  });

  it('copes with no flight plan and no position', () => {
    expect(flightOf({ cid: 1, callsign: 'N123AB' })).toEqual({
      callsign: 'N123AB', aircraft: null, departure: null, arrival: null,
      rules: null, cruise: null, squawk: null, altitude: null, sector: null,
    });
    expect(flightOf({ cid: 1, callsign: 'N123AB', flight_plan: null }).rules).toBeNull();
  });

  it('reads VFR and ignores other rule codes', () => {
    expect(flightOf({ ...pilot, flight_plan: { flight_rules: 'V' } }).rules).toBe('VFR');
    expect(flightOf({ ...pilot, flight_plan: { flight_rules: 'X' } }).rules).toBeNull();
  });

  it('drops text that is too long or has unexpected characters', () => {
    const flight = flightOf({
      ...pilot,
      callsign: '<img src=x>',
      transponder: '9999',
      flight_plan: { aircraft_short: 'A VERY LONG TYPE NAME', departure: 'KSLCX', arrival: 'k b', altitude: 'high' },
    });
    expect(flight).toMatchObject({ callsign: '', aircraft: null, departure: null, arrival: null, cruise: null, squawk: null });
  });

  it('gives no sector outside ZLC', () => {
    expect(flightOf({ ...pilot, latitude: 33.94, longitude: -118.4 }).sector).toBeNull();
  });
});

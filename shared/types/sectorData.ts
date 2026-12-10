/**
 * Airspace outside ZLC that also uses the phone. Miami Oceanic takes Nassau's calls
 * when Nassau Approach is off.
 */
const PARTNER_OWNERS: Readonly<Record<string, readonly string[]>> = {
  '58': ['58'],
  NAS: ['NAS', '58'],
};

export const PARTNER_SECTOR_IDS: readonly string[] = Object.keys(PARTNER_OWNERS).sort();

/**
 * ZLC center sectors, from the ZLC website's sector map.
 *
 * Each list is who works that sector, in order: the sector's own position first, then
 * the positions that take it over when nobody closer is on. Every list ends with 44,
 * so a lone SLC_44_CTR covers all of them.
 */
export const SECTOR_OWNERS: Readonly<Record<string, readonly string[]>> = {
  '03': ['03', '04', '18', '44'],
  '04': ['04', '03', '44'],
  '05': ['05', '03', '04', '44'],
  '06': ['06', '14', '04', '44'],
  '07': ['07', '14', '18', '08', '06', '04', '44'],
  '08': ['08', '18', '06', '04', '44'],
  '11': ['11', '32', '47', '44'],
  '12': ['12', '19', '20', '06', '04', '44'],
  '14': ['14', '06', '04', '44'],
  '15': ['15', '16', '03', '04', '44'],
  '16': ['16', '26', '04', '44'],
  '17': ['17', '16', '39', '04', '44'],
  '18': ['18', '08', '07', '06', '04', '44'],
  '19': ['19', '12', '20', '06', '04', '44'],
  '20': ['20', '12', '19', '06', '04', '44'],
  '26': ['26', '16', '04', '44'],
  '30': ['30', '31', '43', '41', '40', '44'],
  '31': ['31', '30', '41', '40', '43', '44'],
  '32': ['32', '11', '46', '44'],
  '33': ['33', '44'],
  '34': ['34', '46', '47', '44'],
  '39': ['39', '17', '16', '04', '44'],
  '40': ['40', '44'],
  '41': ['41', '40', '43', '44'],
  '42': ['42', '43', '40', '44'],
  '43': ['43', '40', '41', '44'],
  '44': ['44'],
  '45': ['45', '47', '44'],
  '46': ['46', '34', '47', '44'],
  '47': ['47', '45', '44'],
  ...PARTNER_OWNERS,
};

export const SECTOR_NAMES: Readonly<Record<string, string>> = {
  '03': 'Myton LO/HI/UH',
  '04': 'Sunnyside LO/HI/UH',
  '05': 'Green River LO/HI/UH',
  '06': 'Salmon LO/HI',
  '07': 'Malad City LO/HI',
  '08': 'Ashton LO/HI',
  '11': 'Delta LO/HI',
  '12': 'Lakeside LO',
  '14': 'Jackson UH',
  '15': 'Lovell LO/HI',
  '16': 'Jackson LO/HI',
  '17': 'Glasgow LO/HI',
  '18': 'Big Piney HI/UH',
  '19': 'Judith Mountain LO/HI',
  '20': 'Lakeside UH',
  '26': 'Boysen HI/UH',
  '30': 'Rome LO',
  '31': 'Bliss LO',
  '32': 'Fairfield LO',
  '33': 'Delta UH',
  '34': 'Hankville UH',
  '39': 'Miles City UH',
  '40': 'Grassy Mountain LO/HI/UH',
  '41': 'Burley HI/UH',
  '42': 'Battle Mountain UH',
  '43': 'Elko LO/HI',
  '44': 'Cedar City LO/HI',
  '45': 'Tonopah UH',
  '46': 'Hankville LO/HI',
  '47': 'Ely LO/HI',
  '58': 'Miami Oceanic',
  NAS: 'Nassau Approach',
};

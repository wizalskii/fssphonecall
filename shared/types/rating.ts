// VATSIM controller rating IDs: https://vatsim.dev/resources/ratings
// -1 inactive, 0 suspended, 1 OBS, 2 S1, 3 S2, 4 S3, 5 C1, 6 C2, 7 C3,
// 8 I1, 9 I2, 10 I3, 11 SUP, 12 ADM
const S1 = 2;
const ADM = 12;

/**
 * True if this rating can use the controller phone (S1 or higher). The app and server both
 * use this rule, but only the server's check is security. Unknown values are refused.
 */
export function canControl(rating: unknown): boolean {
  return typeof rating === 'number' && Number.isInteger(rating) && rating >= S1 && rating <= ADM;
}

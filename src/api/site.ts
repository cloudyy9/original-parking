export const projectId = 'hostel-parking-f11f3';
export const databaseURL =
  'https://' + projectId + '-default-rtdb.asia-southeast1.firebasedatabase.app';
export const siteKey = 'kkttf-pfi2';
export const dayKey = (timestamp: number) =>
  new Date(timestamp + 8 * 3600000).toISOString().slice(0, 10);
export const dayPath = (date: string) => 'gate_events/by_day/' + siteKey + '/' + date;

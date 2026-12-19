export type Direction = 'in' | 'out';
export type Source = 'sensor' | 'manual';

export interface ParkingEvent {
  id: string;
  ts: number;
  direction: Direction;
  gate: string;
  zone?: string;
  sessionId?: string;
  entryTimestamp?: number;
  source: Source;
}

export type Direction = 'in' | 'out';
export type Source = 'sensor' | 'manual' | 'snapshot';

export interface ParkingEvent {
  id: string;
  ts: number;
  direction: Direction;
  gate: string;
  gateId?: string;
  zone?: string;
  bayId?: string;
  status?: string;
  sessionId?: string;
  entryTimestamp?: number;
  source: Source;
}

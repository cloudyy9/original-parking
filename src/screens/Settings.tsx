import { useStore } from '../api/store';
import { Card, SectionTitle } from '../ui/primitives';

export function Settings() {
  const { status, lot } = useStore();
  return (
    <Card>
      <SectionTitle>Parking configuration</SectionTitle>
      <p>{status}</p>
      <p className="my-3">Reported capacity · {lot?.capacity ?? 'Unknown'}</p>
      <p className="text-textMuted">
        The parking controller supplies capacity and occupancy. Sensor readings expire after 20
        seconds without an update.
      </p>
    </Card>
  );
}

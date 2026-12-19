import { useEffect, useState } from 'react';
import { cx } from './primitives';

const key = 'parking.appearance';
const choices = ['system', 'light', 'dark'] as const;
type Theme = (typeof choices)[number];

function current(): Theme {
  const theme = document.documentElement.dataset.theme;
  return theme === 'dark' || theme === 'light' ? theme : 'system';
}

export function Appearance() {
  const [theme, setTheme] = useState(current);
  useEffect(() => {
    function sync() { setTheme(current()); }
    function storage(event: StorageEvent) {
      if (event.key !== key && event.key !== null) return;
      document.documentElement.dataset.theme = event.newValue ?? 'system';
      sync();
    }
    window.addEventListener('parking-theme', sync);
    window.addEventListener('storage', storage);
    return () => {
      window.removeEventListener('parking-theme', sync);
      window.removeEventListener('storage', storage);
    };
  }, []);

  function choose(value: Theme) {
    document.documentElement.dataset.theme = value;
    window.dispatchEvent(new Event('parking-theme'));
    try {
      localStorage.setItem(key, value);
    } catch {
      // The current page can still switch palettes with browser storage disabled.
    }
  }

  return (
    <div role="group" aria-label="Appearance" className="flex rounded-md border border-border bg-surfaceRaised p-1">
      {choices.map(value => (
        <button
          key={value}
          type="button"
          aria-pressed={theme === value}
          title={value === 'system' ? 'Follow your device appearance' : 'Use ' + value + ' mode'}
          onClick={() => choose(value)}
          className={cx(
            'min-h-10 flex-1 rounded-sm px-2 text-caption font-medium capitalize',
            theme === value ? 'bg-surface text-primary shadow-sm' : 'text-textMuted hover:text-text'
          )}
        >
          {value}
        </button>
      ))}
    </div>
  );
}

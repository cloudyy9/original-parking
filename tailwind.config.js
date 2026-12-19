import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const tokens = JSON.parse(readFileSync(join(here, 'src/design/tokens.json'), 'utf8'));

// Keep Tailwind opacity modifiers such as bg-primary/15 in both palettes.
const colors = Object.fromEntries(Object.keys(tokens.color).map(name => [
  name, 'rgb(var(--parking-' + name + ') / <alpha-value>)'
]));
function palette(key) {
  return Object.fromEntries(Object.entries(tokens.color).map(([name, token]) => [
    '--parking-' + name,
    token[key].slice(1).match(/../g).map(hex => parseInt(hex, 16)).join(' '),
  ]));
}

/** type scale name -> [size, {lineHeight, fontWeight, letterSpacing}] */
const fontSizes = Object.fromEntries(
  Object.entries(tokens.typography)
    .filter(([, v]) => typeof v === 'object' && v !== null && 'size' in v)
    .map(([k, t]) => [
      k,
      [t.size, { lineHeight: t.lineHeight, fontWeight: String(t.weight), letterSpacing: t.tracking }],
    ])
);

const spacing = Object.fromEntries(
  Object.entries(tokens.space).filter(([k]) => k !== 'note')
);

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors,
      spacing,
      borderRadius: tokens.radius,
      fontSize: fontSizes,
      screens: {
        sm: tokens.breakpoint.sm,
        md: tokens.breakpoint.md,
        lg: tokens.breakpoint.lg,
        xl: tokens.breakpoint.xl,
      },
      transitionTimingFunction: { token: tokens.motion.easing },
      transitionDuration: { fast: tokens.motion.fast, base: tokens.motion.base },
    },
  },
  plugins: [
    function themeColors({ addBase }) {
      const light = { ...palette('light'), colorScheme: 'light' };
      addBase({
        ':root': { ...palette('value'), colorScheme: 'dark' },
        ':root[data-theme="light"]': light,
        '@media (prefers-color-scheme: light)': {
          ':root:not([data-theme="dark"])': light,
        },
      });
    },
  ],
};

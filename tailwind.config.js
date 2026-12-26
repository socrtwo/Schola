/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        schola: {
          navy: '#1e3a5f',
          blue: '#2563eb',
          gold: '#d97706',
          light: '#f0f4f8',
          muted: '#64748b',
          cream: '#faf7f2',
        },
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      maxWidth: {
        '3.5xl': '56rem',
      },
    },
  },
  plugins: [
    // `short:` is a phone held sideways: plenty of width, very little height. Not under
    // `screens`, because a raw query there switches off the `max-sm:` family.
    ({ addVariant }) => addVariant('short', '@media (max-height: 480px)'),
    // `narrow:` and `wide:` are for tables with many columns, which need more room than
    // a tablet has, and more still with the two largest text sizes.
    ({ addVariant }) => {
      const big = '.schola-text-larger, .schola-text-largest';
      addVariant('narrow', ['@media (max-width: 1023.98px)', `@media (max-width: 1279.98px) { html:is(${big}) & }`]);
      addVariant('wide', ['@media (min-width: 1280px)', `@media (min-width: 1024px) { html:not(${big}) & }`]);
    },
  ],
};

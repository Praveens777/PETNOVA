export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        cream: '#FFF8EC',
        sand: '#F6E9D2',
        nova: { DEFAULT: '#F97316', dark: '#C2570C', gold: '#E8A317' },
        cocoa: { DEFAULT: '#3E2723', soft: '#6D4C41' },
      },
      fontFamily: {
        display: ['"Fraunces"', 'Georgia', 'serif'],
        sans: ['"DM Sans"', 'system-ui', 'sans-serif'],
      },
      borderRadius: { '3xl': '1.75rem' },
      boxShadow: { card: '0 8px 30px rgba(62,39,35,0.08)' },
    },
  },
  plugins: [],
};

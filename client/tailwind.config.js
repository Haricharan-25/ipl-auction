/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Rajdhani', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace']
      },
      animation: {
        'pulse-fast': 'pulse 0.8s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'slam': 'slam 0.35s cubic-bezier(0.22, 1, 0.36, 1) forwards',
        'bid-pop': 'bidPop 0.28s cubic-bezier(0.34, 1.56, 0.64, 1)'
      },
      keyframes: {
        slam: {
          '0%': { transform: 'scale(1.6) rotate(-8deg)', opacity: '0' },
          '70%': { transform: 'scale(0.95) rotate(-3deg)', opacity: '1' },
          '100%': { transform: 'scale(1) rotate(-3deg)', opacity: '1' }
        },
        bidPop: {
          '0%': { transform: 'scale(0.92)' },
          '50%': { transform: 'scale(1.06)' },
          '100%': { transform: 'scale(1)' }
        }
      }
    }
  },
  plugins: []
};

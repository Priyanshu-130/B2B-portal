/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          black: '#0F0F0F',
          dark: '#1A1A1A',
          gray: '#2A2A2A',
          lightgray: '#3A3A3A',
        },
        accent: {
          gold: '#F4B400',
          deepgold: '#D89C00',
          lightgold: '#FFD54F',
        },
        text: {
          primary: '#FFFFFF',
          secondary: '#BDBDBD',
          muted: '#757575',
        },
        status: {
          success: '#4CAF50',
          warning: '#FF9800',
          error: '#F44336',
          info: '#2196F3',
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        'card': '0 4px 20px rgba(0, 0, 0, 0.3)',
        'glow': '0 0 20px rgba(244, 180, 0, 0.15)',
        'glow-lg': '0 0 40px rgba(244, 180, 0, 0.2)',
      }
    },
  },
  plugins: [],
}

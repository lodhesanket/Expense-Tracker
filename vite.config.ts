// vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],

  build: {
    // Skip the CSS minify step, which is the part that needs the missing native file
    cssMinify: false,
  },
});
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        // Tesseract appends the language filename to its configured directory.
        assetFileNames: (asset) => asset.names.includes("por.traineddata.gz")
          ? "assets/[name][extname]"
          : "assets/[name]-[hash][extname]",
      },
    },
  },
})

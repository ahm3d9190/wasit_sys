import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const pdfjsCmaps = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist/cmaps');
          const pdfjsFonts = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist/standard_fonts');
          if (fs.existsSync(distDir) && fs.existsSync(pdfjsCmaps)) {
            fs.cpSync(pdfjsCmaps, path.resolve(distDir, 'pdfjs/cmaps'), {recursive: true, force: true});
          }
          if (fs.existsSync(distDir) && fs.existsSync(pdfjsFonts)) {
            fs.cpSync(pdfjsFonts, path.resolve(distDir, 'pdfjs/standard_fonts'), {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      sourcemap: false,
      minify: 'esbuild' as const,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 1000,
      rolldownOptions: {
        output: {
          entryFileNames: 'assets/[hash].js',
          chunkFileNames: 'assets/[hash].js',
          assetFileNames: 'assets/[hash][extname]',
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 40,
              },
              {
                name: 'vendor-pdfjs',
                test: /node_modules[\\/](pdfjs-dist|unpdf)[\\/]/,
                priority: 35,
              },
              {
                name: 'vendor-jspdf',
                test: /node_modules[\\/]jspdf[\\/]/,
                priority: 35,
              },
              {
                name: 'vendor-exceljs',
                test: /node_modules[\\/]exceljs[\\/]/,
                priority: 35,
              },
              {
                name: 'vendor-xlsx',
                test: /node_modules[\\/]xlsx[\\/]/,
                priority: 35,
              },
              {
                name: 'vendor-mammoth',
                test: /node_modules[\\/](mammoth|jszip)[\\/]/,
                priority: 30,
              },
              {
                name: 'vendor-ui',
                test: /node_modules[\\/](lucide-react|motion|framer-motion|html-to-image|html2canvas|qrcode|dompurify)[\\/]/,
                priority: 20,
              },
            ],
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

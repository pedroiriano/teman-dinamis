import { defineConfig } from 'vite';

// Pisahkan vendor React agar browser menyimpan runtime inti secara immutable,
// sementara rute publik (/f/, /result/, /verify/) dan modul berat ruang kerja dimuat sesuai kebutuhan via React.lazy.
export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/scheduler/')) {
            return 'react-vendor';
          }
          if (id.includes('node_modules/qrcode-generator')) {
            return 'qrcode';
          }
          return undefined;
        },
      },
    },
  },
});

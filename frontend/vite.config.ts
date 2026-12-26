import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({base:'./',plugins:[react()],build:{outDir:'../dashboard/react',emptyOutDir:true,rollupOptions:{output:{manualChunks:{motion:['motion/react'],flow:['@xyflow/react']}}}},server:{proxy:{'/api':'http://127.0.0.1:8000','/sample.json':'http://127.0.0.1:8000','/theatre-fonts.css':'http://127.0.0.1:8000'}}})

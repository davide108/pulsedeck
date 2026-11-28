import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'src/shared')
      }
    },
    build: {
      minify: true,
      externalizeDeps: true,
      rolldownOptions: {
        external: ['better-sqlite3', 'music-metadata', 'chokidar']
      }
    }
  },
  preload: {
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'src/shared')
      }
    },
    build: {
      minify: true,
      externalizeDeps: true,
      rolldownOptions: {
        external: ['better-sqlite3', 'music-metadata', 'chokidar']
      }
    }
  },
  renderer: {
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': resolve(__dirname, 'src/renderer/src'),
        '@shared': resolve(__dirname, 'src/shared')
      }
    },
    build: {
      minify: true,
      cssMinify: true,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'react-vendor',
                test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 20
              }
            ]
          }
        }
      }
    },
    plugins: [react()]
  }
})

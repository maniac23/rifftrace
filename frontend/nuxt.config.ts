import tailwindcss from '@tailwindcss/vite'
import { THEME_STORAGE_KEY, THEMES } from './app/lib/constants'

const themeBootScript = `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(t===${JSON.stringify(THEMES.LIGHT)}||t===${JSON.stringify(THEMES.DARK)}){document.documentElement.setAttribute('data-theme',t)}}catch(e){}})()`

export default defineNuxtConfig({
  compatibilityDate: '2026-12-16',
  ssr: false,
  devtools: { enabled: false },
  modules: ['@pinia/nuxt', '@nuxt/eslint'],
  components: [{ path: '~/components', pathPrefix: false }],
  css: ['~/assets/css/main.css'],
  runtimeConfig: {
    public: {
      apiBase: 'http://127.0.0.1:8000',
    },
  },
  app: {
    head: {
      title: 'RiffTrace — Guitar Transcription',
      htmlAttrs: { lang: 'en' },
      script: [
        {
          key: 'rt-theme-boot',
          innerHTML: themeBootScript,
        },
      ],
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'color-scheme', content: 'dark light' },
      ],
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
  typescript: {
    strict: true,
    typeCheck: false,
  },
})

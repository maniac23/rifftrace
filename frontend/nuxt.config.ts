import tailwindcss from '@tailwindcss/vite'
import { THEME_STORAGE_KEY, THEMES } from './app/lib/constants'

const themeBootScript = `(function(){var t=${JSON.stringify(THEMES.LIGHT)};try{var s=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(s===${JSON.stringify(THEMES.LIGHT)}||s===${JSON.stringify(THEMES.DARK)}){t=s}}catch(e){}document.documentElement.setAttribute('data-theme',t)})()`

export default defineNuxtConfig({
  compatibilityDate: '2026-12-16',
  ssr: false,
  devtools: { enabled: false },
  modules: ['@pinia/nuxt', '@nuxt/eslint'],
  components: [{ path: '~/components', pathPrefix: false }],
  css: ['~/assets/css/main.css'],
  runtimeConfig: {
    public: {
      apiBase: '',
    },
  },
  app: {
    head: {
      title: 'RiffTrace — Guitar Practice',
      htmlAttrs: { lang: 'en' },
      script: [
        {
          key: 'rt-theme-boot',
          innerHTML: themeBootScript,
        },
      ],
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'color-scheme', content: 'light dark' },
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

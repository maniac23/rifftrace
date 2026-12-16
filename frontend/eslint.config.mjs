import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  {
    rules: {
      'vue/multi-word-component-names': ['error', { ignores: ['Icon', 'Button', 'Tooltip'] }],
    },
  },
  {
    ignores: ['.nuxt/**', '.output/**', 'node_modules/**', 'test-results/**', 'playwright-report/**'],
  },
)

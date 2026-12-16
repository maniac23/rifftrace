import ts from 'typescript'
import withNuxt from './.nuxt/eslint.config.mjs'

const BOOLEAN_NAME_PATTERN = /^(is|has|can|should)[A-Z]/
const BOOLEAN_WRAPPER_TYPES = new Set(['Ref', 'ComputedRef', 'ShallowRef', 'WritableComputedRef'])

function isBooleanType(type, checker, visited = new Set()) {
  if (visited.has(type)) return false
  visited.add(type)

  const valueType = checker.getNonNullableType(type)
  if ((valueType.flags & ts.TypeFlags.BooleanLike) !== 0) return true

  if (valueType.isUnion()) {
    const members = valueType.types.filter(
      (member) => (member.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) === 0,
    )
    return members.length > 0 && members.every((member) => isBooleanType(member, checker, visited))
  }

  if (valueType.isIntersection()) {
    return valueType.types.some((member) => isBooleanType(member, checker, visited))
  }

  if ((valueType.flags & ts.TypeFlags.Object) !== 0) {
    const symbol = valueType.getSymbol()
    if (symbol && BOOLEAN_WRAPPER_TYPES.has(symbol.getName())) {
      if ((valueType.objectFlags & ts.ObjectFlags.Reference) === 0) return false
      const [wrapped] = checker.getTypeArguments(valueType)
      return wrapped ? isBooleanType(wrapped, checker, visited) : false
    }
  }

  return false
}

const booleanNamePrefix = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Require boolean local names to start with is/has/can/should.' },
    messages: {
      prefix: 'Boolean `{{name}}` must start with is, has, can, or should.',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices
    if (!services?.program) return {}
    const checker = services.program.getTypeChecker()

    return {
      VariableDeclarator(node) {
        if (node.id.type !== 'Identifier' || !node.init) return
        const name = node.id.name
        if (BOOLEAN_NAME_PATTERN.test(name)) return
        if (!isBooleanType(services.getTypeAtLocation(node.id), checker)) return
        context.report({ node: node.id, messageId: 'prefix', data: { name } })
      },
    }
  },
}

export default withNuxt(
  {
    files: ['app/**/*.{ts,vue}'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      local: { rules: { 'boolean-name-prefix': booleanNamePrefix } },
    },
    rules: {
      'local/boolean-name-prefix': 'error',
    },
  },
  {
    rules: {
      'vue/multi-word-component-names': ['error', { ignores: ['Icon', 'Button', 'Tooltip'] }],
    },
  },
  {
    ignores: ['.nuxt/**', '.output/**', 'node_modules/**', 'test-results/**', 'playwright-report/**'],
  },
)

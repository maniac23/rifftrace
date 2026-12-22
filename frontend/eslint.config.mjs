import ts from 'typescript'
import withNuxt from './.nuxt/eslint.config.mjs'

const BOOLEAN_NAME_PATTERN = /^(is|has|can|should)[A-Z]/
const BOOLEAN_WRAPPER_TYPES = new Set(['Ref', 'ComputedRef', 'ShallowRef', 'WritableComputedRef'])
const BOOLEAN_NAME_EXCEPTIONS = new Set([
  'disabled',
  'loading',
  'active',
  'pressed',
  'compact',
  'dismissible',
  'metaKey',
  'ctrlKey',
  'altKey',
  'shiftKey',
  'defaultPrevented',
  'ok',
  'locked',
  'exclusiveMin',
])
const UPPER_SNAKE_NAME_PATTERN = /^[A-Z][A-Z0-9_]*$/
const MAGIC_NUMBER_IGNORED = new Set([-1, 0, 1])
const RELATIONAL_OPERATORS = new Set(['<', '<=', '>', '>='])
const FUNCTION_BOUNDARY_TYPES = new Set([
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
  'Program',
])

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
    docs: {
      description:
        'Require boolean locals, properties, and parameters to start with is/has/can/should.',
    },
    messages: {
      prefix: 'Boolean `{{name}}` must start with is, has, can, or should.',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices
    if (!services?.program) return {}
    const checker = services.program.getTypeChecker()

    function reportIfMissingPrefix(node, name) {
      if (!name || BOOLEAN_NAME_PATTERN.test(name) || BOOLEAN_NAME_EXCEPTIONS.has(name)) return
      if (!isBooleanType(services.getTypeAtLocation(node), checker)) return
      context.report({ node, messageId: 'prefix', data: { name } })
    }

    function checkParameters(node) {
      for (const param of node.params) {
        if (param.type === 'Identifier') {
          reportIfMissingPrefix(param, param.name)
        } else if (param.type === 'AssignmentPattern' && param.left.type === 'Identifier') {
          reportIfMissingPrefix(param.left, param.left.name)
        }
      }
    }

    return {
      VariableDeclarator(node) {
        if (node.id.type !== 'Identifier' || !node.init) return
        reportIfMissingPrefix(node.id, node.id.name)
      },
      TSPropertySignature(node) {
        if (node.computed || node.key.type !== 'Identifier') return
        reportIfMissingPrefix(node, node.key.name)
      },
      FunctionDeclaration: checkParameters,
      FunctionExpression: checkParameters,
      ArrowFunctionExpression: checkParameters,
    }
  },
}

function isInsideUpperSnakeConstant(node) {
  let current = node
  while (current.parent) {
    const parent = current.parent
    if (FUNCTION_BOUNDARY_TYPES.has(parent.type)) return false
    if (parent.type === 'VariableDeclarator') {
      return (
        parent.init === current &&
        parent.id.type === 'Identifier' &&
        UPPER_SNAKE_NAME_PATTERN.test(parent.id.name)
      )
    }
    current = parent
  }
  return false
}

const noMagicNumbers = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Require named constants for inline numeric literals in executable expressions.',
    },
    messages: {
      number: 'Unexpected magic number {{value}}. Use a named constant.',
    },
    schema: [],
  },
  create(context) {
    return {
      Literal(node) {
        if (typeof node.value !== 'number') return
        const parent = node.parent
        if (parent?.type === 'TSLiteralType') return
        const isRelational =
          parent?.type === 'BinaryExpression' && RELATIONAL_OPERATORS.has(parent.operator)
        const isIgnoredSentinel = MAGIC_NUMBER_IGNORED.has(node.value)
        if (isIgnoredSentinel && !(node.value === 1 && isRelational)) return
        if (isInsideUpperSnakeConstant(node)) return
        context.report({
          node,
          messageId: 'number',
          data: { value: String(node.value) },
        })
      },
    }
  },
}

const ICON_SIZE_CLASS_PATTERN =
  /(?:^|[\s'"`])(?:[a-z0-9-]+:)?(?:h|w|size)-(?:\[[^\]]+\]|[^\s'"`]+)/

function getIconClassAttributes(node) {
  if (node.rawName !== 'Icon') return []

  return node.startTag.attributes.filter((attribute) => {
    if (attribute.key.type === 'VIdentifier') return attribute.key.name === 'class'
    return (
      attribute.key.type === 'VDirectiveKey' &&
      attribute.key.name === 'bind' &&
      attribute.key.argument?.type === 'VIdentifier' &&
      attribute.key.argument.name === 'class'
    )
  })
}

const iconTokenSize = {
  meta: {
    type: 'problem',
    docs: { description: 'Forbid width/height utility classes that override Icon token sizes.' },
    messages: {
      size: 'Use the Icon size prop (16, 20, or 24) instead of overriding its size with classes.',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices
    if (!services?.defineTemplateBodyVisitor) return {}
    return services.defineTemplateBodyVisitor({
      VElement(node) {
        for (const attribute of getIconClassAttributes(node)) {
          if (!ICON_SIZE_CLASS_PATTERN.test(context.sourceCode.getText(attribute))) continue
          context.report({ node: attribute, messageId: 'size' })
        }
      },
    })
  },
}

const RAW_HEX_COLOR_PATTERN = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-fA-F])/g

const noRawPalette = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Forbid raw palette hex colors in active app code in favor of semantic tokens.',
    },
    messages: {
      palette:
        'Raw palette color `{{color}}` is forbidden; use a semantic token from docs/design-system.md.',
    },
    schema: [],
  },
  create(context) {
    const sourceCode = context.sourceCode

    function isInsideComment(index) {
      return sourceCode.getAllComments().some(
        (comment) => comment.range[0] <= index && index <= comment.range[1],
      )
    }

    return {
      Program() {
        const text = sourceCode.text
        RAW_HEX_COLOR_PATTERN.lastIndex = 0
        let match = RAW_HEX_COLOR_PATTERN.exec(text)
        while (match) {
          if (!isInsideComment(match.index)) {
            context.report({
              loc: {
                start: sourceCode.getLocFromIndex(match.index),
                end: sourceCode.getLocFromIndex(match.index + match[0].length),
              },
              messageId: 'palette',
              data: { color: match[0] },
            })
          }
          match = RAW_HEX_COLOR_PATTERN.exec(text)
        }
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
      local: {
        rules: {
          'boolean-name-prefix': booleanNamePrefix,
          'icon-token-size': iconTokenSize,
          'no-magic-numbers': noMagicNumbers,
          'no-raw-palette': noRawPalette,
        },
      },
    },
    rules: {
      'local/boolean-name-prefix': 'error',
      'local/icon-token-size': 'error',
      'local/no-raw-palette': 'error',
    },
  },
  {
    files: [
      'app/components/**/*.vue',
      'app/composables/**/*.ts',
      'app/stores/**/*.ts',
      'app/lib/transport.ts',
      'app/lib/alphatex.ts',
      'app/lib/quantization.ts',
    ],
    rules: {
      'local/no-magic-numbers': 'error',
    },
  },
  {
    files: ['tests/e2e/**/*.spec.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.property.name='poll'] CallExpression[callee.name='scoreMarkup']",
          message:
            'Use expectScoreRefreshed or expectScoreUnchanged from tests/e2e/support.ts instead of polling scoreMarkup directly.',
        },
        {
          selector: "Literal[value='.at-surface']",
          message:
            'Use shared score helpers from tests/e2e/support.ts instead of hard-coding .at-surface.',
        },
        {
          selector: "TemplateElement[value.raw='.at-surface']",
          message:
            'Use shared score helpers from tests/e2e/support.ts instead of hard-coding .at-surface.',
        },
      ],
    },
  },
  {
    rules: {
      'vue/multi-word-component-names': ['error', { ignores: ['Icon', 'Button', 'Tooltip', 'Popover'] }],
    },
  },
  {
    ignores: ['.nuxt/**', '.output/**', 'node_modules/**', 'test-results/**', 'playwright-report/**'],
  },
)

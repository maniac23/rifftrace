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
const ICON_TOKEN_SIZES = new Set(['16', '20', '24'])
const NUMERIC_LITERAL_PATTERN = /\b\d+\b/g

function getIconAttributes(node, name) {
  if (node.rawName !== 'Icon') return []

  return node.startTag.attributes.filter((attribute) => {
    if (attribute.key.type === 'VIdentifier') return attribute.key.name === name
    const directive = attribute.key.name
    return (
      attribute.key.type === 'VDirectiveKey' &&
      (directive === 'bind' || directive?.name === 'bind') &&
      attribute.key.argument?.type === 'VIdentifier' &&
      attribute.key.argument.name === name
    )
  })
}

function checkIconSizeAttribute(context, attribute) {
  const value = attribute.value
  if (!value) return
  if (value.type === 'VLiteral') {
    if (!ICON_TOKEN_SIZES.has(value.value)) {
      context.report({
        node: attribute,
        messageId: 'propSize',
        data: { size: value.value },
      })
    }
    return
  }
  if (value.type !== 'VExpressionContainer' || !value.expression) return
  const numericTokens = context.sourceCode.getText(value.expression).match(NUMERIC_LITERAL_PATTERN) ?? []
  for (const token of numericTokens) {
    if (ICON_TOKEN_SIZES.has(token)) continue
    context.report({ node: attribute, messageId: 'propSize', data: { size: token } })
    break
  }
}

const iconTokenSize = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require Icon size tokens and forbid width/height utility classes that override them.',
    },
    messages: {
      size: 'Use the Icon size prop (16, 20, or 24) instead of overriding its size with classes.',
      propSize: 'Icon size must be one of 16, 20, or 24; got {{size}}.',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices
    if (!services?.defineTemplateBodyVisitor) return {}
    return services.defineTemplateBodyVisitor({
      VElement(node) {
        for (const attribute of getIconAttributes(node, 'class')) {
          if (!ICON_SIZE_CLASS_PATTERN.test(context.sourceCode.getText(attribute))) continue
          context.report({ node: attribute, messageId: 'size' })
        }
        for (const attribute of getIconAttributes(node, 'size')) {
          checkIconSizeAttribute(context, attribute)
        }
      },
    })
  },
}

const POINTER_TARGET_MIN_PX = 24
const TAILWIND_SPACING_PX = 4
const RANGE_INPUT_HEIGHT_PATTERN =
  /\b(?:min-)?h-(?:(\d+(?:\.\d+)?)|\[(\d+(?:\.\d+)?)px\])\b/g

function isBoundClassAttribute(attribute) {
  return attribute.type === 'VAttribute'
    && attribute.value
    && attribute.key.type === 'VDirectiveKey'
    && attribute.key.name?.name === 'bind'
    && attribute.key.argument?.type === 'VIdentifier'
    && attribute.key.argument.name === 'class'
}

function getStaticClassText(node) {
  for (const attribute of node.startTag.attributes) {
    if (attribute.type !== 'VAttribute' || !attribute.value) continue
    if (attribute.key.type === 'VIdentifier' && attribute.key.name === 'class') {
      if (attribute.value.type === 'VLiteral') return attribute.value.value
    }
    if (
      isBoundClassAttribute(attribute)
      && attribute.value.type === 'VExpressionContainer'
      && attribute.value.expression?.type === 'Literal'
      && typeof attribute.value.expression.value === 'string'
    ) {
      return attribute.value.expression.value
    }
  }
  return null
}

function hasPointerTargetHeight(classText) {
  let hasTargetHeight = false
  RANGE_INPUT_HEIGHT_PATTERN.lastIndex = 0
  let match = RANGE_INPUT_HEIGHT_PATTERN.exec(classText)
  while (match) {
    const spacing = match[1] ? Number(match[1]) * TAILWIND_SPACING_PX : Number(match[2])
    if (spacing >= POINTER_TARGET_MIN_PX) {
      hasTargetHeight = true
      break
    }
    match = RANGE_INPUT_HEIGHT_PATTERN.exec(classText)
  }
  return hasTargetHeight
}

const pointerTargetSize = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require native range inputs to expose at least a 24px pointer target.',
    },
    messages: {
      target:
        'Range inputs must have a pointer target of at least 24px (for example h-6 or min-h-6).',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices
    if (!services?.defineTemplateBodyVisitor) return {}
    return services.defineTemplateBodyVisitor({
      VElement(node) {
        if (node.rawName !== 'input') return
        const isRange = node.startTag.attributes.some(
          (attribute) =>
            attribute.type === 'VAttribute'
            && attribute.key.type === 'VIdentifier'
            && attribute.key.name === 'type'
            && attribute.value?.type === 'VLiteral'
            && attribute.value.value === 'range',
        )
        if (!isRange) return
        const classText = getStaticClassText(node)
        if (classText && hasPointerTargetHeight(classText)) return
        context.report({ node, messageId: 'target' })
      },
    })
  },
}

const RAW_HEX_COLOR_PATTERN = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-fA-F])/g
const FOCUS_OUTLINE_SUPPRESSION_PATTERN =
  /(?:^|[\s'"`])(?:[a-z0-9-]+:)*focus(?:-visible)?:outline-none\b/g
const PLAIN_OUTLINE_NONE_PATTERN = /(?<![\w:-])outline-none\b/
const INTERACTIVE_TAG_NAMES = new Set(['a', 'button', 'input', 'select', 'textarea'])
const ARBITRARY_TYPE_SIZE_PATTERN =
  /(?:^|[\s'"`])(?:[a-z0-9-]+:)*text-\[(?:length:)?-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em|pt|pc|in|cm|mm|q|ch|ex|vw|vh|vmin|vmax|lh|rlh|%)(?:\/[\d.]+)?\]/g
const FLAG_TOKEN_PATTERN =
  /\b(?:bg|border|text|ring)-flag-(?:low|out|overlap)-(?:base|subtle|text)(?:\/[0-9]+)?\b/g
// Existing Flag markers and semantic alert/destructive controls may use flag
// tokens. New generic status/chrome components must use neutral semantic tokens.
const FLAG_TOKEN_ALLOWED_FILES = new Set([
  'app/components/ErrorBanner.vue',
  'app/components/ProjectImportDialog.vue',
  'app/components/RenameProjectDialog.vue',
  'app/components/StudioSourceAudio.vue',
  'app/components/StudioTransportBar.vue',
  'app/components/base/Button.vue',
  'app/components/base/IconButton.vue',
  'app/components/base/NumberField.vue',
])

function isInsideComment(sourceCode, index) {
  return sourceCode.getAllComments().some(
    (comment) => comment.range[0] <= index && index <= comment.range[1],
  )
}

function isFlagTokenFileAllowed(filename) {
  const normalized = filename.replaceAll('\\', '/')
  return [...FLAG_TOKEN_ALLOWED_FILES].some((allowed) => normalized.endsWith(`/${allowed}`))
}

function getClassAttributeTexts(node, sourceCode) {
  const texts = []
  for (const attribute of node.startTag.attributes) {
    if (attribute.type !== 'VAttribute' || !attribute.value) continue
    if (
      attribute.key.type === 'VIdentifier'
      && attribute.key.name === 'class'
      && attribute.value.type === 'VLiteral'
    ) {
      texts.push({ attribute, text: attribute.value.value })
      continue
    }
    if (
      isBoundClassAttribute(attribute)
      && attribute.value.type === 'VExpressionContainer'
      && attribute.value.expression
    ) {
      texts.push({ attribute, text: sourceCode.getText(attribute.value.expression) })
    }
  }
  return texts
}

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

    return {
      Program() {
        const text = sourceCode.text
        RAW_HEX_COLOR_PATTERN.lastIndex = 0
        let match = RAW_HEX_COLOR_PATTERN.exec(text)
        while (match) {
          if (!isInsideComment(sourceCode, match.index)) {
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

const noFocusOutlineSuppression = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Forbid focus:outline-none utilities and plain outline-none on native interactive elements.',
    },
    messages: {
      suppression:
        'Do not suppress focus outlines; use a visible tokenized focus ring from docs/design-system.md §8.',
    },
    schema: [],
  },
  create(context) {
    const sourceCode = context.sourceCode
    const services = sourceCode.parserServices
    const scriptVisitors = {
      Program() {
        const text = sourceCode.text
        FOCUS_OUTLINE_SUPPRESSION_PATTERN.lastIndex = 0
        let match = FOCUS_OUTLINE_SUPPRESSION_PATTERN.exec(text)
        while (match) {
          const value = match[0].trimStart()
          const start = match.index + (match[0].length - value.length)
          if (!isInsideComment(sourceCode, start)) {
            context.report({
              loc: {
                start: sourceCode.getLocFromIndex(start),
                end: sourceCode.getLocFromIndex(start + value.length),
              },
              messageId: 'suppression',
            })
          }
          match = FOCUS_OUTLINE_SUPPRESSION_PATTERN.exec(text)
        }
      },
    }
    if (!services?.defineTemplateBodyVisitor) return scriptVisitors
    return services.defineTemplateBodyVisitor(
      {
        VElement(node) {
          if (!INTERACTIVE_TAG_NAMES.has(node.rawName)) return
          for (const { attribute, text } of getClassAttributeTexts(node, sourceCode)) {
            if (!PLAIN_OUTLINE_NONE_PATTERN.test(text)) continue
            context.report({ node: attribute, messageId: 'suppression' })
          }
        },
      },
      scriptVisitors,
    )
  },
}

const noArbitraryTypeSize = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Forbid arbitrary font-size utilities in favor of type-scale tokens.',
    },
    messages: {
      size: 'Arbitrary font size `{{size}}` is forbidden; use a type-scale token (text-micro, text-small, text-helper, text-ui, text-body, text-title, or text-display).',
    },
    schema: [],
  },
  create(context) {
    const sourceCode = context.sourceCode
    return {
      Program() {
        const text = sourceCode.text
        ARBITRARY_TYPE_SIZE_PATTERN.lastIndex = 0
        let match = ARBITRARY_TYPE_SIZE_PATTERN.exec(text)
        while (match) {
          const value = match[0].trimStart()
          const start = match.index + (match[0].length - value.length)
          if (!isInsideComment(sourceCode, start)) {
            context.report({
              loc: {
                start: sourceCode.getLocFromIndex(start),
                end: sourceCode.getLocFromIndex(start + value.length),
              },
              messageId: 'size',
              data: { size: value },
            })
          }
          match = ARBITRARY_TYPE_SIZE_PATTERN.exec(text)
        }
      },
    }
  },
}

const noFlagTokenMisuse = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Reserve flag color tokens for Flag markers and semantic alert/destructive controls.',
    },
    messages: {
      token:
        'Reserved flag token `{{token}}`; use neutral semantic tokens or ErrorBanner unless this is a Flag or semantic alert component (docs/design-system.md §10).',
    },
    schema: [],
  },
  create(context) {
    if (isFlagTokenFileAllowed(context.filename)) return {}
    const sourceCode = context.sourceCode
    return {
      Program() {
        const text = sourceCode.text
        FLAG_TOKEN_PATTERN.lastIndex = 0
        let match = FLAG_TOKEN_PATTERN.exec(text)
        while (match) {
          if (!isInsideComment(sourceCode, match.index)) {
            context.report({
              loc: {
                start: sourceCode.getLocFromIndex(match.index),
                end: sourceCode.getLocFromIndex(match.index + match[0].length),
              },
              messageId: 'token',
              data: { token: match[0] },
            })
          }
          match = FLAG_TOKEN_PATTERN.exec(text)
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
          'no-arbitrary-type-size': noArbitraryTypeSize,
          'no-flag-token-misuse': noFlagTokenMisuse,
          'no-focus-outline-suppression': noFocusOutlineSuppression,
          'no-magic-numbers': noMagicNumbers,
          'no-raw-palette': noRawPalette,
          'pointer-target-size': pointerTargetSize,
        },
      },
    },
    rules: {
      'local/boolean-name-prefix': 'error',
      'local/icon-token-size': 'error',
      'local/no-arbitrary-type-size': 'error',
      'local/no-flag-token-misuse': 'error',
      'local/no-focus-outline-suppression': 'error',
      'local/no-raw-palette': 'error',
      'local/pointer-target-size': 'error',
    },
  },
  {
    files: [
      'app/components/**/*.vue',
      'app/composables/**/*.ts',
      'app/stores/**/*.ts',
      'app/lib/practice-transport.ts',
      'app/lib/practice-loop.ts',
      'app/lib/loop-source-time.ts',
      'app/lib/practice-score.ts',
      'app/lib/studio-timeline.ts',
      'app/lib/sync-alignment.ts',
      'app/lib/audio/**/*.ts',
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

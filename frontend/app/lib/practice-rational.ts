import type { PracticeRational } from '~/lib/practice-schemas'

function gcd(left: number, right: number): number {
  let a = Math.abs(left)
  let b = Math.abs(right)
  while (b !== 0) {
    const remainder = a % b
    a = b
    b = remainder
  }
  return a || 1
}

export function reduceRational(value: PracticeRational): PracticeRational {
  if (!Number.isInteger(value.numerator) || !Number.isInteger(value.denominator)) {
    return { numerator: value.numerator, denominator: value.denominator }
  }
  if (value.denominator === 0) return { numerator: value.numerator, denominator: 0 }
  const sign = value.denominator < 0 ? -1 : 1
  const numerator = value.numerator * sign
  const denominator = Math.abs(value.denominator)
  const divisor = gcd(numerator, denominator)
  const reduced = { numerator: numerator / divisor, denominator: denominator / divisor }
  return reduced.numerator === 0 ? { numerator: 0, denominator: 1 } : reduced
}

export function rational(numerator: number, denominator = 1): PracticeRational {
  return reduceRational({ numerator, denominator })
}

export function cloneRational(value: PracticeRational): PracticeRational {
  return { numerator: value.numerator, denominator: value.denominator }
}

export function addRationals(left: PracticeRational, right: PracticeRational): PracticeRational {
  return reduceRational({
    numerator: left.numerator * right.denominator + right.numerator * left.denominator,
    denominator: left.denominator * right.denominator,
  })
}

export function subtractRationals(
  left: PracticeRational,
  right: PracticeRational,
): PracticeRational {
  return reduceRational({
    numerator: left.numerator * right.denominator - right.numerator * left.denominator,
    denominator: left.denominator * right.denominator,
  })
}

export function multiplyRationals(
  left: PracticeRational,
  right: PracticeRational,
): PracticeRational {
  return reduceRational({
    numerator: left.numerator * right.numerator,
    denominator: left.denominator * right.denominator,
  })
}

export function divideRationals(
  left: PracticeRational,
  right: PracticeRational,
): PracticeRational {
  return reduceRational({
    numerator: left.numerator * right.denominator,
    denominator: left.denominator * right.numerator,
  })
}

export function compareRationals(left: PracticeRational, right: PracticeRational): number {
  const leftValue = left.numerator * right.denominator
  const rightValue = right.numerator * left.denominator
  if (leftValue > rightValue) return 1
  if (leftValue < rightValue) return -1
  return 0
}

export function rationalToNumber(value: PracticeRational): number {
  return value.numerator / value.denominator
}

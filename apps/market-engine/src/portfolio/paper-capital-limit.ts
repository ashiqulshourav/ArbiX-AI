import { Decimal } from "decimal.js";

const HARD_MAXIMUM_CAPITAL_LIMIT = "50";
export const expandedResearchCapital = { wallet: "100", ceiling: "200", contribution: "80" } as const;

function parseDecimal(value: string, name: string): Decimal {
  const literal = typeof value === "string" ? value.trim() : "";
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:e[+-]?\d+)?$/i.exec(literal);
  if (!match) throw new Error(`Invalid ${name}.`);
  const decimal = new Decimal(literal);
  if (!decimal.isFinite() || (decimal.isZero() && /[1-9]/.test(match[1]!))) {
    throw new Error(`Invalid ${name}.`);
  }
  return decimal;
}

function parsePositive(value: string, name: string): Decimal {
  const decimal = parseDecimal(value, name);
  if (decimal.lte(0)) throw new Error(`${name} must be greater than zero.`);
  return decimal;
}

export function validateMaximumSafetyCapitalLimit(value: string): Decimal {
  const maximum = parsePositive(value, "maximumSafetyCapitalLimit");
  if (maximum.gt(HARD_MAXIMUM_CAPITAL_LIMIT)) {
    throw new Error(`Maximum safety capital limit cannot exceed the USD ${HARD_MAXIMUM_CAPITAL_LIMIT} hard maximum.`);
  }
  return maximum;
}

/** Only the explicitly isolated expanded simulation may call this validator. */
export function validatePaperResearchCapital(value: string): Decimal {
  const amount = parsePositive(value, "expanded paper capital");
  if (amount.gt(expandedResearchCapital.ceiling)) throw new Error("Expanded research capital exceeds 200 USDT.");
  return amount;
}

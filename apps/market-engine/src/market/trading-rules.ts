import { Decimal } from "decimal.js";
import type { SpotMarket } from "./market-discovery.js";

export type RuleStatus = "passed" | "failed" | "unavailable";

export interface RuleCheck {
  rule: string;
  status: RuleStatus;
  message: string;
}

export interface TradingRuleValidation {
  valid: boolean;
  complete: boolean;
  notional: string | null;
  checks: RuleCheck[];
  errors: string[];
}

export function validateTradingRules(
  market: SpotMarket,
  price: string,
  quantity: string,
): TradingRuleValidation {
  const checks: RuleCheck[] = [];

  const addCheck = (rule: string, status: RuleStatus, message: string) => {
    checks.push({ rule, status, message });
  };

  let priceDecimal: Decimal;
  let quantityDecimal: Decimal;

  try {
    priceDecimal = new Decimal(price);
    quantityDecimal = new Decimal(quantity);
  } catch {
    addCheck("input", "failed", "Invalid price or quantity.");
    return {
      valid: false,
      complete: false,
      notional: null,
      checks,
      errors: ["Invalid price or quantity."],
    };
  }

  if (!priceDecimal.isFinite() || priceDecimal.lte(0)) {
    addCheck("price", "failed", "Price must be greater than zero.");
  }

  if (!quantityDecimal.isFinite() || quantityDecimal.lte(0)) {
    addCheck("quantity", "failed", "Quantity must be greater than zero.");
  }

  if (checks.some((check) => check.status === "failed")) {
    return {
      valid: false,
      complete: false,
      notional: null,
      checks,
      errors: checks
        .filter((check) => check.status === "failed")
        .map((check) => check.message),
    };
  }

  const notional = priceDecimal.mul(quantityDecimal);

  // 1. Price tick size
  if (market.priceTickSize) {
    const tickSize = new Decimal(market.priceTickSize);

    if (!tickSize.isFinite() || tickSize.lte(0)) {
      addCheck("priceTickSize", "failed", "Invalid price tick size.");
    } else if (priceDecimal.mod(tickSize).isZero()) {
      addCheck("priceTickSize", "passed", "Price matches tick size.");
    } else {
      addCheck(
        "priceTickSize",
        "failed",
        `Price must be a multiple of ${market.priceTickSize}.`,
      );
    }
  } else {
    addCheck(
      "priceTickSize",
      "unavailable",
      "Price tick size is not available.",
    );
  }

  // 2. Quantity step size
  if (market.quantityStepSize) {
    const stepSize = new Decimal(market.quantityStepSize);

    if (!stepSize.isFinite() || stepSize.lte(0)) {
      addCheck("quantityStepSize", "failed", "Invalid quantity step size.");
    } else if (quantityDecimal.mod(stepSize).isZero()) {
      addCheck("quantityStepSize", "passed", "Quantity matches step size.");
    } else {
      addCheck(
        "quantityStepSize",
        "failed",
        `Quantity must be a multiple of ${market.quantityStepSize}.`,
      );
    }
  } else {
    addCheck(
      "quantityStepSize",
      "unavailable",
      "Quantity step size is not available.",
    );
  }

  // 3. Minimum quantity
  if (market.minQuantity) {
    const minQuantity = new Decimal(market.minQuantity);

    if (!minQuantity.isFinite() || !minQuantity.isPositive()) {
      addCheck("minQuantity", "failed", "Invalid minimum quantity.");
    } else if (quantityDecimal.greaterThanOrEqualTo(minQuantity)) {
      addCheck("minQuantity", "passed", "Minimum quantity satisfied.");
    } else {
      addCheck(
        "minQuantity",
        "failed",
        `Quantity must be at least ${market.minQuantity}.`,
      );
    }
  } else {
    addCheck(
      "minQuantity",
      "unavailable",
      "Minimum quantity is not available.",
    );
  }

  // 4. Minimum notional
  if (market.minNotional) {
    const minNotional = new Decimal(market.minNotional);

    if (!minNotional.isFinite() || !minNotional.isPositive()) {
      addCheck("minNotional", "failed", "Invalid minimum notional.");
    } else if (notional.greaterThanOrEqualTo(minNotional)) {
      addCheck("minNotional", "passed", "Minimum notional satisfied.");
    } else {
      addCheck(
        "minNotional",
        "failed",
        `Order value must be at least ${market.minNotional} ${market.quoteAsset}.`,
      );
    }
  } else {
    addCheck(
      "minNotional",
      "unavailable",
      "Minimum notional is not available.",
    );
  }

  const errors = checks
    .filter((check) => check.status === "failed")
    .map((check) => check.message);

  const complete =
    errors.length === 0 &&
    checks.length > 0 &&
    checks.every((check) => check.status === "passed");

  return {
    valid: errors.length === 0,
    complete,
    notional: notional.toString(),
    checks,
    errors,
  };
}

export interface MarketOrderRuleValidation {
  valid: boolean;
  complete: boolean;
  notional: string;
  checks: RuleCheck[];
  errors: string[];
}

export function validateMarketOrderRules(
  market: SpotMarket,
  quantity: string,
  notional: string,
): MarketOrderRuleValidation {
  const checks: RuleCheck[] = [];

  const addCheck = (rule: string, status: RuleStatus, message: string) => {
    checks.push({ rule, status, message });
  };

  let quantityDecimal: Decimal;
  let notionalDecimal: Decimal;

  try {
    quantityDecimal = new Decimal(quantity);
    notionalDecimal = new Decimal(notional);
  } catch {
    addCheck("input", "failed", "Invalid quantity or notional.");

    return {
      valid: false,
      complete: false,
      notional: "0",
      checks,
      errors: ["Invalid quantity or notional."],
    };
  }

  if (
    !quantityDecimal.isFinite() ||
    quantityDecimal.lte(0) ||
    !notionalDecimal.isFinite() ||
    notionalDecimal.lte(0)
  ) {
    addCheck("input", "failed", "Quantity and notional must be positive.");

    return {
      valid: false,
      complete: false,
      notional: notionalDecimal.isFinite() ? notionalDecimal.toString() : "0",
      checks,
      errors: ["Quantity and notional must be positive."],
    };
  }

  // 1. Quantity step size
  if (market.quantityStepSize) {
    try {
      const stepSize = new Decimal(market.quantityStepSize);

      if (!stepSize.isFinite() || stepSize.lte(0)) {
        addCheck("quantityStepSize", "failed", "Invalid quantity step size.");
      } else if (quantityDecimal.mod(stepSize).isZero()) {
        addCheck("quantityStepSize", "passed", "Quantity matches step size.");
      } else {
        addCheck(
          "quantityStepSize",
          "failed",
          `Quantity must be a multiple of ${market.quantityStepSize}.`,
        );
      }
    } catch {
      addCheck("quantityStepSize", "failed", "Invalid quantity step size.");
    }
  } else {
    addCheck(
      "quantityStepSize",
      "unavailable",
      "Quantity step size is not available.",
    );
  }

  // 2. Minimum quantity
  if (market.minQuantity) {
    try {
      const minQuantity = new Decimal(market.minQuantity);

      if (!minQuantity.isFinite() || minQuantity.lte(0)) {
        addCheck("minQuantity", "failed", "Invalid minimum quantity.");
      } else if (quantityDecimal.gte(minQuantity)) {
        addCheck("minQuantity", "passed", "Minimum quantity satisfied.");
      } else {
        addCheck(
          "minQuantity",
          "failed",
          `Quantity must be at least ${market.minQuantity}.`,
        );
      }
    } catch {
      addCheck("minQuantity", "failed", "Invalid minimum quantity.");
    }
  } else {
    addCheck(
      "minQuantity",
      "unavailable",
      "Minimum quantity is not available.",
    );
  }

  // 3. Minimum notional
  if (market.minNotional) {
    try {
      const minNotional = new Decimal(market.minNotional);

      if (!minNotional.isFinite() || minNotional.lte(0)) {
        addCheck("minNotional", "failed", "Invalid minimum notional.");
      } else if (notionalDecimal.gte(minNotional)) {
        addCheck("minNotional", "passed", "Minimum notional satisfied.");
      } else {
        addCheck(
          "minNotional",
          "failed",
          `Order value must be at least ${market.minNotional} ${market.quoteAsset}.`,
        );
      }
    } catch {
      addCheck("minNotional", "failed", "Invalid minimum notional.");
    }
  } else {
    addCheck(
      "minNotional",
      "unavailable",
      "Minimum notional is not available.",
    );
  }

  const errors = checks
    .filter((check) => check.status === "failed")
    .map((check) => check.message);

  return {
    valid: errors.length === 0,
    complete:
      errors.length === 0 && checks.every((check) => check.status === "passed"),
    notional: notionalDecimal.toString(),
    checks,
    errors,
  };
}

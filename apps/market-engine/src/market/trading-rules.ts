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
  let priceDecimal: Decimal;
  let quantityDecimal: Decimal;
  try {
    priceDecimal = new Decimal(price);
    quantityDecimal = new Decimal(quantity);
  } catch {
    return {
      valid: false,
      complete: false,
      notional: null,
      checks: [{ rule: "input", status: "failed", message: "Invalid price or quantity." }],
      errors: ["Invalid price or quantity."],
    };
  }
  if (!priceDecimal.isFinite() || priceDecimal.lte(0) ||
      !quantityDecimal.isFinite() || quantityDecimal.lte(0)) {
    const checks: RuleCheck[] = [];
    if (!priceDecimal.isFinite() || priceDecimal.lte(0)) {
      checks.push({ rule: "price", status: "failed", message: "Price must be greater than zero." });
    }
    if (!quantityDecimal.isFinite() || quantityDecimal.lte(0)) {
      checks.push({ rule: "quantity", status: "failed", message: "Quantity must be greater than zero." });
    }
    return {
      valid: false,
      complete: false,
      notional: null,
      checks,
      errors: checks.map(({ message }) => message),
    };
  }

  const notional = priceDecimal.mul(quantityDecimal);
  const validation = validateMarketOrderRules(
    market,
    quantityDecimal.toString(),
    notional.toString(),
    [priceDecimal.toString()],
  );
  return { ...validation, notional: notional.toString() };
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
  orderPrices: readonly string[] = [],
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

  // Market-order snapshots contain executable prices rather than one limit price.
  if (market.priceTickSize && orderPrices.length > 0) {
    try {
      const tickSize = new Decimal(market.priceTickSize);
      if (!tickSize.isFinite() || tickSize.lte(0)) {
        addCheck("priceTickSize", "failed", "Invalid price tick size.");
      } else {
        const prices = orderPrices.map((price) => new Decimal(price));
        if (prices.some((price) => !price.isFinite() || price.lte(0))) {
          addCheck("priceTickSize", "failed", "Invalid order-book price.");
        } else if (prices.every((price) => price.mod(tickSize).isZero())) {
          addCheck("priceTickSize", "passed", "Order-book prices match tick size.");
        } else {
          addCheck("priceTickSize", "failed", `Order-book prices must be multiples of ${market.priceTickSize}.`);
        }
      }
    } catch {
      addCheck("priceTickSize", "failed", "Invalid price tick size or order-book price.");
    }
  } else {
    addCheck(
      "priceTickSize",
      "unavailable",
      "Price tick size and order-book prices are required.",
    );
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

  if (market.maxQuantity !== undefined) {
    try {
      const maxQuantity = new Decimal(market.maxQuantity);
      if (!maxQuantity.isFinite() || maxQuantity.lte(0)) {
        addCheck("maxQuantity", "failed", "Invalid maximum quantity.");
      } else if (quantityDecimal.lte(maxQuantity)) {
        addCheck("maxQuantity", "passed", "Maximum quantity satisfied.");
      } else {
        addCheck("maxQuantity", "failed", `Quantity must not exceed ${market.maxQuantity}.`);
      }
    } catch {
      addCheck("maxQuantity", "failed", "Invalid maximum quantity.");
    }
  } else {
    addCheck("maxQuantity", "passed", "No market maximum quantity is configured.");
  }

  if (market.marketQuantityStepSize !== undefined) {
    try {
      const stepSize = new Decimal(market.marketQuantityStepSize);
      if (!stepSize.isFinite() || stepSize.lte(0)) {
        addCheck("marketQuantityStepSize", "failed", "Invalid market quantity step size.");
      } else if (quantityDecimal.mod(stepSize).isZero()) {
        addCheck("marketQuantityStepSize", "passed", "Quantity matches market step size.");
      } else {
        addCheck("marketQuantityStepSize", "failed", `Quantity must be a multiple of market step ${market.marketQuantityStepSize}.`);
      }
    } catch {
      addCheck("marketQuantityStepSize", "failed", "Invalid market quantity step size.");
    }
  } else {
    addCheck("marketQuantityStepSize", "passed", "No separate market quantity step is configured.");
  }

  if (market.marketMinQuantity !== undefined) {
    try {
      const minQuantity = new Decimal(market.marketMinQuantity);
      if (!minQuantity.isFinite() || minQuantity.lte(0)) {
        addCheck("marketMinQuantity", "failed", "Invalid market minimum quantity.");
      } else if (quantityDecimal.gte(minQuantity)) {
        addCheck("marketMinQuantity", "passed", "Market minimum quantity satisfied.");
      } else {
        addCheck("marketMinQuantity", "failed", `Quantity must be at least ${market.marketMinQuantity} for a market order.`);
      }
    } catch {
      addCheck("marketMinQuantity", "failed", "Invalid market minimum quantity.");
    }
  } else {
    addCheck("marketMinQuantity", "passed", "No separate market minimum quantity is configured.");
  }

  if (market.marketMaxQuantity !== undefined) {
    try {
      const maxQuantity = new Decimal(market.marketMaxQuantity);
      if (!maxQuantity.isFinite() || maxQuantity.lte(0)) {
        addCheck("marketMaxQuantity", "failed", "Invalid market maximum quantity.");
      } else if (quantityDecimal.lte(maxQuantity)) {
        addCheck("marketMaxQuantity", "passed", "Market maximum quantity satisfied.");
      } else {
        addCheck("marketMaxQuantity", "failed", `Quantity must not exceed ${market.marketMaxQuantity} for a market order.`);
      }
    } catch {
      addCheck("marketMaxQuantity", "failed", "Invalid market maximum quantity.");
    }
  } else {
    addCheck("marketMaxQuantity", "passed", "No separate market maximum quantity is configured.");
  }

  for (const [rule, configuredLimit, comparison] of [
    ["minPrice", market.minPrice, "minimum"],
    ["maxPrice", market.maxPrice, "maximum"],
  ] as const) {
    if (configuredLimit === undefined) {
      addCheck(rule, "passed", `No ${comparison} price is configured.`);
      continue;
    }
    try {
      const limit = new Decimal(configuredLimit);
      const prices = orderPrices.map((price) => new Decimal(price));
      const validLimit = limit.isFinite() && limit.gt(0);
      const withinLimit = validLimit && prices.length > 0 && prices.every((price) =>
        comparison === "minimum" ? price.gte(limit) : price.lte(limit),
      );
      if (!validLimit) {
        addCheck(rule, "failed", `Invalid ${comparison} price.`);
      } else if (withinLimit) {
        addCheck(rule, "passed", `${comparison} price satisfied.`);
      } else {
        addCheck(rule, "failed", `Order-book prices violate the ${comparison} price ${configuredLimit}.`);
      }
    } catch {
      addCheck(rule, "failed", `Invalid ${comparison} price.`);
    }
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

  if (market.maxNotional !== undefined) {
    try {
      const maxNotional = new Decimal(market.maxNotional);
      if (!maxNotional.isFinite() || maxNotional.lte(0)) {
        addCheck("maxNotional", "failed", "Invalid maximum notional.");
      } else if (notionalDecimal.lte(maxNotional)) {
        addCheck("maxNotional", "passed", "Maximum notional satisfied.");
      } else {
        addCheck("maxNotional", "failed", `Order value must not exceed ${market.maxNotional} ${market.quoteAsset}.`);
      }
    } catch {
      addCheck("maxNotional", "failed", "Invalid maximum notional.");
    }
  } else {
    addCheck("maxNotional", "passed", "No market maximum notional is configured.");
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

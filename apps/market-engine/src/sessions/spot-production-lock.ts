// Changing this gate requires a reviewed release. Environment, config and dashboard controls cannot open it.
export const spotProductionOrdersEnabled: boolean = false;
export const spotProductionReference = "vault:binance-production/spot";
export const spotProductionLockReason = "Live trading is locked in this build pending profitability and final safety acceptance.";

export function requireSpotProductionOrders(): void {
  if (!spotProductionOrdersEnabled) throw new Error(spotProductionLockReason);
}

> **Historical record.** This document is outside the active Binance-only product. Use its recorded checkpoint for evidence and isolated rollback review. [Archive index](README.md)

# Paper Execution Reliability

## 1. Purpose

The paper execution layer simulates cross-exchange spot arbitrage using virtual exchange balances.

Its primary reliability goals are:

- Prevent partial wallet updates when an execution fails.
- Prevent accidental duplicate execution of the same opportunity.
- Allow retrying an opportunity when execution fails before wallet commitment.
- Apply risk limits consistently.
- Keep execution strictly paper-only.

This system does not place real exchange orders.

## 2. Wallet Transaction Atomicity

The `VirtualWallet` provides synchronous in-memory batch atomicity through `executeBatch()`.

Before committing a batch, the wallet:

1. Validates every requested operation.
2. Checks all required balances.
3. Applies operations to a staged balance state.
4. Commits balances and transaction history only after all operations pass validation.

If validation fails, the original balances and transaction history remain unchanged.

### Important limitations

This atomicity applies only to the current in-memory process.

It does not provide:

- Database transaction durability.
- Atomicity across real exchanges.
- Recovery after process crashes.
- Persistent transaction history.

## 3. Paper Trade Execution Flow

The paper executor performs the following checks before wallet commitment:

1. Validate the opportunity and execution input.
2. Confirm execution is paper-only.
3. Validate exchange and market compatibility.
4. Validate price, quantity, cost, revenue and fee values.
5. Validate market trading rules for both exchanges.
6. Check required virtual wallet balances.
7. Evaluate risk-management rules.
8. Check whether the opportunity was already executed.
9. Execute all wallet operations as one batch.
10. Record successful execution and update risk state.

The wallet batch represents the simulated buy and sell operations across two independently funded exchange wallets.

A buy on one exchange cannot use inventory from another exchange.

## 4. Duplicate Trade Protection

The paper executor maintains an in-memory set of previously executed opportunity fingerprints.

The fingerprint includes:

- Opportunity detection timestamp.
- Trading symbol.
- Buy exchange.
- Sell exchange.
- Quantity.
- Buy cost.
- Sell revenue.
- Buy average price.
- Sell average price.

The fingerprint is recorded only after a successful wallet batch commitment.

This prevents the exact same opportunity from being executed repeatedly while allowing a newly detected opportunity to be considered separately.

### Bounded memory

The duplicate-protection set has a maximum capacity of 1,000 fingerprints.

When the capacity is exceeded, the oldest fingerprint is removed using FIFO eviction.

### Limitations

Duplicate protection is not persistent.

- All fingerprints are lost when the process restarts.
- An old opportunity may become executable again after its fingerprint is evicted.
- This mechanism is not a durable idempotency system.

Persistent duplicate protection will require a database-backed execution record and a durable uniqueness strategy.

## 5. Retry Behavior

An opportunity should remain retryable if execution fails before wallet commitment.

For example:

- Wallet batch validation fails.
- Wallet batch execution throws before committing.
- Required virtual balances are insufficient.

A failed attempt must not permanently mark the opportunity as executed.

After a successful wallet commitment, the opportunity is remembered and cannot be executed again while its fingerprint remains in memory.

## 6. Risk Management Integration

The paper executor integrates with `RiskManager`.

Relevant protections include:

- Maximum trade exposure.
- Maximum daily loss.
- Minimum net profit.
- Maximum consecutive failed executions.
- Configurable cooldown.
- Maximum daily successful trades.

Risk rejection occurs before wallet mutation.

Only successful executions increment the daily trade count and update daily realized paper P&L.

Failed execution attempts can contribute to the consecutive failure counter when execution was attempted but the wallet batch did not commit.

## 7. Current Execution Assumptions

The current paper executor assumes:

- Orders are fully filled.
- Buy and sell quantities match.
- Fees are deducted in the quote asset.
- Fee information is available and can be validated.
- Market trading-rule metadata is complete.

The implementation does not yet simulate:

- Partial fills.
- Exchange-specific fee assets.
- Real exchange order acknowledgements.
- Network failures during live order placement.
- Exchange-side reconciliation.

These are known limitations, not guarantees of real execution behavior.

## 8. Execution Safety

The following safety boundary must remain in place:

- `executionReady` remains `false`.
- No private exchange credentials are required.
- No withdrawal functionality is included.
- No live order placement is implemented.
- Public market data is used for research and paper simulation only.

Paper execution results must never be presented as guaranteed real-world arbitrage profits.

## 9. Future Reliability Improvements

Before considering any live execution architecture, the system would need:

1. Persistent execution records.
2. Database-backed idempotency.
3. Partial-fill-aware execution simulation.
4. Exchange-specific fee-asset accounting.
5. Order acknowledgement and reconciliation models.
6. Recovery handling for process restarts.
7. Stronger observability and audit logging.
8. Legal and compliance review.

These improvements must be independently designed and tested before expanding the system beyond paper trading.

## 10. Capital Allocation Control

The `CapitalAllocationManager` is the single authority for paper capital limits.

- The initial global paper allocation is `$50`.
- Per-exchange allocations are explicit and default to zero when not configured.
- The sum of configured exchange allocations may never exceed the global cap.
- Every new paired cycle reserves against the global, buy-exchange, sell-exchange, wallet-balance and existing risk limits.
- The effective amount is the lowest applicable limit.
- Reservations are checked and updated synchronously to prevent concurrent attempts from bypassing a cap.
- Invalid, missing or non-positive global limits fail safely.

Capital settings are available through the `/capital` API and remain paper-only.

## 11. Master Bot Lifecycle and Graceful Shutdown

The runtime exposes explicit `STOPPED`, `STARTING`, `RUNNING`, `STOPPING`, and `ERROR` states.

STOP requests immediately reject new cycles and stop adapter intake. Already-started paired paper cycles are tracked by both legs. A cycle may finish only when both legs are reconciled as filled. Partial, failed, unknown or residual-exposure cycles remain unresolved and are reported through runtime status.

A configurable shutdown timeout escalates unresolved work to `ERROR`; it never silently discards exposure or forces a normal stopped state. Restart is allowed only after the unresolved state is cleared and safe shutdown is confirmed.

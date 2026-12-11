# Scope and safety

This repository starts with public market data, research, backtesting and paper trading only. It does not contain private exchange credentials, withdrawal support, or live order placement. Do not add those features without first resolving applicable legal and compliance requirements.

Capital controls and master STOP behavior apply only to paper execution. `executionReady` remains `false`, and no live adapter or account-balance integration is enabled. Future read-only account access requires separate explicit user approval after paper-only tests pass.

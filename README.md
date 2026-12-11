# ArbiX AI

Market-data research and paper-trading foundation. This initial scaffold does **not** place live orders.

## Requirements
- Node.js 22 LTS
- pnpm 10+

## Setup (Windows PowerShell)
```powershell
corepack enable
pnpm install
pnpm dev:engine
```

The first milestone is a reliable public market-data pipeline. Exchange adapters will be added and tested incrementally. Do not add exchange API secrets to this project; public market feeds do not require them.

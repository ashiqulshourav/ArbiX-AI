# Historical extract from CENTRAL_APPLICATION_RUNBOOK.md

> **Historical record.** Commands, configuration and results here describe recorded checkpoints. Current operation follows the Binance-only guides. [Archive index](README.md)

## One-time cutover

1. Identify the running listeners in PowerShell:

   ```powershell
   netstat -ano -p tcp | Select-String '127\.0\.0\.1:(5173|5174|5175)\s+.*LISTENING'
   ```

   At the consolidation checkpoint, user account **HP** owned both Node listeners. PID **10160** was the existing 5173 ArbiX launcher and owned the writer marker at `apps/market-engine/data/arbix.sqlite.writer.lock`. PID **16996** was the 5174 Vite `terminal-preview` process. Port 5175 was free. The 5173 status read reported STOPPED, zero active and unresolved executions, and automation disabled. Recheck the PIDs and status before closing anything.
2. In the original 5173 launcher terminal, press **Enter** once the engine is safely STOPPED. Wait for the API and SQLite close confirmation. If an engine is running, use its existing Stop and recovery controls first. Keep an unresolved ledger and its reservations intact if shutdown reports an error.
3. In the original 5174 preview terminal, press **Ctrl+C**. If a later 5175 fixture preview is running, close it the same way in its own terminal. Repeat the listener check and verify that the original launcher released its writer marker. An absent process with an existing marker requires the documented, explicit recovery procedure. [Writer ownership](SAFETY_INVARIANTS.md#writer-ownership)

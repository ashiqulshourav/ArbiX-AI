import WebSocket, { type ClientOptions } from "ws";

export type OpenWebSocket = (url: string, options: ClientOptions) => WebSocket;
export const openWebSocket: OpenWebSocket = (url, options) => new WebSocket(url, options);

export interface WebSocketShutdownTarget {
  readonly label: string;
  readonly socket: WebSocket;
}

const GRACEFUL_CLOSE_TIMEOUT_MS = 5_000;
const TERMINATION_CLOSE_TIMEOUT_MS = 2_000;

async function closeWebSocket(
  socket: WebSocket,
): Promise<void> {
  if (socket.readyState === WebSocket.CLOSED) return;

  let closeObserved = false;
  let resolveClose!: () => void;
  const closeEvent = new Promise<void>((resolve) => {
    resolveClose = resolve;
  });
  const onClose = () => {
    closeObserved = true;
    resolveClose();
  };

  socket.once("close", onClose);
  if (currentReadyState(socket) === WebSocket.CLOSED) onClose();

  const waitForClose = async (timeoutMs: number): Promise<boolean> => {
    if (closeObserved) return true;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });

    const closed = closeEvent.then(() => true);
    const result = await Promise.race([closed, timedOut]);
    if (timer) clearTimeout(timer);
    return result || closeObserved;
  };

  let closeRequestError: unknown;
  try {
    const readyState = currentReadyState(socket);
    if (readyState === WebSocket.CONNECTING || readyState === WebSocket.OPEN) {
      socket.close();
    }
  } catch (error) {
    closeRequestError = error;
  }

  try {
    if (await waitForClose(GRACEFUL_CLOSE_TIMEOUT_MS)) return;

    let terminationError: unknown;
    try {
      socket.terminate();
    } catch (error) {
      terminationError = error;
    }

    if (await waitForClose(TERMINATION_CLOSE_TIMEOUT_MS)) return;

    const details = [
      `graceful close timed out after ${GRACEFUL_CLOSE_TIMEOUT_MS}ms`,
      `termination was not confirmed within ${TERMINATION_CLOSE_TIMEOUT_MS}ms`,
    ];
    if (closeRequestError !== undefined) {
      details.push(`close request failed: ${errorMessage(closeRequestError)}`);
    }
    if (terminationError !== undefined) {
      details.push(`termination failed: ${errorMessage(terminationError)}`);
    }

    throw new Error(details.join("; "));
  } finally {
    if (!closeObserved) socket.off("close", onClose);
  }
}

export async function closeWebSockets(
  targets: readonly WebSocketShutdownTarget[],
): Promise<void> {
  const results = await Promise.allSettled(
    targets.map(({ socket }) => closeWebSocket(socket)),
  );

  const failures = results.flatMap((result, index) => {
    if (result.status === "fulfilled") return [];

    const target = targets[index];
    return [
      `${target?.label ?? "WebSocket"}: ${errorMessage(result.reason)}`,
    ];
  });

  if (failures.length > 0) {
    throw new Error(`WebSocket shutdown failed: ${failures.join("; ")}`);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function currentReadyState(socket: WebSocket): number {
  return socket.readyState;
}

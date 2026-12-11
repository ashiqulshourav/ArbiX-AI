import WebSocket from "ws";

const symbols = ["btcusdt", "ethusdt"];
const sockets: WebSocket[] = [];
const messageCounts = new Map<string, number>();

let finished = false;

const timer = setTimeout(() => {
  finish("TIMEOUT: Both streams did not receive enough messages.");
}, 15000);

function finish(message: string) {
  if (finished) return;
  finished = true;

  clearTimeout(timer);
  console.log(`\n${message}`);

  for (const socket of sockets) {
    if (
      socket.readyState === WebSocket.OPEN ||
      socket.readyState === WebSocket.CONNECTING
    ) {
      socket.close();
    }
  }
}

for (const symbol of symbols) {
  const url = `wss://stream.binance.com:9443/ws/${symbol}@depth@100ms`;

  const socket = new WebSocket(url, {
    handshakeTimeout: 10000,
    perMessageDeflate: false,
  });

  sockets.push(socket);
  messageCounts.set(symbol, 0);

  socket.on("open", () => {
    console.log(`${symbol.toUpperCase()}: CONNECTED`);
  });

  socket.on("message", (rawData) => {
    if (finished) return;

    const event = JSON.parse(rawData.toString());

    const count = (messageCounts.get(symbol) ?? 0) + 1;
    messageCounts.set(symbol, count);

    console.log(
      `${symbol.toUpperCase()}: Message ${count} | Update ID: ${event.u}`,
    );

    if (symbols.every((item) => (messageCounts.get(item) ?? 0) >= 3)) {
      finish("SUCCESS: Both independent streams are working.");
    }
  });

  socket.on("error", (error) => {
    console.error(`${symbol.toUpperCase()}: ERROR - ${error.message}`);
  });

  socket.on("close", (code) => {
    console.log(`${symbol.toUpperCase()}: CLOSED - ${code}`);
  });
}

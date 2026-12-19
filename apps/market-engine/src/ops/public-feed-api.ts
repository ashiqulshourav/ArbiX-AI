import assert from "node:assert/strict";
import { Agent, request } from "node:http";
import type { FastifyInstance } from "fastify";

export function createPublicFeedApiClient(app: FastifyInstance) {
  const agent = new Agent({ keepAlive: true, maxSockets: 8 });
  let loopback: URL | undefined;
  return {
    useLoopback(address: string) {
      const url = new URL(address);
      assert(url.protocol === "http:" && url.hostname === "127.0.0.1" && url.port,
        "The soak HTTP client requires the isolated IPv4 loopback listener");
      loopback = url;
    },
    async json(path: string, expectedStatus = 200, method: "GET" | "POST" = "GET"): Promise<unknown> {
      const target = loopback;
      if (!target) {
        const response = await app.inject({ method, url: path });
        assert.equal(response.statusCode, expectedStatus, `${path} HTTP ${response.statusCode}`);
        return response.json();
      }
      return new Promise((resolve, reject) => {
        const outgoing = request(target, { path, method, agent, timeout: 5_000 }, (response) => {
          let body = "";
          response.setEncoding("utf8");
          response.on("data", (chunk: string) => { body += chunk; });
          response.once("error", reject);
          response.once("end", () => {
            try {
              assert.equal(response.statusCode, expectedStatus, `${path} HTTP ${response.statusCode}`);
              resolve(JSON.parse(body));
            } catch (error) {
              reject(error);
            }
          });
        });
        outgoing.once("error", reject);
        outgoing.once("timeout", () => outgoing.destroy(new Error(`${path} loopback request timed out`)));
        outgoing.end();
      });
    },
    close() {
      agent.destroy();
    },
  };
}

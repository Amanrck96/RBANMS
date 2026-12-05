import { routeAgentRequest } from "agents";
// @ts-ignore `.open-next/worker.js` is generated during `npm run build`
import { default as openNextHandler } from "./.open-next/worker.js";

// Re-export OpenNext Durable Objects alongside our Cloudflare Agents SDK Durable Object.
// @ts-ignore `.open-next/worker.js` is generated during `npm run build`
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";
export { CollegeAssistantAgent } from "./src/agents/college-assistant";

export default {
  async fetch(
    request: Request,
    env: CloudflareEnv,
    ctx: ExecutionContext
  ): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/agents")) {
      const agentResponse = await routeAgentRequest(request, env, { cors: true });
      if (agentResponse) {
        return agentResponse;
      }
    }

    return openNextHandler.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<CloudflareEnv>;

// =============================================================================
// createAgentationClient — adapter-aware client factory
// =============================================================================
// Cloudflare is the only backend wired into this factory. The existing
// LocalAdapter / MCP path still uses its own composables directly — porting
// it onto this interface is a separate refactor that's not blocking the
// shared-feedback feature.

import { CloudflareAdapter } from "./adapters/cloudflare-adapter";
import {
  AdapterNotConfigured,
  type AgentationClient,
  type AgentationClientConfig,
} from "./adapter-types";

export function createAgentationClient(config: AgentationClientConfig): AgentationClient {
  if (config.adapter === "cloudflare") {
    const adapter = new CloudflareAdapter(config.apiBaseUrl ?? "/api");
    return {
      persistence: adapter,
      auth: adapter,
      context: config.context,
    };
  }

  throw new AdapterNotConfigured(
    config.adapter,
    `adapter "${config.adapter}" not yet wired into createAgentationClient`,
  );
}

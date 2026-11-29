/**
 * Centralized proxy agent for all outbound HTTPS requests.
 *
 * When HTTPS_PROXY / HTTP_PROXY is configured in .env, every axios call that
 * uses getAxiosProxyConfig() will tunnel through that proxy — exactly like the
 * browser does via system proxy settings.
 */
import { HttpsProxyAgent } from 'https-proxy-agent';
import { config } from '../config';

let agent: InstanceType<typeof HttpsProxyAgent> | undefined;

if (config.httpsProxy) {
  agent = new HttpsProxyAgent(config.httpsProxy);
  console.log(`[Proxy] Using HTTPS proxy: ${config.httpsProxy}`);
}

/**
 * Returns an Axios request-config fragment that includes the proxy agent.
 * Spread this into every axios call:
 *
 *   axios.get(url, { headers, ...getAxiosProxyConfig() })
 *   axios.post(url, body, { headers, ...getAxiosProxyConfig() })
 */
export function getAxiosProxyConfig(): Record<string, any> {
  if (!agent) return {};
  return {
    httpsAgent: agent,
    proxy: false, // tell axios not to use its own built-in proxy handling
  };
}

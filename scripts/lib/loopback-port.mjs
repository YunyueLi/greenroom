import { createServer } from "node:net";

/** Ask the OS for an unused loopback port. The consumer must bind with
 * strictPort so a competing process can never silently become the test host. */
export async function unusedLoopbackPort() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const port = probe.address().port;
  await new Promise((resolve, reject) => probe.close((error) => (error ? reject(error) : resolve())));
  return port;
}

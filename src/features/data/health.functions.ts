import { createServerFn } from "@tanstack/react-start";
import type { Health } from "./health.server";

/** Coverage and freshness of the stored market data, for the Data health page. */
export const getDataHealth = createServerFn({ method: "GET" }).handler(
  async (): Promise<Health> => {
    const { readHealth } = await import("./health.server");
    try {
      return await readHealth();
    } catch (e) {
      console.error(e);
      return {
        ready: false,
        message: "The data-health summary couldn't be read. Try again in a minute.",
      };
    }
  },
);

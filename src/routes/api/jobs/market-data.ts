// Scheduled-job endpoint for the stored market data (Stage 1).
//   POST /api/jobs/market-data                  refresh stored prices (builds the universe first if needed)
//   POST /api/jobs/market-data?job=build-universe   rebuild the screening universe now
// Protected by Lovable's cron secret: only Lovable's scheduler can call it.
import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/jobs/market-data")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        const job =
          new URL(request.url).searchParams.get("job") === "build-universe"
            ? "build-universe"
            : "refresh-prices";
        const { runJob } = await import("@/features/data/run.server");
        try {
          const result = await runJob(job);
          return Response.json(result, { status: result.ok ? 200 : 503 });
        } catch (e) {
          console.error(e);
          return Response.json(
            { ok: false, job, message: "The job failed unexpectedly; see the server log." },
            { status: 500 },
          );
        }
      },
    },
  },
});

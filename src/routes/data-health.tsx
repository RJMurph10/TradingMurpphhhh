import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getDataHealth } from "@/features/data/health.functions";
import { Heading, Panel, Stat } from "@/features/market/ui";
import { pageHead } from "@/features/market/metadata";

export const Route = createFileRoute("/data-health")({
  head: () =>
    pageHead("Data Health", "Coverage, freshness and quality checks for the stored market data."),
  component: DataHealth,
});

function DataHealth() {
  const read = useServerFn(getDataHealth);
  const q = useQuery({ queryKey: ["data-health"], queryFn: () => read(), refetchInterval: 60_000 });
  const h = q.data;
  return (
    <>
      <Heading
        title="Data health"
        description="What's stored, how fresh it is, and what the quality checks found."
      />
      <div className="info-note">
        The research engines will only use stored prices. A stock counts as current when its latest
        stored daily bar is from the most recent finished trading day. Problems are listed below
        instead of being hidden.
      </div>
      {q.isLoading && <div className="empty">Loading…</div>}
      {h && !h.ready && (
        <Panel title="Not set up yet">
          <div className="panel-body text-sm leading-7">
            <p>{h.message}</p>
            <p className="mt-3 text-muted-foreground">
              Once the tables exist and the scheduled job is on, this page fills in within about an
              hour.
            </p>
          </div>
        </Panel>
      )}
      {h && h.ready && (
        <>
          <div className="stat-grid">
            <Stat
              label="Up to date"
              value={`${h.current} of ${h.tracked}`}
              positive={h.current === h.tracked}
            />
            <Stat label="Latest finished trading day" value={h.target} />
            <Stat label="Screening universe built" value={h.universeAsOf ?? "Not yet"} />
            <Stat label="Quality issues (recent)" value={String(h.issues.length)} />
          </div>
          <div className="lower-grid">
            <Panel title="Behind on data">
              <div className="table-scroll">
                <table className="stock-table">
                  <thead>
                    <tr>
                      <th>TICKER</th>
                      <th>LATEST STORED DAY</th>
                    </tr>
                  </thead>
                  <tbody>
                    {h.stale.map((s) => (
                      <tr key={s.ticker}>
                        <td className="stock-symbol">{s.ticker}</td>
                        <td>{s.lastDate ?? "Nothing stored yet"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!h.stale.length && <div className="empty">Everything is current.</div>}
              </div>
            </Panel>
            <Panel title="Recent job runs">
              <div className="table-scroll">
                <table className="stock-table">
                  <thead>
                    <tr>
                      <th>WHEN</th>
                      <th>JOB</th>
                      <th>RESULT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {h.runs.map((r) => (
                      <tr key={r.started_at + r.job}>
                        <td>
                          {new Date(r.started_at).toLocaleString("en-US", {
                            timeZone: "America/New_York",
                          })}{" "}
                          ET
                        </td>
                        <td>{r.job}</td>
                        <td
                          className={
                            r.status === "failed"
                              ? "negative"
                              : r.status === "partial"
                                ? "text-warning"
                                : ""
                          }
                        >
                          {r.status} · {r.message ?? ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!h.runs.length && <div className="empty">No runs yet.</div>}
              </div>
            </Panel>
          </div>
          <Panel title="Quality checks" className="mt-5">
            <div className="table-scroll">
              <table className="stock-table">
                <thead>
                  <tr>
                    <th>TICKER</th>
                    <th>DAY</th>
                    <th>ISSUE</th>
                    <th>DETAIL</th>
                  </tr>
                </thead>
                <tbody>
                  {h.issues.map((i, n) => (
                    <tr key={n}>
                      <td className="stock-symbol">{i.ticker}</td>
                      <td>{i.date ?? "—"}</td>
                      <td className={i.severity === "error" ? "negative" : "text-warning"}>
                        {i.kind}
                      </td>
                      <td className="text-muted-foreground">{i.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!h.issues.length && <div className="empty">No problems found.</div>}
            </div>
          </Panel>
        </>
      )}
    </>
  );
}

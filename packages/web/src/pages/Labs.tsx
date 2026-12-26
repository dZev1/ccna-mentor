import { useEffect, useMemo, useState } from "react";
import type {
  LabCatalogEntryWithSession,
  LabGradeReport,
  LabKind,
  LabSessionStatus,
  LabSessionSummary,
  Meta,
  NetSimLabSpec,
  NetworkState,
} from "@ccna/shared";
import { bootLabNetwork, gradeLab, recomputeTopology } from "@ccna/shared/labs";
import {
  fetchLab,
  fetchLabs,
  fetchMeta,
  setLabSessionStatus,
  startLabSession,
} from "../api.ts";
import { GradeReportPanel } from "../components/GradeReportPanel.tsx";
import { IosTerminal } from "../components/IosTerminal.tsx";
import { TopologyMap } from "../components/TopologyMap.tsx";
import { errorMessage } from "../hooks/useApi.ts";
import { useI18n, type MessageKey } from "../i18n/index.ts";

const STATUS_LABEL_KEYS: Record<LabSessionStatus, MessageKey> = {
  "in-progress": "labs.status.in-progress",
  downloaded: "labs.status.downloaded",
  deployed: "labs.status.deployed",
  solved: "labs.status.solved",
  "gave-up": "labs.status.gave-up",
};

const KIND_LABEL_KEYS: Record<LabKind, MessageKey> = {
  configure: "labs.kind.configure",
  troubleshoot: "labs.kind.troubleshoot",
  ctf: "labs.kind.ctf",
  sandbox: "labs.kind.sandbox",
};

export function Labs() {
  const { t } = useI18n();
  const [labs, setLabs] = useState<LabCatalogEntryWithSession[] | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [domainFilter, setDomainFilter] = useState<string>("all");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [difficultyFilter, setDifficultyFilter] = useState<number>(0);

  const [activeLab, setActiveLab] = useState<NetSimLabSpec | null>(null);
  const [activeSession, setActiveSession] = useState<LabSessionSummary | null>(
    null,
  );
  const [loadingLab, setLoadingLab] = useState(false);

  const refreshCatalog = async () => {
    const data = await fetchLabs();
    setLabs(data.labs);
  };

  useEffect(() => {
    refreshCatalog().catch((reason: unknown) =>
      setError(errorMessage(String(reason))),
    );
  }, []);

  useEffect(() => {
    fetchMeta()
      .then(setMeta)
      .catch((reason: unknown) => setError(errorMessage(String(reason))));
  }, []);

  const topicNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const domain of meta?.domains ?? []) {
      for (const topic of domain.topics) names.set(topic.id, topic.name);
    }
    return names;
  }, [meta]);

  const domainNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const domain of meta?.domains ?? []) names.set(domain.id, domain.name);
    return names;
  }, [meta]);

  const domains = useMemo(
    () =>
      Array.from(new Set((labs ?? []).flatMap((lab) => lab.domains))).sort(),
    [labs],
  );

  const visible = useMemo(() => {
    const list = labs ?? [];
    return list.filter(
      (lab) =>
        (domainFilter === "all" || lab.domains.includes(domainFilter)) &&
        (kindFilter === "all" || lab.kind === kindFilter) &&
        (difficultyFilter === 0 || lab.difficulty === difficultyFilter),
    );
  }, [labs, domainFilter, kindFilter, difficultyFilter]);

  const openLab = async (labId: string) => {
    setLoadingLab(true);
    setError(null);
    try {
      const [{ lab }, started] = await Promise.all([
        fetchLab(labId),
        startLabSession(labId),
      ]);
      setActiveLab(lab);
      setActiveSession(started.session);
      void refreshCatalog();
    } catch (reason) {
      setError(errorMessage(String(reason)));
    } finally {
      setLoadingLab(false);
    }
  };

  if (activeLab !== null) {
    return (
      <LabWorkspace
        lab={activeLab}
        session={activeSession}
        onSessionUpdated={(next) => {
          setActiveSession(next);
          void refreshCatalog();
        }}
        onBack={() => {
          setActiveLab(null);
          setActiveSession(null);
          void refreshCatalog();
        }}
      />
    );
  }

  if (labs === null && error !== null) {
    return (
      <section className="rounded-lg border border-warn/40 bg-warn/10 p-4 text-sm text-warn">
        {error}
      </section>
    );
  }

  if (labs === null) {
    return <p className="text-sm text-ink-muted">{t("labs.loading")}</p>;
  }

  const gradedTotal = labs.filter((l) => l.kind !== "sandbox").length;
  const solvedCount = labs.filter(
    (l) => l.kind !== "sandbox" && l.session?.status === "solved",
  ).length;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium">{t("labs.title")}</h2>
          <p className="text-sm text-ink-muted">{t("labs.subtitle")}</p>
        </div>
        <span className="rounded-full bg-surface-raised px-3 py-1 text-xs tabular-nums text-ink-muted">
          {t("labs.solvedProgress", {
            solved: solvedCount,
            total: gradedTotal,
          })}
        </span>
      </header>

      {error !== null ? (
        <section className="rounded-lg border border-warn/40 bg-warn/10 p-4 text-sm text-warn">
          {error}
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-ink-muted">{t("labs.filterDomain")}</span>
          <select
            value={domainFilter}
            onChange={(event) => setDomainFilter(event.target.value)}
            className="rounded-md border border-ink/20 bg-surface-raised px-2 py-1"
          >
            <option value="all">{t("labs.filterAll")}</option>
            {domains.map((id) => (
              <option key={id} value={id}>
                {id} {domainNames.get(id) ?? ""}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2">
          <span className="text-ink-muted">{t("labs.filterKind")}</span>
          <select
            value={kindFilter}
            onChange={(event) => setKindFilter(event.target.value)}
            className="rounded-md border border-ink/20 bg-surface-raised px-2 py-1"
          >
            <option value="all">{t("labs.filterAll")}</option>
            <option value="configure">{t("labs.kind.configure")}</option>
            <option value="troubleshoot">{t("labs.kind.troubleshoot")}</option>
            <option value="ctf">{t("labs.kind.ctf")}</option>
            <option value="sandbox">{t("labs.kind.sandbox")}</option>
          </select>
        </label>

        <label className="flex items-center gap-2">
          <span className="text-ink-muted">{t("labs.filterDifficulty")}</span>
          <select
            value={difficultyFilter}
            onChange={(event) =>
              setDifficultyFilter(Number(event.target.value))
            }
            className="rounded-md border border-ink/20 bg-surface-raised px-2 py-1"
          >
            <option value={0}>{t("labs.filterAllFem")}</option>
            {[1, 2, 3, 4, 5].map((level) => (
              <option key={level} value={level}>
                {level}/5
              </option>
            ))}
          </select>
        </label>
      </div>

      {visible.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("labs.empty")}</p>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.map((lab) => {
            const status = lab.session?.status ?? null;
            const solved = status === "solved";
            const gaveUp = status === "gave-up";
            return (
              <article
                key={lab.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-surface-raised p-4"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        lab.kind === "ctf"
                          ? "rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-800"
                          : "rounded bg-surface px-2 py-0.5 text-xs text-accent"
                      }
                    >
                      {t(KIND_LABEL_KEYS[lab.kind])}
                    </span>
                    {lab.incidentCode !== undefined ? (
                      <span className="rounded bg-ink/10 px-2 py-0.5 font-mono text-xs font-semibold text-ink">
                        {lab.incidentCode}
                      </span>
                    ) : null}
                    <span className="font-mono text-xs text-ink-muted">
                      {lab.id}
                    </span>
                    {status !== null && lab.kind !== "sandbox" ? (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          solved
                            ? "bg-ok/15 text-ok"
                            : gaveUp
                              ? "bg-warn/15 text-warn"
                              : "bg-surface text-ink-muted"
                        }`}
                      >
                        {t(STATUS_LABEL_KEYS[status])}
                      </span>
                    ) : null}
                  </div>
                  <h3 className="text-sm font-medium">{lab.title}</h3>
                  <p className="text-xs text-ink-muted">{lab.summary}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    <span>
                      {lab.domains
                        .map((id) =>
                          `${id} ${domainNames.get(id) ?? ""}`.trim(),
                        )
                        .join(", ")}
                    </span>
                    <span>
                      {t("labs.difficultyBadge", { level: lab.difficulty })}
                    </span>
                    <span>
                      {lab.deviceCount === 1
                        ? t("labs.deviceOne", { count: lab.deviceCount })
                        : t("labs.deviceMany", { count: lab.deviceCount })}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {lab.topics.map((id) => (
                      <span
                        key={id}
                        className="rounded-full bg-surface px-2 py-0.5 text-xs text-ink-muted"
                      >
                        {topicNames.get(id) ?? id}
                      </span>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={loadingLab}
                  onClick={() => void openLab(lab.id)}
                  className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface hover:opacity-90 disabled:opacity-50"
                >
                  {loadingLab ? t("labs.opening") : t("labs.openLab")}
                </button>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function LabWorkspace({
  lab,
  session,
  onSessionUpdated,
  onBack,
}: {
  lab: NetSimLabSpec;
  session: LabSessionSummary | null;
  onSessionUpdated: (session: LabSessionSummary) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const [network, setNetwork] = useState<NetworkState>(() =>
    bootLabNetwork(lab),
  );
  const [version, setVersion] = useState(0);
  const [resetSignal, setResetSignal] = useState(0);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(
    () => lab.devices[0]?.id ?? "",
  );
  const [report, setReport] = useState<LabGradeReport | null>(null);
  const [hintsRevealed, setHintsRevealed] = useState(0);
  const [showSolution, setShowSolution] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const derived = useMemo(() => {
    void version;
    return recomputeTopology(network);
  }, [network, version]);

  const handleReset = () => {
    setNetwork(bootLabNetwork(lab));
    setVersion((v) => v + 1);
    setResetSignal((s) => s + 1);
    setReport(null);
  };

  const handleCheckAnswer = async () => {
    const graded = gradeLab(lab, network);
    setReport(graded);
    setStatusError(null);
    if (graded.passed && session !== null && session.status !== "solved") {
      try {
        const res = await setLabSessionStatus(session.id, "solved");
        onSessionUpdated(res.session);
      } catch (reason) {
        setStatusError(errorMessage(String(reason)));
      }
    }
  };

  const isCtf = lab.kind === "ctf";

  const handleGiveUp = async () => {
    if (isCtf && !window.confirm(t("labs.revealWriteupConfirm"))) {
      return;
    }
    setShowSolution(true);
    if (
      session !== null &&
      session.status !== "solved" &&
      session.status !== "gave-up"
    ) {
      try {
        const res = await setLabSessionStatus(session.id, "gave-up");
        onSessionUpdated(res.session);
      } catch (reason) {
        setStatusError(errorMessage(String(reason)));
      }
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Top bar */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="rounded-md border border-ink/15 px-3 py-1.5 text-sm text-ink-muted hover:text-ink"
          >
            {t("labs.back")}
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-medium">{lab.title}</h2>
              <span
                className={
                  isCtf
                    ? "rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-800"
                    : "rounded bg-surface-raised px-2 py-0.5 text-xs text-accent"
                }
              >
                {t(KIND_LABEL_KEYS[lab.kind])}
              </span>
              {lab.ctf !== undefined ? (
                <span className="rounded bg-ink/10 px-2 py-0.5 font-mono text-xs font-semibold text-ink">
                  {lab.ctf.incidentCode}
                </span>
              ) : null}
              {session && lab.kind !== "sandbox" ? (
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    session.status === "solved"
                      ? "bg-ok/15 text-ok"
                      : session.status === "gave-up"
                        ? "bg-warn/15 text-warn"
                        : "bg-surface-raised text-ink-muted"
                  }`}
                >
                  {t(STATUS_LABEL_KEYS[session.status])}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="rounded-md border border-ink/15 px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
          >
            {t("labs.resetLab")}
          </button>
          {lab.kind !== "sandbox" ? (
            <button
              type="button"
              onClick={() => void handleCheckAnswer()}
              className="rounded-md bg-accent px-4 py-1.5 text-sm font-medium text-surface hover:opacity-90"
            >
              {isCtf ? t("labs.verifyCaptureFlag") : t("labs.checkAnswer")}
            </button>
          ) : null}
        </div>
      </header>

      {statusError ? (
        <p className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-xs text-warn">
          {statusError}
        </p>
      ) : null}

      {/* Interactive clickable SVG topology */}
      <TopologyMap
        network={network}
        derived={derived}
        selectedDeviceId={selectedDeviceId}
        onSelectDevice={setSelectedDeviceId}
      />

      {/* Grade report (when Check Answer clicked) */}
      {report !== null ? (
        <GradeReportPanel report={report} onClose={() => setReport(null)} />
      ) : null}

      {/* Terminal + Instructions side by side on wide screens */}
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
        <IosTerminal
          network={network}
          selectedDeviceId={selectedDeviceId}
          onSelectDevice={setSelectedDeviceId}
          onNetworkMutated={() => setVersion((v) => v + 1)}
          resetSignal={resetSignal}
        />

        <aside className="flex flex-col gap-4 rounded-lg bg-surface-raised p-4 text-sm">
          {isCtf ? (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              <p className="font-semibold text-amber-900">
                {t("labs.ctfBannerTitle")}
              </p>
              <p className="mt-1 leading-relaxed text-ink">
                {t("labs.ctfBannerBody")}
              </p>
            </div>
          ) : null}

          <div>
            <p className="text-xs font-medium tracking-wide uppercase text-ink-muted">
              {t("labs.scenario")}
            </p>
            <p className="mt-1.5 leading-relaxed text-ink">{lab.scenario}</p>
          </div>

          {lab.addressingTable && lab.addressingTable.length > 0 ? (
            <div>
              <p className="mb-1.5 text-xs font-medium tracking-wide uppercase text-ink-muted">
                {t("labs.addressingTable")}
              </p>
              <div className="overflow-x-auto rounded border border-ink/10 bg-surface">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead>
                    <tr className="border-b border-ink/10 text-ink-muted">
                      <th className="px-2 py-1">{t("labs.colDevice")}</th>
                      <th className="px-2 py-1">{t("labs.colInterface")}</th>
                      <th className="px-2 py-1">{t("labs.colIp")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lab.addressingTable.map((row, idx) => (
                      <tr
                        key={idx}
                        className="border-b border-ink/5 last:border-0"
                      >
                        <td className="px-2 py-1 font-medium text-accent">
                          {row.device}
                        </td>
                        <td className="px-2 py-1 text-ink-muted">
                          {row.iface}
                        </td>
                        <td className="px-2 py-1 text-ink">{row.ip}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {lab.hints.length > 0 ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium tracking-wide uppercase text-ink-muted">
                  {t("labs.hints", {
                    revealed: hintsRevealed,
                    total: lab.hints.length,
                  })}
                </p>
                {hintsRevealed < lab.hints.length ? (
                  <button
                    type="button"
                    onClick={() => setHintsRevealed((n) => n + 1)}
                    className="text-xs text-accent hover:underline"
                  >
                    {t("labs.showHint")}
                  </button>
                ) : null}
              </div>
              {hintsRevealed > 0 ? (
                <ul className="flex flex-col gap-1.5 text-xs text-ink-muted">
                  {lab.hints.slice(0, hintsRevealed).map((hint, idx) => (
                    <li key={idx} className="rounded bg-surface px-2.5 py-1.5">
                      {idx + 1}. {hint}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {lab.kind !== "sandbox" ? (
            <div className="border-t border-ink/10 pt-3">
              {!showSolution ? (
                <div className="flex flex-wrap gap-2">
                  {!isCtf ? (
                    <button
                      type="button"
                      onClick={() => setShowSolution(true)}
                      className="rounded border border-ink/15 px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
                    >
                      {t("labs.showSolution")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void handleGiveUp()}
                    className="rounded border border-warn/30 px-3 py-1.5 text-xs text-warn hover:bg-warn/10"
                  >
                    {t("labs.giveUpButton")}
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium tracking-wide uppercase text-ink-muted">
                      {t("labs.referenceSolution")}
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowSolution(false)}
                      className="text-xs text-ink-muted hover:text-ink"
                    >
                      {t("grade.hide")}
                    </button>
                  </div>
                  {Object.entries(lab.solution).map(([devId, cmds]) => {
                    const dev = lab.devices.find((d) => d.id === devId);
                    return (
                      <div key={devId} className="rounded bg-surface p-2">
                        <p className="mb-1 font-mono text-xs font-semibold text-accent">
                          {dev?.hostname ?? devId}
                        </p>
                        <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-ink">
                          {cmds.join("\n")}
                        </pre>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

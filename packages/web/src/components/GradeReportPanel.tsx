import { useState } from "react";
import type { LabGradeReport } from "@ccna/shared/labs";
import { useI18n } from "../i18n/index.ts";

interface Props {
  report: LabGradeReport;
  onClose?: () => void;
}

export function GradeReportPanel({ report, onClose }: Props) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const handleCopyFlag = async (flag: string) => {
    try {
      await navigator.clipboard.writeText(flag);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <section
      className={`flex flex-col gap-4 rounded-lg border p-4 ${
        report.passed
          ? "border-ok/40 bg-ok/10"
          : "border-warn/40 bg-surface-raised"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <span
            className={`text-2xl font-semibold tabular-nums ${
              report.passed ? "text-ok" : "text-warn"
            }`}
          >
            {report.score}%
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
              report.passed ? "bg-ok/20 text-ok" : "bg-warn/20 text-warn"
            }`}
          >
            {report.passed ? t("grade.passed") : t("grade.failed")}
          </span>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-ink-muted hover:text-ink"
          >
            {t("grade.hide")}
          </button>
        ) : null}
      </div>

      {report.capturedFlag !== undefined
        ? (() => {
            const flag = report.capturedFlag;
            return (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-ok/40 bg-ok/15 px-3.5 py-2.5">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] font-semibold tracking-wider uppercase text-ok">
                    {t("grade.flagCaptured")}
                  </span>
                  <code className="font-mono text-sm font-semibold text-ink">
                    {flag}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyFlag(flag)}
                  className="rounded-md border border-ok/40 bg-surface px-3 py-1 text-xs font-medium text-ok hover:bg-ok/10"
                >
                  {copied ? t("grade.flagCopied") : t("grade.copyFlag")}
                </button>
              </div>
            );
          })()
        : null}

      {report.checks.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium tracking-wide uppercase text-ink-muted">
            {t("grade.functionalChecks")}
          </p>
          <ul className="flex flex-col gap-1.5 text-xs">
            {report.checks.map((check, i) => (
              <li
                key={i}
                className={`rounded-md border px-3 py-2 ${
                  check.passed
                    ? "border-ok/30 bg-ok/5 text-ink"
                    : "border-warn/40 bg-warn/10 text-ink"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">
                    {check.passed ? "✓" : "✗"} {check.label}
                  </span>
                  <span className={check.passed ? "text-ok" : "text-warn"}>
                    {check.passed ? t("grade.checkOk") : t("grade.checkFail")}
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                  {check.detail}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {report.devices.length > 0 ? (
        <div className="flex flex-col gap-3">
          <p className="text-xs font-medium tracking-wide uppercase text-ink-muted">
            {t("grade.deviceReview")}
          </p>
          {report.devices.map((dev) => (
            <div
              key={dev.deviceId}
              className="flex flex-col gap-2 rounded-md border border-ink/10 bg-surface p-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono font-semibold text-ink">
                  {dev.hostname}
                </span>
                <span className="tabular-nums text-ink-muted">
                  {t("grade.deviceSummary", {
                    matched: dev.matched.length,
                    missing: dev.missing.length,
                    extra: dev.extra.length,
                  })}
                </span>
              </div>

              {dev.missing.length > 0 ? (
                <div>
                  <p className="mb-1 font-medium text-warn">
                    {t("grade.missingHeading")}
                  </p>
                  <ul className="flex flex-col gap-0.5 font-mono text-[11px] text-warn">
                    {dev.missing.map((line, i) => (
                      <li key={i}>- {line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {dev.extra.length > 0 ? (
                <div>
                  <p className="mb-1 font-medium text-amber-800">
                    {t("grade.extraHeading")}
                  </p>
                  <ul className="flex flex-col gap-0.5 font-mono text-[11px] text-amber-900">
                    {dev.extra.map((line, i) => (
                      <li key={i}>! {line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {dev.matched.length > 0 ? (
                <div>
                  <p className="mb-1 font-medium text-ok">
                    {t("grade.matchedHeading")}
                  </p>
                  <ul className="flex flex-col gap-0.5 font-mono text-[11px] text-ok/90">
                    {dev.matched.map((line, i) => (
                      <li key={i}>+ {line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : !report.passed ? (
        <p className="text-xs text-ink-muted">{t("grade.ctfNoSpoilerHint")}</p>
      ) : null}
    </section>
  );
}

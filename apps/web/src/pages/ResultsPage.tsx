import { Button } from "@cloudflare/kumo/components/button";
import { Input } from "@cloudflare/kumo/components/input";
import { CheckCircleIcon, FilePdfIcon, IdentificationCardIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { isMockMode, lookupResults } from "../api";
import type { ResultsPayload } from "../api";
import { Badge } from "../components/Primitives";

function VerificationGate({ token, onToken }: { token: string; onToken: (value: string) => void }) {
  const [checking, setChecking] = useState(false);
  const [widgetError, setWidgetError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const widgetRef = useRef<HTMLDivElement>(null);
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;

  useEffect(() => {
    if (isMockMode || !siteKey) return;
    let widgetId: string | undefined;
    const renderWidget = () => {
      if (!widgetRef.current || !window.turnstile || widgetId) return;
      try {
        widgetId = window.turnstile.render(widgetRef.current, {
          sitekey: siteKey,
          theme: "light",
          callback: onToken,
          "expired-callback": () => onToken(""),
        });
      } catch {
        setWidgetError(true);
      }
    };
    const handleScriptError = () => setWidgetError(true);

    const scriptId = "turnstile-script";
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement("script");
      script.id = scriptId;
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    script.addEventListener("load", renderWidget);
    script.addEventListener("error", handleScriptError);
    renderWidget();

    return () => {
      script?.removeEventListener("load", renderWidget);
      script?.removeEventListener("error", handleScriptError);
      if (widgetId) window.turnstile?.remove(widgetId);
    };
  }, [onToken, retryKey, siteKey]);

  if (!isMockMode && siteKey) {
    if (widgetError) {
      return (
        <div className="verification-box verification-error" role="alert">
          <ShieldCheckIcon aria-hidden="true" size={24} />
          <div><strong>Verification could not load</strong><span>Check your connection and try again.</span></div>
          <Button
            onClick={() => {
              document.getElementById("turnstile-script")?.remove();
              setWidgetError(false);
              setRetryKey((key) => key + 1);
            }}
            size="xs"
            variant="ghost"
          >
            Retry
          </Button>
        </div>
      );
    }
    return <div className="turnstile-widget" ref={widgetRef} />;
  }

  if (!isMockMode) {
    return (
      <div className="verification-box verification-disabled">
        <ShieldCheckIcon aria-hidden="true" size={24} />
        <div><strong>Secure verification unavailable</strong><span>Set VITE_TURNSTILE_SITE_KEY to enable lookup.</span></div>
      </div>
    );
  }

  return (
    <button
      className={`verification-box${token ? " verification-complete" : ""}`}
      disabled={checking || Boolean(token)}
      onClick={() => {
        setChecking(true);
        window.setTimeout(() => {
          onToken("mock-turnstile-token");
          setChecking(false);
        }, 650);
      }}
      type="button"
    >
      <span className="verification-checkbox">{token ? "V" : checking ? "..." : ""}</span>
      <span><strong>{token ? "Verification complete" : checking ? "Checking browser..." : "Verify secure lookup"}</strong><small>Privacy-preserving security check</small></span>
      <ShieldCheckIcon className="cloud-mark" aria-hidden="true" size={22} />
    </button>
  );
}

export function ResultsPage() {
  const [examNumber, setExamNumber] = useState(isMockMode ? "2026000001" : "");
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ResultsPayload | null>(null);
  const [showReceipt, setShowReceipt] = useState(false);
  const [verificationKey, setVerificationKey] = useState(0);
  const resultRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  async function handleLookup() {
    if (!token || !examNumber.trim()) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      setResult(await lookupResults(examNumber.trim(), token));
    } catch (lookupError) {
      setError(lookupError instanceof Error ? lookupError.message : "Unable to retrieve this result.");
    } finally {
      if (!isMockMode) {
        setToken("");
        setVerificationKey((key) => key + 1);
      }
      setLoading(false);
    }
  }

  return (
    <div className="page results-page">
      <section className="results-intro">
        <div className="results-icon"><IdentificationCardIcon aria-hidden="true" size={28} weight="light" /></div>
        <Badge tone="success">Official candidate service</Badge>
        <h1>View your results</h1>
        <p>Use the examination number printed on your candidate receipt to access published grades and corrected papers.</p>
      </section>

      <form className="lookup-card surface" onSubmit={(event) => { event.preventDefault(); void handleLookup(); }}>
        <Input
          autoComplete="off"
          className="exam-number-input"
          description={isMockMode ? "For this demo, use 2026000001." : "Enter the ten-digit number from your candidate receipt."}
          id="exam-number"
          label="Examination number"
          onChange={(event) => {
            setExamNumber(event.target.value.toUpperCase());
            setToken("");
            setVerificationKey((key) => key + 1);
            setResult(null);
            setError("");
          }}
          placeholder="2026000001"
          size="lg"
          spellCheck={false}
          value={examNumber}
        />

        <div className="verification-section">
          <span className="field-label">Security check</span>
          <VerificationGate key={verificationKey} token={token} onToken={setToken} />
        </div>

        {error && <div aria-live="polite" className="field-error" role="alert">{error}</div>}

        <Button className="button-full results-submit" disabled={!token || loading || !examNumber.trim()} loading={loading} size="lg" type="submit" variant="primary">
          {loading ? "Retrieving result..." : "View results"}
        </Button>

        <div className="lookup-help">
          <span>Cannot find your number?</span>
          <button onClick={() => setShowReceipt((visible) => !visible)} type="button">{showReceipt ? "Hide receipt example" : "View receipt example"}</button>
        </div>
        {showReceipt && (
          <div className="receipt-example">
            <span>Candidate receipt</span>
            <div><small>Examination number</small><strong>2026000001</strong></div>
            <p>Use the ten-digit number beneath the barcode in the top-right corner.</p>
          </div>
        )}
      </form>

      {result && (
        <section className="result-record surface" ref={resultRef} tabIndex={-1}>
          <div className="result-record-header">
            <div>
              <span className="eyebrow">Published candidate record</span>
              <h2>{result.student.name}</h2>
              <p>{result.student.examNumber} · {result.student.school}</p>
            </div>
            <div className="record-status"><CheckCircleIcon aria-hidden="true" size={20} weight="fill" /><span><strong>Record verified</strong><small>Delivered from the national record</small></span></div>
          </div>

          <div className="grade-record-list">
            {result.grades.map((grade) => (
              <div className="grade-record-row" key={grade.code}>
                <div><strong>{grade.subject}</strong><span>Code {grade.code} · {grade.status}</span></div>
                <div className="result-grade"><strong>{grade.grade.toFixed(1)}</strong><span>out of {grade.max}</span></div>
                <a className="download-link" download href={grade.pdfUrl}>Download PDF</a>
              </div>
            ))}
          </div>

          <div className="result-actions">
            <FilePdfIcon aria-hidden="true" size={25} weight="light" />
            <div><strong>Corrected examination booklet</strong><span>Scanned responses, manual marks, and the official scoring record.</span></div>
            <span>Choose the subject above to download its booklet.</span>
          </div>
          <p className="record-footnote">Review requests are handled by candidate support under the published examination rules.</p>
        </section>
      )}

      <footer className="results-footer">
        <span>Candidate support · 210 123 456</span>
        <nav aria-label="Candidate service links"><a href="https://www.dge.mec.pt/politica-de-privacidade">Privacy</a><a href="https://www.acessibilidade.gov.pt/">Accessibility</a><a href="https://www.cloudflarestatus.com/">Service status</a></nav>
      </footer>
    </div>
  );
}

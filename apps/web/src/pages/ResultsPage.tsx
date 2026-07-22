import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { isMockMode, lookupResults } from "../api";
import type { ResultsPayload } from "../api";
import { Badge } from "../components/Primitives";

function VerificationGate({ token, onToken }: { token: string; onToken: (value: string) => void }) {
  const [checking, setChecking] = useState(false);
  const widgetRef = useRef<HTMLDivElement>(null);
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;

  useEffect(() => {
    if (isMockMode || !siteKey) return;
    let widgetId: string | undefined;
    const renderWidget = () => {
      if (!widgetRef.current || !window.turnstile || widgetId) return;
      widgetId = window.turnstile.render(widgetRef.current, {
        sitekey: siteKey,
        theme: "dark",
        callback: onToken,
        "expired-callback": () => onToken(""),
      });
    };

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
    renderWidget();

    return () => {
      script?.removeEventListener("load", renderWidget);
      if (widgetId) window.turnstile?.remove(widgetId);
    };
  }, [onToken, siteKey]);

  if (!isMockMode && siteKey) return <div className="turnstile-widget" ref={widgetRef} />;

  if (!isMockMode) {
    return (
      <div className="verification-box verification-disabled">
        <div className="cloud-mark" aria-hidden="true">CF</div>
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
      <span className="cloud-mark" aria-hidden="true">CF</span>
    </button>
  );
}

export function ResultsPage() {
  const [examNumber, setExamNumber] = useState("2026000001");
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ResultsPayload | null>(null);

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
      setLoading(false);
    }
  }

  return (
    <div className="results-page">
      <section className="results-hero">
        <div className="results-service-mark">
          <span className="wordmark-seal results-seal" aria-hidden="true"><span /><span /><span /></span>
          <div><strong>National results service</strong><span>2026 examination cycle</span></div>
        </div>
        <Badge tone="success">Official secure portal</Badge>

        <div className="results-intro">
          <span className="eyebrow">Candidate access</span>
          <h1>Your examination results</h1>
          <p>Enter the examination number printed on your candidate receipt. Published results and corrected papers are delivered directly from the national record.</p>
        </div>

        <form className="lookup-card panel" onSubmit={(event) => { event.preventDefault(); void handleLookup(); }}>
          <label className="field-label" htmlFor="exam-number">Examination number</label>
          <div className="lookup-input-row">
            <input
              autoComplete="off"
              id="exam-number"
              onChange={(event) => setExamNumber(event.target.value.toUpperCase())}
              placeholder="2026000001"
              spellCheck={false}
              value={examNumber}
            />
            <button className="button button-primary" disabled={!token || loading || !examNumber.trim()} type="submit">
              {loading ? "Retrieving..." : "View results"}
            </button>
          </div>
          <VerificationGate token={token} onToken={setToken} />
          {error && <div className="field-error">{error}</div>}
          <div className="lookup-help"><span>Need help locating your number?</span><button type="button">View receipt example</button></div>
        </form>
      </section>

      <AnimatePresence>
        {result && (
          <motion.section className="result-record" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }}>
            <div className="result-record-header">
              <div>
                <span className="eyebrow">Published candidate record</span>
                <h2>{result.student.name}</h2>
                <p>{result.student.examNumber} / {result.student.school}</p>
              </div>
              <div className="published-stamp"><span>Published</span><strong>22 JUL 2026</strong><small>Record verified</small></div>
            </div>

            <div className="grade-record-list">
              <div className="grade-record-head"><span>Examination</span><span>National scale</span><span>Final grade</span></div>
              {result.grades.map((grade) => (
                <div className="grade-record-row" key={grade.code}>
                  <div><strong>{grade.subject}</strong><span>Code {grade.code} / Phase 1</span></div>
                  <div className="result-scale"><span style={{ width: `${(grade.grade / grade.max) * 100}%` }} /></div>
                  <div className="result-grade"><strong>{grade.grade.toFixed(1)}</strong><span>/ {grade.max}</span></div>
                </div>
              ))}
            </div>

            <div className="result-actions">
              <div>
                <strong>Corrected examination booklet</strong>
                <span>Includes scanned responses, manual marks, and the official scoring record.</span>
              </div>
              <a className="button button-secondary" download href={result.pdfUrl}>Download corrected exam (PDF)</a>
            </div>
            <p className="record-footnote">This result is digitally issued by the National Examinations Service. Requests for review remain open until 24 July 2026 at 17:00.</p>
          </motion.section>
        )}
      </AnimatePresence>

      <footer className="results-footer">
        <span>Candidate support / 210 123 456</span>
        <span>Privacy / Accessibility / Service status</span>
      </footer>
    </div>
  );
}

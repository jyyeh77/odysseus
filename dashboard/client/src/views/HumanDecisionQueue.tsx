import { useState, useEffect } from 'react';

interface PendingDecisionRaw {
  id: string;
  question: string;
  escalation_rule: string;
  context?: string;
  options: string; // JSON string from DB
}

interface PendingDecision {
  id: string;
  question: string;
  escalationRule: string;
  context?: string;
  options: string[];
}

interface Props {
  lastEvent: unknown;
}

const styles = {
  container: {
    background: '#16213e',
    borderRadius: '8px',
    padding: '20px',
    border: '1px solid #0f3460',
  } as React.CSSProperties,
  heading: {
    fontSize: '16px',
    fontWeight: 600,
    marginTop: 0,
    marginBottom: '16px',
    color: '#e0e0e0',
  } as React.CSSProperties,
  card: {
    background: '#1a1a2e',
    borderRadius: '6px',
    padding: '16px',
    marginBottom: '14px',
    borderLeft: '4px solid #ffc107',
  } as React.CSSProperties,
  question: {
    fontSize: '15px',
    fontWeight: 600,
    color: '#e0e0e0',
    marginBottom: '8px',
  } as React.CSSProperties,
  rule: {
    fontSize: '12px',
    color: '#888',
    marginBottom: '10px',
  } as React.CSSProperties,
  ruleLabel: {
    color: '#666',
  } as React.CSSProperties,
  contextToggle: {
    background: 'none',
    border: 'none',
    color: '#0078d4',
    cursor: 'pointer',
    fontSize: '12px',
    padding: '4px 0',
    marginBottom: '8px',
    display: 'block',
  } as React.CSSProperties,
  context: {
    fontSize: '12px',
    color: '#aaa',
    background: '#12122a',
    padding: '10px',
    borderRadius: '4px',
    marginBottom: '10px',
    whiteSpace: 'pre-wrap' as const,
    lineHeight: 1.5,
  } as React.CSSProperties,
  buttonRow: {
    display: 'flex',
    gap: '10px',
    flexWrap: 'wrap' as const,
  } as React.CSSProperties,
  button: {
    background: '#0078d4',
    color: '#fff',
    border: 'none',
    borderRadius: '4px',
    padding: '8px 16px',
    fontSize: '13px',
    fontWeight: 500,
    cursor: 'pointer',
    transition: 'background 0.15s',
  } as React.CSSProperties,
  buttonDisabled: {
    background: '#555',
    color: '#999',
    cursor: 'not-allowed',
  } as React.CSSProperties,
  empty: {
    color: '#666',
    textAlign: 'center' as const,
    padding: '60px 20px',
    fontSize: '15px',
  } as React.CSSProperties,
  resolvedBanner: {
    background: '#1b3a1b',
    borderRadius: '4px',
    padding: '10px 14px',
    marginBottom: '14px',
    fontSize: '13px',
    color: '#28a745',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  } as React.CSSProperties,
};

export default function HumanDecisionQueue({ lastEvent }: Props) {
  const [decisions, setDecisions] = useState<PendingDecision[]>([]);
  const [expandedContextId, setExpandedContextId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [resolved, setResolved] = useState<string | null>(null);

  const fetchData = () => {
    fetch('/api/decisions/pending')
      .then((res) => res.json())
      .then((data: PendingDecisionRaw[]) => {
        setDecisions(data.map((d) => {
          let opts: string[] = [];
          try { opts = typeof d.options === 'string' ? JSON.parse(d.options) : (d.options || []); } catch { /* */ }
          return {
            id: d.id,
            question: d.question,
            escalationRule: d.escalation_rule,
            context: d.context,
            options: Array.isArray(opts) ? opts : [],
          };
        }));
      })
      .catch(() => {});
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    if (lastEvent) fetchData();
  }, [lastEvent]);

  const handleResolve = async (decisionId: string, option: string) => {
    setSubmitting(decisionId);
    try {
      const res = await fetch(`/api/decisions/${decisionId}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolution: option, resolvedBy: 'dashboard-user' }),
      });
      if (res.ok) {
        setResolved(decisionId);
        setTimeout(() => {
          setDecisions((prev) => prev.filter((d) => d.id !== decisionId));
          setResolved(null);
        }, 1500);
      }
    } catch {
      // ignore
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div style={styles.container}>
      <h3 style={styles.heading}>
        Human Decision Queue
        {decisions.length > 0 && (
          <span style={{ fontSize: '13px', color: '#ffc107', marginLeft: '10px' }}>
            ({decisions.length} pending)
          </span>
        )}
      </h3>

      {resolved && (
        <div style={styles.resolvedBanner}>Decision resolved successfully</div>
      )}

      {decisions.length === 0 && !resolved ? (
        <div style={styles.empty}>No pending decisions</div>
      ) : (
        decisions.map((d) => {
          const contextVisible = expandedContextId === d.id;
          const isSubmitting = submitting === d.id;

          return (
            <div key={d.id} style={styles.card}>
              <div style={styles.question}>{d.question}</div>
              <div style={styles.rule}>
                <span style={styles.ruleLabel}>Escalation rule: </span>
                {d.escalationRule}
              </div>

              {d.context && (
                <>
                  <button
                    style={styles.contextToggle}
                    onClick={() =>
                      setExpandedContextId(contextVisible ? null : d.id)
                    }
                  >
                    {contextVisible ? 'Hide context' : 'Show context'}
                  </button>
                  {contextVisible && (
                    <div style={styles.context}>{d.context}</div>
                  )}
                </>
              )}

              <div style={styles.buttonRow}>
                {d.options.map((opt) => (
                  <button
                    key={opt}
                    style={{
                      ...styles.button,
                      ...(isSubmitting ? styles.buttonDisabled : {}),
                    }}
                    disabled={isSubmitting}
                    onClick={() => handleResolve(d.id, opt)}
                    onMouseEnter={(e) => {
                      if (!isSubmitting)
                        (e.currentTarget as HTMLButtonElement).style.background =
                          '#005a9e';
                    }}
                    onMouseLeave={(e) => {
                      if (!isSubmitting)
                        (e.currentTarget as HTMLButtonElement).style.background =
                          '#0078d4';
                    }}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

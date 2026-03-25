import { useState, useEffect } from 'react';

interface Alternative {
  description: string;
  reasonRejected?: string;
  reason_rejected?: string;
}

interface EvidenceItem {
  type: string;
  summary: string;
}

// Raw shape from API (snake_case, JSON strings)
interface DecisionRaw {
  id: string;
  created_at: string;
  type: string;
  summary: string;
  confidence: number;
  reasoning?: string;
  alternatives?: string; // JSON string
  evidence?: string; // JSON string
}

interface Decision {
  id: string;
  timestamp: string;
  type: string;
  summary: string;
  confidence: number;
  reasoning?: string;
  alternatives: Alternative[];
  evidence: EvidenceItem[];
}

interface Props {
  milestoneId: string;
  lastEvent: unknown;
}

const TYPE_COLORS: Record<string, string> = {
  plan: '#0078d4',
  implement: '#28a745',
  evaluate: '#6f42c1',
  escalate: '#dc3545',
  route: '#17a2b8',
  retry: '#ffc107',
};

function parseDecision(raw: DecisionRaw): Decision {
  let alts: Alternative[] = [];
  let evs: EvidenceItem[] = [];
  try { alts = typeof raw.alternatives === 'string' ? JSON.parse(raw.alternatives) : (raw.alternatives || []); } catch { /* */ }
  try { evs = typeof raw.evidence === 'string' ? JSON.parse(raw.evidence) : (raw.evidence || []); } catch { /* */ }
  return {
    id: raw.id,
    timestamp: raw.created_at,
    type: raw.type,
    summary: raw.summary,
    confidence: raw.confidence ?? 0,
    reasoning: raw.reasoning,
    alternatives: Array.isArray(alts) ? alts : [],
    evidence: Array.isArray(evs) ? evs : [],
  };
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
  scrollArea: {
    maxHeight: '600px',
    overflowY: 'auto' as const,
  } as React.CSSProperties,
  entry: {
    background: '#1a1a2e',
    borderRadius: '6px',
    padding: '14px 16px',
    marginBottom: '10px',
    cursor: 'pointer',
    transition: 'background 0.15s',
  } as React.CSSProperties,
  entryHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    marginBottom: '6px',
  } as React.CSSProperties,
  timestamp: {
    fontSize: '11px',
    color: '#666',
    flexShrink: 0,
  } as React.CSSProperties,
  typeBadge: (type: string) => ({
    fontSize: '11px',
    fontWeight: 600,
    padding: '2px 8px',
    borderRadius: '10px',
    background: TYPE_COLORS[type] || '#555',
    color: '#fff',
    textTransform: 'uppercase' as const,
    flexShrink: 0,
  }) as React.CSSProperties,
  summary: {
    fontSize: '13px',
    color: '#ddd',
    flex: 1,
  } as React.CSSProperties,
  confidenceBar: {
    width: '80px',
    height: '6px',
    background: '#333',
    borderRadius: '3px',
    overflow: 'hidden' as const,
    flexShrink: 0,
  } as React.CSSProperties,
  confidenceFill: (value: number) => ({
    height: '100%',
    width: `${Math.round(value * 100)}%`,
    background: value > 0.7 ? '#28a745' : value > 0.4 ? '#ffc107' : '#dc3545',
    borderRadius: '3px',
    transition: 'width 0.3s',
  }) as React.CSSProperties,
  expandedArea: {
    marginTop: '12px',
    paddingTop: '12px',
    borderTop: '1px solid #2a2a4e',
  } as React.CSSProperties,
  sectionTitle: {
    fontSize: '12px',
    fontWeight: 600,
    color: '#888',
    marginBottom: '6px',
    marginTop: '10px',
    textTransform: 'uppercase' as const,
  } as React.CSSProperties,
  reasoning: {
    fontSize: '13px',
    color: '#bbb',
    lineHeight: 1.5,
  } as React.CSSProperties,
  altRow: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '12px',
    padding: '4px 0',
    borderBottom: '1px solid #2a2a4e',
  } as React.CSSProperties,
  altOption: {
    color: '#ccc',
    fontWeight: 500,
  } as React.CSSProperties,
  altReason: {
    color: '#888',
    fontStyle: 'italic' as const,
    textAlign: 'right' as const,
    maxWidth: '60%',
  } as React.CSSProperties,
  evidence: {
    fontSize: '12px',
    color: '#aaa',
    margin: '2px 0',
    paddingLeft: '12px',
  } as React.CSSProperties,
  empty: {
    color: '#666',
    textAlign: 'center' as const,
    padding: '40px',
  } as React.CSSProperties,
};

export default function DecisionLog({ milestoneId, lastEvent }: Props) {
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const fetchData = () => {
    fetch(`/api/milestones/${milestoneId}/decisions`)
      .then((res) => res.json())
      .then((data: DecisionRaw[]) => setDecisions(data.map(parseDecision)))
      .catch(() => {});
  };

  useEffect(() => {
    fetchData();
  }, [milestoneId]);

  useEffect(() => {
    if (lastEvent) fetchData();
  }, [lastEvent]);

  const formatTime = (ts: string) => {
    try {
      const d = new Date(ts);
      return d.toLocaleString();
    } catch {
      return ts;
    }
  };

  return (
    <div style={styles.container}>
      <h3 style={styles.heading}>Decision Log</h3>
      {decisions.length === 0 ? (
        <div style={styles.empty}>No decisions recorded</div>
      ) : (
        <div style={styles.scrollArea}>
          {decisions.map((d) => {
            const expanded = expandedId === d.id;
            return (
              <div
                key={d.id}
                style={{
                  ...styles.entry,
                  background: expanded ? '#1e1e3a' : '#1a1a2e',
                }}
                onClick={() => setExpandedId(expanded ? null : d.id)}
              >
                <div style={styles.entryHeader}>
                  <span style={styles.timestamp}>{formatTime(d.timestamp)}</span>
                  <span style={styles.typeBadge(d.type)}>{d.type}</span>
                  <span style={styles.summary}>{d.summary}</span>
                  <div style={styles.confidenceBar}>
                    <div style={styles.confidenceFill(d.confidence)} />
                  </div>
                </div>

                {expanded && (
                  <div style={styles.expandedArea}>
                    {d.reasoning && (
                      <>
                        <div style={styles.sectionTitle}>Reasoning</div>
                        <div style={styles.reasoning}>{d.reasoning}</div>
                      </>
                    )}

                    {d.alternatives.length > 0 && (
                      <>
                        <div style={styles.sectionTitle}>Alternatives Considered</div>
                        {d.alternatives.map((alt, i) => (
                          <div key={i} style={styles.altRow}>
                            <span style={styles.altOption}>{alt.description}</span>
                            <span style={styles.altReason}>{alt.reasonRejected || alt.reason_rejected || ''}</span>
                          </div>
                        ))}
                      </>
                    )}

                    {d.evidence.length > 0 && (
                      <>
                        <div style={styles.sectionTitle}>Evidence</div>
                        {d.evidence.map((e, i) => (
                          <div key={i} style={styles.evidence}>
                            - [{e.type}] {e.summary}
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

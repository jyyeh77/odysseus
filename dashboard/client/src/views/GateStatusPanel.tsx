import { useState, useEffect } from 'react';

interface GateRaw {
  id: string;
  type: string;
  description: string;
  target: string | number;
  command?: string;
}

interface GateResultRaw {
  gate_id: string;
  passed: number;
  actual: string;
  target: string;
  details: string;
}

interface Gate {
  id: string;
  type: string;
  description: string;
  target: string | number;
  actual?: string | number | null;
  status: 'passed' | 'failed' | 'pending';
}

interface Props {
  milestoneId: string;
  lastEvent: unknown;
}

const TYPE_ICONS: Record<string, string> = {
  test: '\u2705',
  coverage: '\uD83D\uDCCA',
  lint: '\uD83E\uDDF9',
  security: '\uD83D\uDD12',
  performance: '\u26A1',
  review: '\uD83D\uDC41\uFE0F',
  build: '\uD83D\uDD28',
  deploy: '\uD83D\uDE80',
};

const STATUS_BORDER: Record<string, string> = {
  passed: '#28a745',
  failed: '#dc3545',
  pending: '#666',
};

const STATUS_BADGE_BG: Record<string, string> = {
  passed: '#28a745',
  failed: '#dc3545',
  pending: '#555',
};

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
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
    gap: '16px',
  } as React.CSSProperties,
  card: (status: string) => ({
    background: '#1a1a2e',
    borderRadius: '6px',
    padding: '16px',
    borderLeft: `4px solid ${STATUS_BORDER[status] || '#666'}`,
  }) as React.CSSProperties,
  cardHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '10px',
  } as React.CSSProperties,
  typeIcon: {
    fontSize: '20px',
    marginRight: '8px',
  } as React.CSSProperties,
  typeName: {
    fontSize: '14px',
    fontWeight: 600,
    color: '#e0e0e0',
    textTransform: 'capitalize' as const,
  } as React.CSSProperties,
  badge: (status: string) => ({
    fontSize: '11px',
    fontWeight: 600,
    padding: '2px 8px',
    borderRadius: '10px',
    background: STATUS_BADGE_BG[status] || '#555',
    color: '#fff',
    textTransform: 'uppercase' as const,
  }) as React.CSSProperties,
  description: {
    fontSize: '13px',
    color: '#aaa',
    marginBottom: '10px',
    lineHeight: 1.4,
  } as React.CSSProperties,
  metric: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '13px',
    marginBottom: '4px',
  } as React.CSSProperties,
  metricLabel: {
    color: '#888',
  } as React.CSSProperties,
  metricValue: {
    color: '#e0e0e0',
    fontWeight: 500,
  } as React.CSSProperties,
  empty: {
    color: '#666',
    textAlign: 'center' as const,
    padding: '40px',
  } as React.CSSProperties,
};

export default function GateStatusPanel({ milestoneId, lastEvent }: Props) {
  const [gates, setGates] = useState<Gate[]>([]);

  const fetchData = () => {
    fetch(`/api/milestones/${milestoneId}/gates`)
      .then((res) => res.json())
      .then((data: { gates: GateRaw[]; results: GateResultRaw[] }) => {
        const resultMap = new Map<string, GateResultRaw>();
        for (const r of (data.results || [])) {
          resultMap.set(r.gate_id, r);
        }
        const merged: Gate[] = (data.gates || []).map((g) => {
          const r = resultMap.get(g.id);
          return {
            id: g.id,
            type: g.type,
            description: g.description,
            target: g.target,
            actual: r ? r.actual : null,
            status: r ? (r.passed ? 'passed' : 'failed') : 'pending',
          };
        });
        setGates(merged);
      })
      .catch(() => {});
  };

  useEffect(() => {
    fetchData();
  }, [milestoneId]);

  useEffect(() => {
    if (lastEvent) fetchData();
  }, [lastEvent]);

  return (
    <div style={styles.container}>
      <h3 style={styles.heading}>Gate Status</h3>
      {gates.length === 0 ? (
        <div style={styles.empty}>No gates configured</div>
      ) : (
        <div style={styles.grid}>
          {gates.map((gate) => (
            <div key={gate.id} style={styles.card(gate.status)}>
              <div style={styles.cardHeader}>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <span style={styles.typeIcon}>
                    {TYPE_ICONS[gate.type] || '\u2699\uFE0F'}
                  </span>
                  <span style={styles.typeName}>{gate.type}</span>
                </div>
                <span style={styles.badge(gate.status)}>{gate.status}</span>
              </div>
              <div style={styles.description}>{gate.description}</div>
              <div style={styles.metric}>
                <span style={styles.metricLabel}>Target</span>
                <span style={styles.metricValue}>{String(gate.target)}</span>
              </div>
              <div style={styles.metric}>
                <span style={styles.metricLabel}>Actual</span>
                <span style={styles.metricValue}>
                  {gate.actual != null ? String(gate.actual) : '--'}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

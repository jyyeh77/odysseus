import { useState, useEffect } from 'react';

// Matches the shape returned by GET /api/projects/:id/milestones
interface Milestone {
  id: string;
  name: string;
  status: string;
  runNumber: number;
  dependsOn: string[];
  startedAt: string | null;
  completedAt: string | null;
}

interface Props {
  projectId: string;
  lastEvent: unknown;
}

const STATUS_COLORS: Record<string, string> = {
  pending: '#666',
  active: '#0078d4',
  passed: '#28a745',
  failed: '#dc3545',
  blocked: '#888',
  escalated: '#ffc107',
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
  legend: {
    display: 'flex',
    gap: '16px',
    marginBottom: '16px',
    fontSize: '12px',
  } as React.CSSProperties,
  legendItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  } as React.CSSProperties,
  legendDot: (color: string) => ({
    width: '10px',
    height: '10px',
    borderRadius: '2px',
    background: color,
  }) as React.CSSProperties,
  empty: {
    color: '#666',
    textAlign: 'center' as const,
    padding: '40px',
  } as React.CSSProperties,
};

const BAR_HEIGHT = 32;
const ROW_HEIGHT = 48;
const LEFT_LABEL_WIDTH = 180;
const CHART_PADDING_RIGHT = 40;

export default function ProgressTimeline({ projectId, lastEvent }: Props) {
  const [milestones, setMilestones] = useState<Milestone[]>([]);

  const fetchData = () => {
    fetch(`/api/projects/${projectId}/milestones`)
      .then((res) => res.json())
      .then((data: Milestone[]) => setMilestones(data))
      .catch(() => {});
  };

  useEffect(() => {
    fetchData();
  }, [projectId]);

  useEffect(() => {
    if (lastEvent) fetchData();
  }, [lastEvent]);

  if (milestones.length === 0) {
    return (
      <div style={styles.container}>
        <h3 style={styles.heading}>Progress Timeline</h3>
        <div style={styles.empty}>No milestones found</div>
      </div>
    );
  }

  const totalSteps = milestones.length;
  const svgWidth = 900;
  const chartWidth = svgWidth - LEFT_LABEL_WIDTH - CHART_PADDING_RIGHT;
  const svgHeight = milestones.length * ROW_HEIGHT + 20;

  const getBarX = (index: number) => LEFT_LABEL_WIDTH + (index / totalSteps) * chartWidth;
  const getBarWidth = () => Math.max(chartWidth / totalSteps - 4, 20);

  const milestoneIndexMap = new Map(milestones.map((m, i) => [m.id, i]));

  return (
    <div style={styles.container}>
      <h3 style={styles.heading}>Progress Timeline</h3>
      <div style={styles.legend}>
        {Object.entries(STATUS_COLORS).map(([status, color]) => (
          <span key={status} style={styles.legendItem}>
            <span style={styles.legendDot(color)} />
            {status.charAt(0).toUpperCase() + status.slice(1)}
          </span>
        ))}
      </div>
      <svg
        width="100%"
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        style={{ display: 'block' }}
      >
        {/* Dependency arrows */}
        {milestones.map((m, i) =>
          (m.dependsOn ?? []).map((depId) => {
            const depIndex = milestoneIndexMap.get(depId);
            if (depIndex === undefined) return null;
            const fromX = getBarX(depIndex) + getBarWidth();
            const fromY = depIndex * ROW_HEIGHT + 10 + BAR_HEIGHT / 2;
            const toX = getBarX(i);
            const toY = i * ROW_HEIGHT + 10 + BAR_HEIGHT / 2;
            return (
              <g key={`${depId}-${m.id}`}>
                <line
                  x1={fromX}
                  y1={fromY}
                  x2={toX}
                  y2={toY}
                  stroke="#555"
                  strokeWidth={1.5}
                  strokeDasharray="4,3"
                  markerEnd="url(#arrowhead)"
                />
              </g>
            );
          })
        )}
        <defs>
          <marker
            id="arrowhead"
            markerWidth="8"
            markerHeight="6"
            refX="8"
            refY="3"
            orient="auto"
          >
            <polygon points="0 0, 8 3, 0 6" fill="#555" />
          </marker>
        </defs>

        {/* Bars and labels */}
        {milestones.map((m, i) => {
          const x = getBarX(i);
          const y = i * ROW_HEIGHT + 10;
          const w = getBarWidth();
          const color = STATUS_COLORS[m.status] || '#666';

          return (
            <g key={m.id}>
              {/* Label */}
              <text
                x={LEFT_LABEL_WIDTH - 12}
                y={y + BAR_HEIGHT / 2 + 5}
                textAnchor="end"
                fill="#ccc"
                fontSize="12"
              >
                {m.name.length > 22 ? m.name.slice(0, 20) + '...' : m.name}
              </text>

              {/* Bar */}
              <rect
                x={x}
                y={y}
                width={w}
                height={BAR_HEIGHT}
                rx={4}
                fill={color}
                opacity={m.status === 'pending' ? 0.5 : 0.85}
              />

              {/* Run count annotation */}
              {m.status === 'active' && (
                <text
                  x={x + w + 8}
                  y={y + BAR_HEIGHT / 2 + 4}
                  fill="#aaa"
                  fontSize="11"
                >
                  Run #{m.runNumber}
                </text>
              )}

              {/* Status label inside bar */}
              <text
                x={x + w / 2}
                y={y + BAR_HEIGHT / 2 + 4}
                textAnchor="middle"
                fill="#fff"
                fontSize="10"
                fontWeight={600}
              >
                {m.status.toUpperCase()}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

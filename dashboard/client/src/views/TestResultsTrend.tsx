import { useState, useEffect } from 'react';

interface RawTrend {
  id: string;
  gate_type: string;
  passed: number;
  actual: string;
  milestone_name: string;
  gate_description: string;
}

interface DataPoint {
  evaluation: number;
  passRate: number;
  coverage?: number;
  label: string;
  passed: boolean;
}

interface Props {
  projectId: string;
  lastEvent: unknown;
}

const CHART_WIDTH = 800;
const CHART_HEIGHT = 300;
const PADDING = { top: 30, right: 40, bottom: 40, left: 55 };
const INNER_WIDTH = CHART_WIDTH - PADDING.left - PADDING.right;
const INNER_HEIGHT = CHART_HEIGHT - PADDING.top - PADDING.bottom;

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
    gap: '20px',
    marginBottom: '12px',
    fontSize: '12px',
  } as React.CSSProperties,
  legendItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  } as React.CSSProperties,
  legendLine: (color: string) => ({
    width: '20px',
    height: '3px',
    background: color,
    borderRadius: '2px',
  }) as React.CSSProperties,
  empty: {
    color: '#666',
    textAlign: 'center' as const,
    padding: '40px',
  } as React.CSSProperties,
};

export default function TestResultsTrend({ projectId, lastEvent }: Props) {
  const [data, setData] = useState<DataPoint[]>([]);
  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    text: string;
  } | null>(null);

  const fetchData = () => {
    fetch(`/api/projects/${projectId}/test-trends`)
      .then((res) => res.json())
      .then((raw: RawTrend[]) => {
        // Compute running pass rate from raw gate results
        let passCount = 0;
        const points: DataPoint[] = [];
        const testResults = raw.filter((r) => r.gate_type === 'test' || r.gate_type === 'custom');
        for (let i = 0; i < testResults.length; i++) {
          if (testResults[i].passed) passCount++;
          points.push({
            evaluation: i + 1,
            passRate: (passCount / (i + 1)) * 100,
            label: `${testResults[i].milestone_name}: ${testResults[i].gate_description}`,
            passed: !!testResults[i].passed,
          });
        }
        // Add coverage points
        const coverageResults = raw.filter((r) => r.gate_type === 'coverage');
        for (let i = 0; i < coverageResults.length; i++) {
          const val = parseFloat(coverageResults[i].actual);
          if (points[i]) {
            points[i].coverage = isNaN(val) ? undefined : val;
          }
        }
        setData(points);
      })
      .catch(() => {});
  };

  useEffect(() => {
    fetchData();
  }, [projectId]);

  useEffect(() => {
    if (lastEvent) fetchData();
  }, [lastEvent]);

  if (data.length === 0) {
    return (
      <div style={styles.container}>
        <h3 style={styles.heading}>Test Results Trend</h3>
        <div style={styles.empty}>No test data available</div>
      </div>
    );
  }

  const hasCoverage = data.some((d) => d.coverage != null);
  const maxEval = Math.max(...data.map((d) => d.evaluation));
  const minEval = Math.min(...data.map((d) => d.evaluation));
  const evalRange = maxEval - minEval || 1;

  const scaleX = (val: number) =>
    PADDING.left + ((val - minEval) / evalRange) * INNER_WIDTH;
  const scaleY = (pct: number) =>
    PADDING.top + INNER_HEIGHT - (pct / 100) * INNER_HEIGHT;

  const buildLine = (points: { x: number; y: number }[]) =>
    points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');

  const passPoints = data.map((d) => ({
    x: scaleX(d.evaluation),
    y: scaleY(d.passRate),
    label: `Eval #${d.evaluation}: ${d.passRate.toFixed(1)}% pass`,
  }));

  const coveragePoints = hasCoverage
    ? data
        .filter((d) => d.coverage != null)
        .map((d) => ({
          x: scaleX(d.evaluation),
          y: scaleY(d.coverage!),
          label: `Eval #${d.evaluation}: ${d.coverage!.toFixed(1)}% coverage`,
        }))
    : [];

  const yTicks = [0, 25, 50, 75, 100];

  const xTickCount = Math.min(data.length, 8);
  const xStep = Math.max(1, Math.floor(data.length / xTickCount));
  const xTicks = data.filter((_, i) => i % xStep === 0).map((d) => d.evaluation);

  return (
    <div style={styles.container}>
      <h3 style={styles.heading}>Test Results Trend</h3>
      <div style={styles.legend}>
        <span style={styles.legendItem}>
          <span style={styles.legendLine('#28a745')} />
          Pass Rate
        </span>
        {hasCoverage && (
          <span style={styles.legendItem}>
            <span style={styles.legendLine('#0078d4')} />
            Coverage
          </span>
        )}
      </div>
      <svg
        width="100%"
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        style={{ display: 'block' }}
        onMouseLeave={() => setTooltip(null)}
      >
        {/* Grid lines */}
        {yTicks.map((t) => (
          <g key={`y-${t}`}>
            <line
              x1={PADDING.left}
              y1={scaleY(t)}
              x2={PADDING.left + INNER_WIDTH}
              y2={scaleY(t)}
              stroke="#2a2a4e"
              strokeWidth={1}
            />
            <text
              x={PADDING.left - 10}
              y={scaleY(t) + 4}
              textAnchor="end"
              fill="#666"
              fontSize="11"
            >
              {t}%
            </text>
          </g>
        ))}

        {/* X-axis labels */}
        {xTicks.map((t) => (
          <text
            key={`x-${t}`}
            x={scaleX(t)}
            y={CHART_HEIGHT - 8}
            textAnchor="middle"
            fill="#666"
            fontSize="11"
          >
            #{t}
          </text>
        ))}

        {/* Axes */}
        <line
          x1={PADDING.left}
          y1={PADDING.top}
          x2={PADDING.left}
          y2={PADDING.top + INNER_HEIGHT}
          stroke="#444"
          strokeWidth={1}
        />
        <line
          x1={PADDING.left}
          y1={PADDING.top + INNER_HEIGHT}
          x2={PADDING.left + INNER_WIDTH}
          y2={PADDING.top + INNER_HEIGHT}
          stroke="#444"
          strokeWidth={1}
        />

        {/* Pass rate line */}
        <path
          d={buildLine(passPoints)}
          fill="none"
          stroke="#28a745"
          strokeWidth={2}
        />

        {/* Coverage line */}
        {hasCoverage && coveragePoints.length > 1 && (
          <path
            d={buildLine(coveragePoints)}
            fill="none"
            stroke="#0078d4"
            strokeWidth={2}
            strokeDasharray="6,3"
          />
        )}

        {/* Pass rate data points */}
        {passPoints.map((p, i) => (
          <circle
            key={`pass-${i}`}
            cx={p.x}
            cy={p.y}
            r={4}
            fill="#28a745"
            stroke="#16213e"
            strokeWidth={2}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() =>
              setTooltip({ x: p.x, y: p.y - 14, text: p.label })
            }
            onMouseLeave={() => setTooltip(null)}
          />
        ))}

        {/* Coverage data points */}
        {coveragePoints.map((p, i) => (
          <circle
            key={`cov-${i}`}
            cx={p.x}
            cy={p.y}
            r={4}
            fill="#0078d4"
            stroke="#16213e"
            strokeWidth={2}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() =>
              setTooltip({ x: p.x, y: p.y - 14, text: p.label })
            }
            onMouseLeave={() => setTooltip(null)}
          />
        ))}

        {/* Tooltip */}
        {tooltip && (
          <g>
            <rect
              x={tooltip.x - 70}
              y={tooltip.y - 20}
              width={140}
              height={22}
              rx={4}
              fill="#1a1a2e"
              stroke="#0f3460"
              strokeWidth={1}
            />
            <text
              x={tooltip.x}
              y={tooltip.y - 5}
              textAnchor="middle"
              fill="#e0e0e0"
              fontSize="11"
            >
              {tooltip.text}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

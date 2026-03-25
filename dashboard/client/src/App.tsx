import { useState, useEffect } from 'react';
import { useWebSocket } from './hooks/useWebSocket';
import ProgressTimeline from './views/ProgressTimeline';
import GateStatusPanel from './views/GateStatusPanel';
import DecisionLog from './views/DecisionLog';
import HumanDecisionQueue from './views/HumanDecisionQueue';
import TestResultsTrend from './views/TestResultsTrend';

type View = 'timeline' | 'gates' | 'decisions' | 'queue' | 'trends';

interface Project {
  id: string;
  name: string;
}

interface MilestoneInfo {
  id: string;
  status: string;
}

const tabs: { key: View; label: string }[] = [
  { key: 'timeline', label: 'Timeline' },
  { key: 'gates', label: 'Gates' },
  { key: 'decisions', label: 'Decisions' },
  { key: 'queue', label: 'Human Queue' },
  { key: 'trends', label: 'Test Trends' },
];

const styles = {
  body: {
    margin: 0,
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    background: '#1a1a2e',
    color: '#e0e0e0',
    minHeight: '100vh',
  } as React.CSSProperties,
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '12px 24px',
    background: '#16213e',
    borderBottom: '1px solid #0f3460',
  } as React.CSSProperties,
  title: {
    fontSize: '20px',
    fontWeight: 700,
    color: '#0078d4',
    margin: 0,
  } as React.CSSProperties,
  headerRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
  } as React.CSSProperties,
  select: {
    background: '#1a1a2e',
    color: '#e0e0e0',
    border: '1px solid #0f3460',
    borderRadius: '4px',
    padding: '6px 12px',
    fontSize: '14px',
    cursor: 'pointer',
  } as React.CSSProperties,
  connectionDot: (connected: boolean) => ({
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    background: connected ? '#28a745' : '#dc3545',
    display: 'inline-block',
    title: connected ? 'Connected' : 'Disconnected',
  }) as React.CSSProperties,
  nav: {
    display: 'flex',
    gap: '0',
    background: '#16213e',
    borderBottom: '2px solid #0f3460',
    paddingLeft: '24px',
  } as React.CSSProperties,
  tab: (active: boolean) => ({
    padding: '10px 20px',
    cursor: 'pointer',
    background: 'transparent',
    border: 'none',
    color: active ? '#0078d4' : '#999',
    fontWeight: active ? 600 : 400,
    fontSize: '14px',
    borderBottom: active ? '2px solid #0078d4' : '2px solid transparent',
    marginBottom: '-2px',
    transition: 'color 0.2s',
  }) as React.CSSProperties,
  content: {
    padding: '24px',
    maxWidth: '1400px',
    margin: '0 auto',
  } as React.CSSProperties,
  empty: {
    textAlign: 'center' as const,
    padding: '60px 20px',
    color: '#666',
    fontSize: '16px',
  } as React.CSSProperties,
};

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [milestones, setMilestones] = useState<MilestoneInfo[]>([]);
  const [activeView, setActiveView] = useState<View>('timeline');
  const { lastEvent, connected } = useWebSocket();

  useEffect(() => {
    fetch('/api/projects')
      .then((res) => res.json())
      .then((data: Project[]) => {
        setProjects(data);
        if (data.length > 0 && !selectedProjectId) {
          setSelectedProjectId(data[0].id);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedProjectId) return;
    fetch(`/api/projects/${selectedProjectId}/milestones`)
      .then((res) => res.json())
      .then((data: MilestoneInfo[]) => setMilestones(data))
      .catch(() => {});
  }, [selectedProjectId, lastEvent]);

  const activeMilestone = milestones.find((m) => m.status === 'active') ?? milestones[0];
  const activeMilestoneId = activeMilestone?.id;

  const renderView = () => {
    if (!selectedProjectId) {
      return <div style={styles.empty}>Select a project to begin</div>;
    }
    switch (activeView) {
      case 'timeline':
        return <ProgressTimeline projectId={selectedProjectId} lastEvent={lastEvent} />;
      case 'gates':
        return activeMilestoneId ? (
          <GateStatusPanel milestoneId={activeMilestoneId} lastEvent={lastEvent} />
        ) : (
          <div style={styles.empty}>No active milestone</div>
        );
      case 'decisions':
        return activeMilestoneId ? (
          <DecisionLog milestoneId={activeMilestoneId} lastEvent={lastEvent} />
        ) : (
          <div style={styles.empty}>No active milestone</div>
        );
      case 'queue':
        return <HumanDecisionQueue lastEvent={lastEvent} />;
      case 'trends':
        return <TestResultsTrend projectId={selectedProjectId} lastEvent={lastEvent} />;
    }
  };

  return (
    <div style={styles.body}>
      <header style={styles.header}>
        <h1 style={styles.title}>Odysseus</h1>
        <div style={styles.headerRight}>
          <select
            style={styles.select}
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
          >
            {projects.length === 0 && <option value="">No projects</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <span
            style={styles.connectionDot(connected)}
            title={connected ? 'WebSocket connected' : 'WebSocket disconnected'}
          />
        </div>
      </header>
      <nav style={styles.nav}>
        {tabs.map((t) => (
          <button
            key={t.key}
            style={styles.tab(activeView === t.key)}
            onClick={() => setActiveView(t.key)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <main style={styles.content}>{renderView()}</main>
    </div>
  );
}

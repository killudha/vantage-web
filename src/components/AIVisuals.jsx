import React from 'react';

const COLORS = ['#2563eb', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#64748b'];

const displayValue = (value, format) => {
  if (value == null || value === '') return '-';
  return format === 'percent' ? `${value}%` : String(value);
};

export const AIDataTable = ({ visual, onOpenProject }) => {
  const columns = Array.isArray(visual.columns) ? visual.columns : [];
  const rows = Array.isArray(visual.rows) ? visual.rows : [];
  const exportCsv = () => {
    const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const csv = [
      columns.map((column) => escape(column.label)).join(','),
      ...rows.map((row) => columns.map((column) => escape(row[column.key])).join(','))
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${String(visual.title || 'vantage-results').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="ai-visual ai-table-visual">
      <div className="ai-visual-header">
        <h4>{visual.title}</h4>
        {rows.length > 0 && <button type="button" onClick={exportCsv}>Export CSV</button>}
      </div>
      {rows.length === 0 ? <p className="ai-empty">No matching records.</p> : (
        <div className="ai-table-scroll">
          <table>
            <thead><tr>{columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr></thead>
            <tbody>
              {rows.map((row, index) => (
                <tr
                  key={`${row.projectId || row.taskId || row.label || index}-${index}`}
                  onClick={() => row.projectId && onOpenProject && onOpenProject(row.projectId, row.taskId, row.projectName)}
                  className={row.projectId ? 'ai-clickable-row' : ''}
                >
                  {columns.map((column) => (
                    <td key={column.key} title={displayValue(row[column.key], column.format)}>
                      {displayValue(row[column.key], column.format)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

export const AIBarChart = ({ visual }) => {
  const data = (visual.data || []).filter((item) => item && item.label);
  const max = Math.max(...data.map((item) => Number(item.value) || 0), 1);
  return (
    <section className="ai-visual ai-chart-visual">
      <h4>{visual.title}</h4>
      {data.length === 0 ? <p className="ai-empty">No chart data.</p> : (
        <div className="ai-bar-chart">
          {data.map((item, index) => (
            <div className="ai-bar-row" key={`${item.label}-${index}`}>
              <span className="ai-bar-label" title={item.label}>{item.label}</span>
              <div className="ai-bar-track"><div className="ai-bar-fill" style={{ width: `${Math.max(2, (Number(item.value) / max) * 100)}%`, background: COLORS[index % COLORS.length] }} /></div>
              <strong>{item.value}</strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export const AIPieChart = ({ visual }) => {
  const data = (visual.data || []).filter((item) => Number(item.value) > 0);
  const total = data.reduce((sum, item) => sum + Number(item.value), 0);
  const stops = data.map((item, index) => {
    const previousTotal = data.slice(0, index).reduce((sum, entry) => sum + Number(entry.value), 0);
    const start = total ? (previousTotal / total) * 360 : 0;
    const end = total ? ((previousTotal + Number(item.value)) / total) * 360 : 0;
    return `${COLORS[index % COLORS.length]} ${start}deg ${end}deg`;
  });
  return (
    <section className="ai-visual ai-chart-visual">
      <h4>{visual.title}</h4>
      {total === 0 ? <p className="ai-empty">No chart data.</p> : (
        <div className="ai-pie-layout">
          <div className="ai-pie" style={{ background: `conic-gradient(${stops.join(',')})` }} />
          <div className="ai-chart-legend">
            {data.map((item, index) => (
              <div key={`${item.label}-${index}`}><i style={{ background: COLORS[index % COLORS.length] }} /><span>{item.label}</span><strong>{item.value}</strong></div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

export const AIComparison = ({ visual, onOpenProject }) => (
  <AIDataTable visual={visual} onOpenProject={onOpenProject} />
);

export const AIProjectCard = ({ visual, onOpenProject }) => {
  const project = visual.data || {};
  return (
    <section className="ai-visual ai-project-card">
      <div>
        <span className="ai-project-id">{project.projectId || '-'}</span>
        <h4>{visual.title}</h4>
        <p><strong>Status:</strong> {project.status || '-'}</p>
        <p><strong>PM:</strong> {project.projectManager || '-'}</p>
        <p><strong>Progress:</strong> {project.progressPercent ?? 0}%</p>
      </div>
      {project.projectId && <button type="button" onClick={() => onOpenProject(project.projectId, '', project.projectName)}>Open Project</button>}
    </section>
  );
};

export const AITimeline = ({ visual }) => {
  const rows = (visual.rows || []).filter((row) => row.planStart || row.planEnd);
  return (
    <section className="ai-visual ai-timeline">
      <h4>{visual.title}</h4>
      {rows.length === 0 ? <p className="ai-empty">No timeline dates are available.</p> : (
        <div className="ai-timeline-list">
          {rows.map((row, index) => (
            <div className="ai-timeline-row" key={`${row.taskId || index}-${index}`}>
              <div><strong>{row.taskName || row.taskId || 'Task'}</strong><span>{row.status || '-'}</span></div>
              <div className="ai-timeline-dates">
                <span>Plan: {row.planStart || '-'} to {row.planEnd || '-'}</span>
                <span>Actual: {row.actualStart || '-'} to {row.actualEnd || '-'}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export const AIVisualRenderer = ({ visuals = [], onOpenProject, onOpenProjectById }) => (
  <div className="ai-visual-list">
    {visuals.map((visual, index) => {
      const key = `${visual.type}-${visual.title}-${index}`;
      if (visual.type === 'table') return <AIDataTable key={key} visual={visual} onOpenProject={onOpenProjectById} />;
      if (visual.type === 'pie') return <AIPieChart key={key} visual={visual} />;
      if (visual.type === 'bar') return <AIBarChart key={key} visual={visual} />;
      if (visual.type === 'comparison') return <AIComparison key={key} visual={visual} onOpenProject={onOpenProjectById} />;
      if (visual.type === 'projectCard') return <AIProjectCard key={key} visual={visual} onOpenProject={onOpenProjectById} />;
      if (visual.type === 'timeline') return <AITimeline key={key} visual={visual} />;
      return null;
    })}
  </div>
);

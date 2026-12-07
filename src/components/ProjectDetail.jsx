import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { API_URL } from '../config.js';
import { getTaskColumn } from '../utils/projectAlerts.js';
import '../styles/Dashboard.css';
import '../styles/ProjectDetail.css';
import {
  FiGrid,
  FiFolder,
  FiMessageSquare,
  FiArrowLeft,
  FiChevronsLeft,
  FiChevronsRight,
  FiChevronDown,
  FiChevronUp,
  FiMoreHorizontal,
  FiLogOut,
  FiMoon,
  FiSun,
  FiUser,
  FiCalendar,
  FiTag
} from 'react-icons/fi';

const getTaskPic = (pic) => String(pic ?? '').trim() || 'Unassigned';

const getTaskIdLabel = (taskId) => {
  const id = String(taskId ?? '');
  return id.trim() ? id : 'Task ID unavailable';
};

const truncateText = (value, maxLength) => {
  const text = String(value ?? '');
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
};

const ProjectDetail = ({
  onLogout,
  activeTab = 'detail',
  onNavigate,
  onBack,
  project,
  sidebarCollapsed: controlledSidebarCollapsed,
  onToggleSidebar,
  userName = 'User',
  userAvatar = 'https://via.placeholder.com/40'
}) => {
  const [localSidebarCollapsed, setLocalSidebarCollapsed] = useState(false);
  const sidebarCollapsed =
    typeof controlledSidebarCollapsed === 'boolean'
      ? controlledSidebarCollapsed
      : localSidebarCollapsed;

  const handleToggleSidebar = () => {
    if (onToggleSidebar) {
      onToggleSidebar();
    } else {
      setLocalSidebarCollapsed((prev) => !prev);
    }
  };

  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('vantage_theme') === 'dark');

  useEffect(() => {
    localStorage.setItem('vantage_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const [loading, setLoading] = useState(true);
  const [detailError, setDetailError] = useState('');
  const [projectManager, setProjectManager] = useState('');
  const [collapsedColumns, setCollapsedColumns] = useState({});

  const [tasks, setTasks] = useState({
    planning: [],
    onProgress: [],
    delayed: [],
    done: []
  });

  const [popupTask, setPopupTask] = useState(null);

  const projectName =
    project?.projectName || project?.title || project?.rawData?.['Project Name'] || 'Project';
  const projectId = project?.projectId ?? project?.rawData?.['Project ID'];
  const matchedTaskId = String(project?.matchedTaskId ?? '').trim();
  const projectPM = projectManager || project?.pm || 'PM NAME';

  useEffect(() => {
    const fetchProjectDetails = async () => {
      if (!project) {
        setDetailError('Project tidak valid atau tidak dapat ditentukan.');
        setLoading(false);
        return;
      }

      setLoading(true);
      setDetailError('');
      setProjectManager('');

      const token = localStorage.getItem('vantage_token');
      if (!token) {
        if (onLogout) onLogout();
        setDetailError('Sesi login tidak tersedia.');
        setLoading(false);
        return;
      }

      try {
        const response = await axios.get(`${API_URL}/api/projects`, {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (response.data?.success) {
          const allData = response.data.data || [];

          const hasProjectId = projectId != null && String(projectId) !== '';
          const projectTasks = allData.filter((item) => {
            if (hasProjectId) {
              return String(item['Project ID'] ?? '').trim() === String(projectId).trim();
            }

            const itemProjName = String(
              item['Project Name'] || item['Title'] || item['Nama Project'] || ''
            )
              .trim()
              .toLowerCase();
            const currentProjName = String(projectName).trim().toLowerCase();
            return itemProjName === currentProjName;
          });
          if (projectTasks.length === 0) {
            setDetailError('Data detail project tidak ditemukan. Coba kembali ke daftar proyek atau muat ulang data.');
          }

          const projectManagerFromRows =
            projectTasks
              .map((row) => String(row.projectManager || row['Project Manager'] || row['PM'] || '').trim())
              .find(Boolean) || '';
          setProjectManager(projectManagerFromRows);

          const mappedTasks = projectTasks.map((row) => {
            let phaseVal = row['Phase'] || row['phase'] || 'Back End';
            let taskVal = row['Task / Step'] || row['Task'] || row['task'] || '';
            if (!String(taskVal).trim()) {
              taskVal = String(row['Task ID'] ?? '').trim() || 'Unnamed task';
            }
            let remarkVal = row['Remark'] || row['remark'] || row['Findings'] || 'Tidak ada catatan.';
            let complexityVal = row['Complexity'] || row['complexity'] || 'High';
            let segmentVal = row['Segment'] || row['segment'] || row['Segmen'] || '-';
            let planStartVal = row['Plan Start'] || row['plannedStart'] || '-';
            let planEndVal = row['Plan End'] || row['plannedEnd'] || '-';

            Object.keys(row).forEach((key) => {
              const cleanKey = key.toLowerCase().trim();

              if (cleanKey.includes('phase')) phaseVal = row[key];
              if (cleanKey.includes('task') || cleanKey.includes('step')) taskVal = row[key];
              if (cleanKey.includes('remark') || cleanKey.includes('finding')) remarkVal = row[key];
              if (cleanKey.includes('complex')) complexityVal = row[key];
              if (cleanKey.includes('segmen')) segmentVal = row[key];
              if (cleanKey === 'plan start' || cleanKey === 'plannedstart') planStartVal = row[key];
              if (cleanKey === 'plan end' || cleanKey === 'plannedend') planEndVal = row[key];
            });

            return {
              taskId: row['Task ID'] == null ? '' : String(row['Task ID']),
              category: String(phaseVal || 'Back End'),
              title: String(taskVal || 'UAT'),
              desc: String(remarkVal || 'Tidak ada catatan.'),
              priority: String(complexityVal || 'High'),
              segment: String(segmentVal || '-'),
              planStart: String(planStartVal || '-'),
              planEnd: String(planEndVal || '-'),
              computedStatus: String(row.computedStatus || row['Status'] || '').trim(),
              condition: String(row.condition || row['Condition'] || '').trim(),
              rawStatus: String(row.computedStatus || row['Status'] || '').toLowerCase(),
              pic: getTaskPic(row.pic || row['PIC']),
              task: String(taskVal || 'UAT')
            };
          });

          const grouped = {
            planning: [],
            onProgress: [],
            delayed: [],
            done: []
          };

          mappedTasks.forEach((task) => {
            const column = getTaskColumn(task);
            grouped[column].push(task);
          });

          setTasks(grouped);
        }
      } catch (err) {
        console.error('Gagal memuat detail project:', err);
        setDetailError('Detail project gagal dimuat. Silakan kembali dan coba lagi.');
      } finally {
        setLoading(false);
      }
    };

    fetchProjectDetails();
  }, [project, projectId, projectName, onLogout]);

  const toggleColumnCollapse = (key) => {
    setCollapsedColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleOpenPopup = (task) => {
    setPopupTask(task);
  };

  // Satu-satunya tombol back di halaman ini
  const handleBack = () => {
    if (onBack) onBack();
    else if (onNavigate) onNavigate('projects');
  };

  const columnsConfig = [
    { key: 'planning', label: 'Planning', dotClass: 'planning', items: tasks.planning },
    { key: 'onProgress', label: 'On Progress', dotClass: 'progress', items: tasks.onProgress },
    { key: 'delayed', label: 'Delayed', dotClass: 'delayed', items: tasks.delayed },
    { key: 'done', label: 'Done', dotClass: 'done', items: tasks.done }
  ];

  return (
    <div
      className={`dashboard-container ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}
      data-theme={darkMode ? 'dark' : 'light'}
    >
      <aside className="sidebar">
        <div className="sidebar-top">
          <div className="sidebar-top-row">
            <div className="sidebar-logo-circle">
              <span className="sidebar-logo-text">VANTAGE</span>
            </div>
            <button
              type="button"
              className="sidebar-collapse-btn-small"
              onClick={handleToggleSidebar}
              aria-label="Toggle Sidebar"
            >
              {sidebarCollapsed ? <FiChevronsRight size={14} /> : <FiChevronsLeft size={14} />}
            </button>
          </div>
          <hr className="sidebar-divider" />
        </div>

        <nav className="sidebar-menu">
          <button
            type="button"
            className={`menu-item ${activeTab === 'overview' ? 'active' : ''}`}
            onClick={() => onNavigate && onNavigate('overview')}
          >
            <FiGrid className="menu-icon" />
            <span className="menu-text">Overview</span>
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'projects' || activeTab === 'detail' ? 'active' : ''}`}
            onClick={() => onNavigate && onNavigate('projects')}
          >
            <FiFolder className="menu-icon" />
            <span className="menu-text">Projects List</span>
          </button>
          <button
            type="button"
            className={`menu-item ${activeTab === 'assistant' ? 'active' : ''}`}
            onClick={() => onNavigate && onNavigate('assistant')}
          >
            <FiMessageSquare className="menu-icon" />
            <span className="menu-text">AI Assistant</span>
          </button>
        </nav>

        <div className="sidebar-bottom">
          <button type="button" className="logout-btn" onClick={onLogout} title="Logout">
            <FiLogOut className="logout-icon" />
            <span className="logout-text">Logout</span>
          </button>
        </div>
      </aside>

      <main className="detail-page-container">
        <header className="detail-top-header">
          <div className="detail-header-left">
            <button
              type="button"
              className="detail-back-btn"
              onClick={handleBack}
              title="Kembali"
              aria-label="Kembali ke halaman sebelumnya"
            >
              <FiArrowLeft size={18} />
            </button>

            <div className="detail-title-pill">
              <h1>PROJECT DETAILS</h1>
            </div>
          </div>

          <div className="detail-header-right">
            <button
              type="button"
              className="notification-bell"
              onClick={() => setDarkMode((prev) => !prev)}
              title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle Theme"
            >
              {darkMode ? <FiSun className="bell-icon" /> : <FiMoon className="bell-icon" />}
            </button>

            <div className="detail-user-chip">
              <span>{userName}</span>
              <img src={userAvatar} alt={userName} />
            </div>
          </div>
        </header>

        <div className="detail-project-meta-bar">
          <button
            type="button"
            className="project-name-btn"
            title={`Proyek: ${projectName}`}
          >
            <h2>{projectName}</h2>
          </button>

          <div className="pm-info-pill">
            <span className="pm-label">PM</span>
            <span className="pm-name">{projectPM}</span>
          </div>
        </div>

        <section className="kanban-board-grid">
          {loading ? (
            <div className="kanban-loading-card">Memuat data detail project...</div>
          ) : detailError ? (
            <div className="kanban-loading-card" role="alert">
              <p>{detailError}</p>
              <button type="button" className="vantage-open-btn" onClick={handleBack}>Kembali</button>
            </div>
          ) : (
            columnsConfig.map((col) => {
              const isCollapsed = Boolean(collapsedColumns[col.key]);

              return (
                <div key={col.key} className="kanban-column">
                  <div className="column-header-surface">
                    <div className="column-header-left">
                      <span className={`column-status-dot ${col.dotClass}`} />
                      <span className="column-title-text">{col.label}</span>
                      <span className="count-badge">{col.items.length}</span>
                    </div>

                    <div className="column-header-actions">
                      <button
                        type="button"
                        className="column-icon-btn"
                        onClick={() => toggleColumnCollapse(col.key)}
                        title={isCollapsed ? 'Buka daftar task' : 'Lipat daftar task'}
                        aria-label={`Toggle kolom ${col.label}`}
                      >
                        {isCollapsed ? <FiChevronDown size={15} /> : <FiChevronUp size={15} />}
                      </button>
                      <button
                        type="button"
                        className="column-icon-btn"
                        onClick={() => toggleColumnCollapse(col.key)}
                        title={`Opsi kolom ${col.label}`}
                        aria-label={`Opsi kolom ${col.label}`}
                      >
                        <FiMoreHorizontal size={15} />
                      </button>
                    </div>
                  </div>

                  {!isCollapsed && (
                    <div className="task-list">
                      {col.items.length === 0 ? (
                        <div className="kanban-empty-slot">Tidak ada task di {col.label}</div>
                      ) : (
                        col.items.map((task, index) => (
                          <TaskCard
                            key={task.taskId || index}
                            task={task}
                            dotClass={col.dotClass}
                            highlighted={Boolean(matchedTaskId) && String(task.taskId).trim().toLowerCase() === matchedTaskId.toLowerCase()}
                            onOpenPopup={() => handleOpenPopup(task)}
                          />
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </section>

        {popupTask && (
          <div className="specs-modal-overlay" onClick={() => setPopupTask(null)}>
            <div className="specs-modal-content" onClick={(e) => e.stopPropagation()}>
              <div className="specs-modal-header">
                <div className="specs-modal-heading">
                  <h3>{popupTask.title}</h3>
                  <div className="task-id-row specs-task-id-row">
                    <span>Task ID:</span>
                    <strong>{getTaskIdLabel(popupTask.taskId)}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  className="specs-modal-close-btn"
                  onClick={() => setPopupTask(null)}
                >
                  &times;
                </button>
              </div>
              <div className="specs-modal-body">
                <div className="specs-pic-section">
                  <strong>PIC</strong>
                  <span title={getTaskPic(popupTask.pic)}>{getTaskPic(popupTask.pic)}</span>
                </div>
                <p><strong>Phase / Category:</strong> {popupTask.category}</p>
                <p><strong>Complexity / Priority:</strong> {popupTask.priority}</p>
                <p><strong>Segment:</strong> {popupTask.segment}</p>
                <p><strong>Schedule:</strong> {popupTask.planStart} — {popupTask.planEnd}</p>
                <p><strong>Task / Step:</strong> {popupTask.title}</p>
                <p><strong>Remarks:</strong> {popupTask.desc}</p>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

const TaskCard = ({ task, dotClass, highlighted, onOpenPopup }) => {
  const taskPic = getTaskPic(task.pic);
  const remark = String(task.desc ?? '');

  return (
    <div className={`kanban-task-card${highlighted ? ' is-matched-task' : ''}`}>
      <div className="task-card-top">
        <div className="task-top-badges">
          <span className="task-category-pill">
            <FiTag size={11} />
            <span>{task.category}</span>
          </span>
          <span className="task-priority-pill">{task.priority}</span>
        </div>
        <span className={`task-corner-dot ${dotClass}`} title={task.computedStatus || dotClass} />
      </div>

      <h4 className="task-title">{task.title}</h4>
      <div className="task-id-row">
        <span>Task ID:</span>
        <strong>{getTaskIdLabel(task.taskId)}</strong>
      </div>

      <p className="task-desc" title={remark}>
        <strong>Remarks:</strong> {truncateText(remark, 72)}
      </p>

      <div className="task-pic-row">
        <FiUser size={12} className="task-pic-icon" />
        <span className="task-pic-label">PIC:</span>
        <span className="task-pic-value" title={taskPic}>{truncateText(taskPic, 24)}</span>
      </div>

      <div className="task-card-footer">
        <div className="task-meta-pills">
          <span className="meta-pill">{task.segment}</span>
          <span className="meta-pill">
            <FiCalendar size={10} />
            <span>{task.planEnd}</span>
          </span>
        </div>

        <button type="button" className="view-specs-btn" onClick={onOpenPopup}>
          View Specs
        </button>
      </div>
    </div>
  );
};

export default ProjectDetail;
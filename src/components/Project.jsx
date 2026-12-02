import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { API_URL } from '../config.js';
import '../styles/Dashboard.css';
import '../styles/Project.css';
import { 
  FiGrid, 
  FiFolder, 
  FiMessageSquare,
  FiSearch, 
  FiChevronsLeft,
  FiChevronsRight,
  FiLogOut,
  FiChevronDown,
  FiMoreHorizontal,
  FiRotateCcw,
  FiMoon,
  FiSun,
  FiCalendar,
  FiUser
} from 'react-icons/fi';

const Project = ({ 
  onLogout, 
  activeTab = 'projects', 
  onNavigate, 
  onSelectProject,
  sidebarCollapsed,
  onToggleSidebar,
  initialStatusFilter = 'All Statuses',
  initialProjectScope = null,
  userName,
  userAvatar,
  onUpdateProfile 
}) => {
  // Sinkronisasi tema dengan Overview (localStorage)
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('vantage_theme') === 'dark');

  useEffect(() => {
    localStorage.setItem('vantage_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  // State Modal Profile Edit
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [editName, setEditName] = useState(userName);
  const [editAvatar, setEditAvatar] = useState(userAvatar);

  useEffect(() => {
    setEditName(userName);
    setEditAvatar(userAvatar);
  }, [userName, userAvatar]);

  const handleAvatarFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setEditAvatar(reader.result);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSaveProfile = (e) => {
    e.preventDefault();
    if (onUpdateProfile) {
      onUpdateProfile(editName, editAvatar);
    }
    setIsProfileModalOpen(false);
  };

  const [projects, setProjects] = useState([]);
  const [filteredProjects, setFilteredProjects] = useState([]);
  const [loading, setLoading] = useState(true);

  const [dateStart, setDateStart] = useState('');
  const [dateEnd, setDateEnd] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  
  const [pmList, setPmList] = useState([]);
  const [phaseList, setPhaseList] = useState([]);
  const statusList = ['Planning', 'On Going', 'Completed', 'Delayed', 'Due Soon'];

  const [selectedPm, setSelectedPm] = useState('All PM');
  const [selectedPhase, setSelectedPhase] = useState('All Phases');
  const [selectedStatus, setSelectedStatus] = useState(initialStatusFilter || 'All Statuses');
  const [projectScope, setProjectScope] = useState(initialProjectScope);

  // Toggle tampilan List vs Cards (sesuai referensi gambar)
  const [viewMode, setViewMode] = useState('list');
  const [isDatePopoverOpen, setIsDatePopoverOpen] = useState(false);
  const datePopoverRef = useRef(null);

  useEffect(() => {
    setSelectedStatus(initialStatusFilter || 'All Statuses');
    setProjectScope(initialProjectScope);
  }, [initialStatusFilter, initialProjectScope]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (datePopoverRef.current && !datePopoverRef.current.contains(event.target)) {
        setIsDatePopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = viewMode === 'cards' ? 9 : 8;

  useEffect(() => {
    const fetchProjectData = async () => {
      setLoading(true);
      const token = localStorage.getItem('vantage_token');
      
      if (!token) {
        if (onLogout) onLogout();
        return;
      }

      try {
        const response = await axios.get(`${API_URL}/api/projects`, {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (response.data.success) {
          const rawData = response.data.data || [];
          const seenIdCounts = {};
          const duplicateIds = new Set();

          const formattedData = rawData.map((row, index) => {
            const rawId = row['Task ID'] ?? '';
            const cleanId = rawId == null ? '' : String(rawId);
            const baseKey = cleanId || `ROW-${index + 1}`;

            seenIdCounts[baseKey] = (seenIdCounts[baseKey] || 0) + 1;
            const occurrence = seenIdCounts[baseKey];
            const isDuplicateId = cleanId !== '' && occurrence > 1;
            if (isDuplicateId) {
              duplicateIds.add(cleanId);
            }

            const uniqueKey = occurrence > 1 ? `${baseKey}__dup${occurrence}_${index}` : `${baseKey}_${index}`;

            const pmVal = row['Project Manager'] ?? row['PM'] ?? row['PIC'] ?? row['pic'] ?? '-';
            const phaseVal = row['Phase'] ?? row['phase'] ?? '-';
            const rawStatusText = row['Status'] !== undefined && String(row['Status']).trim() !== ''
              ? String(row['Status']).trim()
              : '';
            const baseStatus = row.computedStatus || (rawStatusText || 'On Going');
            const condition = row.condition || 'On Track';
            const statusVal = row.displayStatus || ((baseStatus === 'Planning' && condition === 'Delayed') ? 'Delayed' : baseStatus);
            const projectStatus = String(row.projectStatus || rawStatusText || statusVal);
            
            return {
              id: uniqueKey,
              sheetId: cleanId || '-',
              isDuplicateId,
              rowNumber: index + 1,
              projectId: row['Project ID'] == null ? '' : String(row['Project ID']),
              taskId: cleanId,
              projectName: String(row['Project Name'] ?? row['Title'] ?? row['Nama Project'] ?? '-'),
              title: String(row['Project Name'] ?? row['Title'] ?? row['Nama Project'] ?? '-'),
              phase: String(phaseVal),
              status: String(statusVal),
              projectStatus,
              baseStatus: String(baseStatus),
              condition: String(condition),
              priority: String(row['Priority'] ?? row['priority'] ?? '1'),
              planStart: String(row['Plan Start'] ?? row['plannedStart'] ?? '-'),
              planEnd: String(row['Plan End'] ?? row['plannedEnd'] ?? '-'),
              actualStart: String(row['Actual Start'] ?? row['actualStart'] ?? '-'),
              actualEnd: String(row['Actual End'] ?? row['actualEnd'] ?? '-'),
              pm: String(pmVal),
              rawData: row 
            };
          });

          const projectsById = new Map();
          formattedData.forEach((task) => {
            const projectKey = task.projectId
              ? `id:${task.projectId}`
              : `name:${task.projectName.trim().toLowerCase()}`;
            if (!projectsById.has(projectKey)) {
              projectsById.set(projectKey, {
                ...task,
                id: projectKey,
                projectKey,
                sheetId: task.projectId || task.taskId || '-',
                status: task.projectStatus,
                condition: task.condition,
                taskRows: []
              });
            }

            const project = projectsById.get(projectKey);
            project.taskRows.push(task);
            project.isDuplicateId = project.isDuplicateId || task.isDuplicateId;
            if (task.condition.toLowerCase() === 'delayed') project.condition = 'Delayed';
            else if (
              task.condition.toLowerCase() === 'due soon' &&
              project.condition.toLowerCase() !== 'delayed'
            ) {
              project.condition = 'Due Soon';
            }
          });
          const groupedProjects = Array.from(projectsById.values());

          if (duplicateIds.size > 0) {
            console.warn('Terdeteksi ID duplikat pada data sheet:', Array.from(duplicateIds));
          }

          const uniquePms = Array.from(new Set(formattedData.map(item => item.pm))).filter(Boolean);
          const uniquePhases = Array.from(new Set(formattedData.map(item => item.phase))).filter(Boolean);

          setPmList(uniquePms);
          setPhaseList(uniquePhases);

          setProjects(groupedProjects);
          setFilteredProjects(groupedProjects);
        }
      } catch (err) {
        console.error('Gagal memuat data dari Backend:', err);
        if (err.response?.status === 401 && onLogout) {
          onLogout();
        }
      } finally {
        setLoading(false);
      }
    };

    fetchProjectData();
  }, [onLogout]); 

  useEffect(() => {
    let result = [...projects];
    const projectHasTask = (project, predicate) =>
      (project.taskRows || [project]).some(predicate);

    if (searchQuery.trim() !== '') {
      const q = String(searchQuery).trim().toLowerCase();
      result = result.filter(item => 
        String(item.sheetId).toLowerCase().includes(q) ||
        String(item.projectName).toLowerCase().includes(q) ||
        projectHasTask(item, task =>
          String(task.taskId).toLowerCase().includes(q) ||
          String(task.phase).toLowerCase().includes(q) ||
          String(task.status).toLowerCase().includes(q) ||
          String(task.pm).toLowerCase().includes(q)
        )
      );
    }

    if (selectedPm !== 'All PM') {
      result = result.filter(item => projectHasTask(
        item,
        task => String(task.pm).toLowerCase() === String(selectedPm).toLowerCase()
      ));
    }

    if (selectedPhase !== 'All Phases') {
      result = result.filter(item => projectHasTask(
        item,
        task => String(task.phase).toLowerCase() === String(selectedPhase).toLowerCase()
      ));
    }

    if (selectedStatus !== 'All Statuses') {
      const normalizedSelectedStatus = selectedStatus.toLowerCase();
      if (normalizedSelectedStatus === 'due soon') {
        result = result.filter(item => projectHasTask(
          item,
          task =>
            String(task.baseStatus).toLowerCase() === 'planning' &&
            String(task.condition).toLowerCase() === 'due soon'
        ));
      } else {
        result = result.filter(item => item.projectStatus.toLowerCase() === normalizedSelectedStatus);
      }
    }

    if (Array.isArray(projectScope)) {
      result = result.filter(item => projectScope.includes(item.projectKey));
    }

    if (dateStart) {
      result = result.filter(item => {
        return projectHasTask(item, task => {
          const strPlanStart = String(task.planStart);
          if (!strPlanStart.includes('/')) return false;
          const parts = strPlanStart.split('/');
          if (parts.length === 3) {
            const itemDate = new Date(parts[2], parts[1] - 1, parts[0]);
            return itemDate >= new Date(dateStart);
          }
          return true;
        });
      });
    }

    if (dateEnd) {
      result = result.filter(item => {
        return projectHasTask(item, task => {
          const strPlanEnd = String(task.planEnd);
          if (!strPlanEnd.includes('/')) return false;
          const parts = strPlanEnd.split('/');
          if (parts.length === 3) {
            const itemDate = new Date(parts[2], parts[1] - 1, parts[0]);
            return itemDate <= new Date(dateEnd);
          }
          return true;
        });
      });
    }

    setFilteredProjects(result);
    setCurrentPage(1);
  }, [searchQuery, dateStart, dateEnd, selectedPm, selectedPhase, selectedStatus, projectScope, projects]);

  const totalPages = Math.ceil(filteredProjects.length / itemsPerPage) || 1;
  const indexOfLastItem = currentPage * itemsPerPage;
  const indexOfFirstItem = indexOfLastItem - itemsPerPage;
  const currentItems = filteredProjects.slice(indexOfFirstItem, indexOfLastItem);

  const handlePageChange = (page) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
    }
  };

  const hasActiveFilters =
    selectedPhase !== 'All Phases' ||
    selectedStatus !== 'All Statuses' ||
    selectedPm !== 'All PM' ||
    dateStart !== '' ||
    dateEnd !== '' ||
    searchQuery.trim() !== '';

  const handleResetFilter = () => {
    setSelectedPhase('All Phases');
    setSelectedStatus('All Statuses');
    setProjectScope(null);
    setSelectedPm('All PM');
    setDateStart('');
    setDateEnd('');
    setSearchQuery('');
    setIsDatePopoverOpen(false);
  };

  const getStatusBadgeMeta = (item) => {
    const statusLower = String(item.status || '').toLowerCase();
    const condLower = String(item.condition || '').toLowerCase();

    if (statusLower === 'delayed') {
      return { label: 'Delayed', variant: 'delayed' };
    }
    if (statusLower === 'completed') {
      return { label: 'Completed', variant: 'completed' };
    }
    if (condLower === 'due soon') {
      return { label: `${item.status} • Due Soon`, variant: 'due-soon' };
    }
    if (statusLower === 'planning') {
      return { label: 'Planning', variant: 'planning' };
    }
    return { label: item.status || 'On Going', variant: 'ongoing' };
  };

  const getPaginationRange = () => {
    const delta = 1;
    const range = [];
    const rangeWithDots = [];

    for (let i = 1; i <= totalPages; i++) {
      if (
        i === 1 || 
        i === totalPages || 
        (i >= currentPage - delta && i <= currentPage + delta)
      ) {
        range.push(i);
      }
    }

    let l;
    for (let i of range) {
      if (l) {
        if (i - l === 2) {
          rangeWithDots.push(l + 1);
        } else if (i - l !== 1) {
          rangeWithDots.push('...');
        }
      }
      rangeWithDots.push(i);
      l = i;
    }

    return rangeWithDots;
  };

  return (
    <div
      className={`dashboard-container ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}
      data-theme={darkMode ? 'dark' : 'light'}
    >
      {/* SIDEBAR NAVIGATION */}
      <aside className="sidebar">
        <div className="sidebar-top">
          <div className="sidebar-top-row">
            <div className="sidebar-logo-circle">
              <span className="sidebar-logo-text">VANTAGE</span>
            </div>
            <button 
              className="sidebar-collapse-btn-small" 
              onClick={onToggleSidebar}
              aria-label="Toggle Sidebar"
            >
              {sidebarCollapsed ? <FiChevronsRight size={14} /> : <FiChevronsLeft size={14} />}
            </button>
          </div>
          <hr className="sidebar-divider" />
        </div>

        <nav className="sidebar-menu">
          <button 
            className={`menu-item ${activeTab === 'overview' ? 'active' : ''}`}
            onClick={() => onNavigate && onNavigate('overview')}
          >
            <FiGrid className="menu-icon" />
            <span className="menu-text">Overview</span>
          </button>
          
          <button 
            className={`menu-item ${activeTab === 'projects' || activeTab === 'detail' ? 'active' : ''}`}
            onClick={() => onNavigate && onNavigate('projects', 'All Statuses')}
          >
            <FiFolder className="menu-icon" />
            <span className="menu-text">Projects List</span>
          </button>

          <button 
            className={`menu-item ${activeTab === 'assistant' ? 'active' : ''}`}
            onClick={() => onNavigate && onNavigate('assistant')}
          >
            <FiMessageSquare className="menu-icon" />
            <span className="menu-text">AI Assistant</span>
          </button>
        </nav>

        <div className="sidebar-bottom">
          <button className="logout-btn" onClick={onLogout} title="Logout">
            <FiLogOut className="logout-icon" />
            <span className="logout-text">Logout</span>
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT: PROJECTS LIST */}
      <main className="project-page-container">
        {/* TOP SEARCH & USER BAR (Menyesuaikan referensi gambar + Overview) */}
        <header className="project-top-bar">
          <div className="project-search-box">
            <FiSearch className="project-search-icon" />
            <input 
              type="text" 
              placeholder="Search ID, project name, phase, or PM..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="project-search-input"
            />
          </div>

          <div className="project-top-user">
            <button
              type="button"
              className="notification-bell"
              onClick={() => setDarkMode((prev) => !prev)}
              title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle Theme"
            >
              {darkMode ? <FiSun className="bell-icon" /> : <FiMoon className="bell-icon" />}
            </button>

            <span className="project-user-name">{userName}</span>

            <div 
              className="user-avatar" 
              onClick={() => setIsProfileModalOpen(true)}
              style={{ cursor: 'pointer' }}
              title="Klik untuk Edit Profil"
            >
              <img src={userAvatar} alt="User Profile" />
            </div>
          </div>
        </header>

        {/* TITLE + INLINE FILTER PILLS + LIST/CARDS SWITCH */}
        <section className="project-toolbar-row">
          <div className="project-heading-group">
            <h1 className="project-page-title">Projects</h1>
            <span className="project-count-chip">
              {loading ? '...' : `${filteredProjects.length} proyek`}
            </span>
          </div>

          <div className="project-controls-group">
            {/* Phase Filter Pill */}
            <div className="pill-select-wrapper">
              <select
                aria-label="Filter Phase"
                value={selectedPhase}
                onChange={(e) => setSelectedPhase(e.target.value)}
                className="pill-select-control"
              >
                <option value="All Phases">Phase</option>
                {phaseList.map((ph, idx) => (
                  <option key={idx} value={ph}>{ph}</option>
                ))}
              </select>
              <FiChevronDown className="pill-select-chevron" />
            </div>

            {/* Date Range Popover Pill */}
            <div className="date-popover-wrapper" ref={datePopoverRef}>
              <button
                type="button"
                className={`pill-filter-btn ${(dateStart || dateEnd) ? 'is-filtered' : ''}`}
                onClick={() => setIsDatePopoverOpen((prev) => !prev)}
              >
                <span>{(dateStart || dateEnd) ? 'Date (Active)' : 'Date'}</span>
                <FiChevronDown size={14} />
              </button>

              {isDatePopoverOpen && (
                <div className="date-range-popover">
                  <div className="date-popover-field">
                    <label>Plan Start (Dari)</label>
                    <input
                      type="date"
                      value={dateStart}
                      onChange={(e) => setDateStart(e.target.value)}
                      className="popover-date-input"
                    />
                  </div>
                  <div className="date-popover-field">
                    <label>Plan End (Sampai)</label>
                    <input
                      type="date"
                      value={dateEnd}
                      onChange={(e) => setDateEnd(e.target.value)}
                      className="popover-date-input"
                    />
                  </div>
                  {(dateStart || dateEnd) && (
                    <button
                      type="button"
                      className="popover-clear-date-btn"
                      onClick={() => {
                        setDateStart('');
                        setDateEnd('');
                      }}
                    >
                      Hapus Tanggal
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* PM Filter Pill */}
            <div className="pill-select-wrapper">
              <select
                aria-label="Filter PM"
                value={selectedPm}
                onChange={(e) => setSelectedPm(e.target.value)}
                className="pill-select-control"
              >
                <option value="All PM">PM</option>
                {pmList.map((pmName, idx) => (
                  <option key={idx} value={pmName}>{pmName}</option>
                ))}
              </select>
              <FiChevronDown className="pill-select-chevron" />
            </div>

            {/* Status Filter Pill */}
            <div className="pill-select-wrapper">
              <select
                aria-label="Filter Status"
                value={selectedStatus}
                onChange={(e) => {
                  setSelectedStatus(e.target.value);
                  setProjectScope(null);
                }}
                className="pill-select-control"
              >
                <option value="All Statuses">Status</option>
                {statusList.map((st, idx) => (
                  <option key={idx} value={st}>{st}</option>
                ))}
              </select>
              <FiChevronDown className="pill-select-chevron" />
            </div>

            {/* Reset Button bila ada filter aktif */}
            {hasActiveFilters && (
              <button
                type="button"
                className="pill-reset-btn"
                onClick={handleResetFilter}
                title="Reset semua filter"
              >
                <FiRotateCcw size={13} />
                <span>Reset</span>
              </button>
            )}

            {/* Segmented Toggle: List / Cards */}
            <div className="view-mode-switch" role="group" aria-label="View Mode">
              <button
                type="button"
                className={`view-mode-btn ${viewMode === 'list' ? 'active' : ''}`}
                onClick={() => setViewMode('list')}
              >
                List
              </button>
              <button
                type="button"
                className={`view-mode-btn ${viewMode === 'cards' ? 'active' : ''}`}
                onClick={() => setViewMode('cards')}
              >
                Cards
              </button>
            </div>
          </div>
        </section>

        {/* CONTENT AREA: LIST VIEW (SPACED ROWS) ATAU CARDS VIEW */}
        {viewMode === 'list' ? (
          <section className="spaced-list-wrapper">
            {/* Header Bar */}
            <div className="spaced-list-header">
              <div className="col-id">ID</div>
              <div className="col-project">Project Name</div>
              <div className="col-phase">Phase</div>
              <div className="col-schedule">Plan Schedule</div>
              <div className="col-actual">Actual End</div>
              <div className="col-pm">PM</div>
              <div className="col-status">Status</div>
              <div className="col-action" aria-hidden="true"></div>
            </div>

            {/* Rows */}
            <div className="spaced-list-body">
              {loading ? (
                <div className="spaced-empty-card">Memuat data project...</div>
              ) : currentItems.length > 0 ? (
                currentItems.map((item) => {
                  const statusMeta = getStatusBadgeMeta(item);
                  return (
                    <div
                      key={item.id}
                      className="spaced-row-card"
                      onClick={() => onSelectProject && onSelectProject(item)}
                      title={
                        item.isDuplicateId
                          ? `ID ${item.sheetId} terdeteksi ganda! Klik untuk detail`
                          : 'Klik untuk melihat Detail Project'
                      }
                    >
                      <div className="col-id">
                        <span className="row-id-text">{item.sheetId}</span>
                        {item.isDuplicateId && (
                          <span className="dup-badge">DUP</span>
                        )}
                      </div>

                      <div className="col-project">
                        <span className="row-project-title">{item.projectName}</span>
                      </div>

                      <div className="col-phase">
                        <span className="row-phase-link">{item.phase}</span>
                      </div>

                      <div className="col-schedule">
                        <span className="schedule-primary">{item.planStart}</span>
                        <span className="schedule-secondary">s/d {item.planEnd}</span>
                      </div>

                      <div className="col-actual">
                        <span>{item.actualEnd}</span>
                      </div>

                      <div className="col-pm">
                        <span className="row-pm-text">{item.pm}</span>
                      </div>

                      <div className="col-status">
                        <span className={`status-pill-badge ${statusMeta.variant}`}>
                          <span>{statusMeta.label}</span>
                          <FiChevronDown size={12} />
                        </span>
                      </div>

                      <div className="col-action">
                        <button
                          type="button"
                          className="row-more-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onSelectProject) onSelectProject(item);
                          }}
                          title="Lihat Detail Project"
                          aria-label={`Detail ${item.projectName}`}
                        >
                          <FiMoreHorizontal size={16} />
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="spaced-empty-card">Data project tidak ditemukan.</div>
              )}
            </div>
          </section>
        ) : (
          /* CARDS VIEW */
          <section className="project-cards-grid">
            {loading ? (
              <div className="spaced-empty-card" style={{ gridColumn: '1 / -1' }}>
                Memuat data project...
              </div>
            ) : currentItems.length > 0 ? (
              currentItems.map((item) => {
                const statusMeta = getStatusBadgeMeta(item);
                return (
                  <div
                    key={item.id}
                    className="project-grid-card"
                    onClick={() => onSelectProject && onSelectProject(item)}
                  >
                    <div className="grid-card-top">
                      <span className="grid-card-id">
                        {item.sheetId}
                        {item.isDuplicateId && <span className="dup-badge">DUP</span>}
                      </span>
                      <span className={`status-pill-badge ${statusMeta.variant}`}>
                        {statusMeta.label}
                      </span>
                    </div>

                    <h3 className="grid-card-title">{item.projectName}</h3>

                    <div className="grid-card-meta">
                      <span className="grid-card-phase">{item.phase}</span>
                      <span className="grid-card-pm">
                        <FiUser size={12} /> {item.pm}
                      </span>
                    </div>

                    <div className="grid-card-footer">
                      <div className="grid-card-dates">
                        <FiCalendar size={12} />
                        <span>{item.planStart} — {item.planEnd}</span>
                      </div>
                      <button
                        type="button"
                        className="row-more-btn small"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onSelectProject) onSelectProject(item);
                        }}
                        title="Lihat Detail"
                      >
                        <FiMoreHorizontal size={15} />
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="spaced-empty-card" style={{ gridColumn: '1 / -1' }}>
                Data project tidak ditemukan.
              </div>
            )}
          </section>
        )}

        {/* PAGINATION TENGAH BAWAH (Sesuai Referensi Gambar) */}
        <footer className="project-pagination">
          <button 
            type="button"
            className="page-nav-text" 
            onClick={() => handlePageChange(currentPage - 1)}
            disabled={currentPage === 1}
          >
            Previous
          </button>

          <div className="page-numbers-row">
            {getPaginationRange().map((page, idx) => {
              if (page === '...') {
                return <span key={`dots-${idx}`} className="pagination-dots">...</span>;
              }
              return (
                <button 
                  type="button"
                  key={page}
                  className={`page-num-btn ${currentPage === page ? 'active' : ''}`}
                  onClick={() => handlePageChange(page)}
                >
                  {page}
                </button>
              );
            })}
          </div>

          <button 
            type="button"
            className="page-nav-text" 
            onClick={() => handlePageChange(currentPage + 1)}
            disabled={currentPage === totalPages}
          >
            Next
          </button>
        </footer>
      </main>

      {/* MODAL EDIT PROFIL */}
      {isProfileModalOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.45)',
          zIndex: 2000,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center'
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            padding: '24px',
            borderRadius: '16px',
            width: '320px',
            boxShadow: '0 12px 30px rgba(0, 0, 0, 0.2)',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px'
          }}>
            <h3 style={{ margin: 0, fontSize: '18px', color: '#002C4A', fontWeight: '800', textAlign: 'center' }}>
              Edit Profil User
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
              <img 
                src={editAvatar} 
                alt="Preview" 
                style={{ width: '80px', height: '80px', borderRadius: '50%', objectFit: 'cover', border: '3px solid #496D89' }} 
              />
              <label style={{
                fontSize: '12px',
                fontWeight: 'bold',
                color: '#ffffff',
                backgroundColor: '#496D89',
                padding: '6px 14px',
                borderRadius: '12px',
                cursor: 'pointer'
              }}>
                Unggah Foto Baru
                <input 
                  type="file" 
                  accept="image/*" 
                  onChange={handleAvatarFileChange} 
                  style={{ display: 'none' }} 
                />
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', textAlign: 'left' }}>
              <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#4b5563' }}>Username</label>
              <input 
                type="text" 
                value={editName} 
                onChange={(e) => setEditName(e.target.value)}
                style={{
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid #d1d5db',
                  fontSize: '14px',
                  outline: 'none'
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
              <button 
                type="button" 
                onClick={() => setIsProfileModalOpen(false)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: '1px solid #d1d5db',
                  backgroundColor: '#f3f4f6',
                  color: '#374151',
                  fontSize: '12px',
                  fontWeight: 'bold',
                  cursor: 'pointer'
                }}
              >
                Batal
              </button>
              <button 
                type="button" 
                onClick={handleSaveProfile}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: '#002C4A',
                  color: '#ffffff',
                  fontSize: '12px',
                  fontWeight: 'bold',
                  cursor: 'pointer'
                }}
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Project;
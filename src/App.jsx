import React, { useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import Project from './components/Project';
import ProjectDetail from './components/ProjectDetail';

const DEFAULT_PROJECT_FILTERS = {
  dateStart: '',
  dateEnd: '',
  searchQuery: '',
  selectedPm: 'All PM',
  selectedPhase: 'All Phases',
  selectedStatus: 'All Statuses',
  projectScope: null
};

const DEFAULT_DASHBOARD_FILTERS = {
  commFilter: 'all',
  nonCommFilter: 'all',
  startDate: '',
  endDate: '',
  selectedSource: 'All Sources'
};

const PrivateRoute = ({ children }) => {
  const token = localStorage.getItem('vantage_token');
  return token ? children : <Navigate to="/login" replace />;
};

const PublicRoute = ({ children }) => {
  const token = localStorage.getItem('vantage_token');
  return !token ? children : <Navigate to="/" replace />;
};

const MainContent = () => {
  const [activeTab, setActiveTab] = useState('overview');
  const [selectedProject, setSelectedProject] = useState(null);
  const [projectFilters, setProjectFilters] = useState(DEFAULT_PROJECT_FILTERS);
  const [dashboardFilters, setDashboardFilters] = useState(DEFAULT_DASHBOARD_FILTERS);
  // Tab asal sebelum membuka detail proyek, dipakai oleh tombol Kembali
  const [detailOrigin, setDetailOrigin] = useState('projects');

  const updateProjectFilters = (updates) => {
    setProjectFilters((previous) => ({ ...previous, ...updates }));
  };

  const updateDashboardFilters = (updates) => {
    setDashboardFilters((previous) => ({ ...previous, ...updates }));
  };

  const resetFilters = () => {
    setProjectFilters({ ...DEFAULT_PROJECT_FILTERS });
    setDashboardFilters({ ...DEFAULT_DASHBOARD_FILTERS });
  };

  const hasDashboardFilters =
    dashboardFilters.commFilter !== 'all' ||
    dashboardFilters.nonCommFilter !== 'all' ||
    dashboardFilters.startDate !== '' ||
    dashboardFilters.endDate !== '' ||
    dashboardFilters.selectedSource !== 'All Sources';

  // State Profile dengan penyimpanan otomatis ke LocalStorage
  const [userName, setUserName] = useState(() => {
    return localStorage.getItem('vantage_username') || 'ALDEBARA';
  });
  const [userAvatar, setUserAvatar] = useState(() => {
    return localStorage.getItem('vantage_useravatar') || 'https://via.placeholder.com/40';
  });

  const handleUpdateProfile = (newName, newAvatar) => {
    setUserName(newName);
    setUserAvatar(newAvatar);
    localStorage.setItem('vantage_username', newName);
    localStorage.setItem('vantage_useravatar', newAvatar);
  };

  // Status Sidebar terpusat
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    return localStorage.getItem('vantage_sidebar_collapsed') === 'true';
  });

  const handleToggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const nextState = !prev;
      localStorage.setItem('vantage_sidebar_collapsed', nextState);
      return nextState;
    });
  };

  const handleNavigate = (tab, statusFilter, projectScope) => {
    if (tab === 'projects' && statusFilter !== undefined) {
      updateProjectFilters({
        selectedStatus: statusFilter,
        projectScope: projectScope ?? null
      });
    }
    setActiveTab(tab);
  };

  const handleLogout = () => {
    resetFilters();
    setSelectedProject(null);
    localStorage.removeItem('vantage_token');
    window.location.href = '/login';
  };

  const handleSelectProject = (project) => {
    const projectId = String(project?.projectId ?? project?.rawData?.['Project ID'] ?? '').trim();
    const projectName = String(project?.projectName ?? project?.title ?? project?.rawData?.['Project Name'] ?? '').trim();
    if (!projectId && !projectName) {
      window.alert('Project tidak dapat ditentukan. Silakan pilih proyek dari daftar.');
      setActiveTab('projects');
      return;
    }
    if (activeTab !== 'detail') setDetailOrigin(activeTab);
    setSelectedProject(project);
    setActiveTab('detail');
  };

  const handleBackFromDetail = () => {
    setActiveTab(detailOrigin);
  };

  return (
    <div className="app-main">
      {(activeTab === 'overview' || activeTab === 'assistant') && (
        <Dashboard 
          onLogout={handleLogout} 
          activeTab={activeTab}
          onNavigate={handleNavigate}
          onSelectProject={handleSelectProject}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={handleToggleSidebar}
          userName={userName}
          userAvatar={userAvatar}
          onUpdateProfile={handleUpdateProfile}
          filters={dashboardFilters}
          onFiltersChange={updateDashboardFilters}
        />
      )}

      {activeTab === 'projects' && (
        <Project 
          onLogout={handleLogout} 
          activeTab={activeTab}
          onNavigate={handleNavigate}
          onSelectProject={handleSelectProject}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={handleToggleSidebar}
          filters={projectFilters}
          onFiltersChange={updateProjectFilters}
          onResetFilters={resetFilters}
          hasOtherActiveFilters={hasDashboardFilters}
          userName={userName}
          userAvatar={userAvatar}
          onUpdateProfile={handleUpdateProfile}
        />
      )}

      {activeTab === 'detail' && (
        <ProjectDetail 
          onLogout={handleLogout} 
          activeTab={activeTab}
          onNavigate={handleNavigate}
          onBack={handleBackFromDetail}
          project={selectedProject}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={handleToggleSidebar}
          userName={userName}
          userAvatar={userAvatar}
        />
      )}
    </div>
  );
};

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
        <Route path="/" element={<PrivateRoute><MainContent /></PrivateRoute>} />
      </Routes>
    </Router>
  );
}

export default App;
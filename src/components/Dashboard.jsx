import React, { useCallback, useState, useEffect, useRef, useMemo } from 'react';
import axios from 'axios';
import { API_URL } from '../config.js';
import { buildProjectAlerts } from '../utils/projectAlerts.js';
import {
  getHighlightedProjectGroups,
  getProjectKey,
  groupProjectRows,
  isHighlightedTask
} from '../utils/projectData.js';
import '../styles/Dashboard.css';
import '../styles/ChatbotWidget.css';
import '../styles/Chatbotanimations.css';
import { RevealText, TypingDots } from './ChatParts';
import { AIVisualRenderer } from './AIVisuals';
import {
  FiGrid,
  FiFolder,
  FiMessageSquare,
  FiBell,
  FiShield,
  FiClock,
  FiCheckSquare,
  FiRefreshCw,
  FiChevronsLeft,
  FiChevronsRight,
  FiLogOut,
  FiSend,
  FiTrash2,
  FiMoon,
  FiSun,
  FiPlus,
  FiChevronDown,
  FiX
} from 'react-icons/fi';

const DEFAULT_CHAT = [
  {
    id: 1,
    sender: 'bot',
    text: 'Halo! Saya Vantage AI Assistant. Pilih prompt di bawah atau tanyakan apa saja mengenai status, jadwal, dan detail proyek.',
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(':', '.')
  }
];

const CHAT_STORAGE_KEY = 'vantage_ai_chat_sessions_v2';
const MAX_CHAT_CHARS = 2000;
const OPEN_INTENT = /\b(buka|open|masuk ke|pergi ke|go to)\b/i;
const REFRESH_TOOLTIP = 'Ambil data terbaru dari Google Sheets. Perubahan di Sheet bisa tertunda beberapa menit karena publikasi Google.';
const normalizeProjectName = (name) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
const revealDuration = (text) => Math.min(900, Math.max(350, text.length * 10));

const extractCurrentTaskStage = (row, effectiveStatus) => {
  const candidateKeys = [
    'Current Task',
    'Task',
    'Last Task',
    'Latest Task',
    'Stage',
    'Phase',
    'Milestone',
    'Progress',
    'Task Progress',
    'Current Stage'
  ];

  for (const key of candidateKeys) {
    const val = row?.[key];
    if (val !== undefined && val !== null && String(val).trim() !== '' && String(val).trim() !== '-') {
      return String(val).trim();
    }
  }

  const remarksVal = row?.['Remarks'] || row?.['Remark'] || '';
  if (String(remarksVal).trim() && !/^https?:\/\//i.test(String(remarksVal).trim())) {
    const cleanRemarks = String(remarksVal).trim();
    return cleanRemarks.length > 68 ? `${cleanRemarks.slice(0, 65)}...` : cleanRemarks;
  }

  const statusLower = String(effectiveStatus || '').toLowerCase();
  if (statusLower === 'completed') return 'Semua task selesai';
  if (statusLower === 'delayed') return 'Tertunda — perlu update task';
  if (statusLower === 'planning') return 'Tahap perencanaan task';
  return 'Task sedang berjalan';
};

const Dashboard = ({
  onLogout,
  activeTab = 'overview',
  onNavigate,
  onSelectProject,
  sidebarCollapsed,
  onToggleSidebar,
  filters = {},
  onFiltersChange,
  userName,
  userAvatar,
  onUpdateProfile
}) => {
  // Theme State (Dark / Light Mode)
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

  // State Data dari Backend
  const [commercialProjects, setCommercialProjects] = useState([]);
  const [nonCommercialProjects, setNonCommercialProjects] = useState([]);
  const [loading, setLoading] = useState(true);

  // State filter priority & tanggal
  const commFilter = filters.commFilter ?? 'all';
  const nonCommFilter = filters.nonCommFilter ?? 'all';
  const startDate = filters.startDate ?? '';
  const endDate = filters.endDate ?? '';
  const selectedSource = filters.selectedSource ?? 'All Sources';
  const updateFilter = (key, value) => onFiltersChange?.({ [key]: value });
  const [lastUpdated, setLastUpdated] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshCooldownSeconds, setRefreshCooldownSeconds] = useState(0);
  const [refreshError, setRefreshError] = useState('');

  // State Notifikasi
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState([]);

  // State Metrics
  const [statsCount, setStatsCount] = useState({
    ongoing: 0,
    delayed: 0,
    dueSoon: 0,
    completed: 0
  });

  // State Chatbot Assistant + Riwayat Pertanyaan
  const [chatMessages, setChatMessages] = useState(() => {
    try {
      const savedChat = localStorage.getItem(CHAT_STORAGE_KEY);
      if (savedChat) {
        const parsed = JSON.parse(savedChat);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (err) {
      console.error('Gagal membaca riwayat chat:', err);
    }
    return DEFAULT_CHAT;
  });

  const [chatInput, setChatInput] = useState('');
  const [isHistoryOpen, setIsHistoryOpen] = useState(true);
  const [isTyping, setIsTyping] = useState(false);
  const [sendAnimating, setSendAnimating] = useState(false);
  const [allProjects, setAllProjects] = useState([]);
  const [newMessageIds, setNewMessageIds] = useState(() => new Set());

  const chatScrollRef = useRef(null);
  const isFollowingChatRef = useRef(true);
  const revealProgressTick = useRef(0);
  const messageRowRefs = useRef(new Map());
  const chatInputRef = useRef(null);
  const chatRequestRef = useRef(null);
  const sendTimer = useRef(null);
  const navigationTimers = useRef(new Set());
  const refreshInProgress = useRef(false);
  const refreshCooldownUntil = useRef(0);
  const refreshCooldownTimer = useRef(null);
  const refreshErrorTimer = useRef(null);
  const isMounted = useRef(true);
  const messageSequence = useRef(chatMessages.reduce(
    (maxId, message) => Math.max(maxId, Number(message.id) || 0),
    0
  ));

  const projectByName = useMemo(
    () => new Map(allProjects.map((project) => [normalizeProjectName(project.projectName), project])),
    [allProjects]
  );
  const projectById = useMemo(
    () => new Map(allProjects.map((project) => [String(project.projectId || '').trim(), project]).filter(([id]) => id)),
    [allProjects]
  );
  const chatGeneration = useRef(0);
  const projectGroups = useMemo(() => groupProjectRows(allProjects), [allProjects]);

  const nextChatMessageId = () => {
    messageSequence.current += 1;
    return messageSequence.current;
  };

  const persistChatMessages = useCallback((messages) => {
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-80)));
    } catch (error) {
      console.error('Gagal menyimpan riwayat chat:', error);
    }
  }, []);

  // Daftar pertanyaan yang pernah diajukan user untuk panel Riwayat
  const questionHistory = useMemo(() => {
    return chatMessages
      .filter((msg) => msg.sender === 'user')
      .map((msg, idx) => ({
        id: msg.id,
        number: idx + 1,
        text: msg.text,
        time: msg.time,
        source: msg.source || 'All Sources'
      }));
  }, [chatMessages]);

  const handleJumpToMessage = (msgId) => {
    const el = messageRowRefs.current.get(msgId);
    const container = chatScrollRef.current;
    if (!el || !container) return;

    isFollowingChatRef.current = false;
    const targetTop = container.scrollTop +
      el.getBoundingClientRect().top -
      container.getBoundingClientRect().top -
      (container.clientHeight - el.clientHeight) / 2;
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  };

  const handleChatScroll = () => {
    const container = chatScrollRef.current;
    if (!container) return;
    const distanceFromBottom = container.scrollHeight - container.clientHeight - container.scrollTop;
    isFollowingChatRef.current = distanceFromBottom <= 80;
  };

  const scheduleNavigation = (project) => {
    const timerId = setTimeout(() => {
      navigationTimers.current.delete(timerId);
      if (onSelectProject) onSelectProject(project);
    }, 1100);
    navigationTimers.current.add(timerId);
  };

  const handleNotificationClick = (notification) => {
    if (!notification?.projectId && !notification?.projectName) return;
    const project = notification.projectId
      ? projectById.get(String(notification.projectId).trim())
      : projectByName.get(normalizeProjectName(notification.projectName));
    setShowNotifications(false);
    if (!project) {
      onNavigate?.('projects');
      return;
    }
    onSelectProject?.({
      ...project,
      taskId: notification.taskId || '',
      taskName: notification.taskName || ''
    });
  };

  useEffect(() => {
    isMounted.current = true;
    const scheduledNavigationTimers = navigationTimers.current;
    return () => {
      isMounted.current = false;
      chatRequestRef.current?.abort();
      chatRequestRef.current = null;
      if (sendTimer.current) clearTimeout(sendTimer.current);
      scheduledNavigationTimers.forEach((timerId) => clearTimeout(timerId));
      scheduledNavigationTimers.clear();
      if (refreshCooldownTimer.current) clearInterval(refreshCooldownTimer.current);
      if (refreshErrorTimer.current) clearTimeout(refreshErrorTimer.current);
    };
  }, []);

  useEffect(() => {
    persistChatMessages(chatMessages);
  }, [chatMessages, persistChatMessages]);

  useEffect(() => {
    const container = chatScrollRef.current;
    if (activeTab !== 'assistant' || !container || !isFollowingChatRef.current) return;
    container.scrollTop = container.scrollHeight;
  }, [chatMessages, isTyping, activeTab]);

  const invalidateChatWork = () => {
    chatGeneration.current += 1;
    chatRequestRef.current?.abort();
    chatRequestRef.current = null;
    if (sendTimer.current) clearTimeout(sendTimer.current);
    sendTimer.current = null;
    navigationTimers.current.forEach((timerId) => clearTimeout(timerId));
    navigationTimers.current.clear();
  };

  const handleClearChat = () => {
    if (window.confirm('Yakin mau menghapus seluruh riwayat pertanyaan & chat?')) {
      invalidateChatWork();
      const fresh = [
        {
          id: nextChatMessageId(),
          sender: 'bot',
          text: 'Halo! Saya Vantage AI Assistant. Pilih prompt di bawah atau tanyakan apa saja mengenai status, jadwal, dan detail proyek.',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(':', '.')
        }
      ];
      setChatMessages(fresh);
      setChatInput('');
      setIsTyping(false);
      setSendAnimating(false);
      setNewMessageIds(new Set());
      messageRowRefs.current.clear();
      isFollowingChatRef.current = true;
      revealProgressTick.current = 0;
      if (chatScrollRef.current) chatScrollRef.current.scrollTop = 0;
      persistChatMessages(fresh);
    }
  };

  const handleNewChat = () => {
    invalidateChatWork();
    const fresh = [
      {
        id: nextChatMessageId(),
        sender: 'bot',
        text: 'Sesi percakapan baru dimulai. Mau cek status atau detail proyek apa?',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(':', '.')
      }
    ];
    setChatMessages(fresh);
    setChatInput('');
    setIsTyping(false);
    setSendAnimating(false);
    setNewMessageIds(new Set());
    messageRowRefs.current.clear();
    isFollowingChatRef.current = true;
    revealProgressTick.current = 0;
    if (chatScrollRef.current) chatScrollRef.current.scrollTop = 0;
    persistChatMessages(fresh);
  };

  const handleSendChatMessage = async (text = chatInput) => {
    const trimmed = String(text || '').trim().slice(0, MAX_CHAT_CHARS);
    if (!trimmed || isTyping) return;
    const generation = chatGeneration.current;
    const requestController = new AbortController();
    chatRequestRef.current = requestController;

    const currentTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(':', '.');
    const userMessageId = nextChatMessageId();
    const activeSource = selectedSource;

    const userMsg = {
      id: userMessageId,
      sender: 'user',
      text: trimmed,
      time: currentTime,
      source: activeSource
    };

    setNewMessageIds((previous) => new Set(previous).add(userMessageId));
    setChatMessages((prev) => [...prev, userMsg]);
    setChatInput('');
    setIsTyping(true);
    isFollowingChatRef.current = true;

    if (sendTimer.current) clearTimeout(sendTimer.current);
    setSendAnimating(true);
    sendTimer.current = setTimeout(() => setSendAnimating(false), 600);

    const normalizedQuery = normalizeProjectName(trimmed);
    const scopedList = allProjects.filter((p) => {
      if (activeSource === 'Commercial') return p.type === 'commercial';
      if (activeSource === 'Non-Commercial') return p.type === 'non-commercial';
      if (activeSource === 'Delayed Only') return p.statusType === 'delayed';
      return true;
    });

    const mentionedProjects = scopedList
      .filter((project) => {
        const projectId = normalizeProjectName(project.projectId);
        const name = normalizeProjectName(project.projectName);
        return (projectId.length >= 2 && normalizedQuery.includes(projectId)) ||
          (name.length >= 3 && normalizedQuery.includes(name));
      })
      .sort((a, b) => normalizeProjectName(b.projectName).length - normalizeProjectName(a.projectName).length)
      .filter((project, index, matches) => {
        const name = normalizeProjectName(project.projectName);
        return !matches.some((other, otherIndex) =>
          otherIndex < index && normalizeProjectName(other.projectName).includes(name)
        );
      })
      .slice(0, 4);

    const shouldAutoOpen = OPEN_INTENT.test(trimmed) && mentionedProjects.length === 1;

    // Kirim konteks source ke backend jika dipilih selain All Sources
    const payloadMessage =
      activeSource !== 'All Sources' ? `[Filter: ${activeSource}] ${trimmed}` : trimmed;

    try {
      const token = localStorage.getItem('vantage_token');

      const response = await axios.post(
        `${API_URL}/api/chat`,
        { message: payloadMessage, source: activeSource },
        { headers: { Authorization: `Bearer ${token}` }, signal: requestController.signal }
      );

      const botReplyText = response.data?.reply || 'Tidak ada respon dari AI.';
      const botMessageId = nextChatMessageId();
      if (!isMounted.current || chatGeneration.current !== generation) return;

      const botMsg = {
        id: botMessageId,
        sender: 'bot',
        text: botReplyText,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(':', '.'),
        ...(Array.isArray(response.data?.visuals) && { visuals: response.data.visuals }),
        ...(Array.isArray(response.data?.actions) && { actions: response.data.actions }),
        ...(Array.isArray(response.data?.followUps) && { followUps: response.data.followUps }),
        ...(response.data?.success === true && Array.isArray(response.data.projectRefs) && response.data.projectRefs.length > 0 && {
          projectRefs: response.data.projectRefs
        })
      };

      setNewMessageIds((previous) => new Set(previous).add(botMessageId));
      setChatMessages((prev) => [...prev, botMsg]);
      if (shouldAutoOpen && response.data?.success === true) {
        const matchingRef = response.data.projectRefs?.find((ref) =>
          normalizeProjectName(ref.projectId) === normalizeProjectName(mentionedProjects[0].projectId)
        );
        if (matchingRef) {
          scheduleNavigation({
            ...mentionedProjects[0],
            matchedTaskId: matchingRef.taskId || ''
          });
        }
      }
    } catch (error) {
      console.error('Error memanggil API Chat:', error);
      if (!isMounted.current || chatGeneration.current !== generation) return;

      const errorMsg = {
        id: nextChatMessageId(),
        sender: 'bot',
        text: 'Maaf, gagal terhubung ke server AI. Pastikan server backend kamu (node server.js) sudah menyala.',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(':', '.')
      };

      setNewMessageIds((previous) => new Set(previous).add(errorMsg.id));
      setChatMessages((prev) => [...prev, errorMsg]);
    } finally {
      if (isMounted.current && chatGeneration.current === generation) {
        if (chatRequestRef.current === requestController) chatRequestRef.current = null;
        setIsTyping(false);
        if (chatInputRef.current) chatInputRef.current.focus();
      }
    }
  };

  const scrollWhileRevealing = useCallback(() => {
    const container = chatScrollRef.current;
    revealProgressTick.current += 1;
    if (
      activeTab !== 'assistant' ||
      !container ||
      !isFollowingChatRef.current ||
      revealProgressTick.current % 5 !== 0
    ) return;
    container.scrollTop = container.scrollHeight;
  }, [activeTab]);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour >= 4 && hour < 12) return 'GOOD MORNING';
    if (hour >= 12 && hour < 18) return 'GOOD AFTERNOON';
    return 'GOOD EVENING';
  };

  const generateNotificationsFromData = useCallback((dataList) => {
    if (!dataList || dataList.length === 0) {
      setNotifications([{ title: '✅ All Clear', desc: 'Tidak ada project yang terlambat atau mendekati deadline.' }]);
      return;
    }

    const notifItems = buildProjectAlerts(dataList).slice(0, 4);

    if (notifItems.length === 0) {
      setNotifications([{ title: '✅ All Clear', desc: 'Tidak ada project yang terlambat atau mendekati deadline.' }]);
      return;
    }

    setNotifications(notifItems);
  }, []);

  const loadDashboardData = useCallback(async ({ refresh = false, showPageLoading = true } = {}) => {
    if (showPageLoading) setLoading(true);
    const token = localStorage.getItem('vantage_token');

    if (!token) {
      if (onLogout) onLogout();
      if (showPageLoading) setLoading(false);
      return;
    }

    try {
      let url = `${API_URL}/api/projects`;
      const params = new URLSearchParams();
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      if (refresh) params.set('refresh', 'true');
      const query = params.toString();
      if (query) url += `?${query}`;

      const response = await axios.get(url, {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!response.data?.success) {
        throw new Error(response.data?.message || 'Gagal memuat data proyek.');
      }

      if (refresh && !isMounted.current) return false;

      if (response.data?.success) {
        const rawData = response.data.data || [];

        const formattedData = rawData.map((row, index) => {
          const rawId = row['Task ID'] ?? '';
          const cleanId = rawId == null ? '' : String(rawId);
          const baseStatus = row.computedStatus || row['Status'] || 'On Going';
          const condition = row.condition || 'On Track';
          const effectiveStatus = row.displayStatus || ((baseStatus === 'Planning' && condition === 'Delayed') ? 'Delayed' : baseStatus);
          const effectiveStatusLower = String(effectiveStatus).toLowerCase();
          const conditionLower = String(condition).toLowerCase();

          const projectStatus = String(row.projectStatus || row['Status'] || effectiveStatus);
          const projectStatusLower = projectStatus.toLowerCase();
          let statusType = 'ongoing-yellow';
          let dueText = null;
          const daysRem = row.daysRemaining !== undefined && row.daysRemaining !== null ? Number(row.daysRemaining) : null;

          if (effectiveStatusLower === 'delayed' || conditionLower === 'delayed') {
            dueText = (daysRem !== null && daysRem < 0) ? `Delayed for ${Math.abs(daysRem)} days` : 'Delayed';
          } else if (conditionLower === 'due soon' || (daysRem !== null && daysRem >= 0 && daysRem <= 10)) {
            dueText = daysRem !== null ? `${daysRem} Days Remaining` : 'Due Soon';
          }

          if (projectStatusLower === 'delayed') statusType = 'delayed';
          else if (projectStatusLower === 'completed') statusType = 'completed';
          else if (conditionLower === 'due soon' || (daysRem !== null && daysRem >= 0 && daysRem <= 10)) {
            statusType = 'ongoing-orange';
          }

          const commColValue = String(
            row['Commercial / Non Commercial?'] ||
            row['Commercial / Non Commercial'] ||
            row['Category'] ||
            row['Type'] || ''
          ).toLowerCase().trim();

          const isNonComm = commColValue.includes('non');
          const taskProgressText = extractCurrentTaskStage(row, effectiveStatus);

          return {
            id: cleanId ? `${cleanId}_${index}` : `ROW_${index}`,
            sheetId: cleanId || '-',
            projectId: row['Project ID'] == null ? '' : String(row['Project ID']),
            taskId: cleanId,
            projectName: row['Project Name'] || row['Title'] || row['Nama Project'] || 'Disney + Project',
            title: row['Project Name'] || row['Title'] || row['Nama Project'] || 'Disney + Project',
            priority: String(row['Priority'] ?? row['priority'] ?? '1'),
            plannedEnd: row['Plan End'] || row['Planned End'] || '28/09/2026',
            actualEnd: row['Actual End'] || '-',
            status: projectStatus,
            baseStatus,
            condition,
            projectStatus,
            taskProgress: taskProgressText,
            statusType,
            due: dueText,
            type: isNonComm ? 'non-commercial' : 'commercial',
            pm: row['Project Manager'] || row['PM'] || row['PIC'] || 'AL GANTENG',
            rawData: row
          };
        });

        setAllProjects(formattedData);

        const apiMetrics = response.data.metrics || {};
        const computedMetrics = {
          ongoing: Number(apiMetrics.onGoing || 0),
          delayed: Number(apiMetrics.delayed || 0),
          dueSoon: Number(apiMetrics.dueSoon || 0),
          completed: Number(apiMetrics.completed || 0)
        };

        setStatsCount(computedMetrics);

        const highlightOnly = getHighlightedProjectGroups(formattedData).map((group) => {
          const highlightedTask = group.taskRows.find(isHighlightedTask) || group.taskRows[0];
          return {
            ...highlightedTask,
            id: group.projectKey,
            projectKey: group.projectKey,
            projectId: group.projectId || highlightedTask.projectId,
            projectName: group.projectName || highlightedTask.projectName,
            title: group.projectName || highlightedTask.title,
            taskRows: group.taskRows
          };
        });

        setCommercialProjects(highlightOnly.filter(item => item.type === 'commercial'));
        setNonCommercialProjects(highlightOnly.filter(item => item.type === 'non-commercial'));

        generateNotificationsFromData(formattedData);
        setLastUpdated(new Date());
        setRefreshError('');
        if (refreshErrorTimer.current) {
          clearTimeout(refreshErrorTimer.current);
          refreshErrorTimer.current = null;
        }
      }
    } catch (err) {
      console.error('Gagal memuat data dari Backend:', err);
      if (err.response?.status === 401 && onLogout) {
        onLogout();
      }
      if (refresh && isMounted.current) {
        setRefreshError('Gagal memperbarui data. Coba lagi sebentar.');
        if (refreshErrorTimer.current) clearTimeout(refreshErrorTimer.current);
        refreshErrorTimer.current = setTimeout(() => {
          setRefreshError('');
          refreshErrorTimer.current = null;
        }, 5000);
      }
    } finally {
      if (showPageLoading) setLoading(false);
    }
  }, [startDate, endDate, onLogout, generateNotificationsFromData]);

  const handleRefresh = async () => {
    if (refreshInProgress.current || Date.now() < refreshCooldownUntil.current) return;
    refreshInProgress.current = true;
    setIsRefreshing(true);

    try {
      await loadDashboardData({ refresh: true, showPageLoading: false });
    } finally {
      refreshInProgress.current = false;
      if (isMounted.current) {
        setIsRefreshing(false);
        refreshCooldownUntil.current = Date.now() + 5000;
        setRefreshCooldownSeconds(5);
        if (refreshCooldownTimer.current) clearInterval(refreshCooldownTimer.current);
        refreshCooldownTimer.current = setInterval(() => {
          const remaining = Math.ceil((refreshCooldownUntil.current - Date.now()) / 1000);
          if (remaining <= 0) {
            clearInterval(refreshCooldownTimer.current);
            refreshCooldownTimer.current = null;
            setRefreshCooldownSeconds(0);
          } else {
            setRefreshCooldownSeconds(remaining);
          }
        }, 200);
      }
    }
  };

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const getUniquePriorities = (projectList) => {
    const defaultPriorities = ['1', '2', '3'];
    const dataPriorities = (projectList || []).map(p => p.priority).filter(Boolean);
    return Array.from(new Set([...defaultPriorities, ...dataPriorities])).sort();
  };

  const navigateToDelayedProjects = () => {
    if (!onNavigate) return;
    const projectScope = Array.from(new Set(allProjects
      .filter((project) => project.projectStatus === 'Delayed')
      .map(getProjectKey)
      .filter(Boolean)));
    onNavigate('projects', 'Delayed', projectScope);
  };

  const filteredCommercial = commercialProjects.filter(item => {
    return commFilter === 'all' ? true : item.priority === commFilter;
  });

  const filteredNonCommercial = nonCommercialProjects.filter(item => {
    return nonCommFilter === 'all' ? true : item.priority === nonCommFilter;
  });

  const allHighlightedProjects = [...commercialProjects, ...nonCommercialProjects];
  const totalTrackedProjects = projectGroups.length;

  const isFreshConversation = chatMessages.length === 1 && !isTyping;
  const promptChips = [
    'Daftar proyek',
    'Proyek yang delayed',
    'Ringkasan status proyek saat ini',
    ...(allProjects[0] ? [`Detail proyek ${allProjects[0].projectName}`] : [])
  ];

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
            onClick={() => onNavigate && onNavigate('projects')}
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

      {/* MAIN CONTENT AREA */}
      {activeTab === 'assistant' ? (
        <main className="chatbot-page-container">
          {/* Top Bar AI Assistant */}
          <header className="chatbot-top-bar">
            <div className="chatbot-brand-meta">
              <div className="chatbot-brand-badge">VANTAGE AI</div>
              <span className="chatbot-status-pill">● Online</span>
              <span className="chatbot-history-count">
                {questionHistory.length} riwayat pertanyaan
              </span>
            </div>

            <div className="chatbot-top-actions">
              <button
                type="button"
                className={`chatbot-toolbar-btn ${isHistoryOpen ? 'active' : ''}`}
                onClick={() => setIsHistoryOpen((prev) => !prev)}
                title="Tampilkan / Sembunyikan Riwayat Pertanyaan"
              >
                <FiClock size={14} />
                <span>Riwayat ({questionHistory.length})</span>
              </button>

              <button
                type="button"
                className="chatbot-toolbar-btn"
                onClick={handleNewChat}
                title="Mulai Percakapan Baru"
              >
                <FiPlus size={14} />
                <span>New Chat</span>
              </button>

              <button
                type="button"
                className="chatbot-toolbar-btn danger"
                onClick={handleClearChat}
                title="Hapus Riwayat Chat"
              >
                <FiTrash2 size={14} />
                <span>Clear</span>
              </button>

              <button
                type="button"
                className="notification-bell"
                onClick={() => setDarkMode((prev) => !prev)}
                title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                aria-label="Toggle Theme"
              >
                {darkMode ? <FiSun className="bell-icon" /> : <FiMoon className="bell-icon" />}
              </button>

              <div
                className="chatbot-user-chip"
                onClick={() => setIsProfileModalOpen(true)}
                style={{ cursor: 'pointer' }}
                title="Klik untuk Edit Profil"
              >
                <span>{userName}</span>
                <img src={userAvatar} alt="User Profile" />
              </div>
            </div>
          </header>

          {/* Workspace: Chat Card + Panel Riwayat Pertanyaan */}
          <div className={`chatbot-workspace ${isHistoryOpen ? 'with-history' : 'full-width'}`}>
            <section className="chatbot-card">
              <div className="chatbot-message-body" ref={chatScrollRef} onScroll={handleChatScroll}>
                {isFreshConversation && (
                  <div className="ai-welcome-hero">
                    <div className="ai-welcome-icon" aria-hidden="true">
                      <FiMessageSquare size={22} />
                    </div>
                    <h1 className="ai-welcome-title">Talk Data to Vantage AI</h1>
                    <p className="ai-welcome-subtitle">
                      Pilih prompt di bawah atau tanyakan langsung mengenai proyek, status delayed, dan jadwal.
                    </p>

                    <div className="ai-prompt-grid">
                      {promptChips.map((suggestion, index) => (
                        <button
                          key={suggestion}
                          type="button"
                          className="vantage-chip"
                          style={{ animationDelay: `${index * 80}ms` }}
                          onClick={() => handleSendChatMessage(suggestion)}
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {chatMessages.map((msg) => {
                  const isNew = newMessageIds.has(msg.id);
                  const isBot = msg.sender === 'bot';
                  const projects = (msg.projectRefs || [])
                    .flatMap((ref) => {
                      const projectId = String(ref.projectId || '').trim();
                      if (!projectId) return [];
                      const project = projectById.get(projectId);
                      return [{
                        ...(project || {}),
                        projectId,
                        projectName: project?.projectName || ref.projectName || projectId,
                        matchedTaskId: ref.taskId || ''
                      }];
                    });

                  return (
                    <div
                      key={msg.id}
                      ref={(el) => {
                        if (el) messageRowRefs.current.set(msg.id, el);
                        else messageRowRefs.current.delete(msg.id);
                      }}
                      className={`chat-message-row ${msg.sender}`}
                    >
                      <div className={`chat-bubble ${msg.sender}${isNew ? ' vantage-anim' : ''}`}>
                        {!isBot && msg.source && msg.source !== 'All Sources' && (
                          <span className="chat-source-tag">{msg.source}</span>
                        )}
                        <p>
                          {isBot ? (
                            <RevealText text={msg.text} animate={isNew} onProgress={scrollWhileRevealing} />
                          ) : (
                            msg.text
                          )}
                        </p>

                        {isBot && Array.isArray(msg.visuals) && msg.visuals.length > 0 && (
                          <AIVisualRenderer
                            visuals={msg.visuals}
                            onOpenProjectById={(projectId, taskId, projectName) => {
                              const verifiedProjectId = String(projectId ?? '').trim();
                              if (!verifiedProjectId || !onSelectProject) return;
                              const project = projectById.get(verifiedProjectId) ||
                                allProjects.find((item) => String(item.projectId).trim() === verifiedProjectId);
                              onSelectProject({
                                ...(project || {}),
                                projectId: verifiedProjectId,
                                projectName: project?.projectName || projectName || verifiedProjectId,
                                matchedTaskId: taskId || ''
                              });
                            }}
                          />
                        )}

                        {isBot && Array.isArray(msg.followUps) && msg.followUps.length > 0 && (
                          <div className="ai-follow-up-list">
                            {msg.followUps.map((followUp) => (
                              <button
                                key={followUp}
                                type="button"
                                className="vantage-chip"
                                onClick={() => handleSendChatMessage(followUp)}
                              >
                                {followUp}
                              </button>
                            ))}
                          </div>
                        )}

                        {isBot && onSelectProject && projects.length > 0 && (
                          <div
                            className="vantage-actions"
                            style={isNew ? { animationDelay: `${revealDuration(msg.text) + 100}ms` } : undefined}
                          >
                            {projects.map((project) => (
                              <button
                                key={normalizeProjectName(project.projectName)}
                                type="button"
                                className="vantage-open-btn"
                                onClick={() => onSelectProject(project)}
                              >
                                Buka detail: {project.projectName}
                              </button>
                            ))}
                          </div>
                        )}

                        <span className="chat-time">{msg.time}</span>
                      </div>
                    </div>
                  );
                })}

                {isTyping && (
                  <div className="chat-message-row bot">
                    <div className="chat-bubble bot vantage-anim">
                      <TypingDots />
                    </div>
                  </div>
                )}

              </div>

              {/* Composer Box ala Referensi */}
              <div className="chatbot-input-area">
                <div className="ai-composer-box">
                  <input
                    ref={chatInputRef}
                    type="text"
                    placeholder="Ask AI a question about projects, status, or schedule..."
                    value={chatInput}
                    maxLength={MAX_CHAT_CHARS}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSendChatMessage()}
                    className="ai-composer-input"
                  />

                  <div className="ai-composer-bottom">
                    <div className="ai-source-pill">
                      <select
                        aria-label="Select source"
                        value={selectedSource}
                        onChange={(e) => updateFilter('selectedSource', e.target.value)}
                        className="ai-source-select"
                      >
                        <option value="All Sources">All Sources</option>
                        <option value="Commercial">Commercial</option>
                        <option value="Non-Commercial">Non-Commercial</option>
                        <option value="Delayed Only">Delayed Only</option>
                      </select>
                      <FiChevronDown size={13} className="ai-source-chevron" />
                    </div>

                    <div className="ai-composer-right">
                      <span className="ai-char-counter">
                        {chatInput.length}/{MAX_CHAT_CHARS}
                      </span>
                      <button
                        type="button"
                        className={`chatbot-send-btn${sendAnimating ? ' is-sending' : ''}`}
                        onClick={() => handleSendChatMessage()}
                        aria-label="Kirim pesan"
                      >
                        <FiSend size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Panel Riwayat Pertanyaan */}
            {isHistoryOpen && (
              <aside className="ai-history-panel" aria-label="Riwayat Pertanyaan AI">
                <div className="ai-history-header">
                  <div>
                    <h3>Riwayat Pertanyaan</h3>
                    <p>Klik pertanyaan untuk melompat ke chat</p>
                  </div>
                  <button
                    type="button"
                    className="ai-history-close-btn"
                    onClick={() => setIsHistoryOpen(false)}
                    aria-label="Tutup panel riwayat"
                  >
                    <FiX size={15} />
                  </button>
                </div>

                <div className="ai-history-list">
                  {questionHistory.length === 0 ? (
                    <div className="ai-history-empty">
                      Belum ada pertanyaan yang tercatat. Mulai ketik atau pilih prompt di sebelah kiri.
                    </div>
                  ) : (
                    questionHistory.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="ai-history-item"
                        onClick={() => handleJumpToMessage(item.id)}
                      >
                        <div className="ai-history-meta">
                          <span className="ai-history-index">#{item.number}</span>
                          <span className="ai-history-time">{item.time}</span>
                        </div>
                        <p className="ai-history-query">{item.text}</p>
                        {item.source && item.source !== 'All Sources' && (
                          <span className="ai-history-badge">{item.source}</span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              </aside>
            )}
          </div>
        </main>
      ) : (
        /* OVERVIEW DASHBOARD VIEW */
        <main className="main-content">
          <header className="dashboard-header">
            <div className="header-left">
              <div className="welcome-text">
                <h1>
                  <span className="text-dark-blue">{getGreeting()} </span>
                  <span className="text-light-blue">{userName}</span>
                </h1>
              </div>
            </div>

            <div className="header-right">
              <div className="date-filter-pill">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => updateFilter('startDate', e.target.value)}
                  className="date-input"
                />
                <span className="date-separator">-</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => updateFilter('endDate', e.target.value)}
                  className="date-input"
                />
              </div>

              <div className="dashboard-refresh-row">
                <span className="last-updated">
                  {lastUpdated ? (
                    <time dateTime={lastUpdated.toISOString()}>{lastUpdated.toLocaleString()}</time>
                  ) : 'Belum pernah'}
                </span>
                <button
                  type="button"
                  className="dashboard-refresh-btn"
                  onClick={handleRefresh}
                  disabled={isRefreshing || refreshCooldownSeconds > 0}
                  title={refreshCooldownSeconds > 0
                    ? `Dapat digunakan lagi dalam ${refreshCooldownSeconds} detik.`
                    : REFRESH_TOOLTIP}
                  aria-label={REFRESH_TOOLTIP}
                >
                  <FiRefreshCw size={12} className={isRefreshing ? 'refresh-spinning' : ''} />
                  {isRefreshing ? 'Memperbarui...' : refreshCooldownSeconds > 0
                    ? `Tunggu ${refreshCooldownSeconds} detik`
                    : 'Ambil data terbaru'}
                </button>
                {refreshError && <span className="dashboard-refresh-error" role="status">{refreshError}</span>}
              </div>

              <div className="header-user-row">
                <button
                  type="button"
                  className="notification-bell"
                  onClick={() => setDarkMode((prev) => !prev)}
                  title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  aria-label="Toggle Theme"
                >
                  {darkMode ? <FiSun className="bell-icon" /> : <FiMoon className="bell-icon" />}
                </button>

                <div className="notification-bell-wrapper">
                  <div
                    className="notification-bell"
                    onClick={() => setShowNotifications(!showNotifications)}
                    title="Notifications"
                  >
                    <FiBell className="bell-icon" />
                    <span className="bell-badge">{notifications.length || 0}</span>
                  </div>

                  {showNotifications && (
                    <div className="notification-dropdown">
                      <div className="notification-list">
                        {notifications.map((item, idx) => (
                          <button
                            type="button"
                            className={`notification-card${item.projectId || item.projectName ? ' clickable' : ''}`}
                            key={`${item.projectId || item.projectName || 'alert'}-${idx}`}
                            onClick={() => handleNotificationClick(item)}
                            disabled={!item.projectId && !item.projectName}
                          >
                            <h4 className="notification-title">{item.title}</h4>
                            <p className="notification-desc">{item.desc}</p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div
                  className="user-avatar"
                  onClick={() => setIsProfileModalOpen(true)}
                  style={{ cursor: 'pointer' }}
                  title="Klik untuk Edit Profil"
                >
                  <img src={userAvatar} alt="User Profile" />
                </div>
              </div>
            </div>
          </header>

          {/* BAGIAN ATAS: 4 KARTU METRIK + VANTAGE SUMMARY DI KANAN */}
          <section className="top-summary-grid">
            <div className="stats-grid">
              <div className="stat-card ongoing">
                <div className="stat-card-top">
                  <span className="stat-title">On Going Project</span>
                  <div className="stat-icon-badge">
                    <FiShield />
                  </div>
                </div>
                <div className="stat-card-bottom">
                  <span className="stat-value">{loading ? '...' : statsCount.ongoing}</span>
                  <button
                    className="view-all-btn"
                    onClick={() => onNavigate && onNavigate('projects', 'On Going')}
                  >
                    View All
                  </button>
                </div>
              </div>

              <div className="stat-card delayed">
                <div className="stat-card-top">
                  <span className="stat-title">Delayed Project</span>
                  <div className="stat-icon-badge">
                    <FiClock />
                  </div>
                </div>
                <div className="stat-card-bottom">
                  <span className="stat-value">{loading ? '...' : statsCount.delayed}</span>
                  <button
                    className="view-all-btn"
                    onClick={navigateToDelayedProjects}
                  >
                    View All
                  </button>
                </div>
              </div>

              <div className="stat-card due-soon">
                <div className="stat-card-top">
                  <span className="stat-title">Task Due Soon</span>
                  <div className="stat-icon-badge">
                    <FiClock />
                  </div>
                </div>
                <div className="stat-card-bottom">
                  <span className="stat-value">{loading ? '...' : statsCount.dueSoon}</span>
                  <button
                    className="view-all-btn"
                    onClick={() => onNavigate && onNavigate('projects', 'Due Soon')}
                  >
                    View All
                  </button>
                </div>
              </div>

              <div className="stat-card completed">
                <div className="stat-card-top">
                  <span className="stat-title">Project Completed</span>
                  <div className="stat-icon-badge">
                    <FiCheckSquare />
                  </div>
                </div>
                <div className="stat-card-bottom">
                  <span className="stat-value">{loading ? '...' : statsCount.completed}</span>
                  <button
                    className="view-all-btn"
                    onClick={() => onNavigate && onNavigate('projects', 'Completed')}
                  >
                    View All
                  </button>
                </div>
              </div>
            </div>

            <div className="vantage-highlight-card">
              <div className="vantage-highlight-top">
                <span>VANTAGE SUMMARY</span>
                <span>{allHighlightedProjects.length} Highlight</span>
              </div>
              <div>
                <div className="vantage-highlight-total">
                  {loading ? '...' : totalTrackedProjects} Proyek
                </div>
                <p style={{ fontSize: '11.5px', opacity: 0.85, marginTop: '4px' }}>
                </p>
              </div>
              <div className="vantage-highlight-actions">
                <button
                  type="button"
                  className="vantage-mini-action-btn"
                  onClick={() => onNavigate && onNavigate('projects', 'All Statuses')}
                >
                  Semua Proyek
                </button>
                <button
                  type="button"
                  className="vantage-mini-action-btn"
                  onClick={() => onNavigate && onNavigate('assistant')}
                >
                  Tanya AI
                </button>
              </div>
            </div>
          </section>

          {/* BAGIAN BAWAH: COMMERCIAL & NON COMMERCIAL */}
          <section className="surface-panel">
            <div className="panel-header-row">
              <div className="panel-header-center">
                <h2 className="panel-title">Project Health Overview</h2>
              </div>
            </div>

            <div className="project-health-grid">
              <div className="health-column">
                <div className="column-header">
                  <span>Commercial (Highlight)</span>
                  <select
                    className="filter-select"
                    value={commFilter}
                    onChange={(e) => updateFilter('commFilter', e.target.value)}
                  >
                    <option value="all">All</option>
                    {getUniquePriorities(commercialProjects).map((prio, idx) => (
                      <option key={idx} value={prio}>
                        {prio}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="project-list">
                  {filteredCommercial.map((item) => (
                    <div
                      className="project-item-card"
                      key={item.id}
                      onClick={() => onSelectProject && onSelectProject(item)}
                      title="Klik untuk melihat Detail Project"
                    >
                      <div className="project-info-left">
                        <h3 className="project-name">{item.title}</h3>
                        <div className="project-status-row">
                          <span className={`status-dot ${item.statusType}`}></span>
                          <span className="status-label">Status: {item.status}</span>
                          {item.due && <span className="due-label">{item.due}</span>}
                        </div>
                        <div className="project-task-stage">
                          <span>Task: {item.taskProgress}</span>
                        </div>
                      </div>

                      <div className="project-info-right">
                        <span className="priority-tag">{item.priority}</span>
                        <div className="date-info">
                          <span>Plan End: {item.plannedEnd}</span>
                          <span>Actual End: {item.actualEnd}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                  {filteredCommercial.length === 0 && !loading && (
                    <p style={{ textAlign: 'center', marginTop: '20px', color: 'var(--text-muted)', fontSize: '12px' }}>
                      Tidak ada project Highlight komersial.
                    </p>
                  )}
                </div>
              </div>

              <div className="health-column">
                <div className="column-header">
                  <span>Non Commercial (Highlight)</span>
                  <select
                    className="filter-select"
                    value={nonCommFilter}
                    onChange={(e) => updateFilter('nonCommFilter', e.target.value)}
                  >
                    <option value="all">All</option>
                    {getUniquePriorities(nonCommercialProjects).map((prio, idx) => (
                      <option key={idx} value={prio}>
                        {prio}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="project-list">
                  {filteredNonCommercial.map((item) => (
                    <div
                      className="project-item-card"
                      key={item.id}
                      onClick={() => onSelectProject && onSelectProject(item)}
                      title="Klik untuk melihat Detail Project"
                    >
                      <div className="project-info-left">
                        <h3 className="project-name">{item.title}</h3>
                        <div className="project-status-row">
                          <span className={`status-dot ${item.statusType}`}></span>
                          <span className="status-label">Status: {item.status}</span>
                          {item.due && <span className="due-label">{item.due}</span>}
                        </div>
                        <div className="project-task-stage">
                          <span>Task: {item.taskProgress}</span>
                        </div>
                      </div>

                      <div className="project-info-right">
                        <span className="priority-tag">{item.priority}</span>
                        <div className="date-info">
                          <span>Plan End: {item.plannedEnd}</span>
                          <span>Actual End: {item.actualEnd}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                  {filteredNonCommercial.length === 0 && !loading && (
                    <p style={{ textAlign: 'center', marginTop: '20px', color: 'var(--text-muted)', fontSize: '12px' }}>
                      Tidak ada project Highlight non-komersial.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </section>
        </main>
      )}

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

export default Dashboard;
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const Groq = require('groq-sdk');

const projectRoutes = require('./src/routes/projectRoutes');
const authRoutes = require('./src/routes/authRoutes');
const { verifyToken } = require('./src/middlewares/authMiddleware');
const { getCachedProjects } = require('./src/controllers/projectController');
const { parseDate, processTask, summarizeProjects } = require('./src/services/projectService');

const app = express();
const PORT = process.env.PORT || 5000;

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || '' });

// Domain frontend yang boleh memanggil API ini (pisahkan dengan koma).
// Atur lewat CORS_ORIGIN di Vercel. Saat lokal, 5173 (dev) dan 4173 (preview) otomatis diizinkan.
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:4173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
app.use(cors({ origin: allowedOrigins }));
app.use(express.json());

app.use('/api/projects', projectRoutes);
app.use('/api/auth', authRoutes);

// Model Groq aktif yang mendukung Function Calling.
// Bisa diganti lewat .env (GROQ_MODEL) tanpa ubah kode.
const TARGET_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

// Batas putaran tool-calling supaya tidak looping tanpa henti
const MAX_TOOL_ROUNDS = 5;

if (require.main === module) {
  groq.models.list()
    .then((res) => {
      console.log('✅ Groq API terhubung. Model aktif:', res.data.map((m) => m.id));
    })
    .catch((err) => {
      console.error('⚠️ Gagal terhubung ke Groq API. Cek GROQ_API_KEY di .env:', err.message);
    });
}

// ============================================================================
// 1. DEKLARASI TOOL
//    Ini "menu" yang ditunjukkan ke AI: nama tool + kapan boleh dipakai.
//    AI sendiri yang memutuskan kapan memanggilnya (itu yang disebut trigger).
// ============================================================================
const tools = [
  {
    type: 'function',
    function: {
      name: 'getDashboardSummary',
      description:
        'Retrieve accurate portfolio totals: projects, tasks, project statuses, due-soon tasks, highlights, and commercial split.',
      parameters: {
        type: 'object',
        properties: {}
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'searchProjects',
      description: 'Search unique projects by name, ID, PM, status, phase, priority, commercial type, or highlight.',
      parameters: { type: 'object', properties: {
        projectName: { type: 'string' }, projectId: { type: 'string' },
        projectManager: { type: 'string' }, status: { type: 'string' },
        phase: { type: 'string' }, priority: { type: 'string' },
        commercial: { type: 'string' }, highlight: { type: 'string' }
      } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'getProjectDetails',
      description: 'Get complete details for one specific project using project ID or project name.',
      parameters: { type: 'object', properties: {
        projectId: { type: 'string' }, projectName: { type: 'string' }
      } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'searchTasks',
      description: 'Search individual task rows by task ID, task name, project, PM, PIC, status, phase, or plan dates.',
      parameters: { type: 'object', properties: {
        taskId: { type: 'string' }, taskName: { type: 'string' }, projectId: { type: 'string' },
        projectName: { type: 'string' }, pic: { type: 'string' }, projectManager: { type: 'string' },
        status: { type: 'string' }, phase: { type: 'string' }, planStart: { type: 'string' }, planEnd: { type: 'string' }
      } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'getDeadlineTasks',
      description: 'Get delayed, overdue, due-today, due-this-week, due-soon, or date-range task deadlines.',
      parameters: { type: 'object', properties: {
        deadlineType: { type: 'string', enum: ['delayed', 'dueSoon', 'today', 'thisWeek', 'overdue', 'range'] },
        projectId: { type: 'string' }, projectName: { type: 'string' }, projectManager: { type: 'string' },
        startDate: { type: 'string' }, endDate: { type: 'string' }
      } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'compareProjects',
      description: 'Compare two or more projects by status, progress, task counts, manager, priority, complexity, and timeline.',
      parameters: { type: 'object', properties: {
        projectIds: { type: 'array', items: { type: 'string' } },
        projectNames: { type: 'array', items: { type: 'string' } },
        projectManager: { type: 'string' }
      } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'analyzeWorkload',
      description: 'Analyze workload by project manager or PIC without inflating shared PIC task assignments.',
      parameters: { type: 'object', properties: {
        dimension: { type: 'string', enum: ['pm', 'pic', 'both'] }, name: { type: 'string' }
      } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'getPortfolioAnalytics',
      description: 'Get unique-project distributions by status, phase, priority, complexity, commercial type, or PM.',
      parameters: { type: 'object', properties: {
        dimension: { type: 'string', enum: ['status', 'phase', 'priority', 'complexity', 'commercial', 'pm'] }
      } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'getProjectInsights',
      description: 'Return only data-backed observations about delays, deadlines, incomplete work, workload concentration, progress, and timeline inconsistencies.',
      parameters: { type: 'object', properties: {} }
    }
  }
];

// ============================================================================
// 2. FUNGSI NYATA DI SERVER (yang dijalankan saat AI minta tool)
// ============================================================================

const cleanContextValue = (value) => String(value == null ? '' : value)
  .replace(/\s+/g, ' ')
  .trim();

const formatContextValue = (value) => cleanContextValue(value) || 'not available';

const formatDate = (value) => {
  const dateString = cleanContextValue(value);
  const dayFirstMatch = dateString.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const isoMatch = dateString.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);

  if (dayFirstMatch && parseDate(dateString)) {
    return `${dayFirstMatch[1].padStart(2, '0')}/${dayFirstMatch[2].padStart(2, '0')}/${dayFirstMatch[3]}`;
  }
  if (isoMatch && parseDate(dateString)) {
    return `${isoMatch[3].padStart(2, '0')}/${isoMatch[2].padStart(2, '0')}/${isoMatch[1]}`;
  }
  return formatContextValue(dateString);
};

const formatTaskDates = (task) => {
  const start = formatDate(task['Plan Start']);
  const end = formatDate(task['Plan End']);
  return `${start}-${end}`;
};

const formatTaskName = (task) => {
  const taskName = cleanContextValue(task['Task / Step']);
  if (taskName) return taskName;
  const taskId = cleanContextValue(task['Task ID'] || task.taskId);
  return taskId ? taskId : 'Unnamed task';
};

const formatActiveTask = (task) => {
  const daysRemaining = task.daysRemaining == null
    ? 'not available'
    : `${task.daysRemaining} days`;
  return `${formatTaskName(task)} (Task ID: ${formatContextValue(task['Task ID'] || task.taskId)}, PIC: ${formatContextValue(task.PIC)}, Status: ${formatContextValue(task.computedStatus)}, Phase: ${formatContextValue(task.Phase)}, ${formatTaskDates(task)}, ${formatContextValue(task.condition)}, ${daysRemaining})`;
};

const formatProjectContext = (project) => {
  const activeTaskText = project.activeTasks.length
    ? project.activeTasks.map(formatActiveTask).join('; ')
    : 'none';
  const nextTaskText = project.nextTask
    ? `${formatTaskName(project.nextTask)} (${formatTaskDates(project.nextTask)})`
    : 'none';
  const taskList = project.tasks.map((task) =>
    `[${task.computedStatus}] ${formatTaskName(task)} (${formatTaskDates(task)})`
  ).join('; ');
  const remarks = Array.from(new Set(project.tasks
    .map((task) => cleanContextValue(task.Remarks || task.Remark))
    .filter(Boolean)))
    .join('; ')
    .replace(/(?:https?:\/\/|www\.)\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150);
  const lines = [
    `PROJECT ID: ${formatContextValue(project.projectId)} | PROJECT: ${formatContextValue(project.projectName)} | PM: ${formatContextValue(project.projectManager)} | Type: ${formatContextValue(project.type)} | Priority: ${formatContextValue(project.priority)} | Highlight: ${formatContextValue(project.highlight)}`,
    `Status: ${project.projectStatus} | Phase: ${formatContextValue(project.currentPhase)} | Progress: ${project.progress.completed}/${project.progress.total} tasks completed`,
    `Active task: ${activeTaskText}`,
    `Next task: ${nextTaskText}`,
    `Timeline condition: ${project.condition || 'n/a (no active task)'}`,
    `Tasks: ${taskList}`,
    `Task details: ${project.tasks.map((task) => `Task ID ${formatContextValue(task['Task ID'] || task.taskId)}, ${formatTaskName(task)}, Status ${formatContextValue(task.computedStatus)}, Phase ${formatContextValue(task.Phase)}, PIC ${formatContextValue(task.PIC)}, Plan Start ${formatDate(task['Plan Start'])}, Plan End ${formatDate(task['Plan End'])}, Actual Start ${formatDate(task['Actual Start'])}, Actual End ${formatDate(task['Actual End'])}, Remarks ${formatContextValue(task.Remarks || task.Remark)}`).join('; ')}`
  ];

  if (remarks) lines.push(`Remarks: ${remarks}`);
  return lines.join('\n');
};

async function getNormalizedProjects(statusFilter = 'All', sourceFilter = 'All Sources') {
  try {
    const rawTasks = await getCachedProjects();
    let processedTasks = rawTasks.map(processTask);
    const normalizedSource = String(sourceFilter || 'All Sources').trim().toLowerCase();
    if (normalizedSource === 'commercial') {
      processedTasks = processedTasks.filter((task) => String(task['Commercial / Non Commercial?'] || '').toLowerCase().includes('commercial') && !String(task['Commercial / Non Commercial?'] || '').toLowerCase().includes('non'));
    } else if (normalizedSource === 'non-commercial') {
      processedTasks = processedTasks.filter((task) => String(task['Commercial / Non Commercial?'] || '').toLowerCase().includes('non'));
    } else if (normalizedSource === 'delayed only') {
      processedTasks = processedTasks.filter((task) => task.condition === 'Delayed');
    }
    const projects = summarizeProjects(processedTasks);
    const today = new Date().toLocaleDateString('id-ID');
    const countBy = (status) => projects.filter((project) => project.projectStatus === status).length;
    const projectNamesByStatus = (status) => {
      const names = projects
        .filter((project) => project.projectStatus === status)
        .map((project) => project.projectName);
      return names.length ? names.join(', ') : 'none';
    };
    const delayedCount = projects.filter((project) =>
      project.tasks.some((task) => task.condition === 'Delayed')
    ).length;
    const dueSoonCount = projects.filter((project) =>
      project.tasks.some((task) => task.condition === 'Due Soon')
    ).length;
    const normalizedFilter = String(statusFilter || 'All').trim().toLowerCase();
    let filtered = projects;

    if (normalizedFilter !== 'all') {
      filtered = projects.filter((project) => {
        if (normalizedFilter === 'delayed') {
          return project.tasks.some((task) => task.condition === 'Delayed');
        }
        if (normalizedFilter === 'due soon') {
          return project.tasks.some((task) => task.condition === 'Due Soon');
        }
        return project.projectStatus.toLowerCase() === normalizedFilter;
      });
    }

    return {
      today,
      summary: {
        totalProjects: projects.length,
        delayedCount,
        dueSoonCount,
        ongoingCount: countBy('On Going'),
        planningCount: countBy('Planning'),
        completedCount: countBy('Completed')
      },
      header: [
        `Today: ${today}`,
        `Total projects: ${projects.length}`,
        `Planning: ${countBy('Planning')} | Projects: ${projectNamesByStatus('Planning')}`,
        `On Going: ${countBy('On Going')} | Projects: ${projectNamesByStatus('On Going')}`,
        `Completed: ${countBy('Completed')} | Projects: ${projectNamesByStatus('Completed')}`
      ].join('\n'),
      context: filtered.map(formatProjectContext).join('\n\n') || 'No project data is available.',
      projects: filtered.map((project) => ({
        projectId: project.projectId,
        projectName: project.projectName
      }))
    };
  } catch (err) {
    console.error('Error loading AI project context:', err.message);
    return {
      success: false,
      errorCode: 'DATA_SOURCE_UNAVAILABLE',
      error: 'Data proyek tidak dapat dimuat dari Google Sheets saat ini.'
    };
  }
}

const valueOf = (row, key) => row && row[key] != null ? String(row[key]).trim() : '';
const uniqueProjectsFromTasks = (tasks) => summarizeProjects(tasks);
const projectRowMatches = (project, args = {}) => {
  const hay = [
    [project.projectName, args.projectName],
    [project.projectId, args.projectId],
    [project.projectManager, args.projectManager],
    [project.projectStatus, args.status],
    [project.currentPhase, args.phase],
    [project.priority, args.priority],
    [project.type, args.commercial],
    [project.highlight, args.highlight]
  ];
  return hay.every(([value, needle]) => !needle || String(value || '').toLowerCase().includes(String(needle).trim().toLowerCase()));
};
const dateInJakarta = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
};
const getPortfolioData = async (sourceFilter = 'All Sources') => {
  let raw = await getCachedProjects();
  raw = raw.map(processTask);
  if (sourceFilter === 'Commercial') {
    raw = raw.filter((task) => /^(?!.*non).*commercial/i.test(valueOf(task, 'Commercial / Non Commercial?')));
  } else if (sourceFilter === 'Non-Commercial') {
    raw = raw.filter((task) => /non/i.test(valueOf(task, 'Commercial / Non Commercial?')));
  } else if (sourceFilter === 'Delayed Only') {
    raw = raw.filter((task) => task.condition === 'Delayed');
  }
  return raw;
};
const projectToRecord = (project) => ({
  projectId: project.projectId,
  projectName: project.projectName,
  projectManager: project.projectManager,
  status: project.projectStatus,
  phase: project.currentPhase,
  complexity: valueOf(project.tasks[0], 'Complexity'),
  priority: project.priority,
  commercial: project.type,
  highlight: project.highlight,
  progress: project.progress,
  progressPercent: project.progress.total ? Math.round(project.progress.completed / project.progress.total * 100) : 0,
  taskCount: project.tasks.length,
  planningTasks: project.tasks.filter((task) => task.computedStatus === 'Planning').length,
  onGoingTasks: project.tasks.filter((task) => task.computedStatus === 'On Going').length,
  delayedTasks: project.tasks.filter((task) => task.computedStatus === 'Delayed' || task.condition === 'Delayed').length,
  completedTasks: project.progress.completed,
  planStart: valueOf(project.tasks[0], 'Plan Start'),
  planEnd: valueOf(project.tasks.find((task) => task.computedStatus !== 'Completed') || project.tasks[project.tasks.length - 1], 'Plan End')
});
const taskToRecord = (task, project) => ({
  taskId: valueOf(task, 'Task ID') || valueOf(task, 'taskId'),
  taskName: valueOf(task, 'Task / Step'),
  projectId: valueOf(task, 'Project ID') || valueOf(task, 'projectId'),
  projectName: project ? project.projectName : valueOf(task, 'Project Name'),
  projectManager: task.projectManager,
  pic: task.pic,
  status: task.computedStatus,
  phase: valueOf(task, 'Phase'),
  planStart: valueOf(task, 'Plan Start'),
  planEnd: valueOf(task, 'Plan End'),
  actualStart: valueOf(task, 'Actual Start'),
  actualEnd: valueOf(task, 'Actual End'),
  remarks: valueOf(task, 'Remarks') || valueOf(task, 'Remark'),
  backlog: valueOf(task, 'Backlog?'),
  daysRemaining: task.daysRemaining
});

const handlers = {
  getDashboardSummary: async (args, source) => {
    const tasks = await getPortfolioData(source);
    const projects = uniqueProjectsFromTasks(tasks);
    const records = projects.map(projectToRecord);
    const highlightIds = new Set(projects.filter((p) => /^yes$/i.test(valueOf(p.tasks[0], 'Highlight Project'))).map((p) => p.projectId));
    return {
      success: true,
      summary: {
        totalProjects: new Set(projects.map((p) => p.projectId).filter(Boolean)).size || projects.length,
        totalTasks: tasks.length,
        planningProjects: records.filter((p) => p.status === 'Planning').length,
        onGoingProjects: records.filter((p) => p.status === 'On Going').length,
        delayedProjects: records.filter((p) => p.status === 'Delayed').length,
        completedProjects: records.filter((p) => p.status === 'Completed').length,
        tasksDueSoon: tasks.filter((task) => task.computedStatus === 'Planning' && task.condition === 'Due Soon').length,
        highlightProjects: highlightIds.size,
        commercialProjects: records.filter((p) => !/non/i.test(p.commercial)).length,
        nonCommercialProjects: records.filter((p) => /non/i.test(p.commercial)).length
      }
    };
  },
  searchProjects: async (args, source) => {
    const tasks = await getPortfolioData(source);
    const projects = uniqueProjectsFromTasks(tasks).filter((p) => projectRowMatches(p, args)).map(projectToRecord);
    return { success: true, count: projects.length, projects, tableKind: 'projects' };
  },
  getProjectDetails: async (args, source) => {
    const tasks = await getPortfolioData(source);
    let projects = uniqueProjectsFromTasks(tasks);
    projects = projects.filter((project) => {
      if (args.projectId) return String(project.projectId).toLowerCase().includes(String(args.projectId).toLowerCase());
      if (args.projectName) return String(project.projectName).toLowerCase().includes(String(args.projectName).toLowerCase());
      return false;
    });
    if (projects.length === 0) return { success: true, count: 0, project: null };
    if (projects.length > 1) return { success: true, ambiguous: true, count: projects.length, projects: projects.map(projectToRecord) };
    const project = projects[0];
    const record = projectToRecord(project);
    return {
      success: true,
      project: {
        ...record,
        tasks: project.tasks.map((task) => taskToRecord(task, project))
      }
    };
  },
  searchTasks: async (args, source) => {
    const tasks = await getPortfolioData(source);
    const projects = uniqueProjectsFromTasks(tasks);
    const projectById = new Map(projects.map((project) => [project.projectId, project]));
    const matched = tasks.filter((task) => {
      const checks = [
        [valueOf(task, 'Task ID'), args.taskId],
        [valueOf(task, 'Task / Step'), args.taskName],
        [valueOf(task, 'Project ID'), args.projectId],
        [valueOf(task, 'Project Name'), args.projectName],
        [task.pic, args.pic],
        [task.projectManager, args.projectManager],
        [task.computedStatus, args.status],
        [valueOf(task, 'Phase'), args.phase],
        [valueOf(task, 'Plan Start'), args.planStart],
        [valueOf(task, 'Plan End'), args.planEnd]
      ];
      return checks.every(([value, needle]) => !needle || String(value).toLowerCase().includes(String(needle).toLowerCase()));
    });
    const records = matched.map((task) => taskToRecord(task, projectById.get(valueOf(task, 'Project ID'))));
    return { success: true, count: records.length, tasks: records };
  },
  getDeadlineTasks: async (args, source) => {
    const tasks = await getPortfolioData(source);
    const projects = uniqueProjectsFromTasks(tasks);
    const projectById = new Map(projects.map((project) => [project.projectId, project]));
    const type = String(args.deadlineType || 'dueSoon').toLowerCase();
    const today = dateInJakarta();
    const todayUtc = Date.parse(`${today}T00:00:00Z`);
    let matched = tasks.filter((task) => {
      const ownerProject = projectById.get(valueOf(task, 'Project ID'));
      if (args.projectId && !String(valueOf(task, 'Project ID')).toLowerCase().includes(String(args.projectId).toLowerCase())) return false;
      if (args.projectName && !String(ownerProject?.projectName || valueOf(task, 'Project Name')).toLowerCase().includes(String(args.projectName).toLowerCase())) return false;
      if (args.projectManager && !String(task.projectManager).toLowerCase().includes(String(args.projectManager).toLowerCase())) return false;
      return true;
    });
    matched = matched.filter((task) => {
      const end = parseDate(valueOf(task, 'Plan End'));
      const endUtc = end ? Date.UTC(end.getFullYear(), end.getMonth(), end.getDate()) : null;
      if (type === 'today') return task.computedStatus !== 'Completed' && endUtc === todayUtc;
      if (type === 'thisweek') {
        if (endUtc == null) return false;
        const day = new Date(todayUtc).getUTCDay();
        const mondayOffset = day === 0 ? -6 : 1 - day;
        const weekStart = todayUtc + mondayOffset * 86400000;
        const weekEnd = weekStart + 6 * 86400000;
        return endUtc >= weekStart && endUtc <= weekEnd;
      }
      if (type === 'overdue') return task.computedStatus !== 'Completed' && endUtc != null && endUtc < todayUtc;
      if (type === 'delayed') return task.computedStatus === 'Delayed' || task.condition === 'Delayed';
      if (type === 'range') {
        const start = args.startDate ? parseDate(args.startDate) : null;
        const endArg = args.endDate ? parseDate(args.endDate) : null;
        if (!start || !endArg || endUtc == null) return false;
        return endUtc >= Date.UTC(start.getFullYear(), start.getMonth(), start.getDate()) &&
          endUtc <= Date.UTC(endArg.getFullYear(), endArg.getMonth(), endArg.getDate());
      }
      return task.computedStatus === 'Planning' && task.condition === 'Due Soon';
    });
    const records = matched.map((task) => taskToRecord(task, projectById.get(valueOf(task, 'Project ID'))));
    return { success: true, count: records.length, deadlineType: type, tasks: records };
  },
  compareProjects: async (args, source) => {
    const tasks = await getPortfolioData(source);
    let projects = uniqueProjectsFromTasks(tasks);
    if (args.projectManager) projects = projects.filter((p) => String(p.projectManager).toLowerCase().includes(String(args.projectManager).toLowerCase()));
    if (Array.isArray(args.projectIds) && args.projectIds.length) projects = projects.filter((p) => args.projectIds.some((id) => String(p.projectId).toLowerCase().includes(String(id).toLowerCase())));
    if (Array.isArray(args.projectNames) && args.projectNames.length) projects = projects.filter((p) => args.projectNames.some((name) => String(p.projectName).toLowerCase().includes(String(name).toLowerCase())));
    return { success: true, count: projects.length, projects: projects.map(projectToRecord) };
  },
  analyzeWorkload: async (args, source) => {
    const tasks = await getPortfolioData(source);
    const dimension = args.dimension || 'both';
    const summarize = (keyGetter) => {
      const groups = new Map();
      tasks.forEach((task) => {
        const keys = keyGetter(task);
        keys.forEach((name) => {
          if (!name) return;
          if (!groups.has(name)) groups.set(name, { name, assignedTasks: 0, projects: new Set(), planningTasks: 0, onGoingTasks: 0, delayedTasks: 0, completedTasks: 0 });
          const group = groups.get(name);
          group.assignedTasks += 1;
          group.projects.add(valueOf(task, 'Project ID') || valueOf(task, 'Project Name'));
          if (task.computedStatus === 'Planning') group.planningTasks += 1;
          if (task.computedStatus === 'On Going') group.onGoingTasks += 1;
          if (task.computedStatus === 'Delayed' || task.condition === 'Delayed') group.delayedTasks += 1;
          if (task.computedStatus === 'Completed') group.completedTasks += 1;
        });
      });
      return Array.from(groups.values()).map((group) => ({ ...group, uniqueProjects: group.projects.size, projects: undefined }))
        .filter((item) => !args.name || item.name.toLowerCase().includes(String(args.name).toLowerCase()));
    };
    return {
      success: true,
      pm: dimension === 'pic' ? [] : summarize((task) => [task.projectManager]),
      pic: dimension === 'pm' ? [] : summarize((task) => String(task.pic || 'Unassigned').split(/[,;&/]+/).map((name) => name.trim()).filter(Boolean)),
      countingMethod: 'Task rows are counted once per assignment; shared PIC names contribute to each named person but do not split the underlying task row.'
    };
  },
  getPortfolioAnalytics: async (args, source) => {
    const tasks = await getPortfolioData(source);
    const projects = uniqueProjectsFromTasks(tasks);
    const records = projects.map(projectToRecord);
    const dimension = args.dimension || 'status';
    const keyMap = {
      status: 'status', phase: 'phase', priority: 'priority', complexity: 'complexity',
      commercial: 'commercial', pm: 'projectManager'
    };
    const key = keyMap[dimension] || 'status';
    const distribution = new Map();
    records.forEach((project) => {
      const label = String(project[key] || 'Not available').trim() || 'Not available';
      distribution.set(label, (distribution.get(label) || 0) + 1);
    });
    return { success: true, dimension, count: records.length, distribution: Array.from(distribution, ([label, value]) => ({ label, value })) };
  },
  getProjectInsights: async (args, source) => {
    const tasks = await getPortfolioData(source);
    const projects = uniqueProjectsFromTasks(tasks);
    const records = projects.map(projectToRecord);
    const delayedProjects = records.filter((project) => project.status === 'Delayed');
    const dueSoonTasks = tasks.filter((task) => task.computedStatus === 'Planning' && task.condition === 'Due Soon');
    const incomplete = records.filter((project) => project.completedTasks < project.taskCount).sort((a, b) => (b.taskCount - b.completedTasks) - (a.taskCount - a.completedTasks));
    const inconsistencies = tasks.filter((task) => {
      const start = parseDate(valueOf(task, 'Plan Start'));
      const end = parseDate(valueOf(task, 'Plan End'));
      return start && end && end < start;
    }).map((task) => ({ taskId: valueOf(task, 'Task ID'), taskName: valueOf(task, 'Task / Step'), projectId: valueOf(task, 'Project ID'), planStart: valueOf(task, 'Plan Start'), planEnd: valueOf(task, 'Plan End') }));
    return {
      success: true,
      insights: {
        delayedProjects: delayedProjects.map((project) => ({ projectId: project.projectId, projectName: project.projectName, delayedTasks: project.delayedTasks })),
        dueSoonTaskCount: dueSoonTasks.length,
        incompleteProjects: incomplete.slice(0, 10).map((project) => ({ projectId: project.projectId, projectName: project.projectName, incompleteTasks: project.taskCount - project.completedTasks })),
        timelineInconsistencies: inconsistencies
      }
    };
  }
};

const toolHandlers = {
  getDashboardProjects: (args, sourceFilter) => getNormalizedProjects(args.statusFilter || 'All', sourceFilter),
  ...handlers
};

const buildStructuredResponse = (toolResults) => {
  const visuals = [];
  const actions = [];
  const followUps = [];
  for (const result of toolResults) {
    if (!result || typeof result !== 'object') continue;

    if (result.projects && Array.isArray(result.projects)) {
      if (result.tableKind === 'projects' || result.ambiguous) {
        visuals.push({
          type: 'table',
          title: result.ambiguous ? 'Matching Projects' : 'Project Results',
          columns: [
            { key: 'projectId', label: 'Project ID' }, { key: 'projectName', label: 'Project Name' },
            { key: 'projectManager', label: 'PM' }, { key: 'status', label: 'Status' },
            { key: 'progressPercent', label: 'Progress', format: 'percent' }
          ],
          rows: result.projects
        });
      } else {
        visuals.push({
          type: 'comparison',
          title: 'Project Comparison',
          columns: [
            { key: 'projectName', label: 'Project' }, { key: 'status', label: 'Status' },
            { key: 'progressPercent', label: 'Progress', format: 'percent' },
            { key: 'taskCount', label: 'Tasks' }, { key: 'completedTasks', label: 'Completed' },
            { key: 'planningTasks', label: 'Planning' }, { key: 'onGoingTasks', label: 'On Going' },
            { key: 'delayedTasks', label: 'Delayed' }, { key: 'projectManager', label: 'PM' }
          ],
          rows: result.projects
        });
      }
      result.projects.slice(0, 6).forEach((project) => {
        if (project.projectId) actions.push({ type: 'openProject', projectId: project.projectId, label: `Open ${project.projectName || project.projectId}` });
      });
    }

    if (result.project) {
      const project = result.project;
      visuals.push({
        type: 'projectCard',
        title: project.projectName || project.projectId,
        data: project
      });
      visuals.push({
        type: 'timeline',
        title: `Timeline - ${project.projectName || project.projectId}`,
        rows: (project.tasks || []).map((task) => ({
          taskId: task.taskId, taskName: task.taskName, status: task.status,
          planStart: task.planStart, planEnd: task.planEnd, actualStart: task.actualStart, actualEnd: task.actualEnd
        }))
      });
      if (project.projectId) actions.push({ type: 'openProject', projectId: project.projectId, label: `Open ${project.projectName || project.projectId}` });
    }

    if (result.tasks && Array.isArray(result.tasks)) {
      visuals.push({
        type: 'table',
        title: 'Task Results',
        columns: [
          { key: 'taskId', label: 'Task ID' }, { key: 'taskName', label: 'Task' },
          { key: 'projectName', label: 'Project' }, { key: 'pic', label: 'PIC' },
          { key: 'status', label: 'Status' }, { key: 'planEnd', label: 'Plan End' }
        ],
        rows: result.tasks
      });
      result.tasks.slice(0, 6).forEach((task) => {
        if (task.projectId) actions.push({ type: 'openProject', projectId: task.projectId, taskId: task.taskId, label: `Open ${task.projectName || task.projectId}` });
      });
    }

    if (result.distribution && Array.isArray(result.distribution)) {
      visuals.push({
        type: 'pie',
        title: `Project Distribution by ${String(result.dimension || 'Category')}`,
        data: result.distribution
      });
    }

    if (result.pm || result.pic) {
      const rows = result.pm?.length ? result.pm : result.pic || [];
      visuals.push({
        type: 'bar',
        title: result.pm?.length ? 'Workload by Project Manager' : 'Workload by PIC',
        data: rows.map((row) => ({ label: row.name, value: row.assignedTasks }))
      });
    }

    if (result.summary) {
      const summary = result.summary;
      visuals.push({
        type: 'table',
        title: 'Dashboard Summary',
        columns: [{ key: 'label', label: 'Metric' }, { key: 'value', label: 'Value' }],
        rows: [
          { label: 'Total Projects', value: summary.totalProjects }, { label: 'Total Tasks', value: summary.totalTasks },
          { label: 'Planning Projects', value: summary.planningProjects }, { label: 'On Going Projects', value: summary.onGoingProjects },
          { label: 'Delayed Projects', value: summary.delayedProjects }, { label: 'Completed Projects', value: summary.completedProjects },
          { label: 'Tasks Due Soon', value: summary.tasksDueSoon }, { label: 'Highlight Projects', value: summary.highlightProjects },
          { label: 'Commercial Projects', value: summary.commercialProjects }, { label: 'Non-Commercial Projects', value: summary.nonCommercialProjects }
        ]
      });
    }
  }
  if (visuals.length === 0) followUps.push('Show the project overview');
  if (actions.length > 0) followUps.push('Show delayed tasks in this project');
  followUps.push('Compare this project with another project');
  return { visuals, actions: Array.from(new Map(actions.map((action) => [`${action.projectId}:${action.taskId || ''}`, action])).values()), followUps: Array.from(new Set(followUps)).slice(0, 3) };
};

// ============================================================================
// 3. ENDPOINT CHATBOT
//    Alur: kirim ke AI -> kalau AI minta tool, server jalankan tool ->
//    hasilnya dikirim balik ke AI -> ulangi sampai AI memberi jawaban final.
// ============================================================================
app.post('/api/chat', verifyToken, async (req, res) => {
  try {
    const { message, history = [], source = 'All Sources' } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ success: false, reply: 'Pesan tidak boleh kosong.' });
    }

    const systemPrompt = `You are Vantage AI Assistant for the Vantage Dashboard.
Today's date: ${new Date().toLocaleDateString('id-ID', { dateStyle: 'full' })}.

Rules:
1. Use only the data provided by the dashboard tool. If information is missing, say it is not available. Never invent tasks, dates, project details, or PICs.
2. For project-data questions, call 'getDashboardProjects' before answering. Match project names case-insensitively and tolerate minor typos. If multiple projects could match, ask which one.
3. "Planning" means NOT STARTED: work has not begun. Never describe a Planning task or project as in progress, On Going, or being worked on. Keep the status word "Planning"; optionally clarify it in the user's language.
4. OUTPUT FORMAT: Plain text without Markdown syntax, HTML, or code. The server will add validated tables and charts; do not invent visual values.
5. Layout: first line is a short plain title, then a blank line, then one "Label: value" per line. A blank line may separate groups.
6. For a GENERAL project progress question (for example, "how is project X going?"), answer in this order: project status -> current phase -> active task -> progress (x/y) -> next task -> timeline condition. Translate labels into the user's language. Use this Indonesian layout as a guide:
Progress project <name>

Status: <project status>
Fase: <phase>
Task aktif: <task>
PIC: <PIC>
Jadwal: <plan start> – <plan end>
Progres: <x>/<y> task selesai
Task berikutnya: <task> (<plan start> – <plan end>)
Kondisi timeline: <condition>
If there is no active task, say there is no active task and mention the next task. Keep dates in dd/mm/yyyy format.
7. For a SPECIFIC question (such as whether a task has started, who the PIC is, or when it ends), answer that question directly in the first sentence, then add at most two short relevant context lines. Do not use the general progress template.
8. Active tasks are only tasks whose status is "On Going". If there are none, state that there is no active task right now and mention the next task if available.
9. Use the supplied project header as the source of truth for project counts and project lists by status. Do not recount. If a status list says "none", say no project currently has that status; do not say project data is unavailable.
10. "Planning" is a status, never a phase. The phase is the Phase value from the data.
11. Say "not available" only for a field genuinely missing for that specific project, never as a general fallback.
12. Do not add a closing or footer line, including a statement that data was taken from the dashboard on a date.
13. If any task's Plan End is earlier than its Plan Start, briefly note that the sheet dates look inconsistent; do not correct them.
14. Reply in the user's language. If the tool reports an error or no data, state that directly.`;

    const toPlainText = (reply) => String(reply || '')
      .replace(/(^|\n)[ \t]*[*•] /g, '$1- ')
      .replace(/\*\*|__/g, '')
      .replace(/[*`]/g, '')
      .replace(/(^|\n)[ \t]*#+[ \t]?/g, '$1')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    // Bersihkan history dari frontend: hanya role & content yang valid
    const cleanHistory = (Array.isArray(history) ? history : [])
      .filter((h) => h && ['user', 'assistant'].includes(h.role) && typeof h.content === 'string')
      .map((h) => ({ role: h.role, content: h.content }));

    const messages = [
      { role: 'system', content: systemPrompt },
      ...cleanHistory,
      { role: 'user', content: message }
    ];

    let retrievedProjects = [];
    const toolResults = [];
    let dataSourceError = null;

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const response = await groq.chat.completions.create({
        model: TARGET_MODEL,
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0.2
      });

      const aiMessage = response.choices[0].message;
      const toolCalls = aiMessage.tool_calls;

      // TRIGGER: AI tidak minta tool -> ini jawaban final
      if (!toolCalls || toolCalls.length === 0) {
        const normalizedMessage = String(message).trim().toLowerCase();
        const projectRefs = retrievedProjects.filter((project) => {
          const id = String(project.projectId || '').trim().toLowerCase();
          const name = String(project.projectName || '').trim().toLowerCase();
          return (id && normalizedMessage.includes(id)) || (name && normalizedMessage.includes(name));
        }).slice(0, 4);
        const structured = buildStructuredResponse(toolResults);
        return res.json({
          success: true,
          reply: toPlainText(aiMessage.content),
          projectRefs,
          visuals: structured.visuals,
          actions: structured.actions,
          followUps: structured.followUps
        });
      }

      // AI minta tool -> simpan permintaannya ke riwayat percakapan
      messages.push({
        role: 'assistant',
        content: aiMessage.content || '',
        tool_calls: toolCalls
      });

      // Jalankan SEMUA tool yang diminta (setiap tool_call_id wajib dijawab)
      for (const toolCall of toolCalls) {
        const name = toolCall.function.name;
        let args = {};
        try {
          args = JSON.parse(toolCall.function.arguments || '{}');
        } catch {
          args = {};
        }

        const handler = toolHandlers[name];
        const result = handler
          ? await handler(args, source)
          : { success: false, errorCode: 'UNKNOWN_TOOL', error: `Tool '${name}' tidak dikenal.` };

        toolResults.push(result);

        if (result?.errorCode === 'DATA_SOURCE_UNAVAILABLE' || result?.success === false) {
          dataSourceError = result;
        }
        if (Array.isArray(result?.projects)) {
          retrievedProjects = result.projects;
        }
        if (result?.project?.projectId) {
          retrievedProjects = [{
            projectId: result.project.projectId,
            projectName: result.project.projectName
          }];
        }

        console.log(`🔧 Tool dipanggil: ${name}`, args);

        // Balikkan hasil ke AI
        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: JSON.stringify(result)
        });
      }
      if (dataSourceError) {
        return res.status(503).json({
          success: false,
          errorCode: dataSourceError.errorCode || 'DATA_SOURCE_UNAVAILABLE',
          reply: 'Maaf, data proyek belum dapat dimuat dari Google Sheets saat ini. Silakan coba lagi beberapa saat.',
          projectRefs: []
        });
      }
      // Lanjut loop: AI akan membaca hasil tool dan menjawab (atau minta tool lagi)
    }

    return res.status(500).json({
      success: false,
      reply: 'AI terlalu lama memproses data. Coba ulangi pertanyaan dengan lebih spesifik.'
    });
  } catch (error) {
    console.error('❌ Error AI Endpoint:', error?.message || error);
    return res.status(500).json({
      success: false,
      errorCode: 'AI_PROVIDER_UNAVAILABLE',
      reply: 'Maaf, layanan AI Vantage sedang tidak tersedia. Silakan coba lagi beberapa saat.'
    });
  }
});

app.get('/', (req, res) => {
  res.send('Vantage Backend API running with Groq AI!');
});

app.get('/health', (req, res) => res.json({ ok: true }));

// Vercel mengambil `app` dari sini dan menjalankannya sendiri.
module.exports = app;

// Saat dijalankan langsung (node server.js / nodemon) server tetap menyala seperti biasa.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server nyala di http://localhost:${PORT}`);
  });
}
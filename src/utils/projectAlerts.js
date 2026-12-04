export const normalizeProjectName = (value) => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

export const getTaskColumn = (task = {}) => {
  const computedStatus = String(
    task.computedStatus || task['computedStatus'] || task['Status'] || task.status || task.rawStatus || ''
  ).trim();
  const condition = String(task.condition || task['condition'] || task['Condition'] || '').trim();
  const rawStatus = String(task.rawStatus || task['rawStatus'] || computedStatus || '').trim().toLowerCase();

  if (computedStatus && computedStatus.toLowerCase() === 'completed') return 'done';
  if (condition && condition.toLowerCase() === 'delayed') return 'delayed';

  if (computedStatus) {
    const normalizedComputedStatus = computedStatus.toLowerCase();
    if (normalizedComputedStatus === 'on going') return 'onProgress';
    if (normalizedComputedStatus === 'planning') return 'planning';
  }

  if (rawStatus.includes('complet') || rawStatus.includes('done')) return 'done';
  if (rawStatus.includes('delay')) return 'delayed';
  if (rawStatus.includes('going') || rawStatus.includes('progress') || rawStatus.includes('due soon')) return 'onProgress';

  return 'planning';
};

export const parseCalendarDate = (value) => {
  const text = String(value ?? '').trim();
  if (!text || text === '-') return null;
  const dayFirst = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (dayFirst) {
    const day = Number(dayFirst[1]);
    const month = Number(dayFirst[2]);
    const yearText = dayFirst[3];
    const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  }
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T|$)/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  }
  return null;
};

const getJakartaToday = () => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return new Date(Number(values.year), Number(values.month) - 1, Number(values.day));
};

const calendarDifference = (target) => {
  if (!target) return null;
  const today = getJakartaToday();
  const targetUtc = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((targetUtc - todayUtc) / 86400000);
};

export const buildProjectAlerts = (rows = []) => {
  const groupedProjects = new Map();
  const seenTasks = new Set();

  rows.forEach((row) => {
    const raw = row.rawData || {};
    const projectId = String(row.projectId ?? raw['Project ID'] ?? row['Project ID'] ?? '').trim();
    const projectName = String(row.projectName || raw['Project Name'] || row['Project Name'] || row.title || '').trim();
    if (!projectId && !projectName) return;

    const taskId = String(row.taskId ?? raw['Task ID'] ?? row['Task ID'] ?? '').trim();
    const taskName = String(row.taskName ?? raw['Task / Step'] ?? row['Task / Step'] ?? '').trim()
      || taskId
      || 'Unnamed task';
    const planEnd = String(row.planEnd ?? raw['Plan End'] ?? row['Plan End'] ?? row.plannedEnd ?? '').trim();
    const status = String(row.baseStatus || row.computedStatus || raw['Status'] || row.status || '').trim();
    const normalizedStatus = status.toLowerCase();
    const condition = String(row.condition || raw['Condition'] || '').trim().toLowerCase();
    if (normalizedStatus === 'completed') return;

    const parsedDate = parseCalendarDate(planEnd);
    const daysRemaining = calendarDifference(parsedDate);
    let kind = null;
    if (condition === 'delayed' || normalizedStatus === 'delayed') kind = 'delayed';
    if (normalizedStatus === 'planning' && daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 10) kind = 'dueSoon';
    if (!kind) return;

    const duplicateKey = `${projectId}|${taskId}|${taskName}|${kind}|${planEnd}`;
    if (seenTasks.has(duplicateKey)) return;
    seenTasks.add(duplicateKey);

    const projectKey = projectId ? `id:${projectId}` : `name:${normalizeProjectName(projectName)}`;
    if (!groupedProjects.has(projectKey)) {
      groupedProjects.set(projectKey, { projectId, projectName, tasks: [] });
    }
    groupedProjects.get(projectKey).tasks.push({ taskId, taskName, planEnd, daysRemaining, kind });
  });

  const alertItems = Array.from(groupedProjects.values()).map(({ projectId, projectName, tasks }) => {
    const sortedTasks = [...tasks].sort((a, b) => {
      const kindOrder = (a.kind === 'delayed' ? 0 : 1) - (b.kind === 'delayed' ? 0 : 1);
      if (kindOrder !== 0) return kindOrder;
      return (a.daysRemaining ?? Number.MAX_SAFE_INTEGER) - (b.daysRemaining ?? Number.MAX_SAFE_INTEGER);
    });
    const primaryTask = sortedTasks[0];
    if (!primaryTask) return null;
    const otherTasks = sortedTasks.length - 1;
    const textPrefix = primaryTask.kind === 'delayed' ? '🚨 Delayed' : '⏳ Due Soon';
    let description;

    if (primaryTask.kind === 'delayed') {
      if (primaryTask.daysRemaining === null) {
        description = `Task "${primaryTask.taskName}" masih ditandai Delayed. Tanggal Plan End tidak dapat dihitung${primaryTask.planEnd ? ` (${primaryTask.planEnd})` : ''}.`;
      } else if (primaryTask.daysRemaining === 0) {
        description = `Task "${primaryTask.taskName}" memiliki tanggal rencana berakhir hari ini tetapi masih ditandai Delayed.`;
      } else if (primaryTask.daysRemaining < 0) {
        const overdue = Math.abs(primaryTask.daysRemaining);
        description = `Task "${primaryTask.taskName}" terlambat ${overdue} hari (Plan End: ${primaryTask.planEnd}).`;
      } else {
        description = `Task "${primaryTask.taskName}" ditandai Delayed (Plan End: ${primaryTask.planEnd}).`;
      }
    } else if (primaryTask.daysRemaining === 0) {
      description = `Task "${primaryTask.taskName}" jatuh tempo hari ini (Plan End: ${primaryTask.planEnd}).`;
    } else {
      description = `Task "${primaryTask.taskName}" jatuh tempo dalam ${primaryTask.daysRemaining} hari (Plan End: ${primaryTask.planEnd}).`;
    }

    return {
      kind: primaryTask.kind,
      daysRemaining: primaryTask.daysRemaining ?? Number.MAX_SAFE_INTEGER,
      projectId,
      projectName,
      taskId: primaryTask.taskId,
      taskName: primaryTask.taskName,
      planEnd: primaryTask.planEnd,
      title: `${textPrefix}: ${projectName || `Project ${projectId}`}`,
      desc: `${description}${otherTasks > 0 ? ` +${otherTasks} task lain perlu perhatian.` : ''}`
    };
  }).filter(Boolean);

  alertItems.sort((a, b) => {
    const kindOrder = (a.kind === 'delayed' ? 0 : 1) - (b.kind === 'delayed' ? 0 : 1);
    return kindOrder !== 0 ? kindOrder : a.daysRemaining - b.daysRemaining;
  });
  return alertItems;
};

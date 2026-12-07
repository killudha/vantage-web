const normalizeText = (value) => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

const getProjectId = (row) => {
  const projectId = row?.projectId ?? row?.['Project ID'];
  return projectId == null ? '' : String(projectId).trim();
};

const getProjectName = (row) => String(
  row?.projectName ??
  row?.['Project Name'] ??
  row?.title ??
  row?.['Title'] ??
  row?.['Nama Project'] ??
  ''
);

export const getProjectKey = (row) => {
  const projectId = getProjectId(row);
  if (projectId !== '') return `id:${projectId}`;

  const projectName = normalizeText(getProjectName(row));
  return projectName ? `name:${projectName}` : '';
};

export const groupProjectRows = (rows = []) => {
  const groups = new Map();

  rows.forEach((row) => {
    const projectKey = getProjectKey(row);
    if (!projectKey) return;

    if (!groups.has(projectKey)) {
      groups.set(projectKey, {
        projectKey,
        projectId: getProjectId(row),
        projectName: getProjectName(row),
        taskRows: []
      });
    }

    const project = groups.get(projectKey);
    if (!project.projectName) project.projectName = getProjectName(row);
    project.taskRows.push(row);
  });

  return Array.from(groups.values());
};

export const isHighlightedTask = (task) => {
  const highlightValue = task?.rawData?.['Highlight Project'] ?? task?.['Highlight Project'];
  return String(highlightValue ?? '').trim().toLowerCase() === 'yes';
};

export const getHighlightedProjectGroups = (rows = []) =>
  groupProjectRows(rows).filter((project) => project.taskRows.some(isHighlightedTask));

const parseCalendarDate = (value) => {
  const dateString = String(value ?? '').trim();
  if (!dateString || dateString === '-') return null;

  const dayFirstMatch = dateString.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  const isoMatch = dateString.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dayFirstMatch || isoMatch) {
    const yearText = dayFirstMatch ? dayFirstMatch[3] : isoMatch[1];
    const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
    const month = Number(dayFirstMatch ? dayFirstMatch[2] : isoMatch[2]);
    const day = Number(dayFirstMatch ? dayFirstMatch[1] : isoMatch[3]);
    const date = new Date(year, month - 1, day);

    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
      return null;
    }
    return date;
  }

  const date = new Date(dateString);
  return Number.isNaN(date.getTime()) ? null : date;
};

const getTaskValue = (task, property, sourceColumn) =>
  task?.[property] ?? task?.rawData?.[sourceColumn] ?? task?.[sourceColumn] ?? '';

export const filterProjectGroups = (projects, filters = {}) => {
  const {
    dateStart = '',
    dateEnd = '',
    searchQuery = '',
    selectedPm = 'All PM',
    selectedPhase = 'All Phases',
    selectedStatus = 'All Statuses',
    projectScope = null
  } = filters;
  const query = normalizeText(searchQuery);
  const startDate = dateStart ? parseCalendarDate(dateStart) : null;
  const endDate = dateEnd ? parseCalendarDate(dateEnd) : null;
  const normalizedPm = normalizeText(selectedPm);
  const normalizedPhase = normalizeText(selectedPhase);
  const normalizedStatus = normalizeText(selectedStatus);

  return projects.filter((project) => {
    if (Array.isArray(projectScope) && !projectScope.includes(project.projectKey)) return false;

    const taskRows = project.taskRows?.length ? project.taskRows : [project];
    const projectSearchValues = [project.projectId, project.projectName];
    const projectMatchesSearch = projectSearchValues.some((value) =>
      normalizeText(value).includes(query)
    );
    const projectStatus = normalizeText(project.projectStatus ?? project.status);

    return taskRows.some((task) => {
      const taskSearchValues = [
        getTaskValue(task, 'taskName', 'Task / Step'),
        getTaskValue(task, 'taskId', 'Task ID'),
        getTaskValue(task, 'projectId', 'Project ID'),
        getTaskValue(task, 'pm', 'Project Manager'),
        getTaskValue(task, 'pic', 'PIC')
      ];
      const matchesSearch = !query ||
        projectMatchesSearch ||
        taskSearchValues.some((value) => normalizeText(value).includes(query));
      const matchesPm = normalizedPm === 'all pm' ||
        normalizeText(getTaskValue(task, 'pm', 'Project Manager')) === normalizedPm;
      const matchesPhase = normalizedPhase === 'all phases' ||
        normalizeText(getTaskValue(task, 'phase', 'Phase')) === normalizedPhase;

      let matchesStatus = true;
      if (normalizedStatus === 'due soon') {
        matchesStatus =
          normalizeText(getTaskValue(task, 'baseStatus', 'Status')) === 'planning' &&
          normalizeText(getTaskValue(task, 'condition', 'Condition')) === 'due soon';
      } else if (normalizedStatus !== 'all statuses') {
        matchesStatus = projectStatus === normalizedStatus;
      }

      const planStart = startDate
        ? parseCalendarDate(getTaskValue(task, 'planStart', 'Plan Start'))
        : null;
      const planEnd = endDate
        ? parseCalendarDate(getTaskValue(task, 'planEnd', 'Plan End'))
        : null;
      const matchesStartDate = !startDate || (planStart && planStart >= startDate);
      const matchesEndDate = !endDate || (planEnd && planEnd <= endDate);

      return matchesSearch &&
        matchesPm &&
        matchesPhase &&
        matchesStatus &&
        matchesStartDate &&
        matchesEndDate;
    });
  });
};

const warnedStatuses = new Set();

const getValue = (row, key) => {
    const value = row && row[key];
    return value == null ? '' : String(value).trim();
};

const getProjectId = (row) => {
    const projectId = row && (row['Project ID'] ?? row.projectId);
    return projectId == null ? '' : String(projectId);
};

const getProjectName = (row) =>
    getValue(row, 'Project Name') || getValue(row, 'Title') || getValue(row, 'Nama Project') ||
    getValue(row, 'projectName');

const getProjectGroupKey = (row) => {
    const projectId = getProjectId(row);
    if (projectId !== '') return `id:${projectId}`;

    const projectName = getProjectName(row);
    return projectName ? `name:${projectName.toLowerCase()}` : '';
};

const isTaskDueSoon = (task) => {
    const status = getValue(task, 'computedStatus') || getValue(task, 'Status');
    if (status !== 'Planning') return false;

    const planEnd = getValue(task, 'Plan End');
    const isoDateMatch = planEnd.match(/^(\d{4})-(\d{2})-(\d{2})(?:T|$)/);
    if (isoDateMatch) {
        const [, yearText, monthText, dayText] = isoDateMatch;
        const year = Number(yearText);
        const month = Number(monthText);
        const day = Number(dayText);
        const date = new Date(year, month - 1, day);
        if (
            date.getFullYear() !== year ||
            date.getMonth() !== month - 1 ||
            date.getDate() !== day
        ) {
            return false;
        }
    }

    const daysRemaining = getDaysDifference(planEnd);
    return daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 10;
};

const getTaskProjectStatus = (task) => {
    const status = getValue(task, 'Status').toLowerCase();
    if (status === 'delayed') return 'Delayed';
    if (status === 'completed') return 'Completed';
    if (status === 'on going') return 'On Going';
    return 'Planning';
};

const aggregateProjectStatus = (tasks) => {
    const statuses = tasks.map(getTaskProjectStatus);
    if (statuses.includes('Delayed')) return 'Delayed';
    if (statuses.length && statuses.every((status) => status === 'Completed')) return 'Completed';
    if (statuses.includes('On Going') || statuses.includes('Completed')) return 'On Going';
    return 'Planning';
};

const addAggregatedProjectStatuses = (tasks) => {
    const tasksByProject = new Map();
    tasks.forEach((task) => {
        const key = getProjectGroupKey(task);
        if (!key) return;
        if (!tasksByProject.has(key)) tasksByProject.set(key, []);
        tasksByProject.get(key).push(task);
    });

    const statusByProject = new Map();
    tasksByProject.forEach((projectTasks, key) => {
        statusByProject.set(key, aggregateProjectStatus(projectTasks));
    });

    return tasks.map((task) => {
        const key = getProjectGroupKey(task);
        return key ? { ...task, projectStatus: statusByProject.get(key) } : task;
    });
};

const getProjectStatusCounts = (tasks) => {
    const projectStatuses = new Map();
    tasks.forEach((task) => {
        const key = getProjectGroupKey(task);
        if (key) projectStatuses.set(key, task.projectStatus);
    });

    const uniqueStatuses = Array.from(projectStatuses.values());
    return {
        onGoing: uniqueStatuses.filter((status) => status === 'On Going' || status === 'Planning').length,
        dueSoon: tasks.filter(isTaskDueSoon).length,
        delayed: uniqueStatuses.filter((status) => status === 'Delayed').length,
        completed: uniqueStatuses.filter((status) => status === 'Completed').length
    };
};

const parseDate = (value) => {
    if (value == null || String(value).trim() === '') return null;

    const dateString = String(value).trim();
    const dayFirstMatch = dateString.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    let date;

    if (dayFirstMatch) {
        const day = Number(dayFirstMatch[1]);
        const month = Number(dayFirstMatch[2]);
        const yearText = dayFirstMatch[3];
        const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
        date = new Date(year, month - 1, day);

        if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
            return null;
        }
    } else {
        const isoDateMatch = dateString.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T|$)/);
        if (isoDateMatch) {
            const year = Number(isoDateMatch[1]);
            const month = Number(isoDateMatch[2]);
            const day = Number(isoDateMatch[3]);
            date = new Date(year, month - 1, day);

            if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
                return null;
            }
        } else {
            return null;
        }
    }

    return date;
};

const getDaysDifference = (targetDateString) => {
    const targetValue = targetDateString == null ? '' : String(targetDateString).trim();
    if (!targetValue) return null;

    const targetDate = parseDate(targetValue);
    if (!targetDate) return null;
    const todayParts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());
    const todayMap = Object.fromEntries(todayParts.map(part => [part.type, part.value]));
    const todayUtc = Date.UTC(Number(todayMap.year), Number(todayMap.month) - 1, Number(todayMap.day));
    const targetUtc = Date.UTC(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
    return Math.round((targetUtc - todayUtc) / 86400000);
};

const normalizeTaskStatus = (row) => {
    const status = getValue(row, 'Status');
    const normalizedStatus = status.toLowerCase();

    if (normalizedStatus.includes('completed') || normalizedStatus.includes('done') || normalizedStatus.includes('selesai')) {
        return 'Completed';
    }
    if (
        normalizedStatus.includes('on going') ||
        normalizedStatus.includes('ongoing') ||
        normalizedStatus.includes('in progress') ||
        normalizedStatus.includes('progress') ||
        normalizedStatus.includes('wip')
    ) {
        return 'On Going';
    }
    if (
        normalizedStatus.includes('plan') ||
        normalizedStatus.includes('not started') ||
        normalizedStatus.includes('belum')
    ) {
        return 'Planning';
    }

    if (status) {
        const warningKey = normalizedStatus;
        if (!warnedStatuses.has(warningKey)) {
            console.warn(`Unrecognized project task status "${status}"; deriving status from actual dates.`);
            warnedStatuses.add(warningKey);
        }
    }

    if (parseDate(getValue(row, 'Actual End'))) return 'Completed';
    if (parseDate(getValue(row, 'Actual Start'))) return 'On Going';
    return 'Planning';
};

const processTask = (row) => {
    const computedStatus = normalizeTaskStatus(row);
    const planEnd = getValue(row, 'Plan End');
    const normalizedRow = Object.fromEntries(
        Object.entries(row || {}).map(([key, value]) => [
            key,
            key === 'Project ID' || key === 'Task ID'
                ? value
                : typeof value === 'string' ? value.trim() : value
        ])
    );
    let daysRemaining = null;
    let condition = 'On Track';

    if (computedStatus !== 'Completed' && planEnd) {
        daysRemaining = getDaysDifference(planEnd);
        if (daysRemaining !== null && daysRemaining < 0) {
            condition = 'Delayed';
        } else if (
            computedStatus === 'Planning' &&
            daysRemaining !== null &&
            daysRemaining >= 0 &&
            daysRemaining <= 10
        ) {
            condition = 'Due Soon';
        }
    }

    return {
        ...normalizedRow,
        projectManager: getValue(row, 'Project Manager'),
        pic: getValue(row, 'PIC') || 'Unassigned',
        computedStatus,
        condition,
        daysRemaining
    };
};

const summarizeProjects = (tasks) => {
    const projectsById = new Map();

    tasks.forEach((task) => {
        const projectKey = getProjectGroupKey(task);
        if (!projectKey) return;

        if (!projectsById.has(projectKey)) {
            projectsById.set(projectKey, {
                projectId: getProjectId(task),
                projectName: getProjectName(task),
                tasks: []
            });
        }
        const project = projectsById.get(projectKey);
        if (!project.projectName) project.projectName = getProjectName(task);
        project.tasks.push(task);
    });

    return Array.from(projectsById.values(), ({ projectId, projectName, tasks: projectTasks }) => {
        const activeTasks = projectTasks.filter((task) => task.computedStatus === 'On Going');
        const planningTasks = projectTasks.filter((task) => task.computedStatus === 'Planning');
        const completedTasks = projectTasks.filter((task) => task.computedStatus === 'Completed');
        const allCompleted = completedTasks.length === projectTasks.length;
        const firstActiveIndex = projectTasks.findIndex((task) => task.computedStatus === 'On Going');
        const phaseTask = firstActiveIndex !== -1
            ? projectTasks[firstActiveIndex]
            : allCompleted
                ? projectTasks[projectTasks.length - 1]
                : projectTasks.find((task) => task.computedStatus === 'Planning');
        const nextTask = projectTasks.find((task, index) =>
            task.computedStatus === 'Planning' && index > firstActiveIndex
        ) || (firstActiveIndex === -1 ? planningTasks[0] : null);
        const completedCount = completedTasks.length;
        const projectManager = projectTasks
            .map((task) => getValue(task, 'Project Manager'))
            .find(Boolean) || '';
        const conditionPriority = { 'On Track': 0, 'Due Soon': 1, Delayed: 2 };
        const condition = activeTasks.reduce((worstCondition, task) => {
            return conditionPriority[task.condition] > conditionPriority[worstCondition]
                ? task.condition
                : worstCondition;
        }, 'On Track');

        return {
            projectId,
            projectName,
            projectStatus: aggregateProjectStatus(projectTasks),
            currentPhase: phaseTask ? getValue(phaseTask, 'Phase') : '',
            condition: activeTasks.length ? condition : null,
            activeTasks,
            nextTask: nextTask || null,
            tasks: projectTasks,
            progress: {
                completed: completedCount,
                total: projectTasks.length
            },
            projectManager,
            type: getValue(projectTasks[0], 'Commercial / Non Commercial?'),
            priority: getValue(projectTasks[0], 'Priority'),
            highlight: getValue(projectTasks[0], 'Highlight Project')
        };
    });
};

const calculateDashboardMetrics = (allTasks, filteredTasks = allTasks) => {
    const projects = summarizeProjects(allTasks);
    const filteredTasksByProject = new Map();

    filteredTasks.forEach((task) => {
        const projectKey = getProjectGroupKey(task);
        if (!projectKey) return;

        if (!filteredTasksByProject.has(projectKey)) {
            filteredTasksByProject.set(projectKey, []);
        }
        filteredTasksByProject.get(projectKey).push(task);
    });

    const metrics = {
        planning: 0,
        onGoing: 0,
        delayed: 0,
        dueSoon: 0,
        completed: 0
    };

    projects.forEach((project) => {
        const matchingTasks = filteredTasksByProject.get(getProjectGroupKey(project));
        if (!matchingTasks) return;

        if (project.projectStatus === 'Planning') metrics.planning += 1;
        if (project.projectStatus === 'On Going') metrics.onGoing += 1;
        if (project.projectStatus === 'Completed') metrics.completed += 1;
        if (project.projectStatus === 'Delayed') {
            metrics.delayed += 1;
        }
    });

    metrics.dueSoon = filteredTasks.filter(isTaskDueSoon).length;

    return metrics;
};

module.exports = {
    addAggregatedProjectStatuses,
    aggregateProjectStatus,
    getDaysDifference,
    getProjectGroupKey,
    getProjectStatusCounts,
    parseDate,
    processTask,
    summarizeProjects,
    calculateDashboardMetrics
};

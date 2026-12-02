const test = require('node:test');
const assert = require('node:assert/strict');
const {
    addAggregatedProjectStatuses,
    aggregateProjectStatus,
    calculateDashboardMetrics,
    getProjectStatusCounts,
    processTask,
    summarizeProjects
} = require('../src/services/projectService');

test('preserves sheet IDs and groups repeated Project IDs with their Task ID rows', () => {
    const tasks = [
        {
            'Project ID': ' FD-01 ',
            'Task ID': ' FD-01-T001 ',
            'Project Name': 'Alpha',
            Status: 'Planning'
        },
        {
            'Project ID': ' FD-01 ',
            'Task ID': ' FD-01-T002 ',
            'Project Name': 'Alpha',
            Status: 'On Going'
        }
    ].map(processTask);

    const projects = summarizeProjects(tasks);

    assert.equal(tasks[0]['Project ID'], ' FD-01 ');
    assert.equal(tasks[0]['Task ID'], ' FD-01-T001 ');
    assert.equal(projects.length, 1);
    assert.equal(projects[0].projectId, ' FD-01 ');
    assert.deepEqual(projects[0].tasks.map((task) => task['Task ID']), [
        ' FD-01-T001 ',
        ' FD-01-T002 '
    ]);
});

test('keeps same-name projects separate when their Project IDs differ', () => {
    const tasks = [
        processTask({
            'Project ID': 'FD-01',
            'Task ID': 'FD-01-T001',
            'Project Name': 'Shared Name',
            Status: 'Planning'
        }),
        processTask({
            'Project ID': 'FD-02',
            'Task ID': 'FD-02-T001',
            'Project Name': 'Shared Name',
            Status: 'Completed'
        })
    ];

    const projects = summarizeProjects(tasks);
    const metrics = calculateDashboardMetrics(tasks);

    assert.deepEqual(projects.map((project) => project.projectId), ['FD-01', 'FD-02']);
    assert.equal(metrics.planning, 1);
    assert.equal(metrics.completed, 1);
});

test('uses project name for grouping only when Project ID is missing', () => {
    const projects = summarizeProjects([
        processTask({ 'Project Name': 'Legacy Project', 'Task ID': 'LEGACY-T001', Status: 'Planning' }),
        processTask({ 'Project Name': 'Legacy Project', 'Task ID': 'LEGACY-T002', Status: 'Planning' })
    ]);

    assert.equal(projects.length, 1);
    assert.equal(projects[0].tasks.length, 2);
    assert.equal(projects[0].projectId, '');
});

test('aggregates project status using the specified precedence for mixed task statuses', () => {
    assert.equal(aggregateProjectStatus([{ Status: 'Completed' }, { Status: 'Completed' }]), 'Completed');
    assert.equal(aggregateProjectStatus([{ Status: 'Delayed' }, { Status: 'Completed' }]), 'Delayed');
    assert.equal(aggregateProjectStatus([{ Status: 'On Going' }, { Status: 'Planning' }]), 'On Going');
    assert.equal(aggregateProjectStatus([{ Status: 'Completed' }, { Status: 'Planning' }]), 'On Going');
    assert.equal(aggregateProjectStatus([{ Status: 'Planning' }, { Status: 'Planning' }]), 'Planning');
    assert.equal(
        aggregateProjectStatus([
            { Status: 'Completed', condition: 'Delayed' },
            { Status: 'Completed', displayStatus: 'Delayed' }
        ]),
        'Completed'
    );
    assert.equal(
        aggregateProjectStatus([
            { Status: 'Delayed', computedStatus: 'On Going', displayStatus: 'On Going', condition: 'On Track' },
            { Status: 'Completed' }
        ]),
        'Delayed'
    );
});

test('marks every task row with one Project ID using the same aggregate status', () => {
    const rows = addAggregatedProjectStatuses([
        { 'Project ID': 'FD-01', 'Project Name': 'Alpha', Status: 'Delayed' },
        { 'Project ID': 'FD-01', 'Project Name': 'Alpha', Status: 'Completed' },
        { 'Project ID': 'FD-02', 'Project Name': 'Beta', Status: 'Completed' }
    ]);

    assert.deepEqual(rows.map((row) => row.projectStatus), [
        'Delayed',
        'Delayed',
        'Completed'
    ]);
});

test('counts distinct delayed projects instead of delayed task rows', () => {
    const rows = addAggregatedProjectStatuses([
        { 'Project ID': 'FD-01', 'Project Name': 'Alpha', Status: 'Delayed', condition: 'Delayed' },
        { 'Project ID': 'FD-01', 'Project Name': 'Alpha', Status: 'On Going', condition: 'On Track' },
        { 'Project ID': 'FD-02', 'Project Name': 'Beta', Status: 'Delayed', condition: 'Delayed' },
        { 'Project ID': 'FD-03', 'Project Name': 'Gamma', Status: 'Planning', condition: 'On Track' }
    ]);

    assert.equal(getProjectStatusCounts(rows).delayed, 2);
    assert.equal(getProjectStatusCounts(rows).onGoing, 1);
    const dashboardTasks = rows.map((row) => ({
        ...row,
        computedStatus: row.Status === 'Delayed' ? 'Planning' : row.Status,
        daysRemaining: null
    }));
    assert.equal(calculateDashboardMetrics(dashboardTasks).delayed, 2);
});

test('aggregates the supplied Master Timeline sample statuses by Project ID', () => {
    const sampleRows = [
        ...Array.from({ length: 3 }, (_, index) => ({
            'Project ID': 'FD-01',
            'Task ID': `FD-01-T00${index + 1}`,
            'Project Name': 'One Bill',
            Status: 'Completed'
        })),
        ...Array.from({ length: 6 }, (_, index) => ({
            'Project ID': 'CMP-01',
            'Task ID': `CMP-01-T00${index + 1}`,
            'Project Name': 'Vantage',
            Status: 'Completed'
        })),
        ...Array.from({ length: 2 }, (_, index) => ({
            'Project ID': 'CMP-01',
            'Task ID': `CMP-01-T00${index + 7}`,
            'Project Name': 'Vantage',
            Status: 'On Going'
        })),
        {
            'Project ID': 'MAH-01',
            'Task ID': 'MAH-01-T001',
            'Project Name': 'TEST2',
            Status: 'Delayed',
            'Plan End': '13/11/2026',
            'Actual Start': '',
            'Actual End': '',
            computedStatus: 'On Going',
            displayStatus: 'On Going',
            condition: 'On Track'
        },
        {
            'Project ID': 'DAQAJ-01',
            'Task ID': 'DAQAJ-01-T001',
            'Project Name': 'Report Vantage',
            Status: 'On Going'
        },
        {
            'Project ID': 'DAQAJ-01',
            'Task ID': 'DAQAJ-01-T002',
            'Project Name': 'Report Vantage',
            Status: 'Planning'
        }
    ];

    const aggregatedRows = addAggregatedProjectStatuses(sampleRows);
    const statusByProject = new Map(
        aggregatedRows.map((row) => [row['Project ID'], row.projectStatus])
    );

    assert.deepEqual(Array.from(statusByProject.entries()), [
        ['FD-01', 'Completed'],
        ['CMP-01', 'On Going'],
        ['MAH-01', 'Delayed'],
        ['DAQAJ-01', 'On Going']
    ]);

    const metrics = getProjectStatusCounts(aggregatedRows);
    assert.equal(metrics.delayed, 1);
    assert.equal(metrics.onGoing, 2);
    assert.equal(metrics.completed, 1);
});

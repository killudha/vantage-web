import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterProjectGroups,
  getHighlightedProjectGroups,
  groupProjectRows
} from './projectData.js';

const makeTask = (projectId, projectName, taskId, taskName, overrides = {}) => ({
  'Project ID': projectId,
  'Project Name': projectName,
  'Task ID': taskId,
  'Task / Step': taskName,
  Status: 'On Going',
  projectStatus: 'On Going',
  'Project Manager': 'Cintiya Mae Putri',
  PIC: 'Dewi PIC',
  Phase: 'Back End',
  'Plan Start': '01/11/2026',
  'Plan End': '18/11/2026',
  ...overrides
});

test('counts 17 task rows as five projects grouped by Project ID', () => {
  const projectRows = [
    ['FD-01', 'One Bill', 3],
    ['CMP-01', 'Vantage', 8],
    ['MAH-01', 'TEST2', 1],
    ['DAQAJ-01', 'Report Vantage', 2],
    ['CMP2-01', 'SomethingWo', 3]
  ].flatMap(([projectId, projectName, taskCount]) =>
    Array.from({ length: taskCount }, (_, index) =>
      makeTask(projectId, projectName, `${projectId}-T${index + 1}`, `Task ${index + 1}`)
    )
  );
  const groups = groupProjectRows(projectRows);

  assert.equal(projectRows.length, 17);
  assert.equal(groups.length, 5);
  assert.equal(groups.reduce((total, project) => total + project.taskRows.length, 0), 17);
});

test('counts mixed Yes/No highlight rows once per unique project', () => {
  const rows = [
    makeTask('P-01', 'Alpha', 'P-01-T001', 'Task one', { 'Highlight Project': 'Yes' }),
    makeTask('P-01', 'Alpha', 'P-01-T002', 'Task two', { 'Highlight Project': 'No' }),
    makeTask('P-01', 'Alpha', 'P-01-T003', 'Task three', { 'Highlight Project': 'Yes' }),
    makeTask('P-02', 'Beta', 'P-02-T001', 'Task one', { 'Highlight Project': 'No' })
  ];
  const highlighted = getHighlightedProjectGroups(rows);

  assert.deepEqual(highlighted.map((project) => project.projectId), ['P-01']);
  assert.equal(highlighted[0].taskRows.length, 3);
});

test('searches project and task fields case-insensitively and combines filters', () => {
  const rows = [
    makeTask('DAQAJ-01', 'Report Vantage', 'DAQAJ-01-T001', 'Configure analytics'),
    makeTask('DAQAJ-01', 'Report Vantage', 'DAQAJ-01-T002', 'Review dashboard', {
      'Project Manager': 'Another PM',
      PIC: 'Other PIC',
      'Plan End': '25/12/2026'
    }),
    makeTask('CMP-01', 'Vantage', 'CMP-01-T001', 'Configure analytics', {
      'Project Manager': 'Another PM',
      PIC: 'Other PIC',
      Phase: 'Front End'
    })
  ];
  const groups = groupProjectRows(rows).map((project) => ({
    ...project,
    projectStatus: project.taskRows[0].projectStatus
  }));
  const searches = [
    [' report   vantage ', ['DAQAJ-01']],
    ['  CONFIGURE   analytics ', ['DAQAJ-01', 'CMP-01']],
    ['daqaj-01-t001', ['DAQAJ-01']],
    ['DAQAJ-01', ['DAQAJ-01']],
    ['dewi pic', ['DAQAJ-01']]
  ];

  searches.forEach(([searchQuery, expectedProjectIds]) => {
    assert.deepEqual(
      filterProjectGroups(groups, { searchQuery }).map((project) => project.projectId),
      expectedProjectIds
    );
  });

  const filtered = filterProjectGroups(groups, {
    searchQuery: ' daqaj-01-t001 ',
    selectedStatus: 'On Going',
    selectedPm: 'Cintiya Mae Putri',
    selectedPhase: 'Back End',
    dateStart: '2026-11-01',
    dateEnd: '2026-11-30'
  });
  assert.deepEqual(filtered.map((project) => project.projectId), ['DAQAJ-01']);
  assert.equal(filtered.length, 1);
});

test('searches canonical sample Project IDs and Task IDs with whitespace and lowercase', () => {
  const rows = [
    makeTask('FD-01', 'One Bill', 'FD-01-T001', 'Mobilization'),
    makeTask('CMP-01', 'Vantage', 'CMP-01-T007', 'Reporting'),
    makeTask('MAH-01', 'TEST2', 'MAH-01-T001', 'Testing'),
    makeTask('DAQAJ-01', 'Report Vantage', 'DAQAJ-01-T002', 'Report Allignment'),
    makeTask('CMP2-01', 'SomethingWo', 'CMP2-01-T003', 'Implementation')
  ];
  const groups = groupProjectRows(rows);

  const cases = [
    [' fd-01 ', 'FD-01'],
    ['cmp-01', 'CMP-01'],
    [' mah-01 ', 'MAH-01'],
    ['daqaj-01', 'DAQAJ-01'],
    ['cmp2-01', 'CMP2-01'],
    ['fd-01-t001', 'FD-01'],
    [' CMP-01-T007 ', 'CMP-01'],
    ['mah-01-t001', 'MAH-01'],
    ['DAQAJ-01-T002', 'DAQAJ-01'],
    ['cmp2-01-t003', 'CMP2-01']
  ];

  cases.forEach(([searchQuery, expectedProjectId]) => {
    const result = filterProjectGroups(groups, { searchQuery });
    assert.equal(result.length, 1);
    assert.equal(result[0].projectId, expectedProjectId);
  });

  assert.equal(filterProjectGroups(groups, { searchQuery: 'ZZZ-99' }).length, 0);
  assert.equal(filterProjectGroups(groups, { searchQuery: ' ' }).length, 5);
});

test('Due Soon returns each project once when any task is eligible', () => {
  const rows = [
    makeTask('P-01', 'Alpha', 'P-01-T001', 'Task one', {
      Status: 'On Going',
      baseStatus: 'On Going',
      condition: 'On Track'
    }),
    makeTask('P-01', 'Alpha', 'P-01-T002', 'Task two', {
      Status: 'Planning',
      baseStatus: 'Planning',
      condition: 'Due Soon'
    }),
    makeTask('P-01', 'Alpha', 'P-01-T003', 'Task three', {
      Status: 'Planning',
      baseStatus: 'Planning',
      condition: 'Due Soon'
    }),
    makeTask('P-02', 'Beta', 'P-02-T001', 'Task four', {
      Status: 'On Going',
      baseStatus: 'On Going',
      condition: 'Due Soon'
    })
  ];
  const groups = groupProjectRows(rows).map((project) => ({
    ...project,
    projectStatus: project.taskRows[0].projectStatus
  }));
  const dueSoonProjects = filterProjectGroups(groups, { selectedStatus: 'Due Soon' });

  assert.deepEqual(dueSoonProjects.map((project) => project.projectId), ['P-01']);
  assert.equal(dueSoonProjects[0].taskRows.length, 3);
});

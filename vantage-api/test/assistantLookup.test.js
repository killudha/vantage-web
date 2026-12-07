const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { once } = require('node:events');

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
process.env.SUPABASE_KEY = process.env.SUPABASE_KEY || 'test-key';
process.env.GROQ_API_KEY = process.env.GROQ_API_KEY || 'test-key';
process.env.SHEET_CSV_URL = 'https://example.test/master.csv?gid=123';

const app = require('../server');
const supabase = require('../src/config/supabaseClient');
const { clearProjectCache } = require('../src/controllers/projectController');

const sampleRows = [
  ...Array.from({ length: 8 }, (_, index) => ({
    'Project ID': 'CMP-01',
    'Task ID': `CMP-01-T${String(index + 1).padStart(3, '0')}`,
    'Project Manager': 'Cintiya Mae Putri',
    'Project Name': 'Vantage',
    Phase: 'Development',
    'Task / Step': index === 6 ? 'System Refinement' : `Vantage Task ${index + 1}`,
    PIC: 'Dhanny & Tiya',
    'Plan Start': '20/11/2026',
    'Plan End': '05/12/2026',
    'Actual Start': '',
    'Actual End': '',
    Status: index === 7 ? 'On Going' : 'Planning',
    Remarks: `CMP remark ${index + 1}`
  })),
  {
    'Project ID': 'FD-01',
    'Task ID': 'FD-01-T001',
    'Project Manager': 'PM One Bill',
    'Project Name': 'One Bill',
    Phase: 'Testing',
    'Task / Step': 'Testing',
    PIC: 'QA Team',
    'Plan Start': '20/11/2026',
    'Plan End': '05/12/2026',
    'Actual Start': '',
    'Actual End': '',
    Status: 'Planning',
    Remarks: 'Ready for testing'
  },
  {
    'Project ID': 'MAH-01',
    'Task ID': 'MAH-01-T001',
    'Project Manager': 'PM TEST2',
    'Project Name': 'TEST2',
    Phase: 'Testing',
    'Task / Step': 'end2end test',
    PIC: 'Tester',
    'Plan Start': '20/11/2026',
    'Plan End': '05/12/2026',
    'Actual Start': '',
    'Actual End': '',
    Status: 'Planning',
    Remarks: 'Test remark'
  },
  {
    'Project ID': 'DAQAJ-01',
    'Task ID': 'DAQAJ-01-T001',
    'Project Manager': 'Dhanny Abdul Qodir Al Jaelany',
    'Project Name': 'Report Vantage',
    Phase: 'Reporting',
    'Task / Step': 'Report Preparation',
    PIC: 'Megumi',
    'Plan Start': '20/11/2026',
    'Plan End': '23/11/2026',
    'Actual Start': '21/11/2026',
    'Actual End': '23/11/2026',
    Status: 'Completed',
    Remarks: 'First report'
  },
  {
    'Project ID': 'DAQAJ-01',
    'Task ID': 'DAQAJ-01-T002',
    'Project Manager': 'Dhanny Abdul Qodir Al Jaelany',
    'Project Name': 'Report Vantage',
    Phase: 'Reporting',
    'Task / Step': 'Report Allignment',
    PIC: 'Megumi',
    'Plan Start': '24/11/2026',
    'Plan End': '05/12/2026',
    'Actual Start': '',
    'Actual End': '',
    Status: 'Planning',
    Remarks: 'Align the report'
  },
  ...Array.from({ length: 3 }, (_, index) => ({
    'Project ID': 'CMP2-01',
    'Task ID': `CMP2-01-T${String(index + 1).padStart(3, '0')}`,
    'Project Manager': 'PM SomethingWo',
    'Project Name': 'SomethingWo',
    Phase: 'Queue',
    'Task / Step': index === 2 ? 'Queue Testing' : `Queue Task ${index + 1}`,
    PIC: 'Queue Team',
    'Plan Start': '20/11/2026',
    'Plan End': '05/12/2026',
    'Actual Start': '',
    'Actual End': '',
    Status: 'Planning',
    Remarks: `Queue remark ${index + 1}`
  }))
];

const csvForRows = (rows) => {
  const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const quote = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  return [
    columns.map(quote).join(','),
    ...rows.map((row) => columns.map((column) => quote(row[column])).join(','))
  ].join('\n');
};

const startTestContext = async (t, { sheetFailure = false } = {}) => {
  clearProjectCache();
  t.mock.method(supabase.auth, 'getUser', async () => ({
    data: { user: { id: 'test-user' } },
    error: null
  }));
  t.mock.method(axios, 'get', async () => {
    if (sheetFailure) throw new Error('test sheet unavailable');
    return { data: csvForRows(sampleRows) };
  });
  t.after(clearProjectCache);

  const requests = [];
  app.locals.groqClient = {
    chat: {
      completions: {
        create: async (request) => {
          requests.push(request);
          return { choices: [{ message: { content: 'Verified response.' } }] };
        }
      }
    }
  };
  return requests;
};

const postChat = async (message, source = 'All Sources') => {
  const response = await fetch(`http://127.0.0.1:${app.locals.testPort}/api/chat`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer test-token',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ message, source })
  });
  return { status: response.status, body: await response.json() };
};

test.before(async () => {
  const server = app.listen(0);
  await once(server, 'listening');
  app.locals.testServer = server;
  app.locals.testPort = server.address().port;
});

test.after(async () => {
  await new Promise((resolve, reject) => {
    app.locals.testServer.close((error) => error ? reject(error) : resolve());
  });
});

test('deterministically returns all task rows for each exact Project ID', async (t) => {
  const requests = await startTestContext(t);
  const expected = [
    ['CMP-01', 'Vantage', 8],
    ['FD-01', 'One Bill', 1],
    ['MAH-01', 'TEST2', 1],
    ['DAQAJ-01', 'Report Vantage', 2],
    ['CMP2-01', 'SomethingWo', 3]
  ];

  for (const [projectId, projectName, taskCount] of expected) {
    const { status, body } = await postChat(`Show me project ${projectId}.`);
    assert.equal(status, 200);
    const card = body.visuals.find((visual) => visual.type === 'projectCard');
    assert.equal(card.data.projectId, projectId);
    assert.equal(card.data.projectName, projectName);
    assert.equal(card.data.tasks.length, taskCount);
    assert.ok(card.data.tasks.every((task) => task.projectId === projectId));
    const taskTable = body.visuals.find((visual) => visual.title === 'Project Tasks');
    assert.deepEqual(taskTable.rows.map((task) => task.taskId), card.data.tasks.map((task) => task.taskId));
    assert.ok(body.actions.some((action) => action.projectId === projectId));
  }

  assert.equal(requests.length, expected.length);
  const systemPrompt = requests[0].messages.find((message) => message.role === 'system').content;
  assert.match(systemPrompt, /Project ID is a primary project identifier/);
  assert.match(systemPrompt, /Task ID is a primary task identifier/);
  const projectToolResult = JSON.parse(requests[0].messages.find((message) =>
    message.role === 'tool' && message.tool_call_id === 'verified_identifier_lookup_0'
  ).content);
  assert.equal(projectToolResult.project.tasks.length, 8);
  assert.equal(projectToolResult.project.tasks[6].taskId, 'CMP-01-T007');

  const filteredQuery = await postChat('Show me project CMP-01.', 'Delayed Only');
  assert.equal(filteredQuery.status, 200);
  assert.equal(
    filteredQuery.body.visuals.find((visual) => visual.title === 'Project Tasks').rows.length,
    8
  );
});

test('matches Task IDs case-insensitively and passes the verified parent ID and task to the UI', async (t) => {
  const requests = await startTestContext(t);
  const { status, body } = await postChat('  Show me the details of daqaj-01-t002  ');

  assert.equal(status, 200);
  const table = body.visuals.find((visual) => visual.title === 'Task Results');
  assert.deepEqual(table.rows.map((task) => task.taskId), ['DAQAJ-01-T002']);
  assert.equal(table.rows[0].taskName, 'Report Allignment');
  assert.equal(table.rows[0].projectId, 'DAQAJ-01');
  assert.equal(table.rows[0].projectName, 'Report Vantage');
  assert.equal(table.rows[0].projectManager, 'Dhanny Abdul Qodir Al Jaelany');
  assert.equal(table.rows[0].pic, 'Megumi');
  assert.equal(table.rows[0].status, 'Planning');
  assert.equal(table.rows[0].planStart, '24/11/2026');
  assert.equal(table.rows[0].planEnd, '05/12/2026');
  assert.equal(table.rows[0].parentProject.projectId, 'DAQAJ-01');
  assert.deepEqual(body.actions, [{
    type: 'openProject',
    projectId: 'DAQAJ-01',
    taskId: 'DAQAJ-01-T002',
    label: 'Open Report Vantage'
  }]);
  assert.ok(body.projectRefs.some((reference) =>
    reference.projectId === 'DAQAJ-01' && reference.taskId === 'DAQAJ-01-T002'
  ));

  const toolResult = requests[0].messages.find((message) =>
    message.role === 'tool' && message.tool_call_id === 'verified_identifier_lookup_0'
  );
  assert.equal(JSON.parse(toolResult.content).tasks[0].taskId, 'DAQAJ-01-T002');
});

test('finds every representative Master Timeline Task ID without confusing neighboring tasks', async (t) => {
  await startTestContext(t);
  const expected = [
    ['CMP-01-T007', 'System Refinement', 'CMP-01'],
    ['MAH-01-T001', 'end2end test', 'MAH-01'],
    ['DAQAJ-01-T002', 'Report Allignment', 'DAQAJ-01'],
    ['CMP2-01-T003', 'Queue Testing', 'CMP2-01'],
    ['FD-01-T001', 'Testing', 'FD-01']
  ];

  for (const [taskId, taskName, projectId] of expected) {
    const { status, body } = await postChat(`Show me details for ${taskId}.`);
    assert.equal(status, 200);
    const row = body.visuals.find((visual) => visual.title === 'Task Results').rows[0];
    assert.equal(row.taskId, taskId);
    assert.equal(row.taskName, taskName);
    assert.equal(row.projectId, projectId);
  }

  const fdTask = (await postChat('Find FD-01-T001.')).body.visuals
    .find((visual) => visual.title === 'Task Results').rows[0];
  assert.equal(fdTask.actualStart, '');
});

test('handles multiple identifiers and reports exact missing IDs without substituting a similar project', async (t) => {
  const requests = await startTestContext(t);
  const multiple = await postChat('Compare fd-01 and MAH-01.');
  assert.equal(multiple.status, 200);
  assert.deepEqual(
    multiple.body.visuals.filter((visual) => visual.type === 'projectCard').map((visual) => visual.data.projectId),
    ['FD-01', 'MAH-01']
  );
  assert.equal(requests.length, 1);
  const lookupCalls = requests[0].messages.find((message) => message.tool_calls)?.tool_calls;
  assert.equal(lookupCalls.length, 2);

  const missing = await postChat('Show me project CMP3-01.');
  assert.equal(missing.status, 200);
  const missingToolResult = requests[1].messages.find((message) =>
    message.role === 'tool' && message.tool_call_id === 'verified_identifier_lookup_0'
  );
  assert.equal(JSON.parse(missingToolResult.content).notFound, true);
  assert.match(requests[1].messages.find((message) => message.role === 'system').content, /If the exact ID is not found, say so clearly/);
  assert.equal(missing.body.projectRefs.length, 0);
  assert.equal(missing.body.visuals.some((visual) =>
    visual.type === 'projectCard' && visual.data.projectId === 'CMP2-01'
  ), false);
});

test('executes Groq-selected searchTasks with the exact Task ID and complete record', async (t) => {
  await startTestContext(t);
  const calls = [];
  app.locals.groqClient.chat.completions.create = async (request) => {
    calls.push(request);
    if (calls.length === 1) {
      return {
        choices: [{
          message: {
            content: '',
            tool_calls: [{
              id: 'search-task-call',
              type: 'function',
              function: {
                name: 'searchTasks',
                arguments: JSON.stringify({ taskId: 'daqaj-01-t002' })
              }
            }]
          }
        }]
      };
    }
    return { choices: [{ message: { content: 'Report Allignment is Planning.' } }] };
  };

  const { status, body } = await postChat('Find the report alignment task.');
  assert.equal(status, 200);
  assert.equal(calls.length, 2);
  const toolResult = calls[1].messages.find((message) => message.role === 'tool');
  const task = JSON.parse(toolResult.content).tasks[0];
  assert.equal(task.taskId, 'DAQAJ-01-T002');
  assert.equal(task.projectId, 'DAQAJ-01');
  assert.equal(task.taskName, 'Report Allignment');
  assert.equal(task.parentProject.projectName, 'Report Vantage');
  assert.equal(body.visuals.find((visual) => visual.title === 'Task Results').rows[0].taskId, 'DAQAJ-01-T002');
});

test('uses the verified parent Project ID when a Task ID question requests broader project context', async (t) => {
  await startTestContext(t);
  const calls = [];
  app.locals.groqClient.chat.completions.create = async (request) => {
    calls.push(request);
    if (calls.length === 1) {
      return {
        choices: [{
          message: {
            content: '',
            tool_calls: [{
              id: 'parent-project-call',
              type: 'function',
              function: {
                name: 'getProjectDetails',
                arguments: JSON.stringify({ projectId: 'DAQAJ-01' })
              }
            }]
          }
        }]
      };
    }
    return { choices: [{ message: { content: 'The task belongs to Report Vantage.' } }] };
  };

  const { status, body } = await postChat('Show DAQAJ-01-T002 and all tasks in its project.');
  assert.equal(status, 200);
  assert.equal(calls.length, 2);
  const projectToolResult = calls[1].messages.find((message) =>
    message.role === 'tool' && message.tool_call_id === 'parent-project-call'
  );
  const project = JSON.parse(projectToolResult.content).project;
  assert.equal(project.projectId, 'DAQAJ-01');
  assert.deepEqual(project.tasks.map((task) => task.taskId), ['DAQAJ-01-T001', 'DAQAJ-01-T002']);
  assert.equal(body.visuals.find((visual) => visual.title === 'Project Tasks').rows.length, 2);
});

test('searchProjects prioritizes exact IDs and getProjectDetails supports safe partial IDs', async (t) => {
  await startTestContext(t);
  const calls = [];
  const toolRequests = [
    { name: 'searchProjects', args: { projectId: 'CMP-01' } },
    { name: 'getProjectDetails', args: { projectId: 'CMP' } }
  ];
  app.locals.groqClient.chat.completions.create = async (request) => {
    calls.push(request);
    if (calls.length % 2 === 1) {
      const { name, args } = toolRequests[Math.floor(calls.length / 2)];
      return {
        choices: [{
          message: {
            content: '',
            tool_calls: [{
              id: `project-tool-${calls.length}`,
              type: 'function',
              function: { name, arguments: JSON.stringify(args) }
            }]
          }
        }]
      };
    }
    return { choices: [{ message: { content: 'Verified response.' } }] };
  };

  const exact = await postChat('Look up a project by its identifier.');
  assert.equal(exact.status, 200);
  const exactRows = exact.body.visuals.find((visual) => visual.title === 'Project Results').rows;
  assert.deepEqual(exactRows.map((project) => project.projectId), ['CMP-01']);

  const partial = await postChat('Get the project details by its identifier.');
  assert.equal(partial.status, 200);
  const project = partial.body.visuals.find((visual) => visual.type === 'projectCard').data;
  assert.equal(project.projectId, 'CMP-01');
  assert.equal(project.tasks.length, 8);
  assert.equal(calls.length, 4);
});

test('reports Master Timeline failures separately from AI provider failures', async (t) => {
  const requests = await startTestContext(t, { sheetFailure: true });
  const { status, body } = await postChat('Show me project FD-01.');

  assert.equal(status, 503);
  assert.equal(body.success, false);
  assert.equal(body.errorCode, 'DATA_SOURCE_UNAVAILABLE');
  assert.equal(requests.length, 0);
});

test('reports Groq provider failures distinctly after successful identifier lookup', async (t) => {
  await startTestContext(t);
  app.locals.groqClient.chat.completions.create = async () => {
    throw new Error('test provider unavailable');
  };
  const { status, body } = await postChat('Show me project FD-01.');

  assert.equal(status, 500);
  assert.equal(body.success, false);
  assert.equal(body.errorCode, 'AI_PROVIDER_UNAVAILABLE');
});

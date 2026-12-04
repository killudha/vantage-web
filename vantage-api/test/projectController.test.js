const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { getProjects, getCachedProjects } = require('../src/controllers/projectController');

test('project controller exports shared cached Master Timeline access', () => {
    assert.equal(typeof getCachedProjects, 'function');
});

const dateAfterDays = (days) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() + days);
    return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
};

test('project API Due Soon metrics count eligible Planning rows, not other statuses', async (t) => {
    const previousSheetUrl = process.env.SHEET_CSV_URL;
    process.env.SHEET_CSV_URL = 'https://example.test/master.csv?gid=123';
    t.after(() => {
        if (previousSheetUrl === undefined) delete process.env.SHEET_CSV_URL;
        else process.env.SHEET_CSV_URL = previousSheetUrl;
    });

    const csvRows = [
        'Project ID,Task ID,Project Name,Status,Plan End',
        `FD-01,FD-01-T001,Alpha,Planning,${dateAfterDays(2)}`,
        `FD-01,FD-01-T002,Alpha,On Going,${dateAfterDays(2)}`,
        `FD-02,FD-02-T001,Beta,Planning,${dateAfterDays(10)}`,
        `FD-02,FD-02-T002,Beta,Completed,${dateAfterDays(3)}`
    ].join('\n');
    t.mock.method(axios, 'get', async () => ({ data: csvRows }));

    let responseBody;
    const response = {
        statusCode: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            responseBody = body;
            return this;
        }
    };

    await getProjects({ query: {} }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(responseBody.metrics.dueSoon, 2);
    assert.equal(responseBody.metrics.onGoing, 2);

    const taskConditions = Object.fromEntries(
        responseBody.data.map((task) => [task['Task ID'], task.condition])
    );
    assert.equal(taskConditions['FD-01-T001'], 'Due Soon');
    assert.equal(taskConditions['FD-01-T002'], 'On Track');
    assert.equal(taskConditions['FD-02-T001'], 'Due Soon');
    assert.equal(taskConditions['FD-02-T002'], 'On Track');
});

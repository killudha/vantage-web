const { fetchSheetData } = require('../services/sheetService');
const {
    addAggregatedProjectStatuses,
    getProjectStatusCounts,
    parseDate,
    getDaysDifference
} = require('../services/projectService');

// In-Memory Cache Setup
let cachedProjects = null;
let lastFetchTime = 0;
const CACHE_DURATION = 5 * 60 * 1000; // Cache berlaku 5 menit (300.000 ms)

const parseDateValue = (dateString) => {
    if (!dateString) return null;
    const str = String(dateString).trim();
    if (!str || str === '-') return null;

    const parsedDate = parseDate(str);
    if (!parsedDate) return null;
    parsedDate.setHours(0, 0, 0, 0);
    return parsedDate;
};


const getProjects = async (req, res) => {
    try {
        const rawProjects = await getCachedProjects({ forceRefresh: req.query.refresh === 'true' });

        const { startDate, endDate, highlight } = req.query;

        // 5. Proses Logika Tanggal & Status
        let processedProjects = rawProjects.map(project => {
            const planEnd = project['Plan End'];
            const sheetDisplayStatus = project['Display Status'] ? String(project['Display Status']).trim() : '';
            const status = project['Status'] ? String(project['Status']).trim() : '';
            const normalizedStatus = status.toLowerCase();

            let baseStatus = 'On Going';
            if (normalizedStatus.includes('completed') || normalizedStatus.includes('done')) {
                baseStatus = 'Completed';
            } else if (normalizedStatus.includes('plan') || normalizedStatus.includes('not started')) {
                baseStatus = 'Planning';
            }

            let daysRemaining = null;
            let condition = 'On Track';
            let displayStatus = sheetDisplayStatus || baseStatus;

            if (baseStatus !== 'Completed' && planEnd) {
                daysRemaining = getDaysDifference(planEnd);

                if (daysRemaining !== null && daysRemaining < 0) {
                    condition = 'Delayed';
                    if (!sheetDisplayStatus && baseStatus === 'Planning') {
                        displayStatus = 'Delayed';
                    }
                } else if (
                    baseStatus === 'Planning' &&
                    daysRemaining !== null &&
                    daysRemaining >= 0 &&
                    daysRemaining <= 10
                ) {
                    condition = 'Due Soon';
                }
            }

            if (displayStatus.toLowerCase() === 'delayed') {
                condition = 'Delayed';
            }

            return {
                ...project,
                computedStatus: baseStatus,
                displayStatus,
                condition,
                daysRemaining
            };
        });

        processedProjects = addAggregatedProjectStatuses(processedProjects);

        // 6. Filter Rentang Tanggal
        if (startDate && endDate) {
            const start = new Date(startDate);
            start.setHours(0, 0, 0, 0);

            const end = new Date(endDate);
            end.setHours(23, 59, 59, 999);

            processedProjects = processedProjects.filter(p => {
                const pEnd = parseDateValue(p['Plan End']);
                if (!pEnd) return false;
                return pEnd >= start && pEnd <= end;
            });
        }

        // Filter Highlight
        if (highlight) {
            processedProjects = processedProjects.filter(p => p['Highlight Project'] === highlight);
        }

        // Project metrics use the projectStatus aggregated from the sheet's Status column.
        const metrics = getProjectStatusCounts(processedProjects);

        res.status(200).json({
            success: true,
            totalData: processedProjects.length,
            metrics: metrics,
            data: processedProjects
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: 'Gagal mengambil atau memproses data', error });
    }
};

const getCachedProjects = async ({ forceRefresh = false } = {}) => {
    if (forceRefresh) {
        cachedProjects = null;
        lastFetchTime = 0;
    }
    if (!cachedProjects || Date.now() - lastFetchTime >= CACHE_DURATION) {
        const fetchedData = await fetchSheetData({ forceRefresh });
        cachedProjects = fetchedData.filter(row => {
            const projName = row['Project Name'] || row['Title'] || row['Nama Project'];
            return projName && String(projName).trim() !== '';
        });
        lastFetchTime = Date.now();
    }
    return cachedProjects;
};

const clearProjectCache = () => {
    cachedProjects = null;
    lastFetchTime = 0;
};

module.exports = { getProjects, getCachedProjects, clearProjectCache };
const { fetchSheetData } = require('../services/sheetService');
const {
    calculateDashboardMetrics,
    getDaysDifference,
    parseDate,
    processTask
} = require('../services/projectService');

// In-Memory Cache Setup
let cachedProjects = null;
let lastFetchTime = 0;
const CACHE_DURATION = 5 * 60 * 1000; // Cache berlaku 5 menit (300.000 ms)

const parseDateValue = (dateString) => {
    if (!dateString) return null;
    const str = String(dateString).trim();
    if (!str || str === '-') return null;

    let parsedDate;
    if (str.includes('/')) {
        const parts = str.split('/');
        if (parts.length !== 3) return null;
        const day = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const year = parseInt(parts[2], 10);
        parsedDate = new Date(year, month, day);
    } else {
        parsedDate = new Date(str);
    }

    if (Number.isNaN(parsedDate.getTime())) return null;
    parsedDate.setHours(0, 0, 0, 0);
    return parsedDate;
};

const getDaysDifference = (targetDateString) => {
    const targetDate = parseDateValue(targetDateString);
    if (!targetDate) return null;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const diffTime = targetDate - today;
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
};

const getProjects = async (req, res) => {
    try {
        let rawProjects;

        // 1. Cek Cache: Memangkas waktu loading drastis
        if (cachedProjects && (Date.now() - lastFetchTime < CACHE_DURATION)) {
            rawProjects = cachedProjects;
        } else {
            // 2. Fetch Data Baru jika cache kadaluarsa / kosong
            const fetchedData = await fetchSheetData();

            // 3. Filter Baris Kosong (Memperbaiki Bug Pagination)
            rawProjects = fetchedData.filter(row => {
                const projName = row['Project Name'] || row['Title'] || row['Nama Project'];
                return projName && projName.toString().trim() !== '';
            });
            cachedProjects = filteredProjects;
            lastFetchTime = Date.now();
            return cachedProjects;
        })
        .finally(() => {
            inFlightFetch = null;
        });

    return inFlightFetch;
};

const getCachedProjects = async ({ forceRefresh = false } = {}) => {
    if (inFlightFetch) return inFlightFetch;

    const cacheAge = lastFetchTime === null ? Infinity : Date.now() - lastFetchTime;
    if (forceRefresh && cachedProjects && cacheAge < FORCE_REFRESH_MIN_INTERVAL) {
        return cachedProjects;
    }
    if (!forceRefresh && cachedProjects && cacheAge < CACHE_DURATION) {
        return cachedProjects;
    }

    return fetchAndCacheProjects({ forceRefresh });
};

const getCachedProjectsFetchedAt = () => (
    lastFetchTime === null ? null : new Date(lastFetchTime).toISOString()
);

const getProjects = async (req, res) => {
    try {
        const forceRefresh = typeof req.query.refresh === 'string' &&
            req.query.refresh.toLowerCase() === 'true';
        const rawProjects = await getCachedProjects({ forceRefresh });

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
                } else if (daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 10) {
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

        // Kalkulasi Metrik yang Konsisten dengan displayStatus & condition
        const metrics = {
            onGoing: processedProjects.filter(p => p.displayStatus === 'On Going' || p.displayStatus === 'Planning').length,
            dueSoon: processedProjects.filter(p => p.condition === 'Due Soon').length,
            delayed: processedProjects.filter(p => p.displayStatus === 'Delayed' || p.condition === 'Delayed').length,
            completed: processedProjects.filter(p => p.displayStatus === 'Completed').length,
        };

        res.status(200).json({
            success: true,
            totalData: processedProjects.length,
            metrics: metrics,
            fetchedAt: getCachedProjectsFetchedAt(),
            data: processedProjects
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: 'Gagal mengambil atau memproses data', error });
    }
};

module.exports = {
    getProjects,
    getCachedProjects,
    getCachedProjectsFetchedAt
};
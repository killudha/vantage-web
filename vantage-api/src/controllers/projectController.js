const { fetchSheetData } = require('../services/sheetService');
const {
    calculateDashboardMetrics,
    getDaysDifference,
    parseDate,
    processTask
} = require('../services/projectService');

// In-Memory Cache Setup
let cachedProjects = null;
let lastFetchTime = null;
let inFlightFetch = null;
const CACHE_DURATION = 90 * 1000;
const FORCE_REFRESH_MIN_INTERVAL = 5 * 1000;

const fetchAndCacheProjects = ({ forceRefresh = false } = {}) => {
    if (inFlightFetch) return inFlightFetch;

    inFlightFetch = Promise.resolve()
        .then(() => fetchSheetData({ forceRefresh }))
        .then((fetchedData) => {
            const filteredProjects = fetchedData.filter(row => {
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

        const allProcessedProjects = rawProjects.map(processTask);
        let processedProjects = allProcessedProjects;

        // 6. Filter Rentang Tanggal[cite: 12]
        if (startDate && endDate) {
            const start = new Date(startDate);
            start.setHours(0, 0, 0, 0); 
            
            const end = new Date(endDate);
            end.setHours(23, 59, 59, 999); 

            processedProjects = processedProjects.filter(p => {
                const planEndStr = p['Plan End'];
                if (!planEndStr) return false;

                const pEnd = parseDate(planEndStr);
                if (!pEnd) return false;
                return pEnd >= start && pEnd <= end;
            });
        }

        // Filter Highlight[cite: 12]
        if (highlight) {
            processedProjects = processedProjects.filter(p =>
                String(p['Highlight Project'] || '').trim() === String(highlight).trim()
            );
        }

        const metrics = calculateDashboardMetrics(allProcessedProjects, processedProjects);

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
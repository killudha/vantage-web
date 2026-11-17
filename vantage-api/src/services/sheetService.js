const axios = require('axios');
const Papa = require('papaparse');

const FORCE_REFRESH_CACHE_BUST_PARAMETER = '_vantage_refresh';

const fetchSheetData = async ({ forceRefresh = false } = {}) => {
    const sheetUrl = process.env.SHEET_CSV_URL;
    if (!sheetUrl) {
        throw new Error('SHEET_CSV_URL must include a gid query parameter.');
    }
    const url = new URL(sheetUrl);
    if (!url.searchParams.get('gid')) {
        throw new Error('SHEET_CSV_URL must include a gid query parameter.');
    }
    if (forceRefresh) {
        url.searchParams.set(FORCE_REFRESH_CACHE_BUST_PARAMETER, String(Date.now()));
    }
    const response = await axios.get(url.toString());
    
    return new Promise((resolve, reject) => {
        Papa.parse(response.data, {
            header: true,
            skipEmptyLines: true,
            complete: (result) => resolve(result.data),
            error: (error) => reject(error.message)
        });
    });
};

module.exports = { fetchSheetData };
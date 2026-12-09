// Shared handlers and response helpers for the category data routes
// (series, movies, books, videogames). Success responses keep the shapes the
// frontend expects; failures use a real HTTP status and a { error } body that
// never exposes internal details (those are logged server-side).

const queries = require('./queries');

// Uniform integer in [0, count).
function randomIndex(count) {
    return Math.floor(Math.random() * count);
}

function sendError(req, res, error) {
    console.error(JSON.stringify({
        route_error: true,
        method: req.method,
        path: req.originalUrl,
        message: error?.message || String(error),
        stack: error?.stack
    }));
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

function sendNotFound(res, message) {
    res.status(404).json({ error: message });
}

function sendBadRequest(res, message) {
    res.status(400).json({ error: message });
}

// Highest Slide_number for kind/completed/platform, or null when there are no items.
// Slide numbers are 0-based and contiguous (see updateSlideNumbersDatabase).
async function getMaxSlideNumber(kind, completed, platform) {
    const [entities] = await queries.getNumberEntities(kind, completed, platform);
    if (!entities.length || !Number.isInteger(entities[0].Slide_number)) return null;
    return entities[0].Slide_number;
}

// Number of items for kind/completed/platform (slide numbers are 0..max).
async function countItems(kind, completed, platform) {
    const maxSlide = await getMaxSlideNumber(kind, completed, platform);
    return maxSlide === null ? 0 : maxSlide + 1;
}

// GET .../any. Every item across the given platforms has the same chance: the
// platform is weighted by its number of items, then the item is picked within it.
function recommendAny(kind, completed, platforms = [undefined]) {
    return async (req, res) => {
        try {
            const counts = [];
            for (const platform of platforms) counts.push(await countItems(kind, completed, platform));
            const total = counts.reduce((sum, n) => sum + n, 0);
            if (!total) return sendNotFound(res, 'Nothing to recommend yet.');
            let index = randomIndex(total);
            let p = 0;
            while (index >= counts[p]) index -= counts[p++];
            const [found] = await queries.getInfoEntity(index, kind, completed, platforms[p]);
            if (!found.length) return sendNotFound(res, 'Nothing to recommend yet.');
            res.json({ index, data: found[0] });
        } catch (error) {
            sendError(req, res, error);
        }
    };
}

// GET .../any/:filtertag
function recommendByTag(kind, completed, platform) {
    return async (req, res) => {
        try {
            const [entities] = await queries.getInfoEntitiesTag(kind, req.params.filtertag, completed, platform);
            if (!entities.length) return sendNotFound(res, 'Nothing to recommend for this tag.');
            const index = randomIndex(entities.length);
            res.json({ index, data: entities[index] });
        } catch (error) {
            sendError(req, res, error);
        }
    };
}

// GET .../:id (id is the slide number)
function itemById(kind, completed, platform) {
    return async (req, res) => {
        try {
            if (!/^\d+$/.test(req.params.id)) return sendBadRequest(res, 'This item id is not valid.');
            const index = parseInt(req.params.id, 10);
            const maxSlide = await getMaxSlideNumber(kind, completed, platform);
            if (maxSlide === null || index > maxSlide) return sendNotFound(res, 'This item does not exist.');
            const [found] = await queries.getInfoEntity(index, kind, completed, platform);
            if (!found.length) return sendNotFound(res, 'This item does not exist.');
            res.json({ index, data: found[0] });
        } catch (error) {
            sendError(req, res, error);
        }
    };
}

// GET .../info<Category> (covers for the carousel)
function covers(kind, completed, platform) {
    return async (req, res) => {
        try {
            const [entities] = await queries.getCovers(kind, completed, platform);
            res.json(entities);
        } catch (error) {
            sendError(req, res, error);
        }
    };
}

module.exports = {
    randomIndex,
    sendError,
    sendNotFound,
    sendBadRequest,
    recommendAny,
    recommendByTag,
    itemById,
    covers
};

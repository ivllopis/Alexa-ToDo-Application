const {Datastore} = require('@google-cloud/datastore');
const datastore = new Datastore();

process.env.TZ = 'Europe/Madrid';

const datetime = require('node-datetime');
const apiCalls = require('./apiCalls');

const excludefromindexes = ['Storyline', 'Summary', 'Synopsis', 'Writers', 'Actors'];

const getEntityDatabaseById = (kind, id) => {
    const entityKey = datastore.key([kind, id]);
    return datastore.get(entityKey);
};

const MEDIA_KINDS = ['Serie', 'Movie', 'Videogame', 'Book'];
// Kinds enriched from the same source (OMDb), so a chosen cover still fits after a move between them
const SHOW_KINDS = ['Serie', 'Movie'];

// Copies of an item under the media kinds other than currentKind (left behind when the item moves
// between Todoist projects of different kinds, BUG-18). One batched read; Not_found is handled separately.
async function findStaleEntities(id, currentKind) {
    const keys = MEDIA_KINDS.filter(kind => kind !== currentKind).map(kind => datastore.key([kind, id]));
    const [entities] = await datastore.get(keys);
    return entities.filter(Boolean);
}

// Copies the user-set fields of a previously stored entity into the freshly enriched one.
// From the same kind, all fields carry over. From a stale copy under another kind (BUG-18), game-only
// fields never cross, and the cover only crosses between Serie and Movie.
// keepCompletionDate: false when Todoist's completion date must win.
function carryOverFields(target, targetKind, source, keepCompletionDate) {
    if ((typeof source.Tags !== 'undefined') && (source.Tags.length > target.Tags.length)) target.Tags = source.Tags;
    // TODO: update the tags in Todoist and make this fetch from Todoist directly to update them
    const sourceKind = source[datastore.KEY].kind;
    const sameKind = sourceKind === targetKind;
    const coverFits = sameKind || (SHOW_KINDS.includes(sourceKind) && SHOW_KINDS.includes(targetKind));
    if (coverFits && typeof source.Cover_selected !== 'undefined') target.Cover_selected = source.Cover_selected;
    if (keepCompletionDate && typeof source.Date_completion !== 'undefined') target.Date_completion = source.Date_completion;
    if (sameKind) {
        if (typeof source.Expected_time_to_beat_h !== 'undefined') target.Expected_time_to_beat_h = source.Expected_time_to_beat_h;
        if (typeof source.First_playthrough_h !== 'undefined') target.First_playthrough_h = source.First_playthrough_h;
    }
    if (typeof source.Linked_video !== 'undefined') target.Linked_video = source.Linked_video;
}

const getEntitiesDatabase = (kind, completed, filterPlatformproperty) => {
    let query;
    if(filterPlatformproperty) {
        if(completed) {
            query = datastore
            .createQuery(kind)
            .filter('Platform', '=', filterPlatformproperty)
            .filter('Completed', '=', true)
            .order('Name', {ascending: true});
        } else {
            query = datastore
            .createQuery(kind)
            .filter('Platform', '=', filterPlatformproperty)
            .filter('Completed', '=', false)
            .order('Name', {ascending: true});
        }
    } else if(kind === 'Sync_token') {
        query = datastore
        .createQuery(kind)
        .order('Token', {ascending: true});
    } else if(completed) {
        query = datastore
        .createQuery(kind)
        .filter('Completed', '=', completed)
        .order('Name', {ascending: true});
    } else {
        query = datastore
        .createQuery(kind)
        .filter('Completed', '=', false)
        .order('Name', {ascending: true});
    }

    return datastore.runQuery(query);
};

async function getShowData(nameshow) {
    return new Promise(async (resolve, reject) => {
        // This function retrieves the information about a series or movie and formats it to the database's format
        try{
            const year = nameshow.match(/\((.*)\)/);
            let dataShowRaw, dataShow = {};
            if(year !== null){
                nameshow = nameshow.replace(` ${year[0]}`, "");
                dataShowRaw = await apiCalls.fetchDataOMDb(nameshow, year[1]);
            } else {
                dataShowRaw = await apiCalls.fetchDataOMDb(nameshow);
            }

            dataShowRaw = dataShowRaw.data;

            if(dataShowRaw.Response === 'False'){
                console.warn(nameshow + " could not be found in the database.");
                dataShow.Name = nameshow;
                dataShow.NotFound = true;
                dataShow.Type = 'Serie/Movie';
                resolve(dataShow);
                return;
            }
            if((typeof dataShowRaw.Poster === 'undefined') || (dataShowRaw.Poster === 'N/A')){
                console.warn(nameshow + " could not be found in the database.");
                dataShow.Name = nameshow;
                dataShow.NotFound = true;
                dataShow.Type = 'Serie/Movie';
                resolve(dataShow);
                return;
            }
            if((typeof dataShowRaw.Title === 'undefined') || (dataShowRaw.Title === 'N/A')){
                dataShowRaw.Title = nameshow;
            }
            if((typeof dataShowRaw.Plot === 'undefined') || (dataShowRaw.Plot === 'N/A')){
                dataShowRaw.Plot = "The plot could not be found for this serie.";
            }

            dataShow.Name = dataShowRaw.Title;
            dataShow.Synopsis = dataShowRaw.Plot;
            dataShow.Cover = dataShowRaw.Poster;
            dataShow.Writers = dataShowRaw.Writer;
            dataShow.Actors = dataShowRaw.Actors;
            dataShow.Year = dataShowRaw.Year;
            dataShow.Completed = false;
            dataShow.Slide_number = 'N/A';
            dataShow.Tags = [];

            resolve(dataShow);
        } catch (error) {
            reject(error);
        }
    });
}

async function getVideogameData(namevideogame, platform) {
    return new Promise(async (resolve, reject) => {
        // This function retrieves the information about a videogame and formats it to the database's format
        try{
            // Get videogame, with ids
            let dataVideogameRaw, dataVideogame = {};
            dataVideogameRaw = await apiCalls.getVideogame(namevideogame, 'exact');
            if(!dataVideogameRaw.data.length){
                dataVideogameRaw = await apiCalls.getVideogame(namevideogame, 'general');
                if(!dataVideogameRaw.data.length){
                    dataVideogameRaw = await apiCalls.getVideogame(namevideogame, 'permissive');
                    if(!dataVideogameRaw.data.length){
                        console.warn(namevideogame + " could not be found in the database.");
                        dataVideogame.Name = namevideogame;
                        dataVideogame.NotFound = true;
                        dataVideogame.Type = 'Videogame';
                        resolve(dataVideogame);
                        return;                    
                    }
                }
            }
            dataVideogameRaw = dataVideogameRaw.data[0];

            dataVideogame.Name = dataVideogameRaw.name;
            dataVideogame.Platform = platform;

            // Find possible missing values in the data
            if((typeof dataVideogameRaw.storyline === 'undefined') && (typeof dataVideogameRaw.summary !== 'undefined')){
                // If the description is in summary instead of storyline
                dataVideogameRaw.storyline = dataVideogameRaw.summary;
                dataVideogameRaw.summary = "";
            } else if((typeof dataVideogameRaw.storyline !== 'undefined') && (typeof dataVideogameRaw.summary === 'undefined')){
                // If only storyline is defined
                dataVideogameRaw.summary = "";
            } else if((typeof dataVideogameRaw.storyline === 'undefined') && (typeof dataVideogameRaw.summary === 'undefined')){
                dataVideogameRaw.storyline = "The plot could not be retrieved for this videogame.";
                dataVideogameRaw.summary = "";
            }

            // Push it to the object that stores all the data of the item
            dataVideogame.Storyline = dataVideogameRaw.storyline;
            dataVideogame.Summary = dataVideogameRaw.summary;

            // Get the url to the videogame's cover
            const coverVideogame = await apiCalls.getVideogameCover(dataVideogameRaw.id);
            let coverVideogameUrl;

            // Get the first cover that has higher quality than 520px height
            for(var i = 0; i < coverVideogame.data.length; i++){
                if((coverVideogame.data[i].height > 270) || (typeof coverVideogame.data[i+1] === 'undefined')){
                    coverVideogameUrl = coverVideogame.data[i].url;
                    break;
                }
            }
            
            // Format the url and find its big size cover from IGDB (you can also use: "t_original")
            coverVideogameUrl = "https:" + coverVideogameUrl.replace("t_thumb", "t_cover_big");
            
            dataVideogame.Cover = coverVideogameUrl;
            dataVideogame.Slide_number = 'N/A';
            dataVideogame.Completed = false;
            dataVideogame.Active = false;
            dataVideogame.Tags = [];
            
            // Get the genre to the videogame
            let genres_videogame = [];
            if(typeof dataVideogameRaw.genres !== 'undefined'){
                for(let idgenre of dataVideogameRaw.genres){
                    var translatedGenre = await apiCalls.getVideogameGenre(idgenre);
                    genres_videogame.push(translatedGenre.data[0].name);
                }
            } else {
                genres_videogame = ['Unknown genre'];
            }

            dataVideogame.Genres = genres_videogame;

            // Return the videogame data to put in the database
            resolve(dataVideogame);

        } catch (error) {
            console.warn(error);
            reject(error);
        }
    });
}

async function getBookData(book_title) {
    return new Promise(async (resolve, reject) => {
        // This function retrieves the information about a book and formats it to the database's format
        try{
            let book_author = book_title.match(/\((.*)\)/);
            let book_entities, dataBook = {};
            if(book_author !== null){
                book_title = book_title.replace(` ${book_author[0]}`, "");
                book_entities = await apiCalls.fetchBook(book_title, book_author[1]);
            } else {
                book_entities = await apiCalls.fetchBook(book_title);
            }

            book_entities = book_entities.data.docs;
            
            // Check if we found the book
            if(book_entities.length === 0){
                console.warn(book_title + " could not be found in the database.");
                dataBook.Name = book_title;
                dataBook.NotFound = true;
                dataBook.Type = 'Book';
                resolve(dataBook);
                return;
            } else {
                // Get the data from the first book found
                let entity = book_entities[0];

                // Check if there is a cover ID
                if(typeof entity.cover_i === 'undefined'){
                    console.warn(book_title + " could not be found in the database.");
                    dataBook.Name = book_title;
                    dataBook.NotFound = true;
                    dataBook.Type = 'Book';
                    resolve(dataBook);
                    return;
                }

                let book_description = await apiCalls.fetchBookDescription(entity.key);
                dataBook.Name = entity.title;
                dataBook.Authors = entity.author_name;

                // Get the book description
                try {
                    if (typeof book_description.data.description === 'string'){
                        dataBook.Synopsis = book_description.data.description;
                    } else typeof book_description.data.description === 'object' ? dataBook.Synopsis = book_description.data.description.value: dataBook.Synopsis = "Description could not be found";
                } catch (error) {
                    console.warn(error);
                    dataBook.Synopsis = "Description could not be found";
                }
                dataBook.Publishing_year = entity.first_publish_year;
                dataBook.Rating = typeof entity.ratings_average === 'number' ? Math.round( entity.ratings_average * 1e2 ) / 1e2 : entity.ratings_average;
                dataBook.Number_of_pages = entity.number_of_pages_median;
                dataBook.Cover = typeof entity.cover_i !== 'undefined' ? `https://covers.openlibrary.org/b/id/${entity.cover_i}-M.jpg` : undefined;
                dataBook.Author_image = (typeof entity.author_key !== 'undefined') && (entity.author_key.length > 0) ? `https://covers.openlibrary.org/a/olid/${entity.author_key[0]}-M.jpg` : undefined;
                dataBook.Completed = false;
                dataBook.Slide_number = 'N/A';
                dataBook.Tags = [];
                resolve(dataBook);
                
            }
        } catch (error) {
            reject(error);
        }
    });
}

async function updateSlideNumbersDatabase() {
    // Update Slide_number property for each kind (nothing to save on an empty database)
    const batchUpdateEntities = await calculateSlideNumbersEntireDatabase();
    if(batchUpdateEntities.length) {
        await datastore.save(batchUpdateEntities);
    }
}

function formatCompletionDate(date) {
    if(date !== null && typeof date !== 'undefined'){
        return datetime.create(date, 'Y/m/d H:M').format();
    }
    return 'YYYY/mm/dd H:M';
}

async function completedElementfromtheDatabase(entityKey, date) {
    return new Promise(async (resolve, reject) => {
        try{
            const formattedDate = formatCompletionDate(date);

            let [entity] = await datastore.get(entityKey);

            // Check if the entity exists in the database (it may not: e.g. created and completed between two syncs)
            if(!entity){
                // Items that never matched an external API are stored under the Not_found kind
                const notFoundKey = datastore.key(['Not_found', entityKey.name]);
                [entity] = await datastore.get(notFoundKey);
                if(!entity){
                    // The caller enriches and stores the item as completed
                    resolve(null);
                    return;
                }
            }

            // Update the information and mark the entity as completed
            entity.Completed = true;
            entity.Date_completion = formattedDate;

            // Return updated entity to be saved into database
            resolve(entity);

        } catch (error) {
            console.log(error);
            reject(error);
        }
    });
}

async function calculateSlideNumbersEntireDatabase() {
    return new Promise(async (resolve, reject) => {
        try{
            let batchUpdateEntities = [];

            // Query every element in the database and order them by Name in ascending order
            // Do that for each kind independently

            // For Series
            var [entities] = await getEntitiesDatabase('Serie', false);

            if(entities.length){
                for(const [index, entity] of entities.entries()){
                    entity.Slide_number = index;
                    batchUpdateEntities.push({
                        key: entity[datastore.KEY], // So it uses the same entity's key
                        data: entity,
                        excludeFromIndexes: excludefromindexes
                    });
                }
            }

            var [entities] = await getEntitiesDatabase('Serie', true);

            if(entities.length){
                for(const [index, entity] of entities.entries()){
                    entity.Slide_number = index;
                    batchUpdateEntities.push({
                        key: entity[datastore.KEY], // So it uses the same entity's key
                        data: entity,
                        excludeFromIndexes: excludefromindexes
                    });
                }
            }

            // For Movies
            [entities] = await getEntitiesDatabase('Movie', false);

            if(entities.length){
                for(const [index, entity] of entities.entries()){
                    entity.Slide_number = index;
                    batchUpdateEntities.push({
                        key: entity[datastore.KEY], // So it uses the same entity's key
                        data: entity,
                        excludeFromIndexes: excludefromindexes
                    });
                }
            }

            [entities] = await getEntitiesDatabase('Movie', true);

            if(entities.length){
                for(const [index, entity] of entities.entries()){
                    entity.Slide_number = index;
                    batchUpdateEntities.push({
                        key: entity[datastore.KEY], // So it uses the same entity's key
                        data: entity,
                        excludeFromIndexes: excludefromindexes
                    });
                }
            }

            // For Videogames
            // here it has to be a different index counter for each platform

            // For Non-completed PC games
            [entities] = await getEntitiesDatabase('Videogame', false, 'PC');

            if(entities.length){
                for(const [index, entity] of entities.entries()){
                    entity.Slide_number = index;
                    batchUpdateEntities.push({
                        key: entity[datastore.KEY], // So it uses the same entity's key
                        data: entity,
                        excludeFromIndexes: excludefromindexes
                    });
                }
            }

            // For Completed PC games
            [entities] = await getEntitiesDatabase('Videogame', true, 'PC');

            if(entities.length){
                for(const [index, entity] of entities.entries()){
                    entity.Slide_number = index;
                    batchUpdateEntities.push({
                        key: entity[datastore.KEY], // So it uses the same entity's key
                        data: entity,
                        excludeFromIndexes: excludefromindexes
                    });
                }
            }

            // For Non-completed PS4 games
            [entities] = await getEntitiesDatabase('Videogame', false, 'PS4');

            if(entities.length){
                for(const [index, entity] of entities.entries()){
                    entity.Slide_number = index;
                    batchUpdateEntities.push({
                        key: entity[datastore.KEY], // So it uses the same entity's key
                        data: entity,
                        excludeFromIndexes: excludefromindexes
                    });
                }
            }

            // For Completed PS4 games
            [entities] = await getEntitiesDatabase('Videogame', true, 'PS4');

            if(entities.length){
                for(const [index, entity] of entities.entries()){
                    entity.Slide_number = index;
                    batchUpdateEntities.push({
                        key: entity[datastore.KEY], // So it uses the same entity's key
                        data: entity,
                        excludeFromIndexes: excludefromindexes
                    });
                }
            }

            // For Books
            [entities] = await getEntitiesDatabase('Book', false);

            if(entities.length){
                for(const [index, entity] of entities.entries()){
                    entity.Slide_number = index;
                    batchUpdateEntities.push({
                        key: entity[datastore.KEY], // So it uses the same entity's key
                        data: entity,
                        excludeFromIndexes: excludefromindexes
                    });
                }
            }

            [entities] = await getEntitiesDatabase('Book', true);

            if(entities.length){
                for(const [index, entity] of entities.entries()){
                    entity.Slide_number = index;
                    batchUpdateEntities.push({
                        key: entity[datastore.KEY], // So it uses the same entity's key
                        data: entity,
                        excludeFromIndexes: excludefromindexes
                    });
                }
            }

            resolve(batchUpdateEntities);

        } catch (error){
            console.log(error);
            reject(error);
        }
    });
}

/**
 * Structured log for Google Cloud Logging (readable, searchable). Avoids dumping full error objects.
 */
function logSyncError(stage, error) {
    const payload = {
        update_database_error: true,
        stage,
        message: error?.message || String(error),
        http_status: error?.response?.status,
        todoist_error: error?.response?.data,
        stack: error?.stack
    };
    console.error(JSON.stringify(payload));
}

const REQUIRED_PROJECT_VARS = [
    'TODOIST_PROJECT_SERIES',
    'TODOIST_PROJECT_MOVIES',
    'TODOIST_PROJECT_VIDEOGAMES_PC',
    'TODOIST_PROJECT_VIDEOGAMES_PS4',
    'TODOIST_PROJECT_BOOKS'
];

/**
 * Reads the Todoist project IDs. If any is missing, logs and throws before anything is fetched,
 * so the sync token is not advanced past items that would otherwise be silently skipped.
 */
function readProjectIds() {
    const ids = {};
    const missing = [];
    for (const name of REQUIRED_PROJECT_VARS) {
        const value = String(process.env[name] || '').trim();
        if (!value) missing.push(name);
        ids[name] = value;
    }
    if (missing.length) {
        const error = new Error(`Missing Todoist project env vars: ${missing.join(', ')}. Sync aborted; sync token not changed.`);
        logSyncError('config', error);
        throw error;
    }
    return ids;
}

async function updateDatabase() {
    const projectIds = readProjectIds();

    try{
        let datafromTodoist;
        let batchStoreEntities = [], batchDeleteEntities = [];

        const seriesfolderid = projectIds.TODOIST_PROJECT_SERIES;
        const moviesfolderid = projectIds.TODOIST_PROJECT_MOVIES;
        const PCfolderid = projectIds.TODOIST_PROJECT_VIDEOGAMES_PC;
        const PS4folderid = projectIds.TODOIST_PROJECT_VIDEOGAMES_PS4;
        const booksfolderid = projectIds.TODOIST_PROJECT_BOOKS;

        // Check if there is an existing sync_token in the database to do a partial sync
        const [sync_tokens] = await getEntitiesDatabase('Sync_token');
        global.twitchcredentials = await apiCalls.getTwitchAccessToken();

        // Fetch from Todoist: incremental if we have a token, else full. On 400 (e.g. invalid token), retry with full sync once.
        const storedToken = sync_tokens.length ? String(sync_tokens[0].Token || '').trim() : null;
        try {
            datafromTodoist = storedToken
                ? await apiCalls.getDataTodoist(storedToken)
                : await apiCalls.getDataTodoist();
        } catch (todoistErr) {
            if (todoistErr.response?.status === 400 && storedToken) {
                console.warn(JSON.stringify({ todoist_sync_fallback: true, reason: '400 on incremental sync, retrying with full sync (*)' }));
                datafromTodoist = await apiCalls.getDataTodoist();
            } else {
                throw todoistErr;
            }
        }

        // Create the transaction process
        const transaction = datastore.transaction();

        for(let item of datafromTodoist.data.items) {
            const id = item.id == null ? '' : String(item.id);
            if (!id) continue;

            let dataEntityformatted, entityKey;
            let completedUnknown = false;

            // Marks a checked item as completed. Returns true when handled (stored, or a logged read error),
            // false when the item exists neither under its kind nor under Not_found (logged later by enrich).
            // Enriches an item; for a completed item unknown to Datastore (BUG-10), logs the outcome once,
            // with the item's context, whether it is stored or the enrichment fails (which aborts the sync).
            const enrich = async (fetchData) => {
                const unknownContext = () => ({ sync_stage: 'completed_unknown_item', item_id: id, project_id: String(item.project_id), kind: entityKey.kind });
                try{
                    const data = await fetchData();
                    if(completedUnknown){
                        const storedAs = !data ? 'skipped' : (data.hasOwnProperty('NotFound') ? 'Not_found' : entityKey.kind);
                        console.warn(JSON.stringify({ ...unknownContext(), outcome: 'stored_as_completed', stored_as: storedAs }));
                    }
                    return data;
                } catch (error) {
                    if(completedUnknown){
                        console.warn(JSON.stringify({ ...unknownContext(), outcome: 'enrichment_failed', error: error?.message, stack: error?.stack }));
                    }
                    throw error;
                }
            };

            // Queues for deletion the copies of this item under the other media kinds (the item moved
            // between Todoist projects, BUG-18) and returns them, so their user-set fields can be carried over.
            const deleteStaleCopies = async (kind) => {
                const staleEntities = await findStaleEntities(id, kind);
                for(const stale of staleEntities){
                    console.warn(JSON.stringify({ sync_stage: 'moved_item', item_id: id, from_kind: stale[datastore.KEY].kind, to_kind: kind }));
                    batchDeleteEntities.push(stale[datastore.KEY]);
                }
                return staleEntities;
            };

            // A failed read is fatal, like every other read in this loop: the sync aborts with the token
            // untouched, so the completion is retried on the next sync instead of being skipped.
            const storeCompletedItem = async (key, stage) => {
                let updatedEntity;
                try{
                    updatedEntity = await completedElementfromtheDatabase(key, item.completed_at);
                } catch (error) {
                    console.warn(JSON.stringify({ sync_stage: stage, item_id: id, error: error?.message, stack: error?.stack }));
                    throw error;
                }
                if(!updatedEntity) return false;
                batchStoreEntities.push({
                    key: updatedEntity[datastore.KEY],
                    data: updatedEntity,
                    excludeFromIndexes: excludefromindexes
                });
                await deleteStaleCopies(key.kind);
                return true;
            };

            // What to do if the entity has been deleted
            if(item.is_deleted){
                // TODO: Use the item.project_id so we don't have to retrieve all this data
                let [entity] = await getEntityDatabaseById('Videogame', id);
                if(entity){
                    console.log("Found a videogame to delete!");
                } else {
                    [entity] = await getEntityDatabaseById('Serie', id);
                    if(entity){
                        console.log("Found a serie to delete!");
                    } else {
                        [entity] = await getEntityDatabaseById('Movie', id);
                        if(entity){
                            console.log("Found a movie to delete!");
                        } else {
                            [entity] = await getEntityDatabaseById('Book', id);
                            if(entity){
                                console.log("Found a book to delete!");
                            } else {
                                [entity] = await getEntityDatabaseById('Not_found', id);
                                if(entity){
                                    console.log("Found an item with no identified info to delete!");
                                } else {
                                    console.log("The deleted item was either not important for the database or was already deleted.");
                                }
                            }
                        }
                    }
                }
                
                // Add the entity to the stack of entities to delete
                if(entity) batchDeleteEntities.push(entity[datastore.KEY]);
                continue;
            }
            // TODO: refactor this part so we have a map between item.project_id with Kind key & method to retrieve data
            if((String(item.project_id) === seriesfolderid) || (String(item.project_id) === moviesfolderid)){

                // ===========  Series or Movies ===========
                // Possible things can happen: the item has changed its name, it has been marked as completed, has been deleted, or it is a new entry
                entityKey = (String(item.project_id) === seriesfolderid) ? datastore.key(['Serie', id]) : datastore.key(['Movie', id]);

                // What to do if it has been marked as completed
                if(item.checked){
                    if(await storeCompletedItem(entityKey, 'completed_show')) continue;
                    // Unknown to Datastore: enrich it below like a new item and store it as completed (BUG-10)
                    completedUnknown = true;
                }

                // What to do if it is a new entry || What to do if it has changed name
                dataEntityformatted = await enrich(() => getShowData(item.content));

            } else if((String(item.project_id) === PCfolderid) || (String(item.project_id) === PS4folderid)){
                
                // ===========  Videogames ===========
                // Possible things can happen: the item has changed its name, it has been marked as completed, has been deleted, or it is a new entry
                entityKey = datastore.key(['Videogame', id]);

                // What to do if it has been marked as completed
                if(item.checked){
                    if(await storeCompletedItem(entityKey, 'completed_game')) continue;
                    // Unknown to Datastore: enrich it below like a new item and store it as completed (BUG-10)
                    completedUnknown = true;
                }

                // What to do if it is a new entry || What to do if it has changed name
                const platform = (String(item.project_id) === PCfolderid) ? 'PC' : 'PS4';
                dataEntityformatted = await enrich(() => getVideogameData(item.content, platform));

            } else if(String(item.project_id) === booksfolderid){
                // ===========  Books ===========
                // Possible things can happen: the item has changed its name, it has been marked as completed, has been deleted, or it is a new entry
                entityKey = datastore.key(['Book', id]);

                // What to do if it has been marked as completed
                if(item.checked){
                    if(await storeCompletedItem(entityKey, 'completed_book')) continue;
                    // Unknown to Datastore: enrich it below like a new item and store it as completed (BUG-10)
                    completedUnknown = true;
                }

                // What to do if it is a new entry || What to do if it has changed name
                dataEntityformatted = await enrich(() => getBookData(item.content));
            }

            if(dataEntityformatted && entityKey){
                if(completedUnknown){
                    dataEntityformatted.Completed = true;
                    dataEntityformatted.Date_completion = formatCompletionDate(item.completed_at);
                }
                // Drop the copies left under another kind if the item moved between projects (BUG-18)
                const staleEntities = await deleteStaleCopies(entityKey.kind);
                if(dataEntityformatted.hasOwnProperty("NotFound")){
                    batchStoreEntities.push({
                        key: datastore.key(['Not_found', id]),
                        data: dataEntityformatted,
                        excludeFromIndexes: excludefromindexes
                    });
                } else {
                    // Inherit the tags from Todoist
                    dataEntityformatted.Tags = item.labels;

                    // Check if the entity was previosuly not found
                    let deleteTokenKey = datastore.key(['Not_found', id]);
                    let [deleteEntity] = await datastore.get(deleteTokenKey);

                    // Delete the entity from Not Found before storing it in its intended category
                    if(deleteEntity) batchDeleteEntities.push(deleteTokenKey);

                    // Check if the entity was previosuly stored in DB
                    let [storedEntity] = await datastore.get(entityKey);
                    // If the entity existed in DB, store its relevant specifically set fields in the updated entity
                    // Relevant fields for now: Tags, Cover_selected, Date_completion, Expected_time_to_beat_h, First_playthrough_h & Linked_video
                    if(storedEntity){
                        carryOverFields(dataEntityformatted, entityKey.kind, storedEntity, true);
                    } else if(staleEntities.length){
                        // Moved from another kind: keep what the user set there (Todoist's completion date wins)
                        carryOverFields(dataEntityformatted, entityKey.kind, staleEntities[0], !completedUnknown);
                    }

                    batchStoreEntities.push({
                        key: entityKey,
                        data: dataEntityformatted,
                        excludeFromIndexes: excludefromindexes
                    });
                }
            }

        }

        try{
            await transaction.run();

            // Delete deletable entities in batch
            if(batchDeleteEntities.length){
                transaction.delete(batchDeleteEntities);
            }

            // Save new entities in batch
            if(batchStoreEntities.length) {
                transaction.save(batchStoreEntities);
            }

            // Save new sync_token into database once the information is updated
            const tokenKey = datastore.key(['Sync_token', 'Sync_token']);
            transaction.save({
                key: tokenKey,
                data: {
                    Token: datafromTodoist.data.sync_token
                },
            });

            // Perform a transaction to ensure that we do not lose information when updating the database
            await transaction.commit();
            
            // Check consistency of the database
            await updateSlideNumbersDatabase();

            // TODO: Inform the user that the database has been updated and free the semaphor

        } catch (error) {
            logSyncError('transaction_commit', error);
            console.warn('Rolling back transaction to previous state.');
            await transaction.rollback();
        }

    } catch (error) {
        logSyncError('update_database', error);
        throw error;
    }
}

module.exports = updateDatabase;
module.exports.getShowData = getShowData;
module.exports.getVideogameData = getVideogameData;
module.exports.getBookData = getBookData;

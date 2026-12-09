const express = require('express');
const router = express.Router();

const authRouter = require('./auth');
const respond = require('./respond');

const requireAuth = authRouter.requireAuth;
const requireAuthApi = authRouter.requireAuthApi;

router.get('/', requireAuth, (req, res) => {
    res.render('movies', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg'), movies: true});
});

router.get('/completed', requireAuth, (req, res) => {
    res.render('movies', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg'), movies_completed: true});
});

// Data APIs (all require login; 401 when not logged in). Errors: 400/401/404/500 with { error }.
router.get('/any', requireAuthApi, respond.recommendAny('Movie', false));
router.get('/completed/any', requireAuthApi, respond.recommendAny('Movie', true));

router.get('/infoMovies', requireAuthApi, respond.covers('Movie', false));
router.get('/completed/infoMovies', requireAuthApi, respond.covers('Movie', true));

router.get('/:id', requireAuthApi, respond.itemById('Movie', false));
router.get('/completed/:id', requireAuthApi, respond.itemById('Movie', true));

router.get('/any/:filtertag', requireAuthApi, respond.recommendByTag('Movie', false));
router.get('/completed/any/:filtertag', requireAuthApi, respond.recommendByTag('Movie', true));

module.exports = router;

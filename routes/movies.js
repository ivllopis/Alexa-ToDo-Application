const express = require('express');
const router = express.Router();

const authRouter = require('./auth');
const respond = require('./respond');

const requireAuth = authRouter.requireAuth;

router.get('/', requireAuth, (req, res) => {
    res.render('movies', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg'), movies: true});
});

router.get('/completed', requireAuth, (req, res) => {
    res.render('movies', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg'), movies_completed: true});
});

// Data APIs (all require login). Errors: 400/404/500 with { error }.
router.get('/any', requireAuth, respond.recommendAny('Movie', false));
router.get('/completed/any', requireAuth, respond.recommendAny('Movie', true));

router.get('/infoMovies', requireAuth, respond.covers('Movie', false));
router.get('/completed/infoMovies', requireAuth, respond.covers('Movie', true));

router.get('/:id', requireAuth, respond.itemById('Movie', false));
router.get('/completed/:id', requireAuth, respond.itemById('Movie', true));

router.get('/any/:filtertag', requireAuth, respond.recommendByTag('Movie', false));
router.get('/completed/any/:filtertag', requireAuth, respond.recommendByTag('Movie', true));

module.exports = router;

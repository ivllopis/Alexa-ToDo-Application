const express = require('express');
const router = express.Router();

const authRouter = require('./auth');
const respond = require('./respond');

const requireAuth = authRouter.requireAuth;
const requireAuthApi = authRouter.requireAuthApi;

router.get('/', requireAuth, (req, res) => {
    res.render('series', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg'), series: true});
});

router.get('/completed', requireAuth, (req, res) => {
    res.render('series', {success_msg: req.flash('success_msg'), error_msg: req.flash('error_msg'), series_completed: true});
});

// Data APIs (all require login; 401 when not logged in). Errors: 400/401/404/500 with { error }.
router.get('/any', requireAuthApi, respond.recommendAny('Serie', false));
router.get('/completed/any', requireAuthApi, respond.recommendAny('Serie', true));

router.get('/infoSeries', requireAuthApi, respond.covers('Serie', false));
router.get('/completed/infoSeries', requireAuthApi, respond.covers('Serie', true));

router.get('/:id', requireAuthApi, respond.itemById('Serie', false));
router.get('/completed/:id', requireAuthApi, respond.itemById('Serie', true));

router.get('/any/:filtertag', requireAuthApi, respond.recommendByTag('Serie', false));
router.get('/completed/any/:filtertag', requireAuthApi, respond.recommendByTag('Serie', true));

module.exports = router;
